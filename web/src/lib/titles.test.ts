import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { titlesInMessage } from "./titles";
import type { Dataset } from "./types";

const data = JSON.parse(readFileSync("data/sections_202620.json", "utf-8")) as Dataset;
const find = (msg: string) => titlesInMessage(msg, data.sections);

describe("finding real class titles in what the student typed", () => {
  it("reads 'god and business' as the one class, regular sections only", () => {
    const [m] = find("i know i need to take god and business, and two econ electives");
    expect(m.title).toBe("God and Business?");
    expect(m.codes).toEqual(["BES 20702", "CST 20702", "THEO 20677"]);
    expect(m.negated).toBe(false);
  });
  it("includes the honors version when the student says honors", () => {
    expect(find("honors god and business please")[0].codes).toContain("BES 20687");
  });
  it("notices a no: 'but not foundations of marketing'", () => {
    const m = find("2 marketing electives but not foundations of marketing").find((x) => x.title === "Foundations of Marketing");
    expect(m?.negated).toBe(true);
    expect(m?.codes).toContain("MARK 20100");
  });
  it("notices other ways of saying no", () => {
    for (const msg of ["I don't want Foundations of Marketing", "anything except foundations of marketing", "skip foundations of marketing"])
      expect(find(msg).find((x) => x.title === "Foundations of Marketing")?.negated).toBe(true);
  });
  it("keeps the longer title when a shorter one sits inside it (Global Cinema II)", () => {
    expect(find("i need global cinema ii").map((m) => m.title)).toEqual(["Global Cinema II"]);
  });
  it("finds nothing in an everyday request", () => {
    for (const msg of [
      "two econ electives, one FTT class and a theology, nothing before 11",
      "later classes, no fridays, a finance elective about banking",
      "I'm a biology major and I need physics and gen chem II",
    ])
      expect(find(msg)).toEqual([]);
  });
});
