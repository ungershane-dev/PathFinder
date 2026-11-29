// Reads course history from the text of a Notre Dame unofficial transcript.
// Runs in the student's browser: the file is never uploaded, and grades/GPA
// are never kept. Only course codes, terms and status survive.

export type CourseStatus = "transfer" | "completed" | "in_progress";

export interface TakenCourse {
  code: string; // "ECON 10010"
  term: string; // "Fall Semester 2025" or "Transfer/AP"
  status: CourseStatus;
  credits: number | null;
}

export interface TranscriptSummary {
  courses: TakenCourse[];
  college: string | null;
  majors: string[];
  firstTerm: string | null;
}

const COURSE_RE = /^\s*([A-Z]{2,5})\s+(\d{5})\b(.*)$/;
const TERM_RE = /Term:\s*((?:Fall|Spring|Summer)\s+(?:Semester|Session)\s+\d{4})/;
const CREDIT_RE = /(\d+\.\d{3})/;
const COLLEGE_RE = /^(College of [A-Za-z &]+?|Mendoza College of Business|Keough School of Global Affairs|School of Architecture|First Year of Studies)\s{2,}(.+?)(?:\s{2,}.*)?$/;

export function parseTranscriptText(lines: string[]): TranscriptSummary {
  let section: CourseStatus | null = null;
  let term: string | null = null;
  let firstTerm: string | null = null;
  let college: string | null = null;
  const majors = new Set<string>();
  const courses: TakenCourse[] = [];
  let expectCollegeLine = false;

  for (const line of lines) {
    if (/TRANSFER CREDIT ACCEPTED/i.test(line)) {
      section = "transfer";
      term = "Transfer/AP";
      continue;
    }
    if (/^\s*INSTITUTION CREDIT/i.test(line)) {
      section = "completed";
      continue;
    }
    if (/COURSE\(S\) IN PROGRESS/i.test(line)) {
      section = "in_progress";
      continue;
    }
    const t = line.match(TERM_RE);
    if (t) {
      term = t[1];
      if (section !== "transfer" && !firstTerm) firstTerm = term;
      continue;
    }
    if (/^\s*College\s{2,}Major/.test(line)) {
      expectCollegeLine = true;
      continue;
    }
    if (expectCollegeLine) {
      expectCollegeLine = false;
      const c = line.trim().match(COLLEGE_RE);
      if (c) {
        college = c[1].trim();
        const major = c[2].trim();
        if (major && major !== "None") {
          majors.clear(); // the latest term's major is the current one
          majors.add(major);
        }
      }
      continue;
    }

    const m = line.match(COURSE_RE);
    if (!m || !section || !term) continue;
    const credits = m[3].match(CREDIT_RE);
    const credit = credits ? parseFloat(credits[1]) : null;
    // A completed row with 0 credits is a no-credit add-on (e.g. a 0-credit practicum)
    if (section === "completed" && credit === 0) continue;
    const code = `${m[1]} ${m[2]}`;
    if (!courses.some((c) => c.code === code && c.term === term)) {
      courses.push({ code, term, status: section, credits: credit });
    }
  }
  return { courses, college, majors: [...majors], firstTerm };
}

/** Group pdf.js text items into visual lines, keeping column gaps as double spaces. */
export function itemsToLines(items: { str: string; x: number; y: number; width: number }[]): string[] {
  const rows: { y: number; parts: typeof items }[] = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const row = rows.find((r) => Math.abs(r.y - it.y) < 2.5);
    if (row) row.parts.push(it);
    else rows.push({ y: it.y, parts: [it] });
  }
  rows.sort((a, b) => b.y - a.y); // PDF y grows upward
  return rows.map((r) => {
    const parts = r.parts.sort((a, b) => a.x - b.x);
    let out = "";
    let lastEnd: number | null = null;
    for (const p of parts) {
      if (lastEnd !== null) out += p.x - lastEnd > 6 ? "   " : p.x - lastEnd > 0.5 ? " " : "";
      out += p.str;
      lastEnd = p.x + p.width;
    }
    return out;
  });
}

/** Which theology core a student still needs, judged from the THEO courses they've taken. */
export function theologyNeeds(courses: TakenCourse[]): string[] | null {
  const theo = courses.filter((c) => c.code.startsWith("THEO "));
  if (!theo.length) return null; // unknown: keep both
  const hasFirst = theo.some((c) => /^THEO 1/.test(c.code));
  const hasSecond = theo.some((c) => /^THEO [2-4]/.test(c.code));
  if (hasFirst && hasSecond) return [];
  if (hasFirst) return ["WKDT"];
  return null;
}
