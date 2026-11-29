"use client";

import { useEffect, useRef, useState } from "react";
import { formatDays, formatTime } from "@/lib/search";
import type { Card } from "@/lib/shuffle";

const DAYS: [string, string][] = [
  ["M", "Mon"],
  ["T", "Tue"],
  ["W", "Wed"],
  ["R", "Thu"],
  ["F", "Fri"],
];

const toMin = (t: string) => parseInt(t.slice(0, -2), 10) * 60 + parseInt(t.slice(-2), 10);

/** Which block's details are showing: from hovering (desktop) or a tap (phone, stays until tapped away). */
export interface CalendarFocus {
  crn: string;
  block: string; // `${crn}-${day}-${i}`, so the pop-up sits next to the block that was pointed at
  pinned: boolean;
}

export function WeekCalendar({
  cards,
  colorFor,
  highlight,
  focus,
  onHighlight,
  onFocus,
}: {
  cards: Card[];
  colorFor: (itemId: string) => string;
  /** CRN of the class being pointed at here or on its card: it stands out, the rest fade a little. */
  highlight: string | null;
  focus: CalendarFocus | null;
  onHighlight: (crn: string | null) => void;
  onFocus: (f: CalendarFocus | null) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0); // the calendar's width, so the pop-up always fits inside it
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const blocks = cards.flatMap((c) =>
    c.section.meetings
      .filter((m) => m.days && m.start && m.end)
      .map((m) => ({ card: c, meeting: m as typeof m & { start: string; end: string } })),
  );
  const starts = blocks.map((b) => toMin(b.meeting.start));
  const ends = blocks.map((b) => toMin(b.meeting.end));
  const first = Math.min(8 * 60, ...(starts.length ? [Math.floor(Math.min(...starts) / 60) * 60] : []));
  const last = Math.max(17 * 60, ...(ends.length ? [Math.ceil(Math.max(...ends) / 60) * 60] : []));
  const hours: number[] = [];
  for (let h = first; h <= last; h += 60) hours.push(h);
  const pct = (min: number) => ((min - first) / (last - first)) * 100;

  // A tapped pop-up closes when the student taps anywhere else
  useEffect(() => {
    if (!focus?.pinned) return;
    const close = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest("[data-cal-block], [data-cal-popup]")) return;
      onFocus(null);
      onHighlight(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [focus?.pinned, onFocus, onHighlight]);

  // Where the pop-up goes: next to the block, kept inside the calendar on narrow phones
  const focused = focus ? cards.find((c) => c.section.crn === focus.crn) : undefined;
  let popup: { style: React.CSSProperties } | null = null;
  if (focus && focused) {
    const [, day, idx] = focus.block.split("-");
    const col = Math.max(0, DAYS.findIndex(([d]) => d === day));
    const meeting = blocks.filter((b) => b.card.section.crn === focus.crn && b.meeting.days.includes(day))[Number(idx) || 0]?.meeting;
    const top = meeting ? pct(toMin(meeting.start)) : 0;
    const bottom = meeting ? pct(toMin(meeting.end)) : 0;
    // Centered on the block's day, then nudged so it never sticks out of the calendar
    const popW = Math.min(256, width || 256);
    const colW = (width - 44) / 5; // 44px = the hours column (2.75rem)
    const left = Math.max(0, Math.min(width - popW, 44 + col * colW + colW / 2 - popW / 2));
    const horizontal: React.CSSProperties = { left, width: popW };
    // Below the block when it's in the top half of the week, above it otherwise (2rem = the day labels row)
    const vertical: React.CSSProperties =
      top < 55
        ? { top: `calc(2rem + ${bottom} * (100% - 2rem) / 100 + 6px)` }
        : { bottom: `calc(100% - 2rem - ${top} * (100% - 2rem) / 100 + 6px)` };
    popup = { style: { ...horizontal, ...vertical } };
  }

  return (
    <div ref={wrapRef} className="relative">
      <div className="grid grid-cols-[2.75rem_repeat(5,1fr)] text-xs">
        <div className="h-8" />
        {DAYS.map(([, label]) => (
          <div key={label} className="h-8 text-center font-medium text-muted">
            {label}
          </div>
        ))}

        <div className="relative h-[30rem]">
          {hours.map((h) => (
            <span key={h} className="tabular absolute right-2 -translate-y-1/2 text-muted" style={{ top: `${pct(h)}%` }}>
              {formatTime(String(h / 60).padStart(2, "0") + "00").replace(":00", "")}
            </span>
          ))}
        </div>

        {DAYS.map(([code, label]) => (
          <div key={code} className="relative h-[30rem] border-l border-line" aria-label={label}>
            {hours.map((h) => (
              <div key={h} className="absolute inset-x-0 border-t border-line/70" style={{ top: `${pct(h)}%` }} />
            ))}
            {blocks
              .filter((b) => b.meeting.days.includes(code))
              .map((b, i) => {
                const top = pct(toMin(b.meeting.start));
                const height = pct(toMin(b.meeting.end)) - top;
                const crn = b.card.section.crn;
                const id = `${crn}-${code}-${blocks.filter((x) => x.card.section.crn === crn && x.meeting.days.includes(code)).indexOf(b)}`;
                const lit = highlight === crn;
                const faded = highlight !== null && !lit;
                return (
                  <button
                    type="button"
                    data-cal-block
                    key={`${crn}-${i}`}
                    aria-label={`${b.card.section.code} ${b.card.section.title}, ${formatTime(b.meeting.start)}–${formatTime(b.meeting.end)}. Show details`}
                    onMouseEnter={() => {
                      onHighlight(crn);
                      if (!focus?.pinned) onFocus({ crn, block: id, pinned: false });
                    }}
                    onMouseLeave={() => {
                      if (focus?.pinned) return;
                      onHighlight(null);
                      onFocus(null);
                    }}
                    onClick={() => {
                      if (focus?.pinned && focus.block === id) {
                        onFocus(null);
                        onHighlight(null);
                      } else {
                        onHighlight(crn);
                        onFocus({ crn, block: id, pinned: true });
                      }
                    }}
                    className={`absolute inset-x-[3px] cursor-pointer overflow-hidden rounded-[5px] px-1.5 py-1 text-left text-white transition-[opacity,box-shadow,scale] duration-150 ${
                      faded ? "opacity-45" : ""
                    } ${lit ? "z-10 scale-[1.03] shadow-lg" : ""}`}
                    style={{ top: `${top}%`, height: `${height}%`, background: colorFor(b.card.itemId) }}
                  >
                    <span className="block text-[10px] font-semibold leading-tight sm:text-xs">{b.card.section.code}</span>
                    <span className="tabular hidden leading-tight opacity-90 sm:block">{formatTime(b.meeting.start)}</span>
                    {b.card.locked && (
                      <svg aria-hidden viewBox="0 0 16 16" className="absolute right-1 top-1 size-2.5 sm:size-3" fill="currentColor">
                        <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2h.5A1.5 1.5 0 0 1 13.5 8.5v5A1.5 1.5 0 0 1 12 15H4a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 4 7h.5Zm1.75 0h3.5V5a1.75 1.75 0 1 0-3.5 0v2Z" />
                      </svg>
                    )}
                  </button>
                );
              })}
          </div>
        ))}
      </div>

      {popup && focused && (
        <div
          data-cal-popup
          role="dialog"
          aria-label={`${focused.section.title} details`}
          className="popup-arrive absolute z-20 rounded-xl border border-line bg-white p-3.5 text-sm shadow-xl"
          style={popup.style}
        >
          <p className="font-semibold leading-snug">{focused.section.title}</p>
          <p className="tabular mt-0.5 text-muted">
            {focused.section.code} · CRN {focused.section.crn}
            {focused.section.credits ? ` · ${focused.section.credits} cr` : ""}
          </p>
          <ul className="tabular mt-2 space-y-0.5">
            {focused.section.meetings
              .filter((m) => m.days && m.start && m.end)
              .map((m, i) => (
                <li key={i}>
                  {formatDays(m.days)} {formatTime(m.start)}–{formatTime(m.end)}
                  {m.building ? <span className="text-muted"> · {[m.building, m.room].filter(Boolean).join(" ")}</span> : null}
                </li>
              ))}
          </ul>
          {focused.section.instructors.length > 0 && (
            <p className="mt-1 text-muted">{focused.section.instructors.join(", ")}</p>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            {[
              [focused.itemId, focused.itemLabel],
              ...(focused.alsoItemId ? [[focused.alsoItemId, focused.alsoItemLabel ?? ""]] : []),
            ].map(([id, label]) => (
              <span key={id} className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ background: colorFor(id) }} />
                {label}
              </span>
            ))}
          </p>
        </div>
      )}
    </div>
  );
}
