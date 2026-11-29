import { describe, expect, it } from "vitest";
import { checkEligibility, parseRestrictions, standingFor } from "./restrictions";

const FRESHMAN_ONLY = `Not all restrictions are applicable.
Must be enrolled in one of the following Levels:
Undergraduate(UG)
Must be enrolled in one of the following Classes:
Freshman (01)`;

const ECON_MAJORS = `Must be enrolled in one of the following Fields of Study (Major, Minor or Concentration):
Economics
Internatnl Economics - Arabic
Cannot be enrolled in one of the following Classes:
Freshman (01)`;

const NOT_BBA = `Cannot be enrolled in one of the following Colleges:
Mendoza College of Business (BA)`;

const CDT_ONLY = `Must be enrolled in one of the following Fields of Study (Major, Minor or Concentration):
Computing & Digtl Technologies
Must be enrolled in one of the following Classes:
Special Approvals:
email department`;

describe("parsing", () => {
  it("reads class-year and field restrictions", () => {
    expect(parseRestrictions(FRESHMAN_ONLY).classesMust).toEqual([1]);
    const r = parseRestrictions(ECON_MAJORS);
    expect(r.fieldsMust).toEqual(["Economics", "Internatnl Economics - Arabic"]);
    expect(r.classesNot).toEqual([1]);
    expect(parseRestrictions(NOT_BBA).collegesNot).toEqual(["Mendoza College of Business"]);
    expect(parseRestrictions(CDT_ONLY).needsApproval).toBe(true);
  });
});

describe("eligibility", () => {
  const soph = { standing: 2, college: "College of Arts and Letters", fields: ["Film, Television and Theatre"] };
  it("rules out freshman-only classes for a sophomore", () => {
    expect(checkEligibility(parseRestrictions(FRESHMAN_ONLY), soph)).toEqual({ ok: false, reason: "Only for first-year students" });
  });
  it("flags, but doesn't hide, major-only classes", () => {
    const e = checkEligibility(parseRestrictions(ECON_MAJORS), soph);
    expect(e.ok).toBe(true);
    expect(e.ok && e.caution).toMatch(/Restricted to Economics/);
    expect(checkEligibility(parseRestrictions(ECON_MAJORS), { ...soph, fields: ["Economics"] })).toEqual({ ok: true });
  });
  it("matches NOVO's abbreviated program names", () => {
    const e = checkEligibility(parseRestrictions(CDT_ONLY), { ...soph, fields: ["Computing & Digital Technologies"] });
    expect(e).toEqual({ ok: true, caution: "Needs department approval" });
  });
  it("applies college limits only when the college is known", () => {
    expect(checkEligibility(parseRestrictions(NOT_BBA), { college: "Mendoza College of Business" }).ok).toBe(false);
    expect(checkEligibility(parseRestrictions(NOT_BBA), soph).ok).toBe(true);
    expect(checkEligibility(parseRestrictions(NOT_BBA), {}).ok).toBe(true);
  });
  it("works out class standing for the planned term", () => {
    expect(standingFor("Fall Semester 2025", "202620")).toBe(2); // Spring 2027 -> sophomore
    expect(standingFor("Fall Semester 2025", "202710")).toBe(3); // Fall 2027 -> junior
    expect(standingFor(null, "202620")).toBeUndefined();
  });
});
