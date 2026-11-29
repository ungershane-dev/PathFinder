"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PlanRequest, ShownCourse } from "@/lib/request";
import type { PlanResult } from "@/lib/schedule";
import type { Alternatives } from "@/lib/alternatives";
import {
  boardFromOption,
  canShuffle,
  hasOtherClasses,
  shuffleAll,
  shuffleCard,
  stretchLabel,
  toggleLock,
  type Board,
  type ShuffleContext,
} from "@/lib/shuffle";
import { formatDays, formatTime } from "@/lib/search";
import type { CourseResult } from "@/lib/types";
import { CourseCard } from "./CourseCard";
import { AddToPath, Professors } from "./ClassActions";
import { useAuth } from "./AuthProvider";
import { SavedSchedules } from "./SavedSchedules";
import { anonId, authHeaders, track } from "@/lib/client/track";
import { TranscriptImport, loadHistory } from "./TranscriptImport";
import { shrink, type Shot } from "@/lib/client/shrink";
import type { TranscriptSummary } from "@/lib/transcript";
import { WeekCalendar, type CalendarFocus } from "./WeekCalendar";
import { MicButton } from "./MicButton";

type Response =
  | ({ kind: "schedule"; alternatives?: Alternatives } & PlanResult & Meta)
  | ({ kind: "find"; courses: CourseResult[]; total: number } & Meta)
  | ({ kind: "empty" } & Meta);

interface Meta {
  request: PlanRequest;
  reply?: string;
  usedAI: boolean;
  aiConfigured: boolean;
  term: string;
  sample: boolean;
}

const ITEM_COLORS = [
  "#1f6a73",
  "#8a4f7d",
  "#b46a14",
  "#3e5c99",
  "#5f7a3a",
  "#9c3d3d",
];

// Program names as NOVO writes them, from the choices saved on My Plan
const PROGRAM_FIELDS: Record<string, string> = {
  econ: "Economics",
  fin: "Finance",
  "ftt-film": "Film, Television and Theatre",
  "ftt-tv": "Film, Television and Theatre",
  cdt: "Computing & Digital Technologies",
};

export function Planner({ term, sample }: { term: string; sample: boolean }) {
  const [lastAsk, setLastAsk] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [result, setResult] = useState<Response | null>(null);
  // Lock and shuffle: the schedule on screen, and earlier versions for the undo arrow
  const [board, setBoard] = useState<Board | null>(null);
  const [undo, setUndo] = useState<Board[]>([]);
  const [highlight, setHighlight] = useState<string | null>(null); // CRN pointed at (card or week view)
  const [focus, setFocus] = useState<CalendarFocus | null>(null); // week-view details pop-up
  // Phones get a shorter chat hint so it fits on one line
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 520px)");
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [history, setHistoryState] = useState<TranscriptSummary | null>(null);
  const historyRef = useRef<TranscriptSummary | null>(null);
  const setHistory = (h: TranscriptSummary | null) => {
    historyRef.current = h;
    setHistoryState(h);
  };
  const auth = useAuth();
  const [saveState, setSaveState] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [savedKey, setSavedKey] = useState(0);
  const [replyKey, setReplyKey] = useState(0);
  // A pasted or dropped screenshot, already shrunk in the browser; sent once with the next message, never saved
  const [image, setImage] = useState<Shot | null>(null);
  const replyRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (replyKey > 0)
      replyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [replyKey]);

  useEffect(() => {
    // Browser storage can only be read after the page loads (it doesn't exist on the server)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHistory(loadHistory());
  }, []);

  // Links from My Plan ("Find classes") arrive as /#req=<request JSON>
  useEffect(() => {
    const m = window.location.hash.match(/^#req=(.+)$/);
    if (!m) return;
    try {
      const request = JSON.parse(decodeURIComponent(m[1])) as PlanRequest;
      if (request && Array.isArray(request.items)) {
        window.history.replaceState(null, "", window.location.pathname);
        void send({ request }, `Find ${request.items[0]?.label ?? "classes"}`);
      }
    } catch {
      // ignore malformed links
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const profilePayload = () => {
    const h = historyRef.current;
    if (!h) return undefined;
    let chosen: string[] = [];
    try {
      chosen = JSON.parse(
        window.localStorage.getItem("pathfinder.programs.v1") ?? "[]",
      );
    } catch {}
    const fields = [
      ...new Set([
        ...h.majors,
        ...chosen
          .map(
            (id) =>
              PROGRAM_FIELDS[id] ?? (id.startsWith("cat:") ? id : undefined),
          )
          .filter((f): f is string => Boolean(f)),
      ]),
    ];
    return { firstTerm: h.firstTerm, college: h.college, fields };
  };

  const historyPayload = () => {
    const h = historyRef.current;
    return h
      ? { taken: h.courses.map((c) => ({ code: c.code, status: c.status })) }
      : undefined;
  };

  const ctx: ShuffleContext | null = useMemo(
    () =>
      result?.kind === "schedule"
        ? {
            items: result.request.items,
            alternatives: result.alternatives ?? {},
            options: result.options,
          }
        : null,
    [result],
  );

  // What's on screen, so "I don't want Labor Economics" can be understood
  const shownPayload = (): ShownCourse[] =>
    board && result?.kind === "schedule"
      ? board.cards.map((c) => ({
          code: c.section.code,
          title: c.section.title,
          item: c.itemLabel,
        }))
      : result?.kind === "find"
        ? result.courses
            .slice(0, 10)
            .map((c) => ({ code: c.code, title: c.title, item: "" }))
        : [];

  async function attach(file: File | null | undefined) {
    if (!file || !file.type.startsWith("image/")) return;
    try {
      setImage(await shrink(file));
      setError(null);
      track("screenshot_attached");
      inputRef.current?.focus();
    } catch {
      setError("That image couldn't be opened. Try a PNG or JPG screenshot.");
    }
  }

  async function send(body: object, label?: string) {
    setLoading(true);
    setError(null);
    if (label) setLastAsk(label);
    try {
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          ...body,
          history: historyPayload(),
          profile: profilePayload(),
          anonId: anonId(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Something went wrong.");
      setResult(json);
      // Classes the student had locked stay locked if they came back
      const keep = new Set((body as { locked?: string[] }).locked ?? []);
      setBoard(json.kind === "schedule" ? boardFromOption(json.options ?? [], 0, keep) : null);
      setUndo([]);
      setFocus(null);
      setHighlight(null);
      setSaveState("idle");
      setDraft("");
      setImage(null);
      setReplyKey((k) => k + 1);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Couldn't reach PathFinder. Check your connection and try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  function ask(text: string) {
    if ((!text.trim() && !image) || loading) return;
    // A long paste shows as its first line or so, not a wall of text
    const said = text.trim().replace(/\s+/g, " ");
    const label = said
      ? said.length > 160
        ? `${said.slice(0, 150)}…`
        : said
      : "Screenshot";
    send(
      {
        message: text,
        previous: result?.request,
        shown: shownPayload(),
        locked: board?.cards.filter((c) => c.locked).map((c) => c.section.crn),
        image: image
          ? { data: image.data, mediaType: image.mediaType }
          : undefined,
      },
      label,
    );
  }

  function startOver() {
    track("start_over");
    setResult(null);
    setBoard(null);
    setUndo([]);
    setFocus(null);
    setLastAsk(null);
    setDraft("");
    setError(null);
    setTimeout(() => inputRef.current?.focus(), 0);
  }

  const colorFor = (itemId: string) => {
    const idx = result?.request.items.findIndex((i) => i.id === itemId) ?? 0;
    return ITEM_COLORS[Math.max(0, idx) % ITEM_COLORS.length];
  };

  /** A class with nothing else that fits right now (shown as "No classes available"). */
  const noneLeft = (b: Board, key: string) => {
    const c = b.cards.find((x) => x.key === key);
    return Boolean(ctx && c && !c.locked && hasOtherClasses(c, ctx) && !canShuffle(b, key, ctx));
  };

  /** Show a new version of the schedule, keeping the old one for the undo arrow. */
  const change = (next: Board | null, event: string, props: Record<string, string | number | boolean> = {}) => {
    if (!board || !next) return;
    setUndo((u) => [...u.slice(-49), board]);
    setBoard(next);
    setFocus(null);
    track(event, props);
    const empty = next.cards.filter((c) => noneLeft(next, c.key)).length;
    if (empty) track("no_classes_available", { cards: empty });
  };

  const shuffleEverything = useCallback(() => {
    if (!board || !ctx) return;
    const next = shuffleAll(board, ctx);
    if (!next) return;
    setUndo((u) => [...u.slice(-49), board]);
    setBoard(next);
    setFocus(null);
    track("shuffle_all", { locked: board.cards.filter((c) => c.locked).length });
  }, [board, ctx]);

  // Space bar = Shuffle on a laptop (not while typing or on a button)
  useEffect(() => {
    if (!board) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select, button, a, [contenteditable='true']")) return;
      e.preventDefault();
      shuffleEverything();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [board, shuffleEverything]);

  const chatBox = (big: boolean) => (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(draft);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const file = e.dataTransfer.files?.[0];
          if (file?.type.startsWith("image/")) {
            e.preventDefault();
            void attach(file);
          }
        }}
        className={`flex items-end gap-3 border border-line bg-white shadow-[0_8px_30px_rgba(28,38,50,0.08)] focus-within:border-lake ${
          big ? "flex-wrap rounded-3xl p-4 sm:flex-nowrap" : "rounded-2xl p-2.5"
        }`}
      >
        <label htmlFor="ask" className="sr-only">
          {result ? "Change anything" : "What do you need next semester?"}
        </label>
        {image && (
          <div className="relative shrink-0 self-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={image.url}
              alt="Your screenshot"
              className={`rounded-lg border border-line object-cover ${big ? "size-20" : "size-12"}`}
            />
            <button
              type="button"
              onClick={() => setImage(null)}
              aria-label="Remove screenshot"
              className="absolute -right-2 -top-2 flex size-6 items-center justify-center rounded-full bg-ink text-sm text-white"
            >
              ×
            </button>
          </div>
        )}
        <textarea
          id="ask"
          ref={inputRef}
          rows={big ? 4 : 1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={(e) => {
            const file = [...e.clipboardData.items]
              .find((i) => i.type.startsWith("image/"))
              ?.getAsFile();
            if (file) {
              e.preventDefault();
              void attach(file);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(draft);
            }
          }}
          placeholder={
            result
              ? narrow
                ? "Change anything…"
                : "Change anything: “add a theology”, “no Fridays”…"
              : "Two econ electives, one FTT class and a theology. Nothing before 11 if possible."
          }
          className={`min-w-0 flex-1 resize-none bg-transparent px-2 leading-relaxed outline-none placeholder:text-muted/70 focus-visible:outline-none ${
            big
              ? "min-h-32 basis-full py-1 text-xl sm:basis-0"
              : "min-h-12 py-2.5 text-lg"
          }`}
          autoFocus
        />
        {/* On a phone's start screen these sit on their own row under the text box */}
        <div className="ml-auto flex shrink-0 items-end gap-2">
          <MicButton
            draft={draft}
            setDraft={setDraft}
            onError={setError}
            big={big}
            disabled={loading}
          />
          <button
            type="submit"
            disabled={loading || (!draft.trim() && !image)}
            className={`shrink-0 rounded-xl bg-lake font-semibold text-white hover:bg-lake-dark disabled:opacity-40 ${
              big ? "h-14 px-7 text-lg" : "h-12 px-5 text-base"
            }`}
          >
            {loading ? "Thinking…" : result ? "Send" : "Build my schedule"}
          </button>
        </div>
      </form>
      {image && (
        <p className="mt-2 px-1 text-sm text-muted">
          Your screenshot is sent to the AI to read and isn&apos;t saved. Crop
          out your name and ID if you like.
        </p>
      )}
    </>
  );

  // ---------------------------------------------------------------- start
  if (!result) {
    return (
      <section className="mx-auto flex min-h-[75vh] max-w-2xl flex-col justify-center pb-16 pt-10">
        <h1 className="mb-3 text-center text-4xl font-bold tracking-tight sm:text-5xl">
          What do you need next semester?
        </h1>
        <p className="mb-8 text-center text-lg text-muted">
          Type it like you&apos;d text a friend. I&apos;ll build the schedules.
        </p>
        {chatBox(true)}
        {error && <p className="mt-3 text-warn">{error}</p>}
        {loading && lastAsk && (
          <p className="mt-4 text-center text-muted">
            Building schedules from every {term} class…
          </p>
        )}
        <div className="mt-6 text-center">
          <TranscriptImport
            history={history}
            onChange={(h) => {
              track(
                h ? "transcript_added" : "transcript_removed",
                h ? { courses: h.courses.length } : {},
              );
              setHistory(h);
            }}
          />
        </div>
        <SavedSchedules
          onOpen={(r) => send({ request: r }, "Open my saved schedule")}
          refreshKey={savedKey}
        />
        {sample && (
          <p className="mt-10 text-center text-sm text-warn">
            Preview mode: only a small sample of classes is loaded.
          </p>
        )}
      </section>
    );
  }

  // ---------------------------------------------------------------- results
  return (
    <section className="pb-44 pt-6">
      {/* The conversation, latest exchange only */}
      <div className="mx-auto mb-8 max-w-3xl space-y-3">
        {lastAsk && (
          <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-lake-soft px-4 py-2.5 text-lg">
            {lastAsk}
          </p>
        )}
        <p
          ref={replyRef}
          key={replyKey}
          className={`max-w-[85%] text-xl leading-relaxed ${loading ? "" : "reply-arrive"}`}
        >
          {loading ? "Thinking…" : result.reply}
        </p>
      </div>

      {result.kind === "schedule" && board && ctx && (
        <>
          {/* How to use it (always shown), then Undo and Shuffle */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <p className="text-lg">
              Lock{" "}
              <span className="inline-block align-[-3px] text-lake">
                <LockIcon locked color="currentColor" />
              </span>{" "}
              what you like. Shuffle{" "}
              <span className="inline-block align-[-3px] text-lake">
                <ShuffleIcon />
              </span>{" "}
              the rest.
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Undo"
                title="Undo"
                disabled={!undo.length}
                onClick={() => {
                  const prev = undo[undo.length - 1];
                  if (!prev) return;
                  setUndo((u) => u.slice(0, -1));
                  setBoard(prev);
                  setFocus(null);
                  track("shuffle_undo");
                }}
                className="grid size-12 place-items-center rounded-full border border-line bg-white text-ink hover:border-muted disabled:opacity-40 disabled:hover:border-line"
              >
                <svg aria-hidden viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M7.5 5 4 8.5 7.5 12" />
                  <path d="M4.5 8.5h7a4.5 4.5 0 0 1 0 9H9" />
                </svg>
              </button>
              <button
                type="button"
                disabled={!shuffleAll(board, ctx)}
                title="Shuffle every class you haven't locked"
                onClick={shuffleEverything}
                className="inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-base font-medium text-white hover:bg-ink/90 disabled:opacity-40"
              >
                <ShuffleIcon />
                {(() => {
                  const n = board.cards.filter((c) => !c.locked).length;
                  return n ? `Shuffle ${n} ${n === 1 ? "class" : "classes"}` : "Shuffle";
                })()}
              </button>
            </div>
          </div>

          <div className="grid gap-8 lg:grid-cols-[1fr_26rem]">
            <div className="order-2 rounded-2xl border border-line bg-white p-4 lg:order-none">
              <WeekCalendar
                cards={board.cards}
                colorFor={colorFor}
                highlight={highlight}
                focus={focus}
                onHighlight={setHighlight}
                onFocus={(f) => {
                  if (f?.pinned && f.crn !== focus?.crn) track("class_details");
                  setFocus(f);
                }}
              />
            </div>

            <div>
              <ol className="space-y-4">
                {board.cards.map((card) => {
                  const s = card.section;
                  const color = colorFor(card.itemId);
                  const times = s.meetings.filter(
                    (m) => m.days && m.start && m.end,
                  );
                  const full =
                    s.seats_available !== null && s.seats_available <= 0;
                  const stretch = stretchLabel(s, result.request.prefs);
                  const others = hasOtherClasses(card, ctx);
                  const can = others && canShuffle(board, card.key, ctx);
                  const empty = noneLeft(board, card.key);
                  const lit = highlight === s.crn;
                  return (
                    <li
                      key={card.key}
                      onMouseEnter={() => setHighlight(s.crn)}
                      onMouseLeave={() => {
                        if (!focus?.pinned) setHighlight(null);
                      }}
                      className={`rounded-2xl border bg-white p-5 transition-[border-color,background-color,box-shadow] duration-200 ${
                        card.locked ? "" : "border-line"
                      } ${lit && !card.locked ? "shadow-md" : ""}`}
                      style={
                        card.locked
                          ? {
                              borderColor: color,
                              boxShadow: `0 0 0 1px ${color}${lit ? ", 0 4px 14px rgb(0 0 0 / 0.1)" : ""}`,
                              background: `color-mix(in srgb, ${color} 6%, white)`,
                            }
                          : undefined
                      }
                    >
                      <div className="flex items-start gap-2">
                        <div key={s.crn} className="card-swap min-w-0 flex-1">
                          <p className="flex items-start gap-2.5 text-lg font-semibold leading-snug">
                            {/* One dot per requirement this class fills; two dots = a double-counter */}
                            <span className="mt-2 flex shrink-0 gap-1">
                              <span
                                className="size-2.5 rounded-full"
                                style={{ background: color }}
                                title={card.itemLabel}
                              />
                              {card.alsoItemId && (
                                <span
                                  className="size-2.5 rounded-full"
                                  style={{ background: colorFor(card.alsoItemId) }}
                                  title={card.alsoItemLabel}
                                />
                              )}
                            </span>
                            {s.title}
                          </p>
                          <p className="tabular mt-1 text-muted">
                            {s.code} ·{" "}
                            {times.length
                              ? times
                                  .map(
                                    (m) =>
                                      `${formatDays(m.days)} ${formatTime(m.start)}–${formatTime(m.end)}`,
                                  )
                                  .join(", ")
                              : "time not posted yet"}
                            {full && (
                              <span className="font-medium text-warn"> · Full</span>
                            )}
                          </p>
                          {(empty || stretch) && (
                            <p className="mt-1 text-sm text-muted">
                              {empty ? "No classes available" : stretch}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="mt-3">
                        <Professors section={s} />
                      </div>
                      <div className="mt-4 flex gap-2">
                        <button
                          type="button"
                          aria-pressed={card.locked}
                          aria-label={`${card.locked ? "Unlock" : "Lock"} ${s.title}`}
                          title={card.locked ? "Tap to unlock" : "Keep this class when you shuffle"}
                          onClick={() =>
                            change(
                              toggleLock(board, card.key),
                              card.locked ? "class_unlocked" : "class_locked",
                            )
                          }
                          className={`inline-flex h-11 items-center gap-2 rounded-full border px-4 text-base font-medium transition-colors duration-200 ${
                            card.locked
                              ? "border-transparent text-white"
                              : "border-line bg-white text-ink hover:border-muted"
                          }`}
                          style={card.locked ? { background: color } : undefined}
                        >
                          <LockIcon locked={card.locked} color={card.locked ? "#fff" : color} />
                          {card.locked ? "Kept" : "Keep"}
                        </button>
                        {others && !card.locked && (
                          <button
                            type="button"
                            disabled={!can}
                            aria-label={`Shuffle ${s.title}`}
                            title="Swap in another class for this requirement"
                            onClick={() =>
                              change(shuffleCard(board, card.key, ctx), "class_shuffled")
                            }
                            className="inline-flex h-11 items-center gap-2 rounded-full border border-line bg-white px-4 text-base font-medium text-ink hover:border-muted disabled:opacity-40 disabled:hover:border-line"
                          >
                            <ShuffleIcon />
                            Shuffle
                          </button>
                        )}
                      </div>
                      {card.caution && (
                        <p className="mt-2 text-sm text-warn">
                          {card.caution}. Check before registering.
                        </p>
                      )}
                      <div className="mt-4">
                        <AddToPath section={s} where="schedule" />
                      </div>
                    </li>
                  );
                })}
              </ol>
              <p className="mt-4 text-center text-sm text-muted">
                PATH asks you to log in the first time.
              </p>
              {auth.enabled && (
                <p className="mt-2 text-center text-sm">
                  {auth.email ? (
                    <button
                      type="button"
                      disabled={saveState === "saving" || saveState === "saved"}
                      onClick={async () => {
                        setSaveState("saving");
                        const res = await fetch("/api/schedules", {
                          method: "POST",
                          headers: {
                            "Content-Type": "application/json",
                            ...authHeaders(),
                          },
                          body: JSON.stringify({
                            term: board.cards[0]?.section.term,
                            title: `My schedule: ${board.cards.map((x) => x.section.code).join(", ")}`,
                            request: result.request,
                            crns: board.cards.map((x) => x.section.crn),
                            anonId: anonId(),
                          }),
                        });
                        setSaveState(res.ok ? "saved" : "error");
                        if (res.ok) setSavedKey((k) => k + 1);
                      }}
                      className="text-lake hover:underline disabled:text-muted disabled:no-underline"
                    >
                      {saveState === "saved"
                        ? "Saved"
                        : saveState === "saving"
                          ? "Saving…"
                          : saveState === "error"
                            ? "Couldn't save. Try again"
                            : "Save this schedule"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => auth.signIn()}
                      className="text-lake hover:underline"
                    >
                      Sign in to save this schedule
                    </button>
                  )}
                </p>
              )}
            </div>
          </div>
        </>
      )}

      {result.kind === "find" && (
        <div className="mx-auto max-w-3xl space-y-4">
          {result.courses.map((c) => (
            <CourseCard key={c.code} course={c} />
          ))}
        </div>
      )}

      <div className="fixed inset-x-0 bottom-0 bg-gradient-to-t from-paper via-paper to-paper/0 px-4 pb-5 pt-8">
        <div className="mx-auto max-w-3xl">
          {chatBox(false)}
          <div className="mt-2 flex justify-between px-1 text-sm text-muted">
            <span>
              {error ? (
                <span className="text-warn">{error}</span>
              ) : !result.aiConfigured ? (
                "Running without the AI: simple phrasings work best."
              ) : (
                ""
              )}
            </span>
            <button
              type="button"
              onClick={startOver}
              className="hover:text-ink"
            >
              Start over
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

function LockIcon({ locked, color }: { locked: boolean; color: string }) {
  return locked ? (
    <svg key="locked" aria-hidden viewBox="0 0 20 20" className="lock-pop size-5" style={{ color }} fill="currentColor">
      <path d="M5.5 8.5V6.5a4.5 4.5 0 0 1 9 0v2h.5A1.75 1.75 0 0 1 16.75 10.25v6A1.75 1.75 0 0 1 15 18H5a1.75 1.75 0 0 1-1.75-1.75v-6A1.75 1.75 0 0 1 5 8.5h.5Zm2 0h5v-2a2.5 2.5 0 0 0-5 0v2Z" />
    </svg>
  ) : (
    <svg key="open" aria-hidden viewBox="0 0 20 20" className="size-5 text-muted" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <rect x="4" y="9" width="12" height="8.5" rx="1.75" />
      <path d="M7 9V6.5a3 3 0 0 1 5.8-1.1" />
    </svg>
  );
}

function ShuffleIcon() {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h2.6c1.5 0 2.4.6 3.2 1.8l2.4 4.4c.8 1.2 1.7 1.8 3.2 1.8H17" />
      <path d="M3 14h2.6c1.1 0 1.9-.3 2.5-1" />
      <path d="M11.9 7c.6-.7 1.4-1 2.5-1H17" />
      <path d="m15 4 2 2-2 2M15 12l2 2-2 2" />
    </svg>
  );
}
