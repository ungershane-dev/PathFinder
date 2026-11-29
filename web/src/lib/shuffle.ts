// Lock and shuffle: runs in the student's browser, so every shuffle is instant.
//
// Rules every shuffle keeps:
//  1. Same requirement as the class it replaces (only that item's alternatives are used).
//  2. No time conflicts with anything else on screen, and never the same class twice.
//  3. The student's wishes: alternatives already leave out turned-down, taken, closed and
//     prerequisite-missing classes; time near-misses and full classes only come after perfect fits.
//  4. No repeats in a spot until everything has been shown there; then it starts over.
//  5. Locked classes never change.
//  6. A double-counter shuffles to another double-counter first; if none fits, it splits into two classes.

import { conflicts, courseKey, timed, type Pick, type ScheduleOption } from "./schedule";
import type { Alt, Alternatives } from "./alternatives";
import type { Preferences, RequestItem } from "./request";
import { formatTime } from "./search";
import type { Section } from "./types";

export interface Card {
  key: string;
  itemId: string;
  itemLabel: string;
  alsoItemId?: string;
  alsoItemLabel?: string;
  section: Section;
  caution?: string;
  locked: boolean;
}

export interface Board {
  cards: Card[];
  /** Card key -> classes already shown in that spot (so shuffles don't repeat). */
  seen: Record<string, string[]>;
  /** Which whole schedule (from the server's list) the board came from; past the end = shuffled by hand. */
  option: number;
  nextKey: number;
}

export interface ShuffleContext {
  items: RequestItem[];
  alternatives: Alternatives;
  options: ScheduleOption[];
}

const cardFromPick = (p: Pick, key: string, locked: boolean): Card => ({
  key,
  itemId: p.itemId,
  itemLabel: p.itemLabel,
  alsoItemId: p.alsoItemId,
  alsoItemLabel: p.alsoItemLabel,
  section: p.section,
  caution: p.caution,
  locked,
});

/** A board showing one of the server's whole schedules; classes whose CRN is in `locked` start locked. */
export function boardFromOption(options: ScheduleOption[], index: number, locked: Set<string> = new Set()): Board {
  const picks = options[index]?.picks ?? [];
  return {
    cards: picks.map((p, i) => cardFromPick(p, `c${i}`, locked.has(p.section.crn))),
    seen: {},
    option: index,
    nextKey: picks.length,
  };
}

/** A class the student named ("CDT 10010") shuffles between its own sections; anything else between courses. */
function unitOf(ctx: ShuffleContext, itemId: string, s: Section): string {
  const item = ctx.items.find((i) => i.id === itemId);
  return item?.courseCodes?.length ? s.crn : courseKey(s);
}

const fitsWith = (s: Section, others: Card[]) =>
  !others.some((o) => courseKey(o.section) === courseKey(s) || conflicts(o.section, s));

function findNext(
  ctx: ShuffleContext,
  itemId: string,
  current: Section | null,
  others: Card[],
  list: Alt[],
  seen: Set<string> | null,
): Alt | null {
  const now = current ? unitOf(ctx, itemId, current) : null;
  for (const alt of list) {
    const u = unitOf(ctx, itemId, alt.section);
    if (u === now) continue;
    if (seen?.has(u)) continue;
    if (!fitsWith(alt.section, others)) continue;
    return alt;
  }
  return null;
}

const altsFor = (ctx: ShuffleContext, itemId: string) => ctx.alternatives[itemId] ?? [];

function replaceCard(board: Board, key: string, cards: Card[], seen: string[], extraKeys = 0): Board {
  return { ...board, cards, seen: { ...board.seen, [key]: seen }, nextKey: board.nextKey + extraKeys };
}

/** Swap one unlocked class for another that fills the same requirement. null = nothing else fits. */
export function shuffleCard(board: Board, key: string, ctx: ShuffleContext): Board | null {
  const idx = board.cards.findIndex((c) => c.key === key);
  const card = board.cards[idx];
  if (!card || card.locked) return null;
  const others = board.cards.filter((c) => c.key !== key);
  const nowUnit = unitOf(ctx, card.itemId, card.section);
  const seen = new Set([...(board.seen[key] ?? []), nowUnit]);
  const all = altsFor(ctx, card.itemId);

  const put = (alt: Alt, keepAlso: boolean, fresh: boolean): Board => {
    const next: Card = {
      ...card,
      section: alt.section,
      caution: alt.caution,
      ...(keepAlso ? {} : { alsoItemId: undefined, alsoItemLabel: undefined }),
    };
    const cards = board.cards.map((c) => (c.key === key ? next : c));
    const u = unitOf(ctx, card.itemId, alt.section);
    return replaceCard(board, key, cards, fresh ? [nowUnit, u] : [...seen, u]);
  };

  if (!card.alsoItemId) {
    const alt = findNext(ctx, card.itemId, card.section, others, all, seen);
    if (alt) return put(alt, false, false);
    const again = findNext(ctx, card.itemId, card.section, others, all, null); // seen everything: start over
    return again ? put(again, false, true) : null;
  }

  // A double-counter: another class covering both requirements first, then split into two classes
  const partnerId = card.alsoItemId;
  const doubles = all.filter((a) => a.also.includes(partnerId));
  const split = (seenSet: Set<string> | null, fresh: boolean): Board | null => {
    const single = findNext(ctx, card.itemId, card.section, others, all, seenSet);
    if (!single) return null;
    const first: Card = { ...card, section: single.section, caution: single.caution, alsoItemId: undefined, alsoItemLabel: undefined };
    const partnerAlt = findNext(ctx, partnerId, null, [...others, first], altsFor(ctx, partnerId), null);
    if (!partnerAlt) return null;
    const partner: Card = {
      key: `c${board.nextKey}`,
      itemId: partnerId,
      itemLabel: card.alsoItemLabel ?? "",
      section: partnerAlt.section,
      caution: partnerAlt.caution,
      locked: false,
    };
    const cards = board.cards.flatMap((c) => (c.key === key ? [first, partner] : [c]));
    const u = unitOf(ctx, card.itemId, single.section);
    return replaceCard(board, key, cards, fresh ? [nowUnit, u] : [...seen, u], 1);
  };
  const dbl = findNext(ctx, card.itemId, card.section, others, doubles, seen);
  if (dbl) return put(dbl, true, false);
  const parted = split(seen, false);
  if (parted) return parted;
  const dblAgain = findNext(ctx, card.itemId, card.section, others, doubles, null);
  if (dblAgain) return put(dblAgain, true, true);
  return split(null, true);
}

/** Is there anything else that could go in this spot right now? */
export function canShuffle(board: Board, key: string, ctx: ShuffleContext): boolean {
  const card = board.cards.find((c) => c.key === key);
  if (!card || card.locked) return false;
  const others = board.cards.filter((c) => c.key !== key);
  return findNext(ctx, card.itemId, card.section, others, altsFor(ctx, card.itemId), null) !== null;
}

/** Does this requirement have any other class at all (ignoring the rest of the schedule)? */
export function hasOtherClasses(card: Card, ctx: ShuffleContext): boolean {
  const now = unitOf(ctx, card.itemId, card.section);
  return altsFor(ctx, card.itemId).some((a) => unitOf(ctx, card.itemId, a.section) !== now);
}

/** The Shuffle button: the next-best whole schedule that keeps every locked class, then class-by-class. */
export function shuffleAll(board: Board, ctx: ShuffleContext): Board | null {
  const locked = board.cards.filter((c) => c.locked);
  const lockedCrns = new Set(locked.map((c) => c.section.crn));
  for (let i = board.option + 1; i < ctx.options.length; i++) {
    const picks = ctx.options[i].picks;
    if (locked.every((l) => picks.some((p) => p.section.crn === l.section.crn && p.itemId === l.itemId))) {
      return boardFromOption(ctx.options, i, lockedCrns);
    }
  }
  let b: Board = board;
  let changed = false;
  for (const c of board.cards) {
    if (c.locked) continue;
    const next = shuffleCard(b, c.key, ctx);
    if (next) {
      b = next;
      changed = true;
    }
  }
  return changed ? { ...b, option: ctx.options.length } : null;
}

export function toggleLock(board: Board, key: string): Board {
  return { ...board, cards: board.cards.map((c) => (c.key === key ? { ...c, locked: !c.locked } : c)) };
}

const DAY_NAMES: Record<string, string> = { M: "Monday", T: "Tuesday", W: "Wednesday", R: "Thursday", F: "Friday", S: "Saturday", U: "Sunday" };
const toMin = (t: string) => parseInt(t.slice(0, -2), 10) * 60 + parseInt(t.slice(-2), 10);

/** One short line when a class bends one of the student's time wishes ("Starts at 10:30am"), else nothing. */
export function stretchLabel(s: Section, p: Preferences): string | undefined {
  const t = timed(s.meetings);
  if (!t.length) return undefined;
  const banned = (p.noClassDays ?? []).find((d) => t.some((m) => m.days.includes(d)));
  if (banned) return `Meets ${DAY_NAMES[banned] ?? banned}`;
  const start = t.map((m) => m.start).sort((a, b) => toMin(a) - toMin(b))[0];
  const startLimit = p.noClassBefore ?? p.startAfter;
  if (startLimit && toMin(start) < toMin(startLimit)) return `Starts at ${formatTime(start)}`;
  const end = t.map((m) => m.end).sort((a, b) => toMin(b) - toMin(a))[0];
  const endLimit = p.noClassAfter ?? p.endBefore;
  if (endLimit && toMin(end) > toMin(endLimit)) return `Ends at ${formatTime(end)}`;
  return undefined;
}
