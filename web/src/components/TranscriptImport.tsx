"use client";

import { useRef, useState } from "react";
import { itemsToLines, parseTranscriptText, type TranscriptSummary } from "@/lib/transcript";
import { shrink } from "@/lib/client/shrink";
import { anonId } from "@/lib/client/track";

const STORAGE_KEY = "pathfinder.history.v1";

export function loadHistory(): TranscriptSummary | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as TranscriptSummary) : null;
  } catch {
    return null;
  }
}

function saveHistory(h: TranscriptSummary | null) {
  try {
    if (h) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(h));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be unavailable (private mode); the import still works for this visit.
  }
}

async function readPdf(file: File): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items = content.items
      .filter((i): i is typeof i & { str: string; transform: number[]; width: number } => "str" in i)
      .map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], width: i.width }));
    lines.push(...itemsToLines(items));
  }
  return lines;
}

const isPdf = (f: File) => /pdf$/i.test(f.type) || f.name.toLowerCase().endsWith(".pdf");

/** Screenshots: shrunk here, read once by the AI for course codes only, never saved. */
async function readScreenshots(files: File[]): Promise<TranscriptSummary> {
  const shots = await Promise.all(files.slice(0, 6).map(shrink));
  const res = await fetch("/api/transcript", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ images: shots.map((s) => ({ data: s.data, mediaType: s.mediaType })), anonId: anonId() }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "Couldn't read that screenshot.");
  const courses = (json.courses as { code: string; status: TranscriptSummary["courses"][number]["status"] }[]).map(
    (c) => ({ code: c.code, status: c.status, term: "", credits: null }),
  );
  return { courses, college: null, majors: [], firstTerm: null };
}

export function TranscriptImport({
  history,
  onChange,
}: {
  history: TranscriptSummary | null;
  onChange: (h: TranscriptSummary | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"pdf" | "shots" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handle(files: File[]) {
    if (!files.length) return;
    const shots = files.filter((f) => f.type.startsWith("image/"));
    setBusy(shots.length ? "shots" : "pdf");
    setError(null);
    try {
      let summary: TranscriptSummary;
      if (shots.length) {
        summary = await readScreenshots(shots);
        if (!summary.courses.length) throw new Error("No courses found in that screenshot. Try a clearer one, or the PDF.");
      } else {
        const pdf = files.find(isPdf);
        if (!pdf) throw new Error("Choose your unofficial transcript PDF or a screenshot of it.");
        summary = parseTranscriptText(await readPdf(pdf));
        if (!summary.courses.length) {
          throw new Error("No courses found in that PDF. Make sure it's your unofficial transcript from insideND.");
        }
      }
      saveHistory(summary);
      onChange(summary);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that file.");
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  if (history) {
    const done = history.courses.filter((c) => c.status !== "in_progress").length;
    const now = history.courses.filter((c) => c.status === "in_progress").length;
    return (
      <p className="text-sm text-muted">
        Using your transcript ({done + now} classes).{" "}
        <button
          type="button"
          className="text-lake hover:underline"
          onClick={() => {
            saveHistory(null);
            onChange(null);
          }}
        >
          Remove
        </button>
      </p>
    );
  }

  return (
    <div className="text-sm">
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf,image/*"
        multiple
        className="sr-only"
        id="transcript"
        onChange={(e) => handle([...(e.target.files ?? [])])}
      />
      <label htmlFor="transcript" className="cursor-pointer text-lake hover:underline">
        {busy ? "Reading your transcript…" : "Add your transcript"}
      </label>
      {!busy && <span className="text-muted"> so I skip classes you&apos;ve taken.</span>}
      {busy === "shots" && (
        <p className="mt-1 text-muted">Your screenshot is sent to the AI to read and isn&apos;t saved.</p>
      )}
      {error && <p className="mt-1 text-warn">{error}</p>}
    </div>
  );
}
