import { CORE_ATTRIBUTES, formatDays, formatTime } from "@/lib/search";
import type { CourseResult } from "@/lib/types";
import { AddToPath, Professors } from "./ClassActions";

export function CourseCard({ course }: { course: CourseResult }) {
  const core = course.attributes.filter((a) => CORE_ATTRIBUTES[a.code]).map((a) => CORE_ATTRIBUTES[a.code]);

  return (
    <article className="rounded-2xl border border-line bg-white p-5 sm:p-6">
      <h2 className="text-xl font-semibold leading-snug">{course.title}</h2>
      <p className="tabular mt-1 text-muted">
        {course.code}
        {core.length ? ` · ${core.join(", ")}` : ""}
      </p>

      <ul className="mt-4 space-y-4">
        {course.sections.map((s) => {
          const timed = s.meetings.filter((m) => m.days && m.start && m.end);
          const full = s.seats_available !== null && s.seats_available <= 0;
          return (
            <li key={s.crn} className="grid gap-3 border-t border-line pt-4 sm:grid-cols-[1fr_14rem] sm:items-center">
              <div className="space-y-1">
                <p className="tabular font-medium">
                  {timed.length
                    ? timed.map((m) => `${formatDays(m.days)} ${formatTime(m.start)}–${formatTime(m.end)}`).join(", ")
                    : "Time not posted yet"}
                  {full && <span className="ml-2 text-warn">Full</span>}
                </p>
                <Professors section={s} />
                {s.caution && <p className="text-sm text-warn">{s.caution}. Check before registering.</p>}
              </div>
              <AddToPath section={s} where="list" />
            </li>
          );
        })}
      </ul>
    </article>
  );
}
