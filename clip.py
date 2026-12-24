
#!/usr/bin/env python3
"""Download and trim one YouTube video with yt-dlp and FFmpeg."""

import argparse
import os
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

import imageio_ffmpeg


def parse_time(value: str) -> float:
    parts = value.split(":")
    try:
        numbers = [float(part) for part in parts]
    except ValueError as error:
        raise argparse.ArgumentTypeError(
            "time must be seconds or MM:SS / HH:MM:SS"
        ) from error

    if len(numbers) == 1:
        return numbers[0]
    if len(numbers) == 2:
        return numbers[0] * 60 + numbers[1]
    if len(numbers) == 3:
        return numbers[0] * 3600 + numbers[1] * 60 + numbers[2]

    raise argparse.ArgumentTypeError(
        "time must be seconds or MM:SS / HH:MM:SS"
    )


def safe_filename(value: str) -> str:
    normalized = unicodedata.normalize("NFKC", value)
    cleaned = re.sub(
        r"[^\w .()-]+", "_", normalized, flags=re.UNICODE
    )
    cleaned = re.sub(r"[. ]+", "_", cleaned).strip("_ ")[:80]
    return cleaned or "clip"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("--start", required=True, type=parse_time)
    parser.add_argument("--end", required=True, type=parse_time)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument(
        "--max-height",
        required=True,
        type=int,
        choices=(480, 720, 1080, 1440, 2160),
    )
    parser.add_argument("--label", default="")

    args = parser.parse_args()

    if (
        args.start < 0
        or args.end <= args.start
        or args.end - args.start > 600
    ):
        parser.error(
            "clip times must describe a section of at most 10 minutes"
        )

    args.out.mkdir(parents=True, exist_ok=True)

    ffmpeg_directory = str(
        Path(imageio_ffmpeg.get_ffmpeg_exe()).parent
    )
    os.environ["PATH"] = (
        ffmpeg_directory
        + os.pathsep
        + os.environ.get("PATH", "")
    )

    filename = safe_filename(args.label or "clip")
    output_template = str(args.out / f"{filename}.%(ext)s")

    section = f"*{args.start:.3f}-{args.end:.3f}"
    video_format = (
        f"bv*[height<={args.max_height}]+ba/"
        f"b[height<={args.max_height}]"
    )

    command = [
        sys.executable,
        "-m",
        "yt_dlp",
        "--no-playlist",
        "--no-progress",
        "--no-warnings",
        "--force-overwrites",
        "--download-sections",
        section,
        "--force-keyframes-at-cuts",
        "--format",
        video_format,
        "--merge-output-format",
        "mp4",
        "--remux-video",
        "mp4",
        "--output",
        output_template,
        args.url,
    ]

    subprocess.run(command, check=True)

    result = args.out / f"{filename}.mp4"

    if not result.is_file() or result.stat().st_size == 0:
        raise RuntimeError(
            "yt-dlp completed without producing a non-empty MP4 file"
        )

    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (
        OSError,
        subprocess.CalledProcessError,
        RuntimeError,
    ) as error:
        print(f"clip worker failed: {error}", file=sys.stderr)
        raise SystemExit(1) from error
