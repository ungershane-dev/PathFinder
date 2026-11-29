import { describe, expect, it } from "vitest";
import { canShare } from "./doublecount";
import { buildSchedules } from "./schedule";
import type { RequestItem } from "./request";
import type { Dataset, Section } from "./types";

const item = (id: string, extra: Partial<RequestItem>): RequestItem => ({
  id,
  label: id,
  count: 1,
  ...extra,
});
const theology = item("theo", { anyAttributes: ["WKFT", "WKDT"] });
const artLit = item("al", { anyAttributes: ["WKAL"] });
const fttElective = item("ftt", { subjects: ["FTT"] });
const econ = item("econ", { kind: "econ_elective", subjects: ["ECON"] });
const econWrit = item("econw", { subjects: ["ECON"], allAttributes: ["WRIT"] });
const writ = item("writ", { anyAttributes: ["WRIT"] });

describe("which requirements one class may cover", () => {
  it("lets a core requirement share with major coursework", () => {
    expect(canShare(artLit, fttElective)).toBe(true);
    expect(canShare(fttElective, artLit)).toBe(true);
  });
  it("never covers two core requirements with one class", () => {
    expect(canShare(theology, artLit)).toBe(false);
  });
  it("never counts one class twice inside majors", () => {
    expect(canShare(econ, fttElective)).toBe(false);
  });
  it("keeps 'two econ electives, one writing intensive' as two classes", () => {
    expect(canShare(econ, econWrit)).toBe(false);
  });
  it("lets a plain writing-intensive request sit on top of anything", () => {
    expect(canShare(writ, econ)).toBe(true);
  });
});

let crn = 9000;
function sec(
  code: string,
  title: string,
  days: string,
  start: string,
  attrs: string[] = [],
): Section {
  const [subject, number] = code.split(" ");
  return {
    term: "202620",
    crn: String(crn++),
    code,
    subject,
    number,
    section: "01",
    title,
    credits: 3,
    credits_max: null,
    schedule_type: "Class",
    instruction_method: "In-Person",
    part_of_term: "1",
    capacity: 30,
    enrolled: 0,
    seats_available: 30,
    waitlist_count: 0,
    waitlist_capacity: 0,
    open: true,
    attributes: attrs.map((code) => ({ code, description: code })),
    cross_list: null,
    linked: false,
    link_identifier: null,
    meetings: [
      {
        days,
        start,
        end: String(Number(start) + 115).padStart(4, "0"),
        building: "Hall",
        room: "1",
      },
    ],
    instructors: ["Prof, A"],
    restrictions: "",
  } as Section;
}

describe("building a schedule with a double-counter", () => {
  const data: Dataset = {
    source: "test",
    term: "202620",
    subjects: [],
    collected_at: "",
    courses: {},
    sections: [
      sec("FTT 30030", "Contemporary Global Cinemas", "MW", "1100", ["WKAL"]),
      sec("FTT 30500", "Screenwriting", "TR", "0930"),
      sec("ENGL 20100", "Poetry", "TR", "1400", ["WKAL"]),
    ],
  };
  const plan = buildSchedules(data, {
    mode: "schedule",
    prefs: {},
    items: [fttElective, artLit],
  });
  it("uses one class for both requirements, leaving room for another", () => {
    const best = plan.options[0];
    expect(best.picks).toHaveLength(1);
    expect(best.picks[0].section.code).toBe("FTT 30030");
    expect(best.picks[0].alsoItemId).toBeDefined();
  });
  it("still offers ordinary two-class schedules as other options", () => {
    expect(plan.options.some((o) => o.picks.length === 2)).toBe(true);
  });
});
