// Which two of a student's requirements one class may honestly cover at once ("double-counters").
// From the catalog's University Requirements: "Many Core requirements can be satisfied by courses taken
// for college or school, major, or minor requirements", and a University Seminar is a designation on a
// core course. Nothing there lets one class cover two core requirements, so PathFinder never does that,
// and it never lets one class count twice inside majors/minors (those limits vary by program).

import type { RequestItem } from "./request";

/** Tags that sit on top of another requirement rather than being one themselves. */
const STACKING = new Set(["WRIT", "USEM"]);
/** University Core "Ways of Knowing" (and Writing & Rhetoric). */
const isCoreCode = (c: string) => c.startsWith("WK") || c === "WRRH";

type Kind = "stacking" | "core" | "college" | "named" | "major";

export function requirementKind(item: RequestItem): Kind {
  if (item.courseCodes?.length) return "named"; // a class the student asked for by name
  // A department, elective, topic or title is major/minor coursework, even with a tag on it
  // ("an econ elective that's writing intensive" is still an econ elective)
  if (
    item.subjects?.length ||
    item.kind ||
    item.topic ||
    item.titleQuery ||
    item.allowedCrns
  )
    return "major";
  const attrs = [...(item.anyAttributes ?? []), ...(item.allAttributes ?? [])];
  if (attrs.length && attrs.every((a) => STACKING.has(a))) return "stacking";
  if (attrs.some(isCoreCode)) return "core";
  if (attrs.length) return "college"; // e.g. Mendoza's Business Broadening
  return "major";
}

/** May one class fill both of these requirements? */
export function canShare(a: RequestItem, b: RequestItem): boolean {
  if (a.id === b.id) return false;
  const ka = requirementKind(a);
  const kb = requirementKind(b);
  if (ka === "stacking" || kb === "stacking") return true;
  if (ka === "core") return kb !== "core";
  if (kb === "core") return true;
  return false; // major + major, named + major, college + college: not counted twice
}
