// Real class titles the student typed ("i need to take god and business", "but not foundations of marketing").
// Found by code, so a class named in passing is never split into requirements or guessed by course number.

import type { Section } from "./types";

export interface MentionedTitle {
  title: string; // as the catalog writes it: "God and Business?"
  codes: string[]; // every course with that title (cross-listings, honors versions)
  negated: boolean; // the student said they don't want it ("not foundations of marketing")
}

const norm = (s: string) =>
  ` ${s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\((honors|lab|laboratory)\)/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;

// "not X", "no X", "don't want X", "except X", "other than X", "skip X", "without X", "besides X"
const NEGATION = /\b(not|no|don ?t want|do not want|don ?t need|except|other than|besides|without|skip|avoid|anything but|never)\b(?: (?:a|an|the|any|to take|take|want))*\s*$/;

/** Course titles (2+ words, 10+ letters) that appear word-for-word in the student's message. */
export function titlesInMessage(message: string, sections: Section[]): MentionedTitle[] {
  const text = norm(message);
  const wantsHonors = /\bhonou?rs\b/.test(text);
  // Cross-listed with an Honors section = honors too ("God & Business?" THEO 20687 is the Honors BES 20687)
  const honorsGroups = new Set(sections.filter((s) => s.cross_list && /\(honors\)/i.test(s.title)).map((s) => s.cross_list));
  const byTitle = new Map<string, { title: string; codes: Set<string> }>();
  for (const s of sections) {
    const key = norm(s.title).trim();
    if (key.split(" ").length < 2 || key.replace(/ /g, "").length < 10) continue;
    const entry = byTitle.get(key) ?? { title: s.title.replace(/\s*\((Honors)\)\s*$/i, ""), codes: new Set<string>() };
    // The Honors version ("God and Business? (Honors)") only when the student says honors
    const honors = /\(honors\)/i.test(s.title) || (s.cross_list !== null && honorsGroups.has(s.cross_list));
    if (!honors || wantsHonors) entry.codes.add(s.code);
    byTitle.set(key, entry);
  }
  const found: (MentionedTitle & { key: string })[] = [];
  for (const [key, { title, codes }] of byTitle) {
    if (!codes.size) continue;
    const at = text.indexOf(` ${key} `);
    if (at < 0) continue;
    const before = text.slice(Math.max(0, at - 40), at + 1);
    found.push({ key, title, codes: [...codes].sort(), negated: NEGATION.test(before.trimEnd()) });
  }
  // A shorter title inside a longer one that also matched ("Global Cinema" in "Global Cinema II") is the same mention
  return found
    .filter((f) => !found.some((g) => g !== f && g.key.length > f.key.length && g.key.includes(f.key)))
    .slice(0, 8)
    .map(({ title, codes, negated }) => ({ title, codes, negated }));
}
