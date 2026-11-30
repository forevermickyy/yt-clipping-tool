import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const MAX_CLIP_SECONDS = 600;
const MAX_VIDEO_SECONDS = 8 * 60 * 60;
const ALLOWED_HEIGHTS = new Set([480, 720, 1080, 1440, 2160]);

export type ClipInput = {
  url: string;
  start: string;
  end: string;
  label: string;
  maxHeight: number;
};

export type TemporaryClip = {
  filePath: string;
  fileName: string;
  size: number;
  cleanup(): Promise<void>;
};

export function parseTimestamp(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed) && !/^\d{1,3}:\d{1,2}(?::\d{1,2})?$/.test(trimmed)) {
    return null;
  }

  const parts = trimmed.split(":").map(Number);
  if (parts.length > 1 && parts[parts.length - 1] >= 60) return null;
  if (parts.length === 3 && parts[1] >= 60) return null;
  let seconds: number;
  if (parts.length === 1) seconds = parts[0];
  else if (parts.length === 2) seconds = parts[0] * 60 + parts[1];
  else seconds = parts[0] * 3600 + parts[1] * 60 + parts[2];

  return Number.isFinite(seconds) ? seconds : null;
}

function isYouTubeUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:") return false;
    const hostname = url.hostname.toLowerCase();
    const isYouTubeHost = hostname === "youtu.be" || hostname === "youtube.com" ||
      hostname.endsWith(".youtube.com") || hostname === "youtube-nocookie.com" ||
      hostname.endsWith(".youtube-nocookie.com");
    if (!isYouTubeHost) return false;

    const videoId = hostname === "youtu.be"
      ? url.pathname.split("/")[1]
      : url.searchParams.get("v") ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1];
    return typeof videoId === "string" && /^[a-zA-Z0-9_-]{11}$/.test(videoId);
  } catch {
    return false;
  }
}

export function validateClipInput(body: unknown): { input?: ClipInput; error?: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Provide valid clip settings." };
  }

  const data = body as Record<string, unknown>;
  if (
    typeof data.url !== "string" || data.url.length > 2048 || !isYouTubeUrl(data.url) ||
    typeof data.start !== "string" || data.start.length > 20 ||
    typeof data.end !== "string" || data.end.length > 20
  ) {
    return { error: "Enter a valid YouTube link and clip times." };
  }

  const startSeconds = parseTimestamp(data.start);
  const endSeconds = parseTimestamp(data.end);
  if (
    startSeconds === null || endSeconds === null || endSeconds <= startSeconds ||
    endSeconds > MAX_VIDEO_SECONDS || endSeconds - startSeconds > MAX_CLIP_SECONDS
  ) {
    return { error: "Use valid clip times. Clips must be no longer than 10 minutes." };
  }

  const maxHeight = Number(data.maxHeight);
  if (!ALLOWED_HEIGHTS.has(maxHeight)) return { error: "Choose a supported video resolution." };

  const label = typeof data.label === "string" ? data.label.trim().slice(0, 80) : "";
  return {
    input: {
      url: data.url,
      start: data.start.trim(),
      end: data.end.trim(),
      label,
      maxHeight,
    },
  };
}

export async function createClip(input: ClipInput, signal?: AbortSignal): Promise<TemporaryClip> {
  const outputDirectory = await mkdtemp(path.join(tmpdir(), "ytclip-"));

  const scriptPath = path.resolve(process.cwd(), "clip.py");
  const python = process.env.PYTHON_EXECUTABLE ||
    "python3";
  const args = [
    scriptPath,
    input.url,
    "--start", input.start,
    "--end", input.end,
    "--out", outputDirectory,
    "--max-height", String(input.maxHeight),
  ];
  if (input.label) args.push("--label", input.label);

  try {
    await execFileAsync(python, args, {
      timeout: 15 * 60 * 1000,
      maxBuffer: 8 * 1024 * 1024,
      signal,
    });
    if (signal?.aborted) throw signal.reason ?? new Error("Clip request was cancelled.");
    const entries = await readdir(/*turbopackIgnore: true*/ outputDirectory, { withFileTypes: true });
    const video = entries.find((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".mp4"));
    if (!video) throw new Error("Clip worker completed without creating an MP4.");

    const file = path.join(/*turbopackIgnore: true*/ outputDirectory, video.name);
    const details = await stat(/*turbopackIgnore: true*/ file);
    if (details.size === 0) throw new Error("Clip worker created an empty video.");

    return {
      filePath: file,
      fileName: video.name,
      size: details.size,
      cleanup: () => rm(outputDirectory, { recursive: true, force: true }),
    };
  } catch (error) {
    console.error("Clip creation failed:", error);
    try {
      await rm(outputDirectory, { recursive: true, force: true });
    } catch (cleanupError) {
      console.error("Failed to clean up incomplete clip:", cleanupError);
    }
    if (signal?.aborted) throw error;
    throw new Error("The clip could not be created. Check the link and try again.");
  }
}
