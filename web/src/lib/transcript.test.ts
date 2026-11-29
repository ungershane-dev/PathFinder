import { describe, expect, it } from "vitest";
import { itemsToLines, parseTranscriptText, theologyNeeds } from "./transcript";

// Synthetic transcript in the same layout as ND's unofficial transcript (fake student).
const LINES = `University of Notre Dame
Unofficial Academic Transcript
STUDENT INFORMATION
Name
Test Student
TRANSFER CREDIT ACCEPTED BY INSTITUTION
APAH06012024: College Board
Subject        Course                   Title                                    Grade             Credit Hours               Quality Points R
ECON           10092                    Principles of Macroeconomics             AD                3.000                      0.000
MATH           10091                    Calculus I                               AD                4.000                      0.000
INSTITUTION CREDIT
Term: Fall Semester 2025
College                                    Major                                       Academic Standing
College of Arts and Letters                None                                        Good Standing
Subject   Course                 Campus         Level    Title                                Grade        Credit      Quality         R
FTT       20101                  Main           UG       Basics of Film and Television        A            3.000       12.000
THEO      10001                  Main           UG       Foundations of Theology              A-           3.000       11.010
Term: Spring Semester 2026
College                                    Major                                       Academic Standing
College of Arts and Letters                Film, Television and Theatre                Good Standing
ECON      10010                  Main           UG       Principles of Microeconomics A                    3.000       12.000
POLS      13181                  Main           UG       Democracy and                 A                   3.000       12.000
                                                         Representation
Term: Summer Session 2026
SOCO       25001                 Main          UG       Moral Imag &Rsch for Comm S                0.000    0.000
COURSE(S) IN PROGRESS
Term: Fall Semester 2026
College                                   Major
College of Arts and Letters               Film, Television and Theatre
CDT             30010                   Main                    UG       Elements of Computing I            3.000
ECON            30010                   Main                    UG       Intermediate Economic Theory--     3.000`.split("\n");

describe("transcript parser", () => {
  const r = parseTranscriptText(LINES);

  it("finds every course with the right status", () => {
    expect(r.courses.map((c) => `${c.status}:${c.code}`)).toEqual([
      "transfer:ECON 10092",
      "transfer:MATH 10091",
      "completed:FTT 20101",
      "completed:THEO 10001",
      "completed:ECON 10010",
      "completed:POLS 13181",
      "in_progress:CDT 30010",
      "in_progress:ECON 30010",
    ]);
  });
  it("skips 0-credit rows and keeps no grades", () => {
    expect(r.courses.some((c) => c.code === "SOCO 25001")).toBe(false);
    expect(JSON.stringify(r)).not.toMatch(/"A-?"|11\.010|GPA/);
  });
  it("reads college, current major and start term", () => {
    expect(r.college).toBe("College of Arts and Letters");
    expect(r.majors).toEqual(["Film, Television and Theatre"]);
    expect(r.firstTerm).toBe("Fall Semester 2025");
  });
  it("works out which theology is still needed", () => {
    expect(theologyNeeds(r.courses)).toEqual(["WKDT"]);
    expect(theologyNeeds([])).toBeNull();
  });
});

describe("pdf text grouping", () => {
  it("rebuilds lines from positioned text, keeping column gaps", () => {
    const lines = itemsToLines([
      { str: "ECON", x: 10, y: 500, width: 30 },
      { str: "10010", x: 80, y: 500.8, width: 30 },
      { str: "Principles", x: 200, y: 500, width: 50 },
      { str: "of Micro", x: 252, y: 500, width: 40 },
      { str: "Term: Fall Semester 2025", x: 10, y: 520, width: 150 },
    ]);
    expect(lines[0]).toBe("Term: Fall Semester 2025");
    expect(lines[1]).toMatch(/^ECON\s{2,}10010\s{2,}Principles of Micro$/);
    expect(parseTranscriptText(["INSTITUTION CREDIT", lines[0], lines[1]]).courses[0].code).toBe("ECON 10010");
  });
});
