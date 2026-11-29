"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AccountMenu } from "@/components/AccountMenu";
import { TranscriptImport, loadHistory } from "@/components/TranscriptImport";
import type { CourseFilter } from "@/lib/programs";
import type { PlanRequest } from "@/lib/request";
import { track } from "@/lib/client/track";
import type { TranscriptSummary } from "@/lib/transcript";

const CHOICES: { id: string; label: string; group?: string }[] = [
  { id: "econ", label: "Economics major" },
  { id: "fin", label: "Finance major" },
  { id: "ftt-film", label: "FTT major, Film concentration", group: "ftt" },
  { id: "ftt-tv", label: "FTT major, Television concentration", group: "ftt" },
  { id: "cdt", label: "Computing & Digital Technologies minor" },
];
const PROGRAM_KEY = "pathfinder.programs.v1";
const COLORS: Record<string, string> = {
  econ: "#1f6a73",
  fin: "#3e5c99",
  "ftt-film": "#8a4f7d",
  "ftt-tv": "#8a4f7d",
  cdt: "#b46a14",
  core: "#5f7a3a",
};

const EXTRA_COLORS = ["#3e5c99", "#9c3d3d", "#4d7d6b", "#7a5a2e", "#5b4f8a"];
const colorFor = (id: string, programs: string[]) =>
  COLORS[id] ??
  EXTRA_COLORS[Math.max(0, programs.indexOf(id)) % EXTRA_COLORS.length];

interface RuleView {
  id: string;
  label: string;
  count: number;
  state: "done" | "in_progress" | "partial" | "missing";
  remaining: number;
  note: string | null;
  manual?: boolean;
  matched: { code: string; status: string; title?: string }[];
  filter: CourseFilter;
}
interface ProgramView {
  id: string;
  name: string;
  kind: string;
  source: string;
  notes: string[];
  done: number;
  total: number;
  rules: RuleView[];
}
interface AuditResponse {
  results: ProgramView[];
  outline: {
    semesters: {
      term: string;
      slots: { programId: string; label: string }[];
    }[];
    totalRemaining: number;
    risk: string | null;
  };
  gradTerm: string | null;
  unknownCourses: string[];
  catalogLoaded: boolean;
}

function guessPrograms(h: TranscriptSummary | null): string[] {
  const majors = (h?.majors ?? []).join(" ").toLowerCase();
  const out: string[] = [];
  if (majors.includes("economics")) out.push("econ");
  if (majors.includes("finance")) out.push("fin");
  if (majors.includes("film")) out.push("ftt-film");
  if (h?.courses.some((c) => c.code.startsWith("CDT "))) out.push("cdt");
  return out;
}

/** Turn a requirement into a "find classes" request for the main page. */
function findRequest(rule: RuleView): PlanRequest {
  const f = rule.filter;
  return {
    mode: "find",
    prefs: {},
    items: [
      {
        id: "r1",
        label: rule.label.replace(/\s*\(.*?\)\s*$/, ""),
        count: 1,
        courseCodes:
          f.codes && !f.subjects && !f.attributes ? f.codes : undefined,
        subjects: f.subjects,
        anyAttributes: f.attributes,
        levels: f.levels,
        excludeCodes: f.excludeCodes,
      },
    ],
  };
}

const STATE_TEXT: Record<RuleView["state"], string> = {
  done: "Done",
  in_progress: "In progress",
  partial: "Partly done",
  missing: "Still needed",
};

export default function MyPlan() {
  const [history, setHistory] = useState<TranscriptSummary | null>(null);
  const [programs, setPrograms] = useState<string[]>([]);
  const [grad, setGrad] = useState<string>("");
  const [data, setData] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [catalogList, setCatalogList] = useState<
    { id: string; label: string }[]
  >([]);
  const [adding, setAdding] = useState("");

  useEffect(() => {
    fetch("/api/programs")
      .then((r) => r.json())
      .then((j) => setCatalogList(j.programs ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    // Browser storage can only be read after the page loads (it doesn't exist on the server)
    const h = loadHistory();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHistory(h);
    try {
      const saved = JSON.parse(
        window.localStorage.getItem(PROGRAM_KEY) ?? "null",
      );
      setPrograms(Array.isArray(saved) ? saved : guessPrograms(h));
    } catch {
      setPrograms(guessPrograms(h));
    }
  }, []);

  useEffect(() => {
    if (!history) return;
    try {
      window.localStorage.setItem(PROGRAM_KEY, JSON.stringify(programs));
    } catch {}
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    fetch("/api/audit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        taken: history.courses.map((c) => ({
          code: c.code,
          status: c.status,
          term: c.term,
        })),
        programs,
        firstTerm: history.firstTerm,
        gradTerm: grad || undefined,
      }),
    })
      .then((r) => r.json())
      .then((j) => {
        setData(j);
        track("plan_viewed", { programs: programs.length });
      })
      .finally(() => setLoading(false));
  }, [history, programs, grad]);

  const questions = useMemo(() => {
    if (!data) return [];
    const q: string[] = [];
    if (data.outline.risk)
      q.push(`Is my plan realistic? PathFinder says: "${data.outline.risk}"`);
    for (const p of data.results) {
      for (const r of p.rules) {
        if (r.state !== "done" && r.note)
          q.push(
            `${p.name.split(" (")[0]}: ${r.label}. ${r.note} Which courses would you recommend?`,
          );
      }
      for (const n of p.notes)
        if (p.kind !== "core")
          q.push(`${p.name.split(" (")[0]}: ${n} What should I do about that?`);
    }
    if (data.unknownCourses.length) {
      q.push(
        `Which requirements do ${data.unknownCourses.slice(0, 4).join(", ")} count for?`,
      );
    }
    if (programs.length >= 2)
      q.push(
        "Which of my courses can count toward more than one of my programs?",
      );
    return q.slice(0, 6);
  }, [data, programs.length]);

  return (
    <div className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 print:max-w-none">
      <header className="flex items-center justify-between pt-6 print:hidden">
        <Link href="/" className="text-lg font-bold tracking-tight">
          Path<span className="text-lake">Finder</span>
        </Link>
        <div className="flex items-center gap-5">
          <Link href="/" className="text-sm text-muted hover:text-ink">
            Build a schedule
          </Link>
          <AccountMenu />
        </div>
      </header>

      <section className="pb-6 pt-10">
        <h1 className="mb-2 text-4xl font-bold tracking-tight">
          What&apos;s left for your degree
        </h1>
        <p className="max-w-2xl text-lg text-muted">
          Checked against the Notre Dame catalog using your transcript. Bring
          this to your advisor; it&apos;s a guide, not an official audit.
        </p>
      </section>

      {!history && (
        <div className="max-w-2xl rounded-xl border border-line bg-white p-6">
          <p className="mb-3 font-medium">
            Start by adding your unofficial transcript.
          </p>
          <TranscriptImport
            history={history}
            onChange={(h) => {
              setHistory(h);
              if (h && !programs.length) setPrograms(guessPrograms(h));
            }}
          />
        </div>
      )}

      {history && (
        <div className="grid gap-10 lg:grid-cols-[16rem_1fr]">
          <aside className="space-y-6 print:hidden">
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">
                Your programs
              </legend>
              {CHOICES.map((c) => (
                <label
                  key={c.id}
                  className="mb-1 flex cursor-pointer items-start gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-lake"
                    checked={programs.includes(c.id)}
                    onChange={(e) => {
                      setPrograms((cur) => {
                        let next = cur.filter((x) => x !== c.id);
                        if (e.target.checked) {
                          if (c.group)
                            next = next.filter(
                              (x) =>
                                CHOICES.find((y) => y.id === x)?.group !==
                                c.group,
                            );
                          next.push(c.id);
                        }
                        return next;
                      });
                    }}
                  />
                  {c.label}
                </label>
              ))}
              {programs
                .filter((id) => !CHOICES.some((c) => c.id === id))
                .map((id) => (
                  <label
                    key={id}
                    className="mb-1 flex cursor-pointer items-start gap-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 accent-lake"
                      checked
                      onChange={() =>
                        setPrograms((cur) => cur.filter((x) => x !== id))
                      }
                    />
                    {catalogList.find((c) => c.id === id)?.label ??
                      "Saved program"}
                  </label>
                ))}
              {catalogList.length > 0 && (
                <>
                  <input
                    list="all-programs"
                    value={adding}
                    placeholder="Add another major or minor"
                    aria-label="Add another major or minor"
                    className="mt-2 w-full rounded border border-line bg-white px-2 py-1.5 text-sm"
                    onChange={(e) => {
                      const v = e.target.value;
                      const hit = catalogList.find((c) => c.label === v);
                      if (hit) {
                        setPrograms((cur) =>
                          cur.includes(hit.id) ? cur : [...cur, hit.id],
                        );
                        setAdding("");
                        track("plan_program_added", { program: hit.label });
                      } else setAdding(v);
                    }}
                  />
                  <datalist id="all-programs">
                    {catalogList.map((c) => (
                      <option key={c.id} value={c.label} />
                    ))}
                  </datalist>
                </>
              )}
              <p className="mt-2 text-xs text-muted">
                University core requirements are always included.
              </p>
            </fieldset>
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">Graduating</span>
              <select
                className="w-full rounded border border-line bg-white px-2 py-1.5"
                value={grad || data?.gradTerm || ""}
                onChange={(e) => setGrad(e.target.value)}
              >
                {[
                  "Spring 2027",
                  "Fall 2027",
                  "Spring 2028",
                  "Fall 2028",
                  "Spring 2029",
                  "Fall 2029",
                  "Spring 2030",
                ].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <TranscriptImport history={history} onChange={setHistory} />
            <button
              type="button"
              onClick={() => window.print()}
              className="text-sm text-lake hover:underline"
            >
              Print or save as PDF for your advisor
            </button>
          </aside>

          <main aria-busy={loading} className={loading ? "opacity-70" : ""}>
            {data?.outline.risk && (
              <p className="mb-6 rounded-lg border border-warn/40 bg-white p-4 text-sm">
                <span className="font-semibold">Heads up: </span>
                {data.outline.risk}
              </p>
            )}

            {data && data.outline.semesters.length > 0 && (
              <section className="mb-10">
                <h2 className="mb-3 text-lg font-semibold">
                  A possible path to {data.gradTerm}
                  <span className="ml-2 text-sm font-normal text-muted">
                    {data.outline.totalRemaining} required courses left
                  </span>
                </h2>
                <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {data.outline.semesters.map((s) => (
                    <li
                      key={s.term}
                      className="rounded-lg border border-line bg-white p-3"
                    >
                      <p className="mb-2 text-sm font-semibold">{s.term}</p>
                      {s.slots.length ? (
                        <ul className="space-y-1.5 text-sm">
                          {s.slots.map((slot, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <span
                                className="mt-1.5 size-2 shrink-0 rounded-full"
                                style={{
                                  background: colorFor(
                                    slot.programId,
                                    programs,
                                  ),
                                }}
                              />
                              {slot.label}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-muted">
                          Room for free electives
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
                <p className="mt-2 text-xs text-muted">
                  Future classes aren&apos;t scheduled yet, so this plans
                  requirements, not specific sections. Core courses can often
                  double-count with your major.
                </p>
              </section>
            )}

            {data?.results.map((p) => (
              <section key={p.id} className="mb-10 break-inside-avoid">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-lg font-semibold">
                    <span
                      className="size-3 rounded-full"
                      style={{ background: colorFor(p.id, programs) }}
                    />
                    {p.name}
                  </h2>
                  <p className="tabular text-sm text-muted">
                    {p.done} of {p.total} requirements done.{" "}
                    <a
                      href={p.source}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline"
                    >
                      See the catalog
                    </a>
                  </p>
                </div>
                <ul className="divide-y divide-line rounded-lg border border-line bg-white">
                  {p.rules.map((r) => (
                    <li
                      key={r.id}
                      className="grid gap-x-4 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[7rem_1fr_auto]"
                    >
                      <span
                        className={
                          r.state === "done"
                            ? "font-medium text-lake"
                            : r.state === "in_progress"
                              ? "font-medium text-[#8a6d14]"
                              : r.state === "partial"
                                ? "font-medium text-[#8a6d14]"
                                : "font-medium text-warn"
                        }
                      >
                        {r.manual && r.state === "missing"
                          ? "Check yourself"
                          : STATE_TEXT[r.state]}
                      </span>
                      <div>
                        <p className="font-medium">
                          {r.label}
                          {r.count > 1 && (
                            <span className="tabular font-normal text-muted">
                              {" "}
                              ({r.matched.length} of {r.count})
                            </span>
                          )}
                        </p>
                        {r.matched.length > 0 && (
                          <p className="tabular text-muted">
                            {r.matched
                              .map(
                                (m) =>
                                  `${m.code}${m.status === "in_progress" ? " (now)" : ""}`,
                              )
                              .join(", ")}
                          </p>
                        )}
                        {r.note && r.state !== "done" && (
                          <p className="mt-0.5 text-xs text-muted">{r.note}</p>
                        )}
                      </div>
                      {r.state !== "done" &&
                        r.state !== "in_progress" &&
                        !r.manual && (
                          <a
                            href={`/#req=${encodeURIComponent(JSON.stringify(findRequest(r)))}`}
                            className="self-center text-lake hover:underline print:hidden"
                          >
                            Find classes
                          </a>
                        )}
                    </li>
                  ))}
                </ul>
                {p.notes.map((n) => (
                  <p key={n} className="mt-2 text-xs text-muted">
                    {n}
                  </p>
                ))}
              </section>
            ))}

            {questions.length > 0 && (
              <section className="mb-10 break-inside-avoid">
                <h2 className="mb-3 text-lg font-semibold">
                  Questions to bring to your advisor
                </h2>
                <ol className="list-decimal space-y-2 pl-5 text-sm">
                  {questions.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ol>
              </section>
            )}

            {data && data.unknownCourses.length > 0 && (
              <p className="text-xs text-muted">
                PathFinder couldn&apos;t look up {data.unknownCourses.length} of
                your past courses
                {data.catalogLoaded
                  ? ""
                  : " yet (the full catalog hasn't been loaded)"}
                , so a few core requirements may show as needed when
                they&apos;re already done: {data.unknownCourses.join(", ")}.
              </p>
            )}
          </main>
        </div>
      )}
    </div>
  );
}
