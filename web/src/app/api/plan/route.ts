import { NextResponse } from "next/server";
import { aiAvailable, parseRequest, pickTopicCourses } from "@/lib/ai";
import { loadDataset, loadPrograms, prereqFor, termName } from "@/lib/data";
import { prereqsMet } from "@/lib/prereqs";
import { titlesInMessage } from "@/lib/titles";
import {
  findPrograms,
  listedCourses,
  programName,
} from "@/lib/catalogPrograms";
import {
  describePrefs,
  itemMatches,
  type PlanRequest,
  type ShownCourse,
} from "@/lib/request";
import type { Dataset } from "@/lib/types";
import { buildSchedules, findCourses } from "@/lib/schedule";
import { buildAlternatives } from "@/lib/alternatives";
import { currentUser } from "@/lib/server/db";
import { cleanAnonId, logEvent } from "@/lib/server/events";
import { allowAi } from "@/lib/server/limits";
import { standingFor, type StudentProfile } from "@/lib/restrictions";
import { theologyNeeds } from "@/lib/transcript";
import {
  capForAi,
  gatherTopicCandidates,
  literalTopicMatches,
  type TopicCandidate,
} from "@/lib/topic";

interface History {
  taken: { code: string; status: string }[];
}

interface Body {
  history?: History;
  message?: string; // what the student typed (new request or follow-up)
  previous?: PlanRequest; // the request currently on screen
  request?: PlanRequest; // an edited request (chip removed) to re-run as is
  shown?: ShownCourse[]; // the classes on screen, so "I don't want Labor Economics" can be understood
  anonId?: string;
  profile?: {
    firstTerm?: string | null;
    college?: string | null;
    fields?: string[];
  };
  image?: { data?: string; mediaType?: string }; // a pasted screenshot: sent to the AI to read, never saved
  locked?: string[]; // CRNs the student locked: kept when they still fit the new rules
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type ImageType = (typeof IMAGE_TYPES)[number];
const UNREADABLE =
  "I couldn't read that. Try a clearer screenshot or paste the text.";

export async function POST(req: Request) {
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send a JSON body." }, { status: 400 });
  }

  const data = loadDataset();
  const subjects = [...new Set(data.sections.map((s) => s.subject))].sort();
  const anonId = cleanAnonId(body.anonId);
  const who = await currentUser(req);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;

  let request: PlanRequest;
  let usedAI = false;
  let limited = false;
  let aiReply: string | undefined;
  let mayUseAI = false;
  const shown: ShownCourse[] = (Array.isArray(body.shown) ? body.shown : [])
    .filter(
      (c) => c && typeof c.code === "string" && typeof c.title === "string",
    )
    .slice(0, 10)
    .map((c) => ({
      code: c.code.slice(0, 12),
      title: c.title.slice(0, 100),
      item: String(c.item ?? "").slice(0, 60),
    }));
  // A screenshot: only common image types, at most ~5 MB (the browser shrinks it well below that first)
  const image =
    body.image &&
    typeof body.image.data === "string" &&
    body.image.data.length < 7_000_000 &&
    /^[A-Za-z0-9+/=]+$/.test(body.image.data.slice(0, 200)) &&
    IMAGE_TYPES.includes(body.image.mediaType as ImageType)
      ? { data: body.image.data, mediaType: body.image.mediaType as ImageType }
      : undefined;
  if (body.request) {
    request = body.request;
  } else if (body.message?.trim() || image) {
    // room for a pasted email or degree-progress page
    const message =
      body.message?.trim().slice(0, 6000) || "Here's a screenshot.";
    const mentioned = titlesInMessage(message, data.sections);
    mayUseAI = aiAvailable()
      ? await allowAi(anonId, who?.user.id ?? null, ip)
      : false;
    limited = aiAvailable() && !mayUseAI;
    if (image && !mayUseAI) {
      return NextResponse.json(
        {
          error:
            "Screenshots can't be read right now. Try pasting the text instead.",
        },
        { status: 503 },
      );
    }
    ({
      request,
      usedAI,
      reply: aiReply,
    } = await parseRequest(
      message,
      body.previous,
      subjects,
      mayUseAI,
      shown,
      image,
      mentioned,
    ));
    // "but not Foundations of Marketing": blocked by its real course numbers, never a guessed one
    const refused = mentioned.filter((m) => m.negated).flatMap((m) => m.codes);
    if (refused.length) {
      request.prefs.avoidCourses = [
        ...new Set([...(request.prefs.avoidCourses ?? []), ...refused]),
      ];
      request.items = request.items.filter(
        (i) =>
          !i.courseCodes?.length ||
          !i.courseCodes.every((c) => refused.includes(c)),
      );
    }
  } else {
    return NextResponse.json(
      { error: "Type what you're looking for." },
      { status: 400 },
    );
  }

  // What the student studies: said in chat, or from their transcript/program picks
  const majors = [
    ...new Set([
      ...(request.majors ?? []),
      ...(body.profile?.fields ?? []).filter((f) => typeof f === "string"),
    ]),
  ].slice(0, 6);
  const pickNotes: string[] = []; // "which version is yours" hints from the topic pick, shown in the reply
  // The student's programs in the catalog, and every course those programs list
  const myPrograms = findPrograms(majors, loadPrograms());
  const majorCourses = listedCourses(myPrograms, loadPrograms());
  const courseOf = (c: TopicCandidate) => c.id.split("#")[0];
  /** Of several versions of a class, the one(s) the student's own program lists, with a short why. */
  const forMajor = (cands: TopicCandidate[]) => {
    const listed = (c: TopicCandidate) =>
      majorCourses.get(courseOf(c)) ?? majorCourses.get(c.title.toLowerCase());
    const chosen = cands.filter((c) => listed(c));
    if (!chosen.length || chosen.length === cands.length) return null;
    const program = listed(chosen[0])!;
    const names = [...new Set(chosen.map((c) => c.title))].join(" or ");
    return {
      chosen,
      note: `${names} is the version the ${programName(program)} ${program.kind} lists.`,
    };
  };

  // A student-described topic ("a finance elective about banking") gets checked against the
  // real course list + descriptions by a small second AI call, rather than guessed blind.
  if (mayUseAI) {
    // A class asked for by a name no course actually has ("General Chemistry II") is usually a
    // nickname; look it up like a topic instead of answering "no class with that name".
    for (const item of request.items) {
      if (!item.titleQuery || item.courseCodes?.length) continue;
      if (data.sections.some((s) => itemMatches(s, item))) continue;
      item.topic = item.titleQuery;
      item.titleQuery = undefined;
    }
    for (const item of request.items) {
      if (
        !item.topic ||
        item.courseCodes?.length ||
        item.titleQuery ||
        item.allowedCrns !== undefined
      )
        continue;
      const candidates = gatherTopicCandidates(data, item);
      if (!candidates.length) continue;
      // A literal title match is deterministic and reliable; only ask the AI's semantic
      // judgment (e.g. "banking" -> "Management of Financial Institutions") when that finds nothing,
      // or to choose which version fits the student's major when the title matches several courses
      // ("Physics I" -> Engineering Physics I vs Physics for Life Sciences I).
      const literal = literalTopicMatches(candidates, item.topic);
      const literalCourses = new Set(literal.map(courseOf));
      if (literal.length && !(majors.length && literalCourses.size > 1)) {
        item.allowedCrns = literal.flatMap((c) => c.crns);
        continue;
      }
      if (literal.length) {
        // Several versions ("Physics I"): the student's own program page decides when it names one
        const mine = forMajor(literal);
        if (mine) {
          item.allowedCrns = mine.chosen.flatMap((c) => c.crns);
          pickNotes.push(mine.note);
          continue;
        }
        const { strong, note } = await pickTopicCourses(
          item.topic,
          literal,
          majors,
        );
        if (note) pickNotes.push(note);
        const chosen = strong.length
          ? literal.filter((c) => strong.includes(c.id))
          : literal;
        item.allowedCrns = chosen.flatMap((c) => c.crns);
        continue;
      }
      // Courses the student's own program lists that share a word with the topic always reach the AI,
      // marked as such ("gen chem II" for a Biology major -> the chemistry course Biology requires)
      const topicWords = item.topic
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length > 3);
      const fromProgram = candidates.filter(
        (c) =>
          (majorCourses.has(courseOf(c)) ||
            majorCourses.has(c.title.toLowerCase())) &&
          topicWords.some((w) =>
            `${c.title} ${c.description}`.toLowerCase().includes(w),
          ),
      );
      const forAi = [
        ...new Map(
          [...fromProgram, ...capForAi(candidates, item.topic)].map((c) => [
            c.id,
            c,
          ]),
        ).values(),
      ].slice(0, 60);
      const { strong, related, note } = await pickTopicCourses(
        item.topic,
        forAi,
        majors,
        new Set(fromProgram.map((c) => c.id)),
      );
      const strongCands = forAi.filter((c) => strong.includes(c.id));
      const mine = strongCands.length > 1 ? forMajor(strongCands) : null;
      if (mine) {
        item.allowedCrns = mine.chosen.flatMap((c) => c.crns);
        pickNotes.push(mine.note);
      } else if (strong.length) {
        if (note) pickNotes.push(note);
        item.allowedCrns = strongCands.flatMap((c) => c.crns);
      } else {
        item.allowedCrns = [];
        const closest = forAi.find((c) => c.id === related[0]);
        item.topicNote = closest
          ? `Nothing is specifically about ${item.topic}; the closest is ${closest.title}.`
          : `Nothing offered right now is specifically about ${item.topic}.`;
      }
    }
  }

  // A follow-up that changed nothing: say so, but only as a last resort — if the AI
  // already wrote something specific (a note, or a reply explaining why), use that instead.
  if (
    body.message &&
    body.previous &&
    !request.note &&
    !aiReply &&
    JSON.stringify(stripIds(request)) ===
      JSON.stringify(stripIds(body.previous))
  ) {
    request = {
      ...request,
      note: `I didn't catch a change in "${body.message.trim().slice(0, 80)}". Try a course number (FTT 30406), a subject, a requirement, a time, or "add" plus the class name.`,
    };
  }

  const base = {
    request,
    usedAI,
    aiLimited: limited,
    aiConfigured: aiAvailable(),
    term: termName(data.term),
    collectedAt: data.collected_at,
    seatsUpdatedAt: data.seats_updated_at ?? data.collected_at,
    sample: data.source.startsWith("DEV SAMPLE"),
  };

  const track = (
    kind: string,
    extra: Record<string, number | boolean | string | null>,
  ) =>
    logEvent("plan_request", anonId, who?.user.id ?? null, {
      kind,
      used_ai: usedAI,
      ai_limited: limited,
      followup: Boolean(body.previous || body.request),
      screenshot: Boolean(image),
      items: request.items.length,
      has_history: Boolean(body.history?.taken?.length),
      ...extra,
    });

  if (!request.items.length) {
    await track("empty", { options: 0 });
    return NextResponse.json({
      ...base,
      kind: "empty",
      reply: image
        ? UNREADABLE
        : (request.note ??
          "I couldn't tell which classes you need. Try naming a subject or requirement, like “two econ electives and a theology”."),
    });
  }

  // Apply the student's course history (from their transcript, read in their browser)
  // and any classes they turned down (with their cross-listed twins)
  // Classes the student pasted or said they've taken count just like transcript courses
  const pastedTaken = (request.taken ?? []).map((code) => ({
    code,
    status: "completed",
  }));
  const history: History | undefined = pastedTaken.length
    ? { taken: [...(body.history?.taken ?? []), ...pastedTaken] }
    : body.history;
  const runRequest = applyAvoid(applyHistory(request, history, data), data);
  const profile: StudentProfile | undefined = body.profile
    ? {
        standing: standingFor(body.profile.firstTerm ?? null, data.term),
        college:
          typeof body.profile.college === "string"
            ? body.profile.college.slice(0, 60)
            : undefined,
        fields: (body.profile.fields ?? [])
          .filter((f) => typeof f === "string")
          .slice(0, 6)
          .map((f) => f.slice(0, 60)),
      }
    : undefined;

  if (request.mode === "find") {
    const courses = findCourses(data, runRequest, profile);
    await track("find", { results: courses.length, options: 0 });
    const topicNotes = runRequest.items
      .map((i) => i.topicNote)
      .filter((n): n is string => Boolean(n));
    const reply = [
      request.note ?? aiReply,
      ...pickNotes,
      ...topicNotes,
      courses.length
        ? `${courses.length} ${courses.length === 1 ? "class matches" : "classes match"}.`
        : topicNotes.length
          ? ""
          : "No classes match all of that.",
    ]
      .filter(Boolean)
      .join(" ");
    return NextResponse.json({
      ...base,
      kind: "find",
      courses: courses.slice(0, 40),
      total: courses.length,
      reply,
    });
  }

  const locked = (Array.isArray(body.locked) ? body.locked : [])
    .filter((c): c is string => typeof c === "string" && /^\d{5}$/.test(c))
    .slice(0, 12);
  const plan = buildSchedules(data, runRequest, profile, {
    locked,
    maxOptions: 8, // the Shuffle button steps through these before shuffling class by class
  });
  const alternatives = plan.options.length
    ? buildAlternatives(data, runRequest, profile)
    : {};
  // Double-counters in the top option: one sentence saying what they cover and that there's room
  const doubles = plan.options[0]?.picks.filter((p) => p.alsoItemId) ?? [];
  const doubleNote = doubles.length
    ? `${doubles
        .map(
          (p) =>
            `${p.section.title.replace(/\s*\?$/, "")} covers your ${lower(p.itemLabel)} and ${lower(p.alsoItemLabel ?? "")}`,
        )
        .join(
          "; ",
        )}, so you have room for ${doubles.length === 1 ? "one more class" : `${NUM[doubles.length] ?? doubles.length} more classes`}.`
    : "";
  await track("schedule", {
    options: plan.options.length,
    unmet: plan.unmet.length,
    double_counters: doubles.length,
    locked: locked.length,
  });
  const reply = [
    request.note ?? aiReply ?? defaultReply(request, body.previous, shown),
    doubleNote,
    ...pickNotes,
    ...plan.unmet.map((u) => `${u.label}: ${u.reason}`),
    plan.options.length === 0 ? "Try loosening one of your rules." : "",
  ]
    .filter(Boolean)
    .join(" ");
  return NextResponse.json({
    ...base,
    kind: "schedule",
    ...plan,
    alternatives,
    reply,
  });
}

// "Econ elective" -> "econ elective", but "FTT class" and "Art & Literature core" (a name) stay as they are
const lower = (s: string) =>
  /^[A-Z][a-z]/.test(s) && !/\s[A-Z]/.test(s)
    ? s.charAt(0).toLowerCase() + s.slice(1)
    : s;
const NUM = ["", "one", "two", "three", "four", "five", "six"];

/** What PathFinder says back when the AI didn't write a reply. */
function defaultReply(
  request: PlanRequest,
  previous: PlanRequest | undefined,
  shown: ShownCourse[],
): string {
  const before = new Set(previous?.prefs.avoidCourses ?? []);
  const newlyAvoided = (request.prefs.avoidCourses ?? []).filter(
    (c) => !before.has(c),
  );
  if (previous && newlyAvoided.length) {
    const names = newlyAvoided.map(
      (c) => shown.find((x) => x.code === c)?.title ?? c,
    );
    return `Swapped out ${names.join(" and ")}. Everything else stays the same.`;
  }
  const items = request.items.map((i) =>
    i.count > 1
      ? `${NUM[i.count] ?? i.count} ${lower(i.label)}s`
      : `${/^[“"]/.test(i.label) ? "" : "a "}${lower(i.label)}`,
  );
  const prefs = describePrefs(request.prefs).map((p) => lower(p.label));
  const list =
    items.length > 1
      ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`
      : items[0];
  return `${previous ? "Updated: " : "Looking for "}${list}${prefs.length ? `, ${prefs.join(", ")}` : ""}.`;
}

/** Turned-down classes never come back, including their cross-listed copies. */
function applyAvoid(request: PlanRequest, data: Dataset): PlanRequest {
  const avoid = new Set(request.prefs.avoidCourses ?? []);
  if (!avoid.size) return request;
  const groups = new Set(
    data.sections
      .filter((s) => avoid.has(s.code))
      .map((s) => s.course_group ?? s.code),
  );
  for (const s of data.sections)
    if (groups.has(s.course_group ?? s.code)) avoid.add(s.code);
  const codes = [...avoid];
  return {
    ...request,
    items: request.items.map((i) =>
      i.courseCodes?.length
        ? i
        : { ...i, excludeCodes: [...(i.excludeCodes ?? []), ...codes] },
    ),
  };
}

function stripIds(r: PlanRequest) {
  return {
    mode: r.mode,
    prefs: r.prefs,
    items: r.items.map(({ id, ...rest }) => {
      void id;
      return rest;
    }),
  };
}

function applyHistory(
  request: PlanRequest,
  history: History | undefined,
  data: Dataset,
): PlanRequest {
  const taken = (history?.taken ?? [])
    .filter((t) => typeof t?.code === "string")
    .slice(0, 200);
  if (!taken.length) return request;
  const codes = taken.map((t) => t.code);
  const theology = theologyNeeds(
    taken.map((t) => ({
      code: t.code,
      term: "",
      status: "completed" as const,
      credits: null,
    })),
  );
  // Classes whose prerequisites the student's record clearly lacks (fall classes in progress count as done)
  const has = new Set(codes);
  const notYet = Object.keys(data.courses).filter(
    (code) =>
      !has.has(code) && !prereqsMet(prereqFor(data, code), (c) => has.has(c)),
  );
  return {
    ...request,
    items: request.items.map((item) => {
      // A class the student named outright always shows; only suggestions are filtered
      const next = {
        ...item,
        excludeCodes: [
          ...(item.excludeCodes ?? []),
          ...codes,
          ...(item.courseCodes?.length ? [] : notYet),
        ],
      };
      const isTheology =
        item.anyAttributes?.length === 2 &&
        item.anyAttributes.includes("WKFT") &&
        item.anyAttributes.includes("WKDT");
      if (isTheology && theology && theology.length)
        next.anyAttributes = theology;
      return next;
    }),
  };
}
