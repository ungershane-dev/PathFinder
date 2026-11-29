import {
  itemMatches,
  type PlanRequest,
  type Preferences,
  type RequestItem,
} from "./request";
import { checkEligibility, type StudentProfile } from "./restrictions";
import { canShare } from "./doublecount";
import type { CourseResult, Dataset, Meeting, Section } from "./types";

/** Cross-listed sections (e.g. ACMS 30540 = MATH 30540) are the same class. */
export const courseKey = (s: Section) => s.course_group ?? s.code;

/** null if the student can take it; otherwise the reason they can't. Adds `caution` when relevant. */
export function eligibility(
  s: Section,
  profile?: StudentProfile,
): { ok: boolean; caution?: string } {
  if (!profile || !s.rules) return { ok: true };
  const e = checkEligibility(s.rules, profile);
  return e.ok ? { ok: true, caution: e.caution } : { ok: false };
}

/** Only for certain programs (e.g. the Business Honors Program) or needs an application/approval.
 * Without a transcript we can't tell if it's open to the student, so it quietly goes to the back. */
export function iffy(s: Section): boolean {
  return Boolean(s.rules && (s.rules.fieldsMust.length || s.rules.needsApproval));
}

export interface Pick {
  itemId: string;
  itemLabel: string;
  section: Section;
  caution?: string;
  /** A double-counter: this one class also fills another requirement the student asked for. */
  alsoItemId?: string;
  alsoItemLabel?: string;
}

export interface ScheduleOption {
  id: string;
  title: string; // "Latest start"
  summary: string; // "Nothing before 12:30pm, class 4 days a week"
  picks: Pick[];
  credits: number;
  earliest: string | null;
  days: string; // e.g. "MTWR"
  timeTBA: number; // sections with no posted time
  score: number;
}

export interface Unmet {
  itemId: string;
  label: string;
  reason: string;
}

export interface PlanResult {
  options: ScheduleOption[];
  unmet: Unmet[];
}

const toMin = (t: string) =>
  parseInt(t.slice(0, -2), 10) * 60 + parseInt(t.slice(-2), 10);

export function timed(meetings: Meeting[]) {
  return meetings.filter((m) => m.days && m.start && m.end) as (Meeting & {
    start: string;
    end: string;
  })[];
}

export function conflicts(a: Section, b: Section): boolean {
  for (const x of timed(a.meetings)) {
    for (const y of timed(b.meetings)) {
      const shareDay = [...x.days].some((d) => y.days.includes(d));
      if (
        shareDay &&
        toMin(x.start) < toMin(y.end) &&
        toMin(y.start) < toMin(x.end)
      )
        return true;
    }
  }
  return false;
}

/** Hard rules from preferences: a section breaking these is never offered. */
export function passesHardRules(s: Section, p: Preferences): boolean {
  if (p.avoidAttributes?.some((a) => s.attributes.some((x) => x.code === a)))
    return false;
  if (p.openOnly && s.seats_available !== null && s.seats_available <= 0)
    return false;
  if (
    p.noClassDays?.length &&
    timed(s.meetings).some((m) =>
      p.noClassDays!.some((d) => m.days.includes(d)),
    )
  )
    return false;
  const t = timed(s.meetings);
  if (
    p.noClassBefore &&
    t.some((m) => toMin(m.start) < toMin(p.noClassBefore!))
  )
    return false;
  if (p.noClassAfter && t.some((m) => toMin(m.end) > toMin(p.noClassAfter!)))
    return false;
  return true;
}

/** Lower is better. Soft preferences only nudge the ranking. */
export function sectionPenalty(
  s: Section,
  p: Preferences,
  profile?: StudentProfile,
): number {
  const t = timed(s.meetings);
  let penalty = 0;
  if (eligibility(s, profile).caution || (!profile && iffy(s)))
    penalty += 50; // may be restricted to other programs, or needs an application
  if (!t.length) penalty += 150; // no posted time: only if nothing better fits
  for (const m of t) {
    if (p.startAfter && toMin(m.start) < toMin(p.startAfter))
      penalty += (toMin(p.startAfter) - toMin(m.start)) / 3;
    if (p.endBefore && toMin(m.end) > toMin(p.endBefore))
      penalty += (toMin(m.end) - toMin(p.endBefore)) / 3;
  }
  if (s.seats_available !== null && s.seats_available <= 0) penalty += 60;
  // Tie-breakers: prefer sections with room, then a stable shuffle so ties
  // aren't always won by subjects early in the alphabet
  if (s.seats_available !== null)
    penalty -= Math.min(s.seats_available, 30) / 30;
  penalty += (hash(s.crn) % 100) / 100;
  return penalty;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++)
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return Math.abs(h);
}

function dayString(sections: Section[]): string {
  const set = new Set<string>();
  for (const s of sections)
    for (const m of timed(s.meetings)) for (const d of m.days) set.add(d);
  return "MTWRFSU"
    .split("")
    .filter((d) => set.has(d))
    .join("");
}

function earliestStart(sections: Section[]): string | null {
  const starts = sections
    .flatMap((s) => timed(s.meetings).map((m) => m.start))
    .sort();
  return starts[0] ?? null;
}

function fmt(t: string | null) {
  if (!t) return "";
  const h = parseInt(t.slice(0, -2), 10);
  return `${h % 12 === 0 ? 12 : h % 12}:${t.slice(-2)}${h >= 12 ? "pm" : "am"}`;
}

interface Slot {
  item: RequestItem;
  ordinal: number; // 0..n-1 among this item's free (not locked) slots
  candidates: Section[];
  fixed?: boolean; // filled by a class the student locked
}

const MAX_CANDIDATES = 40;
// How much a class that covers two requirements is preferred. Enough to win a near-tie, never to beat
// a stated preference by much (an hour earlier than "after 11" costs 20).
const DOUBLE_BONUS = 20;
const MAX_NODES = 60000;

export interface BuildOptions {
  /** CRNs the student locked: kept in place when they still fit the (possibly new) rules. */
  locked?: string[];
  /** How many genuinely different whole schedules to return (the Shuffle button steps through them). */
  maxOptions?: number;
}

export function buildSchedules(
  data: Dataset,
  req: PlanRequest,
  profile?: StudentProfile,
  opts: BuildOptions = {},
): PlanResult {
  const unmet: Unmet[] = [];
  const slots: Slot[] = [];
  const maxOptions = opts.maxOptions ?? 3;
  const lockedCrns = new Set(opts.locked ?? []);
  const lockUsed = new Set<string>();

  for (const item of req.items) {
    const all = data.sections.filter((s) => itemMatches(s, item));
    const allowed = all.filter(
      (s) => passesHardRules(s, req.prefs) && eligibility(s, profile).ok,
    );
    const distinctCourses = new Set(allowed.map(courseKey)).size;
    if (!all.length) {
      unmet.push({
        itemId: item.id,
        label: item.label,
        reason:
          item.topicNote ??
          (item.titleQuery
            ? "No class with that name is offered this term (or it's in a subject PathFinder doesn't have yet)."
            : "No sections are offered this term."),
      });
      continue;
    }
    if (distinctCourses < item.count) {
      unmet.push({
        itemId: item.id,
        label: item.label,
        reason: allowed.length
          ? `Only ${distinctCourses} matching ${distinctCourses === 1 ? "course fits" : "courses fit"} your rules.`
          : "Every section breaks one of your rules (days off, a time cutoff, writing intensive, full) or is closed to your class year or college.",
      });
      if (!allowed.length) continue;
    }
    // Best few sections per course, then best courses overall; a class that could also fill another
    // of the student's requirements gets a head start, so double-counters are among the candidates
    const partners = req.items.filter((o) => canShare(item, o));
    const doubles = (s: Section) => partners.some((o) => itemMatches(s, o));
    const ranked = allowed
      .map((s) => ({
        s,
        p:
          sectionPenalty(s, req.prefs, profile) -
          (doubles(s) ? DOUBLE_BONUS : 0),
      }))
      .sort((a, b) => a.p - b.p)
      .map((x) => x.s);
    const perCourse = new Map<string, number>();
    const candidates: Section[] = [];
    for (const s of ranked) {
      const n = perCourse.get(courseKey(s)) ?? 0;
      if (n >= 3) continue;
      perCourse.set(courseKey(s), n + 1);
      candidates.push(s);
      if (candidates.length >= MAX_CANDIDATES) break;
    }
    const count = Math.min(item.count, distinctCourses);
    // Locked classes that still fit the rules fill this item's first slots
    const lockedHere = allowed.filter(
      (s) =>
        lockedCrns.has(s.crn) &&
        !lockUsed.has(s.crn) &&
        ![...lockUsed].some(
          (c) => courseKey(data.sections.find((x) => x.crn === c)!) === courseKey(s),
        ),
    );
    let free = 0;
    for (let i = 0; i < count; i++) {
      const lockedSection = lockedHere[i];
      if (lockedSection) {
        lockUsed.add(lockedSection.crn);
        slots.push({ item, ordinal: -1, candidates: [lockedSection], fixed: true });
      } else {
        slots.push({ item, ordinal: free++, candidates });
      }
    }
  }

  if (!slots.length) return { options: [], unmet };

  // Fill the most constrained slots first
  const order = [...slots].sort(
    (a, b) => a.candidates.length - b.candidates.length,
  );
  const complete: { picks: Pick[]; penalty: number }[] = [];
  let nodes = 0;

  const chosen: Pick[] = [];
  const covers = new Map<number, RequestItem>(); // index in chosen -> the second requirement it also fills
  const lastIndex = new Map<string, number>(); // item id -> candidate index used, to avoid permutations

  function dfs(k: number, penalty: number) {
    if (nodes++ > MAX_NODES) return;
    if (k === order.length) {
      complete.push({
        picks: chosen.map((p, i) => {
          const also = covers.get(i);
          return also
            ? { ...p, alsoItemId: also.id, alsoItemLabel: also.label }
            : { ...p };
        }),
        penalty,
      });
      return;
    }
    const slot = order[k];
    // First try filling this requirement with a class already chosen that honestly covers it too
    // (a slot holding a locked class always keeps that class)
    for (let i = 0; i < (slot.fixed ? 0 : chosen.length); i++) {
      const c = chosen[i];
      if (covers.has(i) || c.itemId === slot.item.id) continue;
      const own = req.items.find((x) => x.id === c.itemId);
      if (
        !own ||
        !canShare(own, slot.item) ||
        !itemMatches(c.section, slot.item)
      )
        continue;
      covers.set(i, slot.item);
      dfs(k + 1, penalty - DOUBLE_BONUS);
      covers.delete(i);
    }
    const startAt =
      !slot.fixed && slot.ordinal > 0
        ? (lastIndex.get(slot.item.id) ?? -1) + 1
        : 0;
    for (let i = startAt; i < slot.candidates.length; i++) {
      const s = slot.candidates[i];
      if (chosen.some((c) => courseKey(c.section) === courseKey(s))) continue;
      if (chosen.some((c) => conflicts(c.section, s))) continue;
      chosen.push({
        itemId: slot.item.id,
        itemLabel: slot.item.label,
        section: s,
        caution: eligibility(s, profile).caution,
      });
      const prev = lastIndex.get(slot.item.id);
      if (!slot.fixed) lastIndex.set(slot.item.id, i);
      dfs(k + 1, penalty + sectionPenalty(s, req.prefs, profile));
      if (!slot.fixed) {
        if (prev === undefined) lastIndex.delete(slot.item.id);
        else lastIndex.set(slot.item.id, prev);
      }
      chosen.pop();
    }
  }
  // Ordinal ordering only works if same-item slots are adjacent and in order
  order.sort(
    (a, b) =>
      a.candidates.length - b.candidates.length ||
      a.item.id.localeCompare(b.item.id) ||
      a.ordinal - b.ordinal,
  );
  dfs(0, 0);

  if (!complete.length) {
    unmet.push({
      itemId: "all",
      label: "Everything together",
      reason:
        "These classes can't all fit without time conflicts. Try removing one, or loosening a rule.",
    });
    return { options: [], unmet };
  }

  const scored = complete.map(({ picks, penalty }) => {
    const sections = picks.map((p) => p.section);
    const days = dayString(sections);
    const score =
      penalty + (req.prefs.fewerDays ? days.length * 30 : days.length * 4);
    return { picks, penalty, days, sections, score };
  });
  scored.sort((a, b) => a.score - b.score);

  // Choose up to three options that genuinely differ
  const picked: typeof scored = [];
  const differs = (a: (typeof scored)[number], b: (typeof scored)[number]) => {
    const codesA = new Set(a.sections.map((s) => s.code));
    const changedCourses = b.sections.filter((s) => !codesA.has(s.code)).length;
    const crnsA = new Set(a.sections.map((s) => s.crn));
    const changedSections = b.sections.filter((s) => !crnsA.has(s.crn)).length;
    return changedCourses >= 1 || changedSections >= 2;
  };
  const best = scored[0];
  picked.push(best);
  // "Fewest days" only counts if every class has a posted time
  const fullyTimed = scored.filter((c) =>
    c.sections.every((s) => timed(s.meetings).length),
  );
  const fewestDays =
    [...fullyTimed].sort(
      (a, b) => a.days.length - b.days.length || a.score - b.score,
    )[0] ?? best;
  if (fewestDays.days.length < best.days.length && differs(best, fewestDays))
    picked.push(fewestDays);
  for (const c of scored) {
    if (picked.length >= maxOptions) break;
    if (picked.every((p) => differs(p, c))) picked.push(c);
  }

  const minutes = (t: string | null) => (t ? toMin(t) : 0);
  const base = picked[0];
  const usedTitles = new Set<string>();
  const options: ScheduleOption[] = picked.map((c, i) => {
    const earliest = earliestStart(c.sections);
    const tba = c.sections.filter((s) => !timed(s.meetings).length).length;
    const credits = c.sections.reduce((n, s) => n + (s.credits ?? 0), 0);
    let title: string;
    if (i === 0) {
      title = req.prefs.startAfter
        ? "Latest start"
        : req.prefs.fewerDays
          ? "Fewest days"
          : "Best fit";
    } else if (c.days.length < base.days.length) {
      title = `Only ${c.days.length} ${c.days.length === 1 ? "day" : "days"} a week`;
    } else if (minutes(earliest) > minutes(earliestStart(base.sections))) {
      title = `Starts later, at ${fmt(earliest)}`;
    } else {
      const baseCodes = new Set(base.sections.map((s) => s.code));
      const swapped = c.sections
        .filter((s) => !baseCodes.has(s.code))
        .map((s) => s.code);
      title = swapped.length
        ? `With ${swapped.join(" and ")}`
        : "Different section times";
    }
    if (usedTitles.has(title)) title = `${title}, different times`;
    usedTitles.add(title);
    const parts: string[] = [];
    if (earliest) parts.push(`Earliest class ${fmt(earliest)}`);
    if (c.days)
      parts.push(
        `${c.days.length} ${c.days.length === 1 ? "day" : "days"} a week`,
      );
    if (tba) parts.push(`${tba} without posted times`);
    return {
      id: `opt${i}`,
      title,
      summary: parts.join(", "),
      picks: c.picks.sort((a, b) =>
        a.section.code.localeCompare(b.section.code),
      ),
      credits,
      earliest,
      days: c.days,
      timeTBA: tba,
      score: c.score,
    };
  });

  return { options, unmet };
}

/** "Show me…" requests: a list of matching courses instead of schedules. */
export function findCourses(
  data: Dataset,
  req: PlanRequest,
  profile?: StudentProfile,
): CourseResult[] {
  const byCourse = new Map<string, CourseResult>();
  for (const s of data.sections) {
    if (!req.items.every((item) => itemMatches(s, item))) continue;
    if (!passesHardRules(s, req.prefs)) continue;
    const elig = eligibility(s, profile);
    if (!elig.ok) continue;
    // In list mode, time preferences act as filters
    const t = timed(s.meetings);
    if (req.prefs.startAfter && t.some((m) => m.start < req.prefs.startAfter!))
      continue;
    if (req.prefs.endBefore && t.some((m) => m.end > req.prefs.endBefore!))
      continue;
    if (
      req.prefs.noClassBefore &&
      t.some((m) => m.start < req.prefs.noClassBefore!)
    )
      continue;
    if (
      req.prefs.noClassAfter &&
      t.some((m) => m.end > req.prefs.noClassAfter!)
    )
      continue;
    let c = byCourse.get(s.code);
    if (!c) {
      const info = data.courses[s.code];
      c = {
        code: s.code,
        title: s.title,
        subject: s.subject,
        credits: s.credits,
        attributes: [],
        description: info?.description ?? "",
        prerequisites: info?.prerequisites ?? "",
        sections: [],
      };
      byCourse.set(s.code, c);
    }
    c.sections.push(elig.caution ? { ...s, caution: elig.caution } : s);
  }
  for (const c of byCourse.values()) {
    const seen = new Map(
      c.sections.flatMap((s) => s.attributes).map((a) => [a.code, a] as const),
    );
    c.attributes = [...seen.values()];
  }
  return [...byCourse.values()].sort((a, b) => a.code.localeCompare(b.code));
}
