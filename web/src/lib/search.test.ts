import { describe, expect, it } from "vitest";
import { displayName, filtersFromParams, formatTime, searchCourses, sectionMatches } from "./search";
import type { Dataset, Section } from "./types";

function section(over: Partial<Section>): Section {
  return {
    term: "202620", crn: "1", code: "ECON 10010", subject: "ECON", number: "10010", section: "01",
    title: "Principles of Microeconomics", credits: 3, credits_max: null, schedule_type: "Class",
    instruction_method: "In-Person or Hybrid", part_of_term: "1", capacity: 30, enrolled: 0,
    seats_available: 30, waitlist_count: 0, waitlist_capacity: 0, open: true, attributes: [],
    cross_list: null, linked: false, link_identifier: null, meetings: [], instructors: [], restrictions: "",
    ...over,
  };
}

const theoAL = section({
  crn: "100", code: "THEO 20643", subject: "THEO", number: "20643", title: "Theology and Film",
  attributes: [{ code: "WKDT", description: "Core Developmental Theology" }, { code: "WKAL", description: "Core Art & Literature" }],
  meetings: [{ days: "TR", start: "1230", end: "1345", building: "DeBartolo", room: "101" }],
  instructors: ["Smith, Jane"],
});
const theoWrit = section({
  crn: "101", code: "THEO 20101", subject: "THEO", number: "20101", title: "Writing Theology",
  attributes: [{ code: "WKDT", description: "Core Developmental Theology" }, { code: "WRIT", description: "Writing Intensive" }],
  meetings: [{ days: "MWF", start: "0820", end: "0910", building: "Malloy", room: "220" }],
});
const econTBA = section({ crn: "102", attributes: [{ code: "WKSS", description: "Core Social Science" }] });

const data: Dataset = {
  source: "test", term: "202620", subjects: [], collected_at: "", courses: {},
  sections: [theoAL, theoWrit, econTBA],
};

describe("multi-attribute search", () => {
  it("requires ALL selected attributes (the thing PATH can't do)", () => {
    const r = searchCourses(data, { attributes: ["WKDT", "WKAL"] });
    expect(r.map((c) => c.code)).toEqual(["THEO 20643"]);
  });
  it("excludes attributes, e.g. no writing intensive", () => {
    const r = searchCourses(data, { attributes: ["WKDT"], excludeAttributes: ["WRIT"] });
    expect(r.map((c) => c.code)).toEqual(["THEO 20643"]);
  });
});

describe("time filters", () => {
  it("drops sections meeting on a no-class day", () => {
    expect(sectionMatches(theoWrit, { noClassDays: ["F"] })).toBe(false);
    expect(sectionMatches(theoAL, { noClassDays: ["F"] })).toBe(true);
  });
  it("respects 'nothing before' times", () => {
    expect(sectionMatches(theoWrit, { startAfter: "1100" })).toBe(false);
    expect(sectionMatches(theoAL, { startAfter: "1100" })).toBe(true);
  });
  it("keeps sections with no posted time (TBA) instead of hiding them", () => {
    expect(sectionMatches(econTBA, { noClassDays: ["F"], startAfter: "1100" })).toBe(true);
  });
});

describe("text search", () => {
  it("matches instructor names in either order", () => {
    expect(sectionMatches(theoAL, { q: "jane smith" })).toBe(true);
    expect(sectionMatches(theoAL, { q: "THEO20643" })).toBe(true);
    expect(sectionMatches(theoWrit, { q: "jane" })).toBe(false);
  });
});

describe("helpers", () => {
  it("formats times and names", () => {
    expect(formatTime("0930")).toBe("9:30am");
    expect(formatTime("1345")).toBe("1:45pm");
    expect(formatTime("1200")).toBe("12:00pm");
    expect(displayName("Doran, Kirk")).toBe("Kirk Doran");
  });
  it("parses URL params", () => {
    const f = filtersFromParams({ attr: "WKDT,WKAL", noday: "F", after: "1100", level: "2,3", open: "1" });
    expect(f.attributes).toEqual(["WKDT", "WKAL"]);
    expect(f.noClassDays).toEqual(["F"]);
    expect(f.levels).toEqual([2, 3]);
    expect(f.openOnly).toBe(true);
  });
});
