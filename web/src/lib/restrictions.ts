// Enrollment restrictions from NOVO ("Must be enrolled in one of the following
// Classes: Freshman (01)"), turned into rules PathFinder can check.

export interface Restrictions {
  classesMust: number[]; // 1 = freshman ... 4 = senior
  classesNot: number[];
  collegesMust: string[];
  collegesNot: string[];
  fieldsMust: string[]; // majors/minors/concentrations, as NOVO names them
  fieldsNot: string[];
  departmentsMust: string[];
  needsApproval: boolean;
}

export interface StudentProfile {
  standing?: number; // 1-4 for the term being planned
  college?: string; // "College of Arts and Letters"
  fields?: string[]; // majors/minors, e.g. ["Film, Television and Theatre", "Economics"]
}

const CLASS_NAMES: [RegExp, number][] = [
  [/^Freshman/i, 1],
  [/^Sophomore/i, 2],
  [/^Junior/i, 3],
  [/^Senior/i, 4],
];

function cleanName(line: string): string {
  return line.replace(/\s*\([A-Z0-9]{1,4}\)\s*$/, "").replace(/\s+/g, " ").trim();
}

export function parseRestrictions(text: string): Restrictions {
  const r: Restrictions = {
    classesMust: [], classesNot: [], collegesMust: [], collegesNot: [],
    fieldsMust: [], fieldsNot: [], departmentsMust: [], needsApproval: false,
  };
  let bucket: string[] | number[] | null = null;
  let isClass = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || /^Not all restrictions/i.test(line)) continue;
    const head = line.match(/^(Must|Cannot) be enrolled in one of the following (\w[\w ()/,]*?):$/);
    if (head) {
      const must = head[1] === "Must";
      const kind = head[2].toLowerCase();
      isClass = kind === "classes";
      bucket =
        kind === "classes" ? (must ? r.classesMust : r.classesNot)
        : kind === "colleges" ? (must ? r.collegesMust : r.collegesNot)
        : kind.startsWith("fields of study") ? (must ? r.fieldsMust : r.fieldsNot)
        : kind === "departments" && must ? r.departmentsMust
        : null;
      continue;
    }
    if (/special approval|for approval|email department|app req/i.test(line)) {
      r.needsApproval = true;
      continue;
    }
    if (!bucket) continue;
    if (isClass) {
      const n = CLASS_NAMES.find(([re]) => re.test(line))?.[1];
      if (n && !(bucket as number[]).includes(n)) (bucket as number[]).push(n);
    } else {
      (bucket as string[]).push(cleanName(line));
    }
  }
  return r;
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z]/g, "");

function fieldMatches(studentField: string, restricted: string): boolean {
  // NOVO abbreviates ("Computing & Digtl Technologies"); compare loosely
  const a = norm(studentField);
  const b = norm(restricted);
  if (a === b || a.startsWith(b) || b.startsWith(a)) return true;
  const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3);
  const wa = words(studentField);
  const wb = words(restricted);
  // An abbreviation keeps the first letter and the rest in order ("digtl" in "digital")
  const abbrev = (short: string, long: string) => {
    if (short[0] !== long[0]) return false;
    let i = 0;
    for (const ch of long) if (ch === short[i]) i++;
    return i === short.length;
  };
  return wb.length > 0 && wb.every((w) => wa.some((x) => abbrev(w, x) || abbrev(x, w)));
}

export type Eligibility =
  | { ok: true; caution?: string }
  | { ok: false; reason: string };

/**
 * Hard "no" only when we're sure (class year, college). Major/minor limits are a
 * caution, because minors don't appear on transcripts.
 */
export function checkEligibility(r: Restrictions, p: StudentProfile): Eligibility {
  if (p.standing) {
    if (r.classesMust.length && !r.classesMust.includes(p.standing)) {
      return { ok: false, reason: `Only for ${r.classesMust.map(className).join(" and ")} students` };
    }
    if (r.classesNot.includes(p.standing)) return { ok: false, reason: `Not open to ${className(p.standing)} students` };
  }
  if (p.college) {
    if (r.collegesMust.length && !r.collegesMust.some((c) => norm(c) === norm(p.college!))) {
      return { ok: false, reason: `Only for students in ${r.collegesMust.join(" or ")}` };
    }
    if (r.collegesNot.some((c) => norm(c) === norm(p.college!))) return { ok: false, reason: `Not open to ${p.college} students` };
  }
  if (r.fieldsMust.length) {
    const fits = (p.fields ?? []).some((f) => r.fieldsMust.some((m) => fieldMatches(f, m)));
    if (!fits) return { ok: true, caution: `Restricted to ${short(r.fieldsMust)}` };
  }
  if (r.fieldsNot.length && (p.fields ?? []).some((f) => r.fieldsNot.some((m) => fieldMatches(f, m)))) {
    return { ok: false, reason: `Not open to ${short(r.fieldsNot)} students` };
  }
  if (r.needsApproval) return { ok: true, caution: "Needs department approval" };
  return { ok: true };
}

function short(list: string[]): string {
  return list.length > 2 ? `${list.slice(0, 2).join(", ")} and others` : list.join(" or ");
}

function className(n: number): string {
  return ["", "first-year", "sophomore", "junior", "senior"][n] ?? `year ${n}`;
}

/** Class standing in the term being planned, from the first term on the transcript. */
export function standingFor(firstTerm: string | null | undefined, planTermCode: string): number | undefined {
  const m = firstTerm?.match(/(Fall|Spring)\D+(\d{4})/);
  if (!m) return undefined;
  const startYear = m[1] === "Fall" ? parseInt(m[2], 10) : parseInt(m[2], 10) - 1;
  const year = parseInt(planTermCode.slice(0, 4), 10); // 202620 -> academic year starting 2026
  return Math.min(4, Math.max(1, year - startYear + 1));
}
