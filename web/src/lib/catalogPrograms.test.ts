import { describe, expect, it } from "vitest";
import { findPrograms, listedCourses, toAuditProgram, type CatalogPrograms, type CatalogProgram } from "./catalogPrograms";

const prog = (title: string, kind: string, codes: string[][] = []): CatalogProgram => ({
  title,
  url: "https://catalog.nd.edu/x/",
  kind,
  sections: [{ tab: "Requirements", rules: codes.map((c, i) => ({ label: `Rule ${i}`, count: 1, codes: c })) }],
});

const catalog: CatalogPrograms = {
  source: "test",
  collected_at: "",
  programs: {
    bio: prog("Biological Sciences (Major)", "major", [["CHEM 20274"], ["PHYS 20210"]]),
    biomin: prog("Biological Sciences (Minor)", "minor"),
    econ: prog("Economics (Major)", "major"),
    intlecon: prog("International Economics - Arabic (Major)", "major"),
    me: prog("Mechanical Engineering (Major)", "major", [["PHYS 10310"]]),
    ftt: prog("Film, Television, and Theatre (Major)", "major"),
    cs: prog("Computer Science (Major)", "major"),
    theo: prog("Theology (Minor)", "minor"),
  },
};

const titles = (...names: string[]) => findPrograms(names, catalog).map((p) => p.title);

describe("finding a student's programs", () => {
  it("understands everyday names", () => {
    expect(titles("biology")).toEqual(["Biological Sciences (Major)"]);
    expect(titles("Bio")).toEqual(["Biological Sciences (Major)"]);
    expect(titles("MechE")).toEqual(["Mechanical Engineering (Major)"]);
    expect(titles("FTT")).toEqual(["Film, Television, and Theatre (Major)"]);
    expect(titles("CS")).toEqual(["Computer Science (Major)"]);
  });
  it("prefers the plain program over a longer name that contains it", () => {
    expect(titles("econ")).toEqual(["Economics (Major)"]);
  });
  it("picks the minor when the student says minor", () => {
    expect(titles("bio minor")).toEqual(["Biological Sciences (Minor)"]);
    expect(titles("theology")).toEqual(["Theology (Minor)"]);
  });
  it("finds a program picked on the degree plan page by its id", () => {
    expect(titles("cat:me")).toEqual(["Mechanical Engineering (Major)"]);
  });
  it("finds nothing for an unknown name", () => {
    expect(titles("underwater basket weaving")).toEqual([]);
  });
});

it("lists every course a program names, for picking the right version of a class", () => {
  const courses = listedCourses(findPrograms(["biology"], catalog));
  expect(courses.has("PHYS 20210")).toBe(true);
  expect(courses.has("PHYS 10310")).toBe(false);
});

it("turns a catalog program into degree-plan rules, flagging word-only ones", () => {
  const p: CatalogProgram = {
    ...prog("Art History (Major)", "major"),
    sections: [
      {
        tab: "Requirements",
        rules: [
          { label: "Three courses at the 30000-level or higher", count: 3, codes: [], subjects: ["ARHI"], levels: [3, 4] },
          { label: "Two elective courses approved by the director", count: 2, codes: [], manual: true },
        ],
      },
    ],
  };
  const a = toAuditProgram("arhi", p);
  expect(a.id).toBe("cat:arhi");
  expect(a.rules[0].filter).toEqual({ codes: undefined, titleIncludes: undefined, subjects: ["ARHI"], levels: [3, 4] });
  expect(a.rules[1].manual).toBe(true);
  expect(a.rules[1].filter).toEqual({});
});
