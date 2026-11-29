// Every Notre Dame major and minor's requirement lists, read from the public catalog by
// collector/collect_programs.py into data/programs.json. Pure functions: code decides, never the AI.

import type { Program, Rule } from "./programs";

export interface CatalogRule {
  label: string;
  count: number;
  codes: string[]; // any of these exact courses
  titles?: string[]; // or: a course with this title (when the catalog names it without a number)
  subjects?: string[]; // or: any course in these departments...
  levels?: number[]; // ...at these levels (first digit of the course number)
  note?: string;
  group?: string; // the catalog heading it sits under ("Core II: Genetics")
  manual?: boolean; // written only in words; shown, not checked
}

export interface CatalogProgram {
  title: string; // "Biological Sciences (Major)"
  url: string;
  kind: string; // "major" | "minor" | "supplementary major" | "concentration"
  sections: { tab: string; rules: CatalogRule[] }[];
  fromProse?: boolean;
  college?: string; // key of the college page whose shared requirements also apply (Engineering's first year) // the catalog writes these requirements as paragraphs; read as best we can
}

export interface CatalogPrograms {
  source: string;
  collected_at: string;
  programs: Record<string, CatalogProgram>;
}

// What students call their programs -> words in the catalog's official names
const ALIASES: [RegExp, string][] = [
  [/\bbio(logy)?\b/g, "biological sciences"],
  [/\bbiochem\b/g, "biochemistry"],
  [/\bchem\b/g, "chemistry"],
  [
    /\bchem(ical)? ?e(ng)?\b|\bchemical engineering\b/g,
    "chemical biomolecular engineering",
  ],
  [/\bmech ?e\b|\bmechanical\b(?! engineering)/g, "mechanical engineering"],
  [/\bcivil\b(?! engineering)/g, "civil engineering"],
  [/\bee\b/g, "electrical engineering"],
  [/\bcs\b|\bcomp ?sci\b|\bcse\b/g, "computer science"],
  [/\bcompe\b/g, "computer engineering"],
  [/\bftt\b|\bfilm\b(?! television)/g, "film television theatre"],
  [/\becon\b/g, "economics"],
  [/\bpoli ?sci\b|\bpolitics\b|\bgov(ernment)?\b/g, "political science"],
  [/\bpsych\b/g, "psychology"],
  [/\bmath\b/g, "mathematics"],
  [/\bneuro\b/g, "neuroscience"],
  [/\bphil\b/g, "philosophy"],
  [/\btheo\b/g, "theology"],
  [/\bstats?\b/g, "statistics"],
  [/\bacct\b/g, "accountancy"],
  [/\baccounting\b/g, "accountancy"],
  [/\bfin\b/g, "finance"],
  [/\bmarketing\b/g, "marketing"],
  [/\bbusiness analytics\b|\bitao\b/g, "business analytics"],
  [/\bsts\b/g, "science technology values"],
  [/\bcdt\b/g, "computing digital technologies"],
  [/\bpre ?med\b|\bpre ?health\b/g, "science prehealth"],
  [/\bpls\b/g, "program liberal studies"],
  [/\bgsc\b/g, "gender studies"],
];

const STOP = new Set([
  "major",
  "minor",
  "in",
  "the",
  "and",
  "of",
  "a",
  "an",
  "ba",
  "bs",
  "bba",
  "bfa",
  "degree",
  "double",
  "program",
  "studies",
]);

function words(s: string): string[] {
  let t = s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ");
  for (const [re, to] of ALIASES) t = t.replace(re, to);
  return t.split(/\s+/).filter((w) => w && !STOP.has(w));
}

/** "bio" -> Biological Sciences (Major); "theology minor" -> Theology (Minor). Best match per name, if any. */
export function findPrograms(
  names: string[],
  catalog: CatalogPrograms | null,
): CatalogProgram[] {
  if (!catalog) return [];
  const all = Object.values(catalog.programs).filter((p) => p.kind !== "college");
  const found: CatalogProgram[] = [];
  for (const name of names) {
    // A program picked on the degree plan page: "cat:<key>" or "cat:<key>#<tab>"
    if (name.startsWith("cat:")) {
      const p = catalog.programs[name.slice(4).split("#")[0]];
      if (p && !found.includes(p)) found.push(p);
      continue;
    }
    const wantMinor = /\bminor\b/i.test(name);
    const q = words(name);
    if (!q.length) continue;
    let best: { p: CatalogProgram; score: number } | null = null;
    for (const p of all) {
      const t = words(
        p.title.replace(/\((major|minor|supplementary major)\)/gi, ""),
      );
      if (
        !q.every((w) =>
          t.some((tw) => tw === w || (w.length >= 4 && tw.startsWith(w))),
        )
      )
        continue;
      const kindFit = wantMinor ? p.kind === "minor" : p.kind === "major";
      // Prefer the right kind, then the closest name ("Economics" over "International Economics - Arabic")
      const score =
        (kindFit ? 100 : p.kind === "supplementary major" ? 0 : 50) -
        (t.length - q.length) * 5;
      if (!best || score > best.score) best = { p, score };
    }
    if (best && !found.includes(best.p)) found.push(best.p);
  }
  return found;
}

/** Every course a program names in its requirement lists (core courses and listed choices),
 * by code ("PHYS 20210") and, when the catalog gives only a name, by lowercased title. */
export function listedCourses(programs: CatalogProgram[], catalog?: CatalogPrograms | null): Map<string, CatalogProgram> {
  const out = new Map<string, CatalogProgram>();
  const colleges = programs.map((p) => (p.college ? catalog?.programs[p.college] : undefined));
  const all = [...programs, ...colleges.filter((c): c is CatalogProgram => Boolean(c))];
  all.forEach((p, i) => {
    // A college's shared courses are credited to the student's own program ("the Mechanical Engineering major lists")
    const owner = i < programs.length ? p : programs[colleges.indexOf(p)];
    for (const s of p.sections)
      for (const r of s.rules)
        for (const c of [...r.codes, ...(r.titles ?? []).map((t) => t.toLowerCase())]) if (!out.has(c)) out.set(c, owner);
  });
  return out;
}

/** "Biological Sciences (Major)" -> "Biological Sciences" */
export const programName = (p: CatalogProgram) =>
  p.title.replace(/\s*\((major|minor|supplementary major)\)\s*$/i, "");

/** Catalog id for the degree plan page: "cat:science__biological-sciences__biological-sciences-bs" */
export const CATALOG_PREFIX = "cat:";

/** A catalog program in the shape the degree audit (audit.ts) checks. */
export function toAuditProgram(
  key: string,
  p: CatalogProgram,
  tab?: string,
): Program {
  const sections = tab ? p.sections.filter((s) => s.tab === tab) : p.sections;
  const rules: Rule[] = [];
  sections.forEach((s, si) =>
    s.rules.forEach((r, ri) => {
      const label =
        r.group &&
        r.manual === undefined &&
        r.codes.length > 1 &&
        !r.label.includes(r.group)
          ? `${r.group}: ${r.label}`
          : r.label;
      rules.push({
        id: `${si}-${ri}`,
        label,
        count: r.count,
        filter: r.manual
          ? {}
          : {
              codes: r.codes.length ? r.codes : undefined,
              titleIncludes: r.titles,
              subjects: r.subjects,
              levels: r.levels,
            },
        note: r.manual
          ? [
              r.note,
              "PathFinder can't check this one automatically; see the catalog.",
            ]
              .filter(Boolean)
              .join(" ")
          : r.note,
        manual: r.manual || undefined,
      });
    }),
  );
  return {
    id: CATALOG_PREFIX + key + (tab ? `#${tab}` : ""),
    name: tab && p.sections.length > 1 ? `${p.title}, ${tab}` : p.title,
    kind: p.kind === "minor" ? "minor" : "major",
    source: p.url,
    rules,
    notes: p.fromProse
      ? [
          "The catalog writes this program's requirements as paragraphs, so PathFinder read them as best it can. Double-check with the catalog page.",
        ]
      : undefined,
  };
}
