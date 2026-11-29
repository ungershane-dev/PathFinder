// Degree audit: which requirements are done, in progress, or still needed.
// Pure functions, no AI. Matching uses augmenting paths so each course goes to
// the requirement that needs it most (a course never counts twice within one
// program, unless a rule is marked shareable).

import type { CourseFilter, Program, Rule } from "./programs";
import type { CourseStatus, TakenCourse } from "./transcript";

export interface CourseFacts {
  title?: string;
  credits?: number | null;
  attributes: string[]; // core and other attribute codes
}

export type FactsLookup = (code: string) => CourseFacts | undefined;

export interface MatchedCourse {
  code: string;
  status: CourseStatus;
  title?: string;
}

export interface RuleResult {
  rule: Rule;
  matched: MatchedCourse[];
  state: "done" | "in_progress" | "partial" | "missing";
  remaining: number; // courses still to take (not counting in-progress)
}

export interface ProgramResult {
  program: Program;
  rules: RuleResult[];
  done: number;
  total: number;
}

/** Facts we can infer from the course number alone, when no catalog data is available. */
function inferred(code: string): string[] {
  const [, num] = code.split(" ");
  const attrs: string[] = [];
  if (/^1318\d$/.test(num ?? "")) attrs.push("USEM");
  if (code === "WR 13100") attrs.push("WRRH");
  return attrs;
}

export function matchesFilter(code: string, facts: CourseFacts | undefined, f: CourseFilter): boolean {
  if (f.excludeCodes?.includes(code)) return false;
  const credits = facts?.credits;
  if (f.minCredits !== undefined && credits !== undefined && credits !== null && credits < f.minCredits) return false;

  if (f.codes?.includes(code)) return true;
  if (f.titleIncludes?.length && facts?.title) {
    const t = facts.title.toLowerCase();
    // "Global Cinema I" must not match "Global Cinema II": require a word boundary after the phrase
    if (f.titleIncludes.some((p) => new RegExp(`${escape(p.toLowerCase())}(?![a-z])`).test(t))) return true;
  }
  const structural = f.subjects || f.levels || f.numberPattern || f.attributes;
  if (!structural) return false;
  const [subject, num = ""] = code.split(" ");
  if (f.subjects && !f.subjects.includes(subject)) return false;
  if (f.levels && !f.levels.includes(parseInt(num.charAt(0), 10))) return false;
  if (f.numberPattern && !new RegExp(f.numberPattern).test(num)) return false;
  if (f.attributes) {
    const attrs = new Set([...(facts?.attributes ?? []), ...inferred(code)]);
    if (!f.attributes.some((a) => attrs.has(a))) return false;
  }
  return true;
}

function escape(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const STATUS_RANK: Record<CourseStatus, number> = { transfer: 0, completed: 0, in_progress: 1 };

export function auditProgram(program: Program, taken: TakenCourse[], facts: FactsLookup): ProgramResult {
  // One entry per distinct course (keep the best status if repeated)
  const courses = new Map<string, TakenCourse>();
  for (const c of taken) {
    const prev = courses.get(c.code);
    if (!prev || STATUS_RANK[c.status] < STATUS_RANK[prev.status]) courses.set(c.code, c);
  }
  const list = [...courses.values()].sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]);

  const exclusive = program.rules.filter((r) => !r.shareable);
  const shared = program.rules.filter((r) => r.shareable);

  // Slots for exclusive rules; bipartite matching course -> slot
  const slots: { rule: Rule; i: number }[] = exclusive.flatMap((rule) => Array.from({ length: rule.count }, (_, i) => ({ rule, i })));
  const eligible = (code: string, rule: Rule) => matchesFilter(code, facts(code), rule.filter);
  const slotOwner: (string | null)[] = slots.map(() => null);

  function tryAssign(code: string, seen: Set<number>): boolean {
    for (let s = 0; s < slots.length; s++) {
      if (seen.has(s) || !eligible(code, slots[s].rule)) continue;
      seen.add(s);
      if (slotOwner[s] === null || tryAssign(slotOwner[s]!, seen)) {
        slotOwner[s] = code;
        return true;
      }
    }
    return false;
  }
  // Completed courses first so they win slots over in-progress ones
  for (const c of list) tryAssign(c.code, new Set());

  const results = new Map<string, MatchedCourse[]>();
  slots.forEach((slot, s) => {
    const code = slotOwner[s];
    if (!code) return;
    const c = courses.get(code)!;
    const arr = results.get(slot.rule.id) ?? [];
    arr.push({ code, status: c.status, title: facts(code)?.title });
    results.set(slot.rule.id, arr);
  });
  for (const rule of shared) {
    const matched = list
      .filter((c) => eligible(c.code, rule))
      .slice(0, rule.count)
      .map((c) => ({ code: c.code, status: c.status, title: facts(c.code)?.title }));
    results.set(rule.id, matched);
  }

  const ruleResults: RuleResult[] = program.rules.map((rule) => {
    const matched = results.get(rule.id) ?? [];
    const finished = matched.filter((m) => m.status !== "in_progress").length;
    const inProgress = matched.length - finished;
    const remaining = Math.max(0, rule.count - matched.length);
    const state: RuleResult["state"] =
      finished >= rule.count ? "done" : finished + inProgress >= rule.count ? "in_progress" : matched.length ? "partial" : "missing";
    return { rule, matched, state, remaining };
  });

  return {
    program,
    rules: ruleResults,
    done: ruleResults.filter((r) => r.state === "done").length,
    total: ruleResults.length,
  };
}

// ---------------------------------------------------------------------------
// Semester outline: spreads what's left over the remaining semesters.
// Future course offerings aren't known yet, so it plans requirements, not sections.

export interface PlanSlot {
  programId: string;
  programName: string;
  ruleId: string;
  label: string;
}

export interface SemesterPlan {
  term: string;
  slots: PlanSlot[];
}

export interface OutlineResult {
  semesters: SemesterPlan[];
  totalRemaining: number;
  risk: string | null;
}

export function nextTerms(after: string, untilYear: number, untilSeason: "Spring" | "Fall"): string[] {
  // `after` like "Fall Semester 2026"; returns "Spring 2027", "Fall 2027", ...
  const m = after.match(/(Fall|Spring|Summer)\D+(\d{4})/);
  if (!m) return [];
  let season = m[1] === "Fall" ? "Fall" : "Spring";
  let year = parseInt(m[2], 10);
  if (m[1] === "Summer") season = "Spring"; // next regular term after summer is fall
  const out: string[] = [];
  for (let i = 0; i < 12; i++) {
    if (season === "Fall") {
      season = "Spring";
      year += 1;
    } else season = "Fall";
    out.push(`${season} ${year}`);
    if (year > untilYear || (year === untilYear && season === untilSeason)) break;
  }
  return out;
}

export function outline(results: ProgramResult[], terms: string[], perSemester = 5): OutlineResult {
  // Order: required named courses first (rule order), then electives; senior-level last.
  const slots: (PlanSlot & { weight: number })[] = [];
  for (const r of results) {
    r.rules.forEach((rr, idx) => {
      if (rr.rule.shareable) return; // satisfied alongside other courses
      const f = rr.rule.filter;
      const named = Boolean((f.codes?.length || f.titleIncludes?.length) && !f.subjects && !f.attributes);
      const senior = f.levels?.length ? f.levels.every((l) => l >= 4) : false;
      // Named required courses first, then core, then electives; senior-level last
      const base = named ? 0 : r.program.kind === "core" ? 20 : senior ? 100 : 40;
      for (let i = 0; i < rr.remaining; i++) {
        slots.push({
          programId: r.program.id,
          programName: r.program.name,
          ruleId: rr.rule.id,
          label: rr.rule.label.replace(/\s*\(.*?\)\s*$/, "").replace(/\belectives\b/i, "elective"),
          weight: base + idx * 0.1 + i * 0.01,
        });
      }
    });
  }
  slots.sort((a, b) => a.weight - b.weight);
  const semesters: SemesterPlan[] = terms.map((term) => ({ term, slots: [] }));
  // Fill in order, each semester taking its fair share of what's left, so
  // senior-level work lands later and the load stays even
  let next = 0;
  semesters.forEach((sem, i) => {
    const left = slots.length - next;
    const share = Math.min(perSemester, Math.ceil(left / (semesters.length - i)));
    for (let k = 0; k < share && next < slots.length; k++) {
      const { weight, ...slot } = slots[next++];
      void weight;
      sem.slots.push(slot);
    }
  });
  // Anything that didn't fit goes in the last semester (the risk message explains)
  while (next < slots.length && semesters.length) {
    const { weight, ...slot } = slots[next++];
    void weight;
    semesters[semesters.length - 1].slots.push(slot);
  }
  const capacity = terms.length * perSemester;
  const risk =
    !terms.length && slots.length
      ? "No semesters left before your graduation term, but requirements remain."
      : slots.length > capacity
        ? `You have about ${slots.length} required courses left but only ${terms.length} semesters at ${perSemester} classes each. Talk to your advisor about summer courses or adjusting your programs.`
        : slots.length > capacity * 0.8
          ? `Tight: ${slots.length} required courses across ${terms.length} semesters leaves little room for free electives.`
          : null;
  return { semesters, totalRemaining: slots.length, risk };
}
