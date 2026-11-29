import "server-only";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { parseRestrictions } from "./restrictions";
import type { Dataset } from "./types";
import type { CatalogPrograms } from "./catalogPrograms";
import { parsePrereqs, type Prereq } from "./prereqs";

const DATA_DIR = path.join(process.cwd(), "data");

let cached: { file: string; data: Dataset } | null = null;

/** Newest sections_<term>.json in /data; falls back to the dev sample. */
function pickFile(): string {
  if (!existsSync(DATA_DIR)) throw new Error("No data/ folder found");
  const files = readdirSync(DATA_DIR)
    .filter((f) => /^sections_\d{6}\.json$/.test(f))
    .sort();
  if (files.length) return path.join(DATA_DIR, files[files.length - 1]);
  return path.join(DATA_DIR, "sections_sample.json");
}

let prereqCache: { data: Dataset; map: Map<string, Prereq> } | null = null;

/** Each course's prerequisite rule this term (null = none, or nothing PathFinder can check). */
export function prereqFor(data: Dataset, code: string): Prereq {
  if (!prereqCache || prereqCache.data !== data) prereqCache = { data, map: new Map() };
  const map = prereqCache.map;
  if (!map.has(code)) map.set(code, parsePrereqs(data.courses[code]?.prerequisites));
  return map.get(code) ?? null;
}

let programsCache: CatalogPrograms | null | undefined;

/** Every major's and minor's requirement lists (data/programs.json), or null if not collected yet. */
export function loadPrograms(): CatalogPrograms | null {
  if (programsCache === undefined) {
    const file = path.join(DATA_DIR, "programs.json");
    programsCache = existsSync(file) ? (JSON.parse(readFileSync(file, "utf-8")) as CatalogPrograms) : null;
  }
  return programsCache;
}

export function loadDataset(): Dataset {
  const file = pickFile();
  if (!cached || cached.file !== file) {
    const data = JSON.parse(readFileSync(file, "utf-8")) as Dataset;
    // Study-abroad sections aren't options for students on campus
    data.sections = data.sections.filter((s) => !s.campus || s.campus === "Main");
    for (const s of data.sections) {
      s.instructors = s.instructors.map(decodeEntities);
      s.rules = parseRestrictions(s.restrictions ?? "");
    }
    groupCrossListed(data);
    cached = { file, data };
  }
  return cached.data;
}

/** Union course codes that share a cross-list group, so they count as one class. */
export function groupCrossListed(data: Dataset) {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    const p = parent.get(x) ?? x;
    if (p === x) return x;
    const root = find(p);
    parent.set(x, root);
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  };
  const byGroup = new Map<string, string>();
  for (const s of data.sections) {
    if (!s.cross_list) continue;
    const g = byGroup.get(s.cross_list);
    if (g) union(g, s.code);
    else byGroup.set(s.cross_list, s.code);
  }
  for (const s of data.sections) s.course_group = find(s.code);
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function termName(code: string): string {
  const year = parseInt(code.slice(0, 4), 10);
  const suffix = code.slice(4);
  if (suffix === "10") return `Fall ${year}`;
  if (suffix === "20") return `Spring ${year + 1}`;
  if (suffix === "00") return `Summer ${year}`;
  return code;
}
