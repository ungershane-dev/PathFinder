import { describe, expect, it } from "vitest";
import { auditProgram, matchesFilter, nextTerms, outline, type CourseFacts } from "./audit";
import { programById } from "./programs";
import type { TakenCourse } from "./transcript";

// Synthetic student (not a real transcript)
const taken: TakenCourse[] = [
  { code: "MATH 10360", term: "Spring Semester 2026", status: "completed", credits: 4 },
  { code: "ECON 10010", term: "Spring Semester 2026", status: "completed", credits: 3 },
  { code: "ECON 10092", term: "Transfer/AP", status: "transfer", credits: 3 },
  { code: "ECON 30010", term: "Fall Semester 2026", status: "in_progress", credits: 3 },
  { code: "ECON 30340", term: "Fall Semester 2026", status: "in_progress", credits: 4 },
  { code: "ECON 43570", term: "Spring Semester 2026", status: "completed", credits: 3 },
  { code: "ECON 30000", term: "Spring Semester 2026", status: "completed", credits: 2 },
  { code: "FTT 20101", term: "Fall Semester 2025", status: "completed", credits: 3 },
  { code: "FTT 30410", term: "Spring Semester 2026", status: "completed", credits: 3 },
  { code: "FTT 30202", term: "Fall Semester 2026", status: "in_progress", credits: 3 },
  { code: "THEO 10001", term: "Fall Semester 2025", status: "completed", credits: 3 },
  { code: "POLS 13181", term: "Spring Semester 2026", status: "completed", credits: 3 },
  { code: "HIST 20356", term: "Fall Semester 2025", status: "completed", credits: 3 },
  { code: "WR 13100", term: "Transfer/AP", status: "transfer", credits: 3 },
];

const FACTS: Record<string, CourseFacts> = {
  "FTT 30202": { title: "Global Cinema II", credits: 3, attributes: ["WKAL"] },
  "FTT 30201": { title: "Global Cinema I", credits: 3, attributes: ["WKAL"] },
  "THEO 10001": { title: "Foundations of Theology", credits: 3, attributes: ["WKFT"] },
  "POLS 13181": { title: "Democracy and Representation", credits: 3, attributes: ["WKSS"] },
  "HIST 20356": { title: "The First World War", credits: 3, attributes: ["WKHI", "WKAL"] },
  "MATH 10360": { title: "Calculus B", credits: 4, attributes: ["WKQR"] },
  "ECON 10010": { title: "Principles of Microeconomics", credits: 3, attributes: ["WKSS"] },
};
const facts = (c: string) => FACTS[c] ?? { attributes: [] };

describe("filters", () => {
  it("doesn't confuse Global Cinema I with II", () => {
    const f = { titleIncludes: ["Global Cinema I"] };
    expect(matchesFilter("FTT 30201", FACTS["FTT 30201"], f)).toBe(true);
    expect(matchesFilter("FTT 30202", FACTS["FTT 30202"], f)).toBe(false);
  });
  it("infers University Seminar from the course number", () => {
    expect(matchesFilter("POLS 13181", FACTS["POLS 13181"], { attributes: ["USEM"] })).toBe(true);
  });
});

describe("economics audit", () => {
  const r = auditProgram(programById("econ")!, taken, facts);
  const byId = Object.fromEntries(r.rules.map((x) => [x.rule.id, x]));

  it("credits AP macro and calculus", () => {
    expect(byId.macro.state).toBe("done");
    expect(byId.macro.matched[0].code).toBe("ECON 10092");
    expect(byId.calc.state).toBe("done");
  });
  it("marks current courses as in progress", () => {
    expect(byId["int-micro"].state).toBe("in_progress");
    expect(byId.stats.state).toBe("in_progress");
  });
  it("never counts ECON 30000 or core courses as electives", () => {
    const codes = byId.electives.matched.map((m) => m.code);
    expect(codes).toEqual(["ECON 43570"]);
    expect(byId.electives.remaining).toBe(3);
  });
  it("lets a 43xxx seminar count for writing and senior level too", () => {
    expect(byId.writing.state).toBe("done");
    expect(byId.senior.matched.map((m) => m.code)).toEqual(["ECON 43570"]);
  });
  it("lists what's still missing", () => {
    expect(byId["int-macro"].state).toBe("missing");
    expect(byId.metrics.state).toBe("missing");
  });
});

describe("core audit", () => {
  const r = auditProgram(programById("core")!, taken, facts);
  const byId = Object.fromEntries(r.rules.map((x) => [x.rule.id, x]));
  it("assigns each course to one requirement where it's needed", () => {
    expect(byId.ft.state).toBe("done");
    expect(byId.dt.state).toBe("missing");
    expect(byId.wrrh.state).toBe("done");
    expect(byId.usem.state).toBe("done"); // shareable: POLS 13181 also counts as social science
    // HIST 20356 (History + Art & Lit) and ECON 10010/POLS 13181 (Social Science) spread across rules
    const used = ["al", "hiss", "in"].flatMap((k) => byId[k].matched.map((m) => m.code));
    expect(new Set(used).size).toBe(used.length);
    // Best assignment uses completed courses: History -> Art & Lit, POLS/ECON -> the other two
    expect(["al", "hiss", "in"].map((k) => byId[k].state)).toEqual(["done", "done", "done"]);
  });
});

describe("semester outline", () => {
  it("lists the terms after the current one", () => {
    expect(nextTerms("Fall Semester 2026", 2029, "Spring")).toEqual([
      "Spring 2027", "Fall 2027", "Spring 2028", "Fall 2028", "Spring 2029",
    ]);
  });
  it("spreads what's left and puts senior-level work later", () => {
    const res = [auditProgram(programById("econ")!, taken, facts)];
    const o = outline(res, ["Spring 2027", "Fall 2027", "Spring 2028", "Fall 2028", "Spring 2029"]);
    expect(o.totalRemaining).toBe(5); // int macro, econometrics, 3 electives
    expect(o.semesters[0].slots.some((s) => s.label.startsWith("Intermediate Macro"))).toBe(true);
    expect(o.risk).toBeNull();
  });
  it("warns when there isn't enough time", () => {
    const res = [auditProgram(programById("econ")!, taken, facts), auditProgram(programById("fin")!, [], facts)];
    const o = outline(res, ["Spring 2027"], 5);
    expect(o.risk).toMatch(/Talk to your advisor/);
  });
});
