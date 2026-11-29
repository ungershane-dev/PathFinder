"use client";

import { useEffect, useRef, useState } from "react";
import { track } from "@/lib/client/track";

// The browser's built-in speech-to-text (Chrome, Edge, Safari). PathFinder never receives audio,
// only the words, which land in the chat box for the student to check before sending.
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult:
    | ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function MicButton({
  draft,
  setDraft,
  onError,
  big,
  disabled,
}: {
  draft: string;
  setDraft: (text: string) => void;
  onError: (message: string) => void;
  big: boolean;
  disabled: boolean;
}) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);

  useEffect(() => {
    // Only known after the page loads in the browser; browsers without it (Firefox) never show the mic
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(Boolean(recognitionCtor()));
    return () => rec.current?.stop();
  }, []);

  if (!supported) return null;

  function toggle() {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "en-US";
    r.interimResults = true; // words appear while the student talks
    r.continuous = false; // stops by itself after a pause
    const before = draft.trim();
    r.onresult = (e) => {
      const said = Array.from(e.results)
        .map((res) => res[0]?.transcript ?? "")
        .join("")
        .trim();
      setDraft(before && said ? `${before} ${said}` : before || said);
    };
    r.onend = () => setListening(false);
    r.onerror = (e) => {
      setListening(false);
      if (e.error === "not-allowed" || e.error === "service-not-allowed")
        onError(
          "Your microphone is blocked. Allow it in your browser settings, or type instead.",
        );
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
      track("mic_used");
    } catch {
      setListening(false);
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={disabled}
      aria-label={listening ? "Stop listening" : "Talk instead of type"}
      aria-pressed={listening}
      className={`flex shrink-0 items-center justify-center rounded-xl disabled:opacity-40 ${
        listening
          ? "animate-pulse bg-lake text-white"
          : "text-muted hover:bg-lake-soft hover:text-lake"
      } ${big ? "size-14" : "size-12"}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={big ? "size-7" : "size-6"}
        aria-hidden="true"
      >
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
    </button>
  );
}
