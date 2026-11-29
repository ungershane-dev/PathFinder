import { describe, expect, it } from "vitest";
import { parsePrereqs, prereqsMet } from "./prereqs";

const novo = (...lines: string[]) =>
  ["Catalog Prerequisites", "And/Or", "Test", "Score", "Subject", "Course Number", "Level", "Grade", ...lines].join("\n");

// Physics for Life Sciences II, as NOVO writes it
const PHYS_20220 = novo(
  "(", "Physics", "10310", "Or", "Physics", "20210", ")",
  "And",
  "(", "Mathematics", "10360", "Or", "Mathematics", "10560", ")",
);

describe("reading prerequisites", () => {
  it("turns department names into codes, keeping and/or", () => {
    expect(parsePrereqs(PHYS_20220)).toEqual({
      all: [{ any: ["PHYS 10310", "PHYS 20210"] }, { any: ["MATH 10360", "MATH 10560"] }],
    });
  });
  it("has nothing to require when NOVO has no information", () => {
    expect(parsePrereqs("Catalog Prerequisites\nNo prerequisite information available.")).toBeNull();
  });
  it("counts a choice met when one option can't be checked (a placement test)", () => {
    expect(parsePrereqs(novo("Mathematics", "10550", "Or", "Calculus Readiness Test", "3"))).toBeNull();
  });
  it("ignores parts it can't check but keeps the rest", () => {
    expect(parsePrereqs(novo("Unknown Dept", "10100", "And", "Finance", "20150"))).toBe("FIN 20150");
  });
});

describe("checking a student's record", () => {
  const rule = parsePrereqs(PHYS_20220);
  const has = (...codes: string[]) => (c: string) => codes.includes(c);
  it("is met with one course from each group", () => {
    expect(prereqsMet(rule, has("PHYS 20210", "MATH 10560"))).toBe(true);
  });
  it("is not met when a group is missing", () => {
    expect(prereqsMet(rule, has("PHYS 20210"))).toBe(false);
  });
  it("is always met with nothing to check", () => {
    expect(prereqsMet(null, has())).toBe(true);
  });
});
