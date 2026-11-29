import { describe, expect, it } from "vitest";
import { itemMatches, parseHeuristic, type RequestItem } from "./request";
import { gatherTopicCandidates, literalTopicMatches } from "./topic";
import type { Dataset, Section } from "./types";

let crn = 5000;
function sec(code: string, title: string, over: Partial<Section> = {}): Section {
  const [subject, number] = code.split(" ");
  return {
    term: "202620", crn: String(crn++), code, subject, number, section: "01", title,
    credits: 3, credits_max: null, schedule_type: "Class", instruction_method: "In-Person", part_of_term: "1",
    capacity: 30, enrolled: 0, seats_available: 30, waitlist_count: 0, waitlist_capacity: 0, open: true,
    attributes: [], cross_list: null, linked: false, link_identifier: null,
    meetings: [{ days: "MW", start: "1100", end: "1215", building: "Hall", room: "1" }],
    instructors: ["Prof, A"], restrictions: "", ...over,
  };
}

const data: Dataset = {
  source: "test", term: "202620", subjects: [], collected_at: "", courses: {},
  sections: [
    sec("CHEM 10122", "General Chemistry: Fundamental Principles and Biological Processes"),
    sec("CHEM 20274", "Chemistry Across the Periodic Table"),
    sec("CHEM 30338", "Physical Biochemistry"),
    sec("CHEM 40420", "Principles of Biochemistry"),
    sec("CHEM 31341", "Fundamentals of Biochemistry Laboratory", { credits: 1 }),
    sec("CHEM 48500", "Research Thesis in Chemistry and Biochemistry"),
    sec("PHYS 10310", "Engineering Physics I: Mechanics"),
    sec("PHYS 20210", "Physics for Life Sciences I"),
    sec("PHYS 50455", "Introduction to Quantum Computing"),
  ],
};

const topicItem = (topic: string, extra: Partial<RequestItem> = {}): RequestItem => ({ id: "t", label: "t", count: 1, topic, ...extra });
const titles = (topic: string, extra: Partial<RequestItem> = {}) =>
  literalTopicMatches(gatherTopicCandidates(data, topicItem(topic, extra)), topic).map((c) => c.title);

describe("topic title matching", () => {
  it("needs every word, so Gen Chem II doesn't match Gen Chem I", () => {
    expect(titles("general chemistry II")).toEqual([]);
  });
  it("finds every version a short name could mean, so the major can decide", () => {
    expect(titles("physics I", { subjects: ["PHYS"] }).sort()).toEqual(["Engineering Physics I: Mechanics", "Physics for Life Sciences I"]);
  });
  it("finds biochemistry in any department, skipping labs and theses", () => {
    expect(titles("biochemistry").sort()).toEqual(["Physical Biochemistry", "Principles of Biochemistry"]);
  });
});

describe("graduate-level courses", () => {
  const quantum = data.sections.find((s) => s.code === "PHYS 50455")!;
  it("aren't offered for a plain subject request", () => {
    expect(itemMatches(quantum, { id: "p", label: "Physics", count: 1, subjects: ["PHYS"] })).toBe(false);
  });
  it("are offered when the student asks for that level", () => {
    expect(itemMatches(quantum, { id: "p", label: "Physics", count: 1, subjects: ["PHYS"], levels: [5] })).toBe(true);
  });
});

it("keeps classes the student pasted as already taken through a follow-up", () => {
  const first = { ...parseHeuristic("two econ electives"), taken: ["ECON 10010"] };
  expect(parseHeuristic("no fridays", first).taken).toEqual(["ECON 10010"]);
});

it("keeps the student's major through a follow-up", () => {
  const first = { ...parseHeuristic("two econ electives"), majors: ["Biology"] };
  expect(parseHeuristic("no fridays", first).majors).toEqual(["Biology"]);
  expect(parseHeuristic("swap out ECON 40100", first, [{ code: "ECON 40100", title: "X", item: "Econ elective" }]).majors).toEqual(["Biology"]);
});
