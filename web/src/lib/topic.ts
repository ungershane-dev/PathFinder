// Gathers the real courses (or, for multi-topic courses, the real sections) a "topic"
// item could mean. Code still decides eligibility (subject/kind/level/attributes); this
// only narrows the eligible set down for a literal title check, and — only if that finds
// nothing — a short list the AI can judge by title, description and audience.

import { itemMatches, titleMatches, type RequestItem } from "./request";
import type { Dataset, Section } from "./types";

export interface TopicCandidate {
  id: string; // course code, or "CODE#CRN" when this course's sections cover different topics
  crns: string[]; // every section this candidate covers, so a pick can be expanded to real sections
  title: string;
  description: string;
  audience: string; // who registration limits it to, e.g. "Biological Sciences majors" ("" if open)
}

const MAX_TOPIC_CANDIDATES_FOR_AI = 60;

function audienceOf(s: Section): string {
  const r = s.rules;
  if (!r) return "";
  const parts = [...r.fieldsMust, ...r.collegesMust.map((c) => `College: ${c}`)];
  return parts.join("; ").slice(0, 160);
}

/** Every structurally eligible candidate (no cap) — a plain subject/kind can mean thousands
 * of sections, but that's fine, this is just string grouping, not an AI call. */
export function gatherTopicCandidates(data: Dataset, item: RequestItem): TopicCandidate[] {
  const byCourse = new Map<string, Section[]>();
  for (const s of data.sections) {
    if (!itemMatches(s, item)) continue;
    const list = byCourse.get(s.code);
    if (list) list.push(s);
    else byCourse.set(s.code, [s]);
  }

  const candidates: TopicCandidate[] = [];
  for (const [code, secs] of byCourse) {
    const shared = data.courses[code]?.description ?? "";
    if (!secs.some((s) => s.description)) {
      // One shared topic for the whole course — one candidate covers every section
      candidates.push({ id: code, crns: secs.map((s) => s.crn), title: secs[0].title, description: shared, audience: audienceOf(secs[0]) });
      continue;
    }
    // This course's sections cover different topics (e.g. a seminar) — list each one separately
    for (const s of secs) {
      candidates.push({ id: `${code}#${s.crn}`, crns: [s.crn], title: s.title, description: s.description ?? shared, audience: audienceOf(s) });
    }
  }
  return candidates;
}

/** Deterministic check over the FULL candidate pool: does the TITLE contain every word of the topic?
 * Preferred over the AI's judgment whenever it finds something — an LLM picking among many similar,
 * terse titles is unreliable, a title match isn't. Title-only and all-words on purpose: a word buried
 * in a long description ("banking relations" in Working Capital Management), or a partial name
 * ("General Chemistry" for "General Chemistry II") is too weak to trust over the AI. */
export function literalTopicMatches(candidates: TopicCandidate[], topic: string): TopicCandidate[] {
  return candidates.filter((c) => titleMatches(c.title, topic));
}

const SCORE_STOP = new Set(["the", "and", "about", "of", "on", "for", "to", "in", "a", "an", "class", "course", "intro", "introductory"]);

/** Only called when the title check found nothing: narrows to a short list for the AI's prompt,
 * ranked by rough word overlap (title counts double) so the plausible candidates aren't cut off. */
export function capForAi(candidates: TopicCandidate[], topic: string): TopicCandidate[] {
  if (candidates.length <= MAX_TOPIC_CANDIDATES_FOR_AI) return candidates;
  const words = topic.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !SCORE_STOP.has(w));
  const score = (c: TopicCandidate) => {
    const title = c.title.toLowerCase();
    const desc = c.description.toLowerCase();
    return words.reduce((n, w) => n + (title.includes(w) ? 2 : 0) + (desc.includes(w) ? 1 : 0), 0);
  };
  return candidates
    .map((c) => ({ c, score: score(c) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_TOPIC_CANDIDATES_FOR_AI)
    .map((x) => x.c);
}
