import { describe, expect, it } from "vitest";
import { buildAlternatives } from "./alternatives";
import { buildSchedules } from "./schedule";
import { boardFromOption, canShuffle, shuffleAll, shuffleCard, stretchLabel, toggleLock, type ShuffleContext } from "./shuffle";
import type { PlanRequest, RequestItem } from "./request";
import type { Dataset, Section } from "./types";

let crn = 20000;
function sec(code: string, title: string, days: string, start: string, opts: { attrs?: string[]; seats?: number } = {}): Section {
  const [subject, number] = code.split(" ");
  return {
    term: "202620", crn: String(crn++), code, subject, number, section: "01", title, credits: 3, credits_max: null,
    schedule_type: "Class", instruction_method: "In-Person", part_of_term: "1", capacity: 30, enrolled: 0,
    seats_available: opts.seats ?? 30, waitlist_count: 0, waitlist_capacity: 0, open: (opts.seats ?? 30) > 0,
    attributes: (opts.attrs ?? []).map((c) => ({ code: c, description: c })), cross_list: null, linked: false,
    link_identifier: null,
    meetings: [{ days, start, end: String(Number(start) + 75).padStart(4, "0"), building: "Hall", room: "1" }],
    instructors: ["Prof, A"], restrictions: "",
  } as Section;
}
const item = (id: string, extra: Partial<RequestItem>): RequestItem => ({ id, label: id, count: 1, ...extra });

function setup(sections: Section[], req: PlanRequest) {
  const data: Dataset = { source: "test", term: "202620", subjects: [], collected_at: "", courses: {}, sections };
  const plan = buildSchedules(data, req, undefined, { maxOptions: 8 });
  const ctx: ShuffleContext = { items: req.items, alternatives: buildAlternatives(data, req), options: plan.options };
  return { data, plan, ctx, board: boardFromOption(plan.options, 0) };
}

describe("shuffling one class", () => {
  const econ = [
    sec("ECON 30100", "Labor", "MW", "0930"),
    sec("ECON 30200", "Money", "MW", "1100"),
    sec("ECON 30300", "Games", "TR", "0930"),
    sec("ECON 30400", "Trade", "TR", "1400"),
  ];
  const theo = [sec("THEO 10001", "Foundations", "MW", "0930", { attrs: ["WKFT"] })];
  const req: PlanRequest = { mode: "schedule", prefs: {}, items: [item("e", { subjects: ["ECON"] }), item("t", { anyAttributes: ["WKFT"] })] };

  it("only swaps in classes for the same requirement, never one that clashes", () => {
    const { ctx, board } = setup([...econ, ...theo], req);
    let b = board;
    const key = b.cards.find((c) => c.itemId === "e")!.key;
    for (let i = 0; i < 8; i++) {
      b = shuffleCard(b, key, ctx)!;
      const card = b.cards.find((c) => c.key === key)!;
      expect(card.section.subject).toBe("ECON");
      expect(card.section.code).not.toBe("ECON 30100"); // MW 9:30 clashes with theology
    }
  });

  it("shows every class once before repeating", () => {
    const { ctx, board } = setup([...econ, ...theo], req);
    let b = board;
    const key = b.cards.find((c) => c.itemId === "e")!.key;
    const shown = [b.cards.find((c) => c.key === key)!.section.code];
    for (let i = 0; i < 2; i++) {
      b = shuffleCard(b, key, ctx)!;
      shown.push(b.cards.find((c) => c.key === key)!.section.code);
    }
    expect(new Set(shown).size).toBe(3); // the three econ classes that fit, no repeat
    b = shuffleCard(b, key, ctx)!; // then it starts over
    expect(shown).toContain(b.cards.find((c) => c.key === key)!.section.code);
  });

  it("never changes a locked class, and says when nothing else fits", () => {
    const { ctx, board } = setup([...econ, ...theo], req);
    const tKey = board.cards.find((c) => c.itemId === "t")!.key;
    const locked = toggleLock(board, tKey);
    expect(shuffleCard(locked, tKey, ctx)).toBeNull();
    expect(canShuffle(board, tKey, ctx)).toBe(false); // the only theology
  });
});

describe("looser fits", () => {
  it("offers perfect fits first, then the closest time near-misses, with a short line", () => {
    const sections = [
      sec("FTT 30100", "A", "MW", "1100"),
      sec("FTT 30200", "B", "TR", "0800"),
      sec("FTT 30300", "C", "TR", "1030"),
    ];
    const req: PlanRequest = { mode: "schedule", prefs: { noClassBefore: "1100" }, items: [item("f", { subjects: ["FTT"] })] };
    const { ctx, board } = setup(sections, req);
    expect(board.cards[0].section.code).toBe("FTT 30100");
    const b1 = shuffleCard(board, board.cards[0].key, ctx)!;
    expect(b1.cards[0].section.code).toBe("FTT 30300"); // 10:30 before 8:00
    expect(stretchLabel(b1.cards[0].section, req.prefs)).toBe("Starts at 10:30am");
    const b2 = shuffleCard(b1, b1.cards[0].key, ctx)!;
    expect(b2.cards[0].section.code).toBe("FTT 30200");
  });

  it("never loosens a firm rule like 'no writing intensive'", () => {
    const sections = [sec("FTT 30100", "A", "MW", "1100"), sec("FTT 30200", "B", "TR", "1100", { attrs: ["WRIT"] })];
    const req: PlanRequest = { mode: "schedule", prefs: { avoidAttributes: ["WRIT"] }, items: [item("f", { subjects: ["FTT"] })] };
    const { ctx, board } = setup(sections, req);
    expect(canShuffle(board, board.cards[0].key, ctx)).toBe(false);
  });
});

describe("double-counters", () => {
  it("shuffles to another double-counter first, then splits into two classes", () => {
    const sections = [
      sec("FTT 30030", "Cinema", "MW", "1100", { attrs: ["WKAL"] }),
      sec("FTT 30040", "Screens", "TR", "1100", { attrs: ["WKAL"] }),
      sec("FTT 30500", "Writing", "MW", "1400"),
      sec("ENGL 20100", "Poetry", "TR", "1400", { attrs: ["WKAL"] }),
    ];
    const req: PlanRequest = { mode: "schedule", prefs: {}, items: [item("f", { subjects: ["FTT"] }), item("al", { anyAttributes: ["WKAL"] })] };
    const { ctx, board } = setup(sections, req);
    expect(board.cards).toHaveLength(1);
    const key = board.cards[0].key;
    const b1 = shuffleCard(board, key, ctx)!;
    expect(b1.cards).toHaveLength(1);
    expect(b1.cards[0].alsoItemId).toBeDefined(); // the other double-counter
    const b2 = shuffleCard(b1, key, ctx)!;
    expect(b2.cards).toHaveLength(2); // split: an FTT class plus an Art & Literature class
    expect(new Set(b2.cards.map((c) => c.itemId))).toEqual(new Set(["f", "al"]));
  });
});

describe("the Shuffle button", () => {
  it("steps to the next whole schedule that keeps the locked class", () => {
    const sections = [
      sec("ECON 30100", "Labor", "MW", "0930"),
      sec("ECON 30200", "Money", "MW", "1100"),
      sec("THEO 10001", "Foundations", "TR", "0930", { attrs: ["WKFT"] }),
      sec("THEO 10002", "Foundations II", "TR", "1100", { attrs: ["WKFT"] }),
    ];
    const req: PlanRequest = { mode: "schedule", prefs: {}, items: [item("e", { subjects: ["ECON"] }), item("t", { anyAttributes: ["WKFT"] })] };
    const { ctx, board } = setup(sections, req);
    const t = board.cards.find((c) => c.itemId === "t")!;
    const locked = toggleLock(board, t.key);
    const next = shuffleAll(locked, ctx)!;
    const t2 = next.cards.find((c) => c.itemId === "t")!;
    expect(t2.section.crn).toBe(t.section.crn);
    expect(t2.locked).toBe(true);
    expect(next.cards.find((c) => c.itemId === "e")!.section.crn).not.toBe(board.cards.find((c) => c.itemId === "e")!.section.crn);
  });
});

describe("chat keeps locked classes", () => {
  it("keeps a locked class when it still fits, drops it when a new rule rules it out", () => {
    const sections = [
      sec("ECON 30100", "Labor", "MF", "1100"),
      sec("ECON 30200", "Money", "MW", "0930"),
      sec("ECON 30300", "Games", "TR", "1100"),
    ];
    const data: Dataset = { source: "t", term: "202620", subjects: [], collected_at: "", courses: {}, sections };
    const items = [item("e", { subjects: ["ECON"] })];
    const games = sections[2].crn;
    const keep = buildSchedules(data, { mode: "schedule", prefs: {}, items }, undefined, { locked: [games] });
    expect(keep.options[0].picks[0].section.crn).toBe(games);
    const labor = sections[0].crn;
    const dropped = buildSchedules(data, { mode: "schedule", prefs: { noClassDays: ["F"] }, items }, undefined, { locked: [labor] });
    expect(dropped.options[0].picks[0].section.crn).not.toBe(labor);
  });
});
