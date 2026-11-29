// The other classes that could fill each requirement, for the Shuffle buttons.
// Sent with every schedule so shuffling happens instantly in the browser, with no waiting.
//
// Order: perfect fits first (best ranked), then near misses on time ("nothing before 11" -> a 10:30
// class before a 9:30 one), then full classes. Never offered at all: classes that don't count for
// the requirement, classes the student turned down or has taken, missing prerequisites (all handled
// by itemMatches via excludeCodes), classes closed to them, and firm rules like "no writing intensive"
// or "open classes only".

import { itemMatches, type PlanRequest, type Preferences } from "./request";
import { canShare } from "./doublecount";
import { courseKey, eligibility, iffy, passesHardRules, sectionPenalty, timed } from "./schedule";
import type { StudentProfile } from "./restrictions";
import type { Dataset, Section } from "./types";

export interface Alt {
  section: Section;
  /** 0 = fits every wish, 1 = bends a time wish, 2 = full, or maybe only for certain programs / by application */
  tier: 0 | 1 | 2;
  /** Other requested items this class could honestly fill at the same time (double-counters). */
  also: string[];
  caution?: string;
}

/** Item id -> its alternatives, best first. */
export type Alternatives = Record<string, Alt[]>;

const PER_COURSE = 4; // sections of one course kept per tier
const TIER_CAP = [90, 40, 30];

const toMin = (t: string) => parseInt(t.slice(0, -2), 10) * 60 + parseInt(t.slice(-2), 10);

/** How far a section strays from the time rules, in minutes (a banned day counts as two hours). */
function timeMiss(s: Section, p: Preferences): number {
  let miss = 0;
  for (const m of timed(s.meetings)) {
    if (p.noClassBefore && toMin(m.start) < toMin(p.noClassBefore)) miss += toMin(p.noClassBefore) - toMin(m.start);
    if (p.noClassAfter && toMin(m.end) > toMin(p.noClassAfter)) miss += toMin(m.end) - toMin(p.noClassAfter);
    if (p.noClassDays?.some((d) => m.days.includes(d))) miss += 120;
  }
  return miss;
}

/** Only what the cards and week view need, so the list stays small. */
function slim(s: Section): Section {
  return {
    ...s,
    attributes: s.attributes.map((a) => ({ code: a.code, description: "" })), // codes only: what it counts for
    rules: undefined,
    restrictions: "",
    description: undefined,
  };
}

export function buildAlternatives(data: Dataset, req: PlanRequest, profile?: StudentProfile): Alternatives {
  const p = req.prefs;
  const timeFree: Preferences = { ...p, noClassBefore: undefined, noClassAfter: undefined, noClassDays: undefined };
  const out: Alternatives = {};
  for (const item of req.items) {
    const partners = req.items.filter((o) => canShare(item, o));
    const tiers: { s: Section; score: number; caution?: string }[][] = [[], [], []];
    for (const s of data.sections) {
      if (!itemMatches(s, item)) continue;
      const elig = eligibility(s, profile);
      if (!elig.ok) continue;
      const full = s.seats_available !== null && s.seats_available <= 0;
      let tier: 0 | 1 | 2;
      // A class only for certain programs, or by application, goes to the back unless the student named it
      const doubtful = !item.courseCodes?.length && (Boolean(elig.caution) || (!profile && iffy(s)));
      if (passesHardRules(s, p)) tier = full || doubtful ? 2 : 0;
      else if (!full && !doubtful && passesHardRules(s, timeFree)) tier = 1; // only the time rules are broken
      else continue;
      const score = tier === 1 ? timeMiss(s, p) + sectionPenalty(s, p, profile) / 100 : sectionPenalty(s, p, profile);
      tiers[tier].push({ s, score, caution: elig.caution });
    }
    const list: Alt[] = [];
    tiers.forEach((entries, tier) => {
      entries.sort((a, b) => a.score - b.score);
      const perCourse = new Map<string, number>();
      let kept = 0;
      for (const e of entries) {
        const n = perCourse.get(courseKey(e.s)) ?? 0;
        if (n >= PER_COURSE) continue;
        perCourse.set(courseKey(e.s), n + 1);
        list.push({
          section: slim(e.s),
          tier: tier as 0 | 1 | 2,
          also: partners.filter((o) => itemMatches(e.s, o)).map((o) => o.id),
          ...(e.caution ? { caution: e.caution } : {}),
        });
        if (++kept >= TIER_CAP[tier]) break;
      }
    });
    out[item.id] = list;
  }
  return out;
}
