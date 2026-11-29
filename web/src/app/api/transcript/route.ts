import { NextResponse } from "next/server";
import { aiAvailable, readTranscriptImages, type TranscriptImage } from "@/lib/ai";
import { currentUser } from "@/lib/server/db";
import { cleanAnonId } from "@/lib/server/events";
import { allowAi } from "@/lib/server/limits";

// Transcript screenshots: read once by the AI for course codes, then dropped. Nothing is stored.

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_IMAGES = 6;

export async function POST(req: Request) {
  let body: { images?: unknown; anonId?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send a JSON body." }, { status: 400 });
  }
  const images: TranscriptImage[] = (Array.isArray(body.images) ? body.images : [])
    .filter(
      (i): i is TranscriptImage =>
        i &&
        typeof i.data === "string" &&
        i.data.length < 7_000_000 &&
        /^[A-Za-z0-9+/=]+$/.test(i.data.slice(0, 200)) &&
        TYPES.includes(i.mediaType),
    )
    .slice(0, MAX_IMAGES);
  if (!images.length) return NextResponse.json({ error: "Choose a screenshot of your transcript." }, { status: 400 });

  const who = await currentUser(req);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  if (!aiAvailable() || !(await allowAi(cleanAnonId(body.anonId), who?.user.id ?? null, ip))) {
    return NextResponse.json(
      { error: "Screenshots can't be read right now. Try the PDF from insideND instead." },
      { status: 503 },
    );
  }
  try {
    const courses = await readTranscriptImages(images);
    return NextResponse.json({ courses });
  } catch (err) {
    console.error("Transcript screenshot read failed:", err);
    return NextResponse.json({ error: "Couldn't read that screenshot. Try again, or use the PDF." }, { status: 502 });
  }
}
