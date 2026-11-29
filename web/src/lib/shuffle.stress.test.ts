// Stress test: realistic requests against the real Spring 2027 class list, thousands of random
// lock / unlock / shuffle / Shuffle-all presses, and every rule checked after every press.

import { describe, expect, it } from "vitest";
import { buildAlternatives } from "./alternatives";
import { loadDataset } from "./data";
import { canShare } from "./doublecount";
import { itemMatches, parseHeuristic, type PlanRequest, type RequestItem } from "./request";
import { buildSchedules, conflicts, courseKey, passesHardRules } from "./schedule";
import { boardFromOption, canShuffle, shuffleAll, shuffleCard, toggleLock, type Board, type ShuffleContext } from "./shuffle";

const data = loadDataset();

const PHRASES = [
  "two econ electives and a theology",
  "an ftt elective and an art and literature class",
  "a finance elective, a marketing class and a philosophy, no fridays",
  "two econ electives, one ftt class and a theology, nothing before 11",
  "three ftt classes",
  "CDT 10010 and two econ electives",
  "a writing intensive class and an econ elective",
  "a history class, a theology and a quantitative reasoning class",
  "later classes, two econ electives, one FTT class and a theology",
  "an integration class, a social science and two finance electives",
  "two finance electives and a theology, no fridays, nothing before 10",
  "an econ elective, an ftt elective and an art and literature class",
  "a philosophy and a theology and a history class",
  "two ftt classes, a theology and an integration class",
  "a finance elective and a marketing class, nothing before 12",
  "econ elective, finance elective, ftt elective",
];

const item = (id: string, label: string, extra: Partial<RequestItem>): RequestItem => ({ id, label, count: 1, ...extra });
// Built by hand: what the AI produces for requests the backup reader can't parse
const BUILT: PlanRequest[] = [
  { mode: "schedule", prefs: {}, items: [item("i1", "Art & Literature core", { anyAttributes: ["WKAL"] }), item("i2", "FTT elective", { kind: "ftt_elective", subjects: ["FTT"] }), item("i3", "Writing intensive", { anyAttributes: ["WRIT"] })] },
  { mode: "schedule", prefs: { noClassDays: ["F"], noClassBefore: "1000" }, items: [item("i1", "Econ elective", { kind: "econ_elective", subjects: ["ECON"], count: 2 }), item("i2", "Theology", { anyAttributes: ["WKFT", "WKDT"] }), item("i3", "Philosophy", { anyAttributes: ["WKFP", "WKSP"] })] },
  { mode: "schedule", prefs: { startAfter: "1200" }, items: [item("i1", "Upper-level ECON", { subjects: ["ECON"], levels: [4] }), item("i2", "Social Science core", { anyAttributes: ["WKSS"] }), item("i3", "Integration", { anyAttributes: ["WKIN"] })] },
  { mode: "schedule", prefs: { avoidAttributes: ["WRIT"] }, items: [item("i1", "FTT class", { subjects: ["FTT"], count: 2 }), item("i2", "History core", { anyAttributes: ["WKHI"] })] },
  { mode: "schedule", prefs: { avoidCourses: ["ECON 30010"] }, items: [item("i1", "Econ elective", { kind: "econ_elective", subjects: ["ECON"], excludeCodes: ["ECON 30010"], count: 3 })] },
];

function requests(): PlanRequest[] {
  return [...PHRASES.map((p) => parseHeuristic(p, undefined, [])), ...BUILT].filter((r) => r.items.length);
}

/** Seeded random numbers, so a failure can be replayed exactly. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0;
    return s / 2 ** 32;
  };
}

function coverage(b: Board) {
  const n = new Map<string, number>();
  for (const c of b.cards) {
    n.set(c.itemId, (n.get(c.itemId) ?? 0) + 1);
    if (c.alsoItemId) n.set(c.alsoItemId, (n.get(c.alsoItemId) ?? 0) + 1);
  }
  return n;
}

function checkRules(b: Board, req: PlanRequest, where: string) {
  const items = new Map(req.items.map((i) => [i.id, i]));
  const timeFree = { ...req.prefs, noClassBefore: undefined, noClassAfter: undefined, noClassDays: undefined };
  for (let i = 0; i < b.cards.length; i++) {
    const c = b.cards[i];
    const it = items.get(c.itemId)!;
    // Rule 1: the class counts for its requirement (and its second one, for a double-counter)
    expect(itemMatches(c.section, it), `${where}: ${c.section.code} fills ${it.label}`).toBe(true);
    if (c.alsoItemId) {
      const also = items.get(c.alsoItemId)!;
      expect(itemMatches(c.section, also), `${where}: ${c.section.code} also fills ${also.label}`).toBe(true);
      expect(canShare(it, also), `${where}: ${it.label} + ${also.label} may share`).toBe(true);
    }
    // Rule 3: firm wishes never bend (only time wishes may, as a looser fit)
    expect(passesHardRules(c.section, timeFree), `${where}: ${c.section.code} keeps firm rules`).toBe(true);
    // Rule 2: no clashes, no class twice
    for (let j = i + 1; j < b.cards.length; j++) {
      const d = b.cards[j];
      expect(conflicts(c.section, d.section), `${where}: ${c.section.code} vs ${d.section.code} clash`).toBe(false);
      expect(courseKey(c.section), `${where}: same class twice`).not.toBe(courseKey(d.section));
    }
  }
  // Keys stay unique, so the screen never mixes up two cards
  expect(new Set(b.cards.map((c) => c.key)).size).toBe(b.cards.length);
}

describe("lock and shuffle against the real Spring 2027 class list", () => {
  const reqs = requests();

  it("has enough realistic requests to be a real test", () => {
    expect(reqs.length).toBeGreaterThanOrEqual(18);
  });

  it("keeps every rule through thousands of random presses", () => {
    let presses = 0;
    reqs.forEach((req, r) => {
      const plan = buildSchedules(data, req, undefined, { maxOptions: 8 });
      if (!plan.options.length) return;
      const ctx: ShuffleContext = { items: req.items, alternatives: buildAlternatives(data, req), options: plan.options };
      const rand = rng(1000 + r);
      let b = boardFromOption(plan.options, 0);
      const want = coverage(b);
      checkRules(b, req, `request ${r} start`);
      for (let step = 0; step < 300; step++) {
        const where = `request ${r} ("${req.items.map((i) => i.label).join(", ")}") step ${step}`;
        const roll = rand();
        const before = b;
        const lockedBefore = b.cards.filter((c) => c.locked).map((c) => `${c.itemId}:${c.section.crn}`).sort();
        if (roll < 0.15 && b.cards.length) {
          b = toggleLock(b, b.cards[Math.floor(rand() * b.cards.length)].key);
        } else if (roll < 0.3) {
          b = shuffleAll(b, ctx) ?? b;
        } else if (b.cards.length) {
          const card = b.cards[Math.floor(rand() * b.cards.length)];
          const next = shuffleCard(b, card.key, ctx);
          // "No classes available" is only shown when nothing fits: the two must agree
          expect(next !== null || !canShuffle(b, card.key, ctx) || card.alsoItemId !== undefined, where).toBe(true);
          b = next ?? b;
        }
        presses++;
        checkRules(b, req, where);
        // Rule 5: a locked class stays exactly where it is (unless that press was the unlock itself)
        if (b.cards.filter((c) => c.locked).length >= lockedBefore.length && roll >= 0.15) {
          const lockedNow = b.cards.filter((c) => c.locked).map((c) => `${c.itemId}:${c.section.crn}`).sort();
          expect(lockedNow, `${where}: locked classes unchanged`).toEqual(lockedBefore);
        }
        // Every requirement stays covered the same number of times
        expect(coverage(b), `${where}: every requirement still filled`).toEqual(want);
        void before;
      }
    });
    expect(presses).toBeGreaterThan(4000);
  }, 120_000);

  it("shows every class that fits in a spot before repeating one", () => {
    reqs.forEach((req, r) => {
      const plan = buildSchedules(data, req, undefined, { maxOptions: 8 });
      if (!plan.options.length) return;
      const ctx: ShuffleContext = { items: req.items, alternatives: buildAlternatives(data, req), options: plan.options };
      const b0 = boardFromOption(plan.options, 0);
      for (const card of b0.cards) {
        if (card.alsoItemId) continue; // double-counters can split, tested separately
        const named = req.items.find((i) => i.id === card.itemId)?.courseCodes?.length;
        const unit = (s: typeof card.section) => (named ? s.crn : courseKey(s));
        const others = b0.cards.filter((c) => c.key !== card.key);
        const fitting = new Set(
          (ctx.alternatives[card.itemId] ?? [])
            .filter((a) => !others.some((o) => conflicts(o.section, a.section) || courseKey(o.section) === courseKey(a.section)))
            .map((a) => unit(a.section)),
        );
        fitting.add(unit(card.section));
        const seen: string[] = [unit(card.section)];
        let b = b0;
        for (let i = 0; i < fitting.size + 2; i++) {
          const next = shuffleCard(b, card.key, ctx);
          if (!next) break;
          b = next;
          const now = b.cards.find((c) => c.key === card.key)!;
          seen.push(unit(now.section));
        }
        const firstRepeat = seen.findIndex((u, i) => seen.indexOf(u) !== i);
        const distinctBeforeRepeat = firstRepeat === -1 ? new Set(seen).size : firstRepeat;
        expect(distinctBeforeRepeat, `request ${r} ${card.itemLabel}: all ${fitting.size} shown before a repeat`).toBe(fitting.size);
      }
    });
  }, 120_000);

  it("keeps locked classes when the student types a change in the chat", () => {
    reqs.forEach((req) => {
      const plan = buildSchedules(data, req, undefined, { maxOptions: 8 });
      if (!plan.options.length) return;
      const lockedCrns = plan.options[0].picks.slice(0, 2).map((p) => p.section.crn);
      const again = buildSchedules(data, req, undefined, { locked: lockedCrns, maxOptions: 8 });
      expect(again.options.length).toBeGreaterThan(0);
      for (const c of lockedCrns) expect(again.options[0].picks.some((p) => p.section.crn === c)).toBe(true);
    });
  }, 120_000);

  it("keeps what it sends to the browser small", () => {
    for (const req of reqs) {
      const bytes = JSON.stringify(buildAlternatives(data, req)).length;
      expect(bytes, req.items.map((i) => i.label).join(", ")).toBeLessThan(600_000);
    }
  });
});
