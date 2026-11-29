import type { Meeting } from "@/lib/types";

const DAYS = ["M", "T", "W", "R", "F"];
const DAY_START = 8 * 60; // 8:00am
const DAY_END = 21 * 60; // 9:00pm

function toMinutes(hhmm: string) {
  return parseInt(hhmm.slice(0, -2), 10) * 60 + parseInt(hhmm.slice(-2), 10);
}

/** A tiny Mon-Fri strip: one column per day, a bar where the class meets. */
export function WeekStrip({ meetings }: { meetings: Meeting[] }) {
  const timed = meetings.filter((m) => m.days && m.start && m.end);
  const label = timed.length
    ? timed.map((m) => `${m.days} ${m.start}-${m.end}`).join(", ")
    : "No meeting time posted";

  return (
    <div className="flex gap-[3px]" role="img" aria-label={label} title={label}>
      {DAYS.map((d) => (
        <div key={d} className="relative h-9 w-3 rounded-[2px] bg-line/60">
          {timed
            .filter((m) => m.days.includes(d))
            .map((m, i) => {
              const top = ((toMinutes(m.start!) - DAY_START) / (DAY_END - DAY_START)) * 100;
              const height = ((toMinutes(m.end!) - toMinutes(m.start!)) / (DAY_END - DAY_START)) * 100;
              return (
                <span
                  key={i}
                  className="absolute inset-x-0 rounded-[1px] bg-lake"
                  style={{ top: `${Math.max(0, top)}%`, height: `${Math.max(6, height)}%` }}
                />
              );
            })}
          <span className="sr-only">{d}</span>
        </div>
      ))}
    </div>
  );
}
