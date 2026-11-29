import type { Attribute, CourseResult, Dataset, SearchFilters, Section } from "./types";

/** University core requirement attributes, in the order students think about them. */
export const CORE_ATTRIBUTES: Record<string, string> = {
  WRRH: "Writing & Rhetoric",
  USEM: "University Seminar",
  WKFT: "Foundational Theology",
  WKDT: "Developmental Theology",
  WKFP: "1st Philosophy",
  WKSP: "2nd Philosophy",
  WKCD: "Catholicism & the Disciplines",
  WKAL: "Art & Literature",
  WKHI: "History",
  WKSS: "Social Science",
  WKST: "Science & Technology",
  WKQR: "Quantitative Reasoning",
  WKLC: "Advanced Language & Culture",
  WKIN: "Integration",
  WRIT: "Writing Intensive",
  BBRD: "Business Broadening",
};

const DAY_NAMES: Record<string, string> = { M: "Mon", T: "Tue", W: "Wed", R: "Thu", F: "Fri", S: "Sat", U: "Sun" };

export function formatTime(hhmm: string | null): string {
  if (!hhmm || hhmm.length < 3) return "";
  const h = parseInt(hhmm.slice(0, -2), 10);
  const m = hhmm.slice(-2);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m}${suffix}`;
}

export function formatDays(days: string): string {
  return days
    .split("")
    .map((d) => DAY_NAMES[d] ?? d)
    .join("/");
}

/** "Doran, Kirk" -> "Kirk Doran" */
export function displayName(name: string): string {
  const [last, first] = name.split(",").map((p) => p.trim());
  return first ? `${first} ${last}` : name;
}

/**
 * Opens this exact section in PATH Class Search, where "Add to Plan" lives.
 * PATH lives at classsearch.nd.edu (catalog.nd.edu/course-search is an older copy
 * whose search doesn't work). Confirmed working with a real student session.
 */
export const PATH_BASE = "https://classsearch.nd.edu/";

export function pathSectionUrl(term: string, crn: string): string {
  return `${PATH_BASE}?details&srcdb=${encodeURIComponent(term)}&crn=${encodeURIComponent(crn)}`;
}

/** Link to RateMyProfessors' own search for this instructor. We never copy RMP data. */
export function rmpSearchUrl(name: string): string {
  return `https://www.ratemyprofessors.com/search/professors?q=${encodeURIComponent(`${displayName(name)}`)}`;
}

function hasTimes(s: Section): boolean {
  return s.meetings.some((m) => m.days && m.start && m.end);
}

export function sectionMatches(s: Section, f: SearchFilters): boolean {
  const codes = new Set(s.attributes.map((a) => a.code));

  if (f.subjects?.length && !f.subjects.includes(s.subject)) return false;
  if (f.attributes?.length && !f.attributes.every((a) => codes.has(a))) return false;
  if (f.excludeAttributes?.length && f.excludeAttributes.some((a) => codes.has(a))) return false;

  if (f.levels?.length) {
    const level = parseInt(s.number.charAt(0), 10);
    if (!f.levels.includes(level)) return false;
  }
  if (f.openOnly && s.seats_available !== null && s.seats_available <= 0) return false;
  if (f.inPersonOnly && s.instruction_method && /online/i.test(s.instruction_method)) return false;

  // Time filters only reject sections whose times we KNOW break the rule.
  // Sections with no posted time ("TBA") are kept and shown as TBA.
  if (hasTimes(s)) {
    for (const m of s.meetings) {
      if (!m.days || !m.start || !m.end) continue;
      if (f.noClassDays?.some((d) => m.days.includes(d))) return false;
      if (f.startAfter && m.start < f.startAfter) return false;
      if (f.endBefore && m.end > f.endBefore) return false;
    }
  }

  if (f.q?.trim()) {
    const needle = f.q.trim().toLowerCase();
    const haystack = [
      s.code,
      s.code.replace(" ", ""),
      s.title,
      ...s.instructors,
      ...s.instructors.map(displayName),
      ...s.attributes.map((a) => a.description),
    ]
      .join(" | ")
      .toLowerCase();
    if (!needle.split(/\s+/).every((word) => haystack.includes(word))) return false;
  }
  return true;
}

/** Filter sections, then group them by course. */
export function searchCourses(data: Dataset, f: SearchFilters): CourseResult[] {
  const byCourse = new Map<string, CourseResult>();
  for (const s of data.sections) {
    if (!sectionMatches(s, f)) continue;
    let course = byCourse.get(s.code);
    if (!course) {
      const info = data.courses[s.code];
      course = {
        code: s.code,
        title: s.title,
        subject: s.subject,
        credits: s.credits,
        attributes: [],
        description: info?.description ?? "",
        prerequisites: info?.prerequisites ?? "",
        sections: [],
      };
      byCourse.set(s.code, course);
    }
    course.sections.push(s);
  }
  // Course-level attributes = union across matching sections
  for (const course of byCourse.values()) {
    const seen = new Map<string, Attribute>();
    for (const s of course.sections) for (const a of s.attributes) seen.set(a.code, a);
    course.attributes = [...seen.values()];
  }
  return [...byCourse.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** All attributes present in the data, with how many sections carry each one. */
export function attributeCatalog(data: Dataset): { code: string; description: string; count: number }[] {
  const counts = new Map<string, { code: string; description: string; count: number }>();
  for (const s of data.sections) {
    for (const a of s.attributes) {
      const entry = counts.get(a.code) ?? { code: a.code, description: a.description, count: 0 };
      entry.count += 1;
      counts.set(a.code, entry);
    }
  }
  return [...counts.values()]
    .filter((a) => !a.code.startsWith("Z")) // Z* codes are administrative (e.g. ZTST final exam)
    .sort((a, b) => a.description.localeCompare(b.description));
}

/** Parse URL search params into filters (keeps searches shareable as links). */
export function filtersFromParams(p: Record<string, string | string[] | undefined>): SearchFilters {
  const list = (key: string) => {
    const v = p[key];
    if (!v) return [];
    return (Array.isArray(v) ? v : v.split(",")).map((x) => x.trim()).filter(Boolean);
  };
  const one = (key: string) => {
    const v = p[key];
    return (Array.isArray(v) ? v[0] : v) || undefined;
  };
  return {
    q: one("q"),
    subjects: list("subject"),
    attributes: list("attr"),
    excludeAttributes: list("notattr"),
    noClassDays: list("noday"),
    startAfter: one("after"),
    endBefore: one("before"),
    levels: list("level").map(Number).filter((n) => n >= 1 && n <= 5),
    openOnly: one("open") === "1",
    inPersonOnly: one("inperson") === "1",
  };
}
