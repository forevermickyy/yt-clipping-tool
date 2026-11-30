import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { getAuthenticatedUser, hasActivePremium } from "@/lib/auth";
import { createClip, validateClipInput } from "@/lib/clips";

export const runtime = "nodejs";
export const maxDuration = 900;

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Sign in to create a clip." }, { status: 401 });

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: "Could not read clip settings." }, { status: 400 });
  }
  if (rawBody.length > 16_384) {
    return NextResponse.json({ error: "Clip request is too large." }, { status: 413 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Provide valid JSON clip settings." }, { status: 400 });
  }

  const { input, error } = validateClipInput(body);
  if (!input) return NextResponse.json({ error }, { status: 400 });

  const premium = hasActivePremium(user.privateMetadata.premiumUntil);
  if (input.maxHeight > 480 && !premium) {
    return NextResponse.json({ error: "720p and higher require an active Premium plan." }, { status: 403 });
  }

  let clip: Awaited<ReturnType<typeof createClip>>;
  try {
    clip = await createClip(input, request.signal);
  } catch (error) {
    console.error("Clip API request failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "The clip could not be created." },
      { status: 502 },
    );
  }

  const downloadBody = Readable.toWeb(Readable.from((async function* () {
    try {
      for await (const chunk of createReadStream(clip.filePath)) {
        yield chunk;
      }
    } finally {
      try {
        await clip.cleanup();
      } catch (error) {
        console.error("Could not remove temporary clip:", error);
      }
    }
  })())) as ReadableStream<Uint8Array>;
  const fallbackName = clip.fileName.replace(/[^A-Za-z0-9._-]/g, "_");

  return new Response(downloadBody, {
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(clip.size),
      "Content-Disposition": `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(clip.fileName)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
