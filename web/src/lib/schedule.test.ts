import { describe, expect, it } from "vitest";
import { parseHeuristic, type PlanRequest } from "./request";
import { buildSchedules, conflicts, findCourses } from "./schedule";
import type { Dataset, Section } from "./types";

let crn = 1000;
function sec(code: string, days: string, start: string, end: string, attrs: string[] = [], over: Partial<Section> = {}): Section {
  const [subject, number] = code.split(" ");
  return {
    term: "202620", crn: String(crn++), code, subject, number, section: "01", title: `${code} title`,
    credits: 3, credits_max: null, schedule_type: "Class", instruction_method: "In-Person", part_of_term: "1",
    capacity: 30, enrolled: 0, seats_available: 30, waitlist_count: 0, waitlist_capacity: 0, open: true,
    attributes: attrs.map((a) => ({ code: a, description: a })), cross_list: null, linked: false,
    link_identifier: null, meetings: days ? [{ days, start, end, building: "Hall", room: "1" }] : [],
    instructors: ["Prof, A"], restrictions: "", ...over,
  };
}

const sections = [
  sec("ECON 40100", "MW", "0930", "1045"),
  sec("ECON 40100", "MW", "1400", "1515"),
  sec("ECON 40200", "TR", "1230", "1345"),
  sec("ECON 40300", "MWF", "0820", "0910"),
  sec("ECON 30010", "TR", "1100", "1215"), // required course, never an elective
  sec("FTT 30500", "TR", "1230", "1345"), // conflicts with ECON 40200
  sec("FTT 30600", "MW", "1530", "1645"),
  sec("THEO 20100", "TR", "1530", "1645", ["WKDT"]),
  sec("THEO 20200", "F", "1100", "1150", ["WKDT", "WRIT"]),
];
const data: Dataset = { source: "test", term: "202620", subjects: [], collected_at: "", courses: {}, sections };

describe("parser", () => {
  it("understands the example request", () => {
    const r = parseHeuristic("I want later classes when possible, two econ electives, one FTT class and one theology");
    expect(r.mode).toBe("schedule");
    expect(r.items.map((i) => [i.label, i.count])).toEqual([
      ["Econ elective", 2],
      ["Theology requirement", 1],
      ["FTT class", 1],
    ]);
    expect(r.prefs.startAfter).toBe("1100");
  });
  it("handles days off and writing intensive", () => {
    const r = parseHeuristic("a social science core that isn't writing intensive, no fridays");
    expect(r.items[0].anyAttributes).toEqual(["WKSS"]);
    expect(r.prefs.avoidAttributes).toEqual(["WRIT"]);
    expect(r.prefs.noClassDays).toEqual(["F"]);
  });
  it("treats follow-ups as changes to the previous request", () => {
    const first = parseHeuristic("two econ electives and one theology");
    const next = parseHeuristic("no fridays", first);
    expect(next.items).toHaveLength(2);
    expect(next.prefs.noClassDays).toEqual(["F"]);
  });
  it("understands time phrases", () => {
    // A specific time the student names themselves is a hard rule, not just a nudge
    expect(parseHeuristic("two art and literature classes, nothing before 11, no fridays").prefs.noClassBefore).toBe("1100");
    expect(parseHeuristic("a history class, no classes before 9:30am").prefs.noClassBefore).toBe("0930");
    expect(parseHeuristic("a history class, done by 3").prefs.noClassAfter).toBe("1500");
    expect(parseHeuristic("a history class, nothing after 5pm").prefs.noClassAfter).toBe("1700");
    expect(parseHeuristic("a history class, nothing after 5pm").prefs.startAfter).toBeUndefined();
  });
  it("excludes the named boundary itself for 'or earlier' / 'or later'", () => {
    expect(parseHeuristic("a history class, don't want a class 9:30 or earlier").prefs.noClassBefore).toBe("0931");
    expect(parseHeuristic("a history class, nothing at 3 or later").prefs.noClassAfter).toBe("1459");
  });
  it("uses list mode for 'show me' questions", () => {
    expect(parseHeuristic("show me social science classes").mode).toBe("find");
  });
});

describe("schedule generator", () => {
  const req = parseHeuristic("later classes, two econ electives, one FTT class and one theology");
  const result = buildSchedules(data, req);

  it("returns conflict-free schedules with distinct courses", () => {
    expect(result.options.length).toBeGreaterThan(0);
    for (const o of result.options) {
      const s = o.picks.map((p) => p.section);
      expect(new Set(s.map((x) => x.code)).size).toBe(s.length);
      for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) expect(conflicts(s[i], s[j])).toBe(false);
      expect(s).toHaveLength(4);
    }
  });
  it("never uses required courses as electives", () => {
    for (const o of result.options) expect(o.picks.some((p) => p.section.code === "ECON 30010")).toBe(false);
  });
  it("prefers later sections when asked", () => {
    const econ401 = result.options[0].picks.find((p) => p.section.code === "ECON 40100");
    if (econ401) expect(econ401.section.meetings[0].start).toBe("1400");
  });
  it("applies hard rules like no Fridays", () => {
    const r = buildSchedules(data, parseHeuristic("one theology, no fridays"));
    for (const o of r.options) expect(o.picks[0].section.code).toBe("THEO 20100");
  });
  it("explains when something can't be satisfied", () => {
    const r: PlanRequest = parseHeuristic("five econ electives");
    const out = buildSchedules(data, r);
    expect(out.unmet[0].reason).toMatch(/Only 3 matching courses/);
  });
});

describe("find mode", () => {
  it("lists matching courses with hard rules applied", () => {
    const r = findCourses(data, parseHeuristic("show me theology classes that aren't writing intensive"));
    expect(r.map((c) => c.code)).toEqual(["THEO 20100"]);
  });
});

describe("cross-listed classes", () => {
  it("never puts two codes of the same class in one schedule", async () => {
    const { groupCrossListed } = await import("./data");
    const a = sec("ACMS 30540", "TR", "1230", "1345", ["WKQR"], { cross_list: "XN" });
    const b = sec("MATH 30540", "TR", "1230", "1345", ["WKQR"], { cross_list: "XN" });
    const a2 = sec("ACMS 30540", "MW", "1400", "1515", ["WKQR"]); // another section, not cross-listed
    const c = sec("ECON 30330", "MW", "0930", "1045", ["WKQR"]);
    const ds: Dataset = { source: "t", term: "202620", subjects: [], collected_at: "", courses: {}, sections: [a, b, a2, c] };
    groupCrossListed(ds);
    expect(a2.course_group).toBe(a.course_group);
    const r = buildSchedules(ds, parseHeuristic("two quantitative reasoning classes"));
    for (const o of r.options) {
      const codes = o.picks.map((p) => p.section.course_group);
      expect(new Set(codes).size).toBe(codes.length);
    }
    expect(r.options[0].picks.map((p) => p.section.code).sort()).toContain("ECON 30330");
  });
});

describe("electives for each program", () => {
  it("understands finance, FTT and CDT electives", () => {
    const r = parseHeuristic("two finance electives, an FTT elective and a CDT elective");
    expect(r.items.map((i) => [i.kind, i.count])).toEqual([
      ["fin_elective", 2],
      ["ftt_elective", 1],
      ["cdt_elective", 1],
    ]);
  });
  it("only counts 40000-level FIN courses as finance electives", async () => {
    const { itemMatches } = await import("./request");
    const item = parseHeuristic("a finance elective").items[0];
    expect(itemMatches(sec("FIN 30400", "MW", "0930", "1045"), item)).toBe(false);
    expect(itemMatches(sec("FIN 40610", "MW", "0930", "1045"), item)).toBe(true);
  });
});

describe("courses named by title", () => {
  it("adds a class by its name as a follow-up", async () => {
    const { titleMatches } = await import("./request");
    const first = parseHeuristic("two econ electives and one theology");
    const next = parseHeuristic("add writing the half hour comedy", first);
    expect(next.items).toHaveLength(3);
    expect(next.items[2].titleQuery).toBe("writing the half hour comedy");
    expect(titleMatches("Writing the Half-Hour Comedy", "writing the half hour comedy")).toBe(true);
    expect(titleMatches("The Art of the Pitch: Half-Hour Comedy", "writing the half hour comedy")).toBe(false);
  });
});

describe("turning down a class from the chat", () => {
  const shown = [
    { code: "ECON 40320", title: "Labor Economics", item: "Econ elective" },
    { code: "ECON 40700", title: "Economics of Sports", item: "Econ elective" },
    { code: "THEO 20643", title: "Jesus and Salvation", item: "Theology requirement" },
  ];
  const first = () => parseHeuristic("two econ electives and one theology, nothing before 11");

  it("by title keeps the request and avoids that class", () => {
    const next = parseHeuristic("I don't want labor economics", first(), shown);
    expect(next.items).toHaveLength(2);
    expect(next.prefs.avoidCourses).toEqual(["ECON 40320"]);
    expect(next.prefs.noClassBefore).toBe("1100");
  });

  it("by course number", () => {
    expect(parseHeuristic("swap out ECON 40700", first(), shown).prefs.avoidCourses).toEqual(["ECON 40700"]);
  });

  it("by the slot it fills", () => {
    expect(parseHeuristic("give me a different theology", first(), shown).prefs.avoidCourses).toEqual(["THEO 20643"]);
  });

  it("leaves ordinary follow-ups alone", () => {
    expect(parseHeuristic("no fridays", first(), shown).prefs.avoidCourses).toBeUndefined();
    expect(parseHeuristic("not writing intensive", first(), shown).prefs.avoidCourses).toBeUndefined();
  });

  it("a turned-down class isn't scheduled", () => {
    const data = {
      term: "202620", source: "test", collected_at: "", courses: {},
      sections: [sec("ECON 40320", "MW", "1230", "1345"), sec("ECON 40700", "TR", "1230", "1345"), sec("ECON 40800", "MW", "1400", "1515")],
    } as unknown as Dataset;
    const req: PlanRequest = { mode: "schedule", items: [{ id: "a", label: "Econ elective", count: 2, kind: "econ_elective", subjects: ["ECON"], excludeCodes: ["ECON 40320"] }], prefs: {} };
    const codes = buildSchedules(data, req).options.flatMap((o) => o.picks.map((p) => p.section.code));
    expect(codes).not.toContain("ECON 40320");
  });
});

it("understands “not that econ class”", () => {
  const shown = [{ code: "ECON 40320", title: "Labor Economics", item: "Econ elective" }, { code: "THEO 20643", title: "Jesus and Salvation", item: "Theology requirement" }];
  const first = parseHeuristic("an econ elective and one theology");
  expect(parseHeuristic("not that econ class", first, shown).prefs.avoidCourses).toEqual(["ECON 40320"]);
});

describe("reading time rules without the AI", () => {
  it("reads 'no classes after 3' as an end time only", () => {
    const r = parseHeuristic("a science class and a math class, no classes after 3", undefined, []);
    expect(r.prefs.noClassAfter).toBe("1500");
    expect(r.prefs.noClassBefore).toBeUndefined();
  });
  it("still reads 'classes after 11' as a start time", () => {
    expect(parseHeuristic("two econ electives, classes after 11", undefined, []).prefs.noClassBefore).toBe("1100");
  });
});
