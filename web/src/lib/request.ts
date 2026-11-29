// The structured version of what a student typed. The AI (or the fallback
// parser) only produces this object; code does everything else.

import { CORE_ATTRIBUTES } from "./search";
import type { Section } from "./types";

export interface RequestItem {
  id: string;
  label: string; // what the student sees, e.g. "Econ elective"
  count: number; // how many different courses of this kind
  subjects?: string[]; // course must be in one of these subjects
  excludeSubjects?: string[]; // course must NOT be in any of these subjects (e.g. "not finance or accounting")
  anyAttributes?: string[]; // must have at least one of these
  allAttributes?: string[]; // must have all of these
  levels?: number[]; // first digit of course number
  excludeCodes?: string[]; // courses that never count for this item
  courseCodes?: string[]; // a specific course, e.g. "CDT 10010"
  titleQuery?: string; // a course named by title, e.g. "writing the half hour comedy"; combines with other rules (AND), it doesn't replace them
  kind?: "econ_elective" | "fin_elective" | "ftt_elective" | "cdt_elective";
  topic?: string; // a theme the student described ("banking") rather than named exactly; resolved to allowedCrns by a second AI pass over the real course list
  allowedCrns?: string[]; // set after resolving a topic: only these exact sections count (an empty array means the topic pass found nothing that fit). CRN-level so a multi-topic course (e.g. a seminar) can be narrowed to the one section that fits.
  topicNote?: string; // explanation shown to the student when the topic pass found no strong fit
}

export interface Preferences {
  startAfter?: string; // "1100": soft, prefer nothing earlier (nudges ranking only)
  endBefore?: string; // "1700": soft, prefer done by
  noClassBefore?: string; // "1100": hard rule, a class starting earlier is never offered
  noClassAfter?: string; // "1700": hard rule, a class ending later is never offered
  noClassDays?: string[]; // hard rule: e.g. ["F"]
  avoidAttributes?: string[]; // hard rule: e.g. ["WRIT"]
  fewerDays?: boolean; // prefer compact weeks
  openOnly?: boolean;
  avoidCourses?: string[]; // classes the student turned down ("I don't want ECON 40320")
}

/** A class on screen when the student typed a follow-up, so "drop Labor Economics" can be understood. */
export interface ShownCourse {
  code: string;
  title: string;
  item: string; // the item label it filled, e.g. "Econ elective"
}

export interface PlanRequest {
  mode: "schedule" | "find";
  items: RequestItem[];
  prefs: Preferences;
  majors?: string[]; // what the student said they study ("Biology"), so the right version of a class is picked
  taken?: string[]; // classes the student said (or pasted) they've already taken, used like transcript courses
  note?: string; // anything the parser couldn't use, shown to the student
}

// Courses that never count as Economics electives (catalog: the four core courses,
// old numbers for them, the principles sequence, and ECON 30000).
export const ECON_NON_ELECTIVES = [
  "ECON 10010", "ECON 10011", "ECON 10020", "ECON 10091", "ECON 10092", "ECON 20010", "ECON 20011", "ECON 20020",
  "ECON 30000", "ECON 30010", "ECON 30020", "ECON 30330", "ECON 30331", "ECON 30340", "ECON 30341",
];

/** Directed readings, theses, internships and the like aren't picked unless asked for by name. */
const SPECIAL_TITLES = /directed read|special stud|independent stud|honors thesis|senior thesis|thesis|internship|undergraduate research|research experience|capstone project|tutorial|teaching assist|practicum/i;

const STOP = new Set(["the", "and", "for", "with", "into", "class", "course", "intro", "a", "an", "of", "to", "in", "on"]);
const words = (t: string) =>
  t.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length > 1 && !STOP.has(w));

/** Every meaningful word of the query appears in the title ("half hour" matches "Half-Hour"). */
export function titleMatches(title: string, query: string): boolean {
  const q = words(query);
  if (!q.length) return false;
  const t = new Set(words(title));
  return q.every((w) => t.has(w) || [...t].some((x) => x.startsWith(w) && w.length >= 4));
}

export function itemMatches(s: Section, item: RequestItem): boolean {
  const codes = new Set(s.attributes.map((a) => a.code));
  if (item.courseCodes?.length) return item.courseCodes.includes(s.code);
  // A resolved topic restricts to exactly the sections the pick pass found (empty = none fit)
  if (item.allowedCrns !== undefined && !item.allowedCrns.includes(s.crn)) return false;
  // titleQuery narrows within the other rules (subject, kind, level, ...); it never overrides them
  if (item.titleQuery && !titleMatches(s.title, item.titleQuery)) return false;
  if (item.subjects?.length && !item.subjects.includes(s.subject)) return false;
  if (item.excludeSubjects?.includes(s.subject)) return false;
  if (item.anyAttributes?.length && !item.anyAttributes.some((a) => codes.has(a))) return false;
  if (item.allAttributes?.length && !item.allAttributes.every((a) => codes.has(a))) return false;
  const level = parseInt(s.number.charAt(0), 10);
  if (item.levels?.length && !item.levels.includes(level)) return false;
  // 50000-level courses are graduate-level; only offered when a level, a course or a topic pick asks for one
  if (!item.levels?.length && item.allowedCrns === undefined && !item.titleQuery && level >= 5) return false;
  if (item.excludeCodes?.includes(s.code)) return false;
  if (item.kind === "econ_elective") {
    if (s.subject !== "ECON" || level < 3 || level > 4) return false;
    if (ECON_NON_ELECTIVES.includes(s.code)) return false;
  }
  // Finance major electives are 40000-level FIN courses (catalog)
  if (item.kind === "fin_elective" && (s.subject !== "FIN" || level !== 4)) return false;
  if (item.kind === "ftt_elective" && (s.subject !== "FTT" || level < 2)) return false;
  if (item.kind === "cdt_elective" && (s.subject !== "CDT" || ["CDT 30010", "CDT 30020", "CDT 34020"].includes(s.code))) return false;
  // Skip labs, 0-1 credit add-ons and special-arrangement courses as standalone picks
  if (s.credits !== null && s.credits < 2.5) return false;
  if (SPECIAL_TITLES.test(s.title)) return false;
  if (s.schedule_type && /lab|discussion|recitation|tutorial/i.test(s.schedule_type)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Fallback parser: understands common phrasings without calling the AI.
// Used when no API key is configured, and as a safety net if the AI fails.
// ---------------------------------------------------------------------------

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, couple: 2, pair: 2,
};

const SUBJECT_WORDS: [RegExp, string, string][] = [
  [/\b(ftt|film|television|theat(re|er))\b/, "FTT", "FTT class"],
  [/\b(fin|finance)\b/, "FIN", "Finance class"],
  [/\b(cdt|computing|digital tech)/, "CDT", "Computing & Digital Tech class"],
  [/\b(econ|economics)\b/, "ECON", "Economics class"],
  [/\bmarketing\b/, "MARK", "Marketing class"],
];

const CORE_WORDS: [RegExp, string[], string][] = [
  [/\btheolog(y|ies)\b|\btheo\b/, ["WKFT", "WKDT"], "Theology requirement"],
  [/\b(art (and|&) lit(erature)?|arts? ?& ?lit|literature)\b/, ["WKAL"], "Art & Literature core"],
  [/\bsocial science\b/, ["WKSS"], "Social Science core"],
  [/\bhistory\b/, ["WKHI"], "History core"],
  [/\b(science (and|&) tech(nology)?|natural science)\b/, ["WKST"], "Science & Technology core"],
  [/\b(quant(itative)?( reasoning)?|math)\b/, ["WKQR"], "Quantitative Reasoning core"],
  [/\b(cad|catholicism (and|&) the disciplines)\b/, ["WKCD"], "Catholicism & the Disciplines core"],
  [/\bintegration\b/, ["WKIN"], "Integration core"],
  [/\b(2nd|second) philosophy\b/, ["WKSP"], "2nd Philosophy core"],
  [/\bphilosophy\b/, ["WKFP", "WKSP"], "Philosophy requirement"],
  [/\b(language (and|&) culture|advanced language)\b/, ["WKLC"], "Advanced Language & Culture core"],
  [/\b(usem|university seminar)\b/, ["USEM"], "University Seminar"],
];

function countBefore(text: string, index: number): number {
  const before = text.slice(Math.max(0, index - 14), index).trim().split(/\s+/).pop() ?? "";
  if (/^\d+$/.test(before)) return Math.min(parseInt(before, 10), 6);
  return NUMBER_WORDS[before] ?? 1;
}

/** "11" -> "1100", "3" (end) -> "1500", "8:30am" -> "0830". Bare hours guess the school-day meaning. */
function to24(hour: string, minute: string, ampm: string | undefined, role: "start" | "end"): string {
  let h = parseInt(hour, 10);
  if (ampm?.startsWith("p") && h < 12) h += 12;
  else if (ampm?.startsWith("a") && h === 12) h = 0;
  else if (!ampm && h >= 1 && h <= 7) h += 12; // "done by 3", "nothing after 5"
  else if (!ampm && role === "end" && h < 12 && h <= 7) h += 12;
  return `${String(h).padStart(2, "0")}${minute.padStart(2, "0")}`;
}

/** Shifts an "HHMM" clock time by whole minutes, clamped to one day. */
function bumpMinutes(hhmm: string, delta: number): string {
  const total = Math.max(0, Math.min(23 * 60 + 59, parseInt(hhmm.slice(0, 2), 10) * 60 + parseInt(hhmm.slice(2), 10) + delta));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}${String(total % 60).padStart(2, "0")}`;
}

let idCounter = 0;
const newId = () => `i${++idCounter}`;

// Words too common in titles to identify one class ("I don't want the economics one" is ambiguous)
const GENERIC = new Set([
  "economics", "economic", "econ", "theology", "film", "television", "theatre", "theater", "finance", "financial",
  "introduction", "topics", "seminar", "studies", "study", "elective", "classes", "want", "dont", "take", "different",
  "another", "other", "instead", "writing", "intensive", "morning", "mornings", "early", "later", "days", "before", "after", "swap", "drop", "remove", "replace", "something", "else", "one", "that", "this",
]);

const REJECT = /\b(don't|dont|do not|not|no|drop|remove|swap|replace|get rid of|skip|without|instead of|other than|hate|different|another|change)\b/;

/** Classes on screen that a follow-up turns down: by course number, by title words, or by the item they fill. */
export function rejectedCourses(input: string, shown: ShownCourse[] = []): string[] {
  const text = ` ${input.toLowerCase().replace(/[’']/g, "'")} `;
  if (!REJECT.test(text)) return [];
  const out = new Set<string>();
  for (const m of text.matchAll(/\b([a-z]{2,4})\s?(\d{5})\b/g)) {
    const before = text.slice(Math.max(0, m.index! - 40), m.index!);
    if (REJECT.test(before)) out.add(`${m[1].toUpperCase()} ${m[2]}`);
  }
  const typed = new Set(words(text));
  for (const c of shown) {
    const distinctive = words(c.title).filter((w) => w.length >= 4 && !GENERIC.has(w));
    if (distinctive.some((w) => typed.has(w))) out.add(c.code);
  }
  // "a different econ elective", "swap the theology": whatever is filling that item now
  if (!out.size && /\b(different|another|swap|replace|change|other|not that|not the|don.t want)\b/.test(text)) {
    for (const c of shown) {
      const label = c.item.toLowerCase().replace(/[“”"]/g, "");
      const key = label.split(" ")[0];
      if (text.includes(label) || (key.length >= 3 && text.includes(` ${key}`))) out.add(c.code);
    }
  }
  return [...out];
}

export function parseHeuristic(input: string, previous?: PlanRequest, shown: ShownCourse[] = []): PlanRequest {
  const text = ` ${input.toLowerCase().replace(/[’']/g, "'")} `;
  const prefs: Preferences = { ...(previous?.prefs ?? {}) };
  let items: RequestItem[] = previous ? [...previous.items] : [];

  // "I don't want Labor Economics": keep the request, find something else for that slot
  const rejected = previous ? rejectedCourses(input, shown) : [];
  if (rejected.length) {
    prefs.avoidCourses = [...new Set([...(prefs.avoidCourses ?? []), ...rejected])];
    items = items.filter((i) => !i.courseCodes?.length || !i.courseCodes.every((c) => rejected.includes(c)));
    return { mode: previous!.mode, items, prefs, majors: previous!.majors, taken: previous!.taken };
  }
  const found: RequestItem[] = [];

  // Specific course codes like "CDT 10010" or "econ30010"
  for (const m of text.matchAll(/\b([a-z]{2,4})\s?(\d{5})\b/g)) {
    const code = `${m[1].toUpperCase()} ${m[2]}`;
    found.push({ id: newId(), label: code, count: 1, courseCodes: [code] });
  }

  // "two econ electives", "a finance elective", "FTT elective", "CDT elective"
  const ELECTIVES: [RegExp, RequestItem["kind"], string, string][] = [
    [/\b(econ|economics) electives?/, "econ_elective", "Econ elective", "ECON"],
    [/\b(fin|finance) electives?/, "fin_elective", "Finance elective", "FIN"],
    [/\b(ftt|film|film and tv|film & tv) electives?/, "ftt_elective", "FTT elective", "FTT"],
    [/\b(cdt|computing) electives?/, "cdt_elective", "CDT elective", "CDT"],
  ];
  const electiveSubjects = new Set<string>();
  for (const [re, kind, label, subject] of ELECTIVES) {
    const m = text.match(re);
    if (!m) continue;
    electiveSubjects.add(subject);
    found.push({ id: newId(), label, count: countBefore(text, m.index!), kind, subjects: [subject] });
  }

  // Core requirements
  for (const [re, attrs, label] of CORE_WORDS) {
    const m = text.match(re);
    if (!m) continue;
    if (/not writing intensive|no writing intensive|isn't writing intensive/.test(text) && attrs.includes("WRIT")) continue;
    found.push({ id: newId(), label, count: countBefore(text, m.index!), anyAttributes: attrs });
  }

  // Subjects ("one FTT class") unless already used as an elective
  for (const [re, subject, label] of SUBJECT_WORDS) {
    const m = text.match(re);
    if (!m) continue;
    if (electiveSubjects.has(subject)) continue;
    if (found.some((f) => f.courseCodes?.some((c) => c.startsWith(subject)))) continue;
    found.push({ id: newId(), label, count: countBefore(text, m.index!), subjects: [subject] });
  }

  // Preferences
  // Vague phrasing with no number of their own: soft nudges only (the time is PathFinder's guess, not theirs)
  if (/\b(later|late classes|afternoon|sleep in|no (early|morning)|not early)/.test(text)) prefs.startAfter = "1100";
  if (/\bno mornings?\b/.test(text)) prefs.startAfter = "1200";
  if (/\b(morning classes|mornings only|done early|early classes)/.test(text)) prefs.endBefore = "1300";
  if (/\bafter noon\b|\bafternoons? only\b/.test(text)) prefs.startAfter = "1200";
  // A specific time the student named themselves: treated as a hard rule, never offered
  const TIME = String.raw`(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b`;
  const orEarlier = text.match(new RegExp(String.raw`\b${TIME}\s*(?:or (?:earlier|sooner|before))\b`));
  const orLater = text.match(new RegExp(String.raw`\b${TIME}\s*(?:or (?:later|after))\b`));
  const startRule =
    text.match(new RegExp(String.raw`\b(?:nothing|no class(?:es)?|anything|not|don.t want)\s+(?:before|earlier than)\s+` + TIME)) ??
    // "classes after 11" = start after 11, but "no classes after 3" is an end rule (below)
    text.match(new RegExp(String.raw`(?<!\bno\s)(?<!\bnot\s)\b(?:start(?:ing)?|begin(?:ning)?|classes)\s+(?:after|at)\s+` + TIME));
  const endRule = text.match(/\b(?:done|finished|out|end|over|nothing after|no class(?:es)? after)\s*(?:by|before|after)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
  if (orEarlier) {
    // "9:30 or earlier" excludes 9:30 itself too, one minute past the stated time
    prefs.noClassBefore = bumpMinutes(to24(orEarlier[1], orEarlier[2] ?? "00", orEarlier[3], "start"), 1);
  } else if (startRule) {
    prefs.noClassBefore = to24(startRule[1], startRule[2] ?? "00", startRule[3], "start");
  }
  if (orLater) {
    prefs.noClassAfter = bumpMinutes(to24(orLater[1], orLater[2] ?? "00", orLater[3], "end"), -1);
  } else if (endRule) {
    prefs.noClassAfter = to24(endRule[1], endRule[2] ?? "00", endRule[3], "end");
  }
  for (const [word, code] of [["monday", "M"], ["tuesday", "T"], ["wednesday", "W"], ["thursday", "R"], ["friday", "F"]]) {
    if (new RegExp(`\\bno ${word}s?\\b|\\b${word}s? off\\b|\\bnothing on ${word}s?\\b`).test(text)) {
      prefs.noClassDays = [...new Set([...(prefs.noClassDays ?? []), code])];
    }
  }
  if (/(not|no|isn't|isnt|aren't|arent|without|avoid|non)[ -]?writing.intensive/.test(text)) {
    prefs.avoidAttributes = [...new Set([...(prefs.avoidAttributes ?? []), "WRIT"])];
  }
  if (/\b(fewer days|compact|tues?(day)?.?thurs?(day)?|t\/?th|tr only)\b/.test(text)) prefs.fewerDays = true;
  if (/\bopen (seats|sections)|not full\b/.test(text)) prefs.openOnly = true;

  // Follow-up commands
  const removeMatch = text.match(/\b(drop|remove|no|skip|without) (the )?(theology|ftt|film|finance|econ|economics|elective)/);
  if (previous && removeMatch && !found.length) {
    const word = removeMatch[3];
    items = items.filter((i) => !i.label.toLowerCase().includes(word.slice(0, 4)));
  }

  // "add writing the half hour comedy": a course named by title
  if (!found.length) {
    const named = text.match(/\b(?:add|also|plus|include|i want|i need|take)\s+(?:the\s+|a\s+|an\s+)?(?:class\s+|course\s+)?(.{4,60}?)\s*(?:class|course)?\s*$/);
    if (named && !/\b(no|not|drop|remove|skip|without)\b/.test(named[1])) {
      const title = named[1].trim().replace(/[.!?]+$/, "");
      found.push({ id: newId(), label: `“${title}”`, count: 1, titleQuery: title });
    }
  }

  if (found.length) {
    // A follow-up that names new items adds them; a fresh request replaces.
    const isAddition = previous && /\b(also|add|plus|and also|include)\b/.test(text);
    items = isAddition ? [...items, ...found] : found;
  }

  const wantsList = /\b(show me|find|list|what|which|any)\b/.test(text) && !/schedule|semester|build|plan/.test(text);
  const total = items.reduce((n, i) => n + i.count, 0);
  const mode: PlanRequest["mode"] = found.length
    ? wantsList && total <= 1
      ? "find"
      : "schedule"
    : (previous?.mode ?? "schedule");

  return {
    mode,
    items,
    prefs,
    majors: previous?.majors,
    taken: previous?.taken,
    note: items.length ? undefined : "I couldn't tell which classes you need. Try naming a subject or requirement, like \"two econ electives and a theology\".",
  };
}

/** Plain-English summary of preferences, for the chips. */
export function describePrefs(p: Preferences): { key: keyof Preferences; label: string }[] {
  const out: { key: keyof Preferences; label: string }[] = [];
  const fmt = (t: string) => {
    const h = parseInt(t.slice(0, 2), 10);
    return `${h % 12 === 0 ? 12 : h % 12}${t.slice(2) === "00" ? "" : ":" + t.slice(2)}${h >= 12 ? "pm" : "am"}`;
  };
  if (p.startAfter) out.push({ key: "startAfter", label: `Prefer nothing before ${fmt(p.startAfter)}` });
  if (p.endBefore) out.push({ key: "endBefore", label: `Prefer done by ${fmt(p.endBefore)}` });
  if (p.noClassBefore) out.push({ key: "noClassBefore", label: `No class before ${fmt(p.noClassBefore)}` });
  if (p.noClassAfter) out.push({ key: "noClassAfter", label: `No class after ${fmt(p.noClassAfter)}` });
  const names: Record<string, string> = { M: "Mondays", T: "Tuesdays", W: "Wednesdays", R: "Thursdays", F: "Fridays" };
  if (p.noClassDays?.length) out.push({ key: "noClassDays", label: `No class on ${p.noClassDays.map((d) => names[d]).join(" or ")}` });
  if (p.avoidAttributes?.includes("WRIT")) out.push({ key: "avoidAttributes", label: "Not writing intensive" });
  if (p.fewerDays) out.push({ key: "fewerDays", label: "Fewer days on campus" });
  if (p.openOnly) out.push({ key: "openOnly", label: "Open seats only" });
  return out;
}

export function attributeName(code: string): string {
  return CORE_ATTRIBUTES[code] ?? code;
}
