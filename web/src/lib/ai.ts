import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { parseHeuristic, type PlanRequest, type RequestItem, type ShownCourse } from "./request";
import { CORE_ATTRIBUTES } from "./search";
import type { TopicCandidate } from "./topic";
import type { MentionedTitle } from "./titles";

const MODEL = "claude-haiku-5-5";
const PICK_MODEL = process.env.PATHFINDER_PICK_MODEL ?? MODEL;

export function aiAvailable() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

const SYSTEM = `You turn a Notre Dame student's request for next semester's classes into a structured request.
You never choose specific sections or invent courses; code does the searching. Only call set_request.

Items are the kinds of classes they need. Each item has a short student-facing label and a count.
- "econ electives" -> kind "econ_elective"; "finance electives" -> "fin_elective"; "FTT electives" -> "ftt_elective"; "CDT electives" -> "cdt_elective" (code knows which courses count). Also set subjects to that subject. These are the ONLY four kinds — never set kind for any other subject (marketing, management, etc.), just use subjects.
- A subject ("an FTT class", "finance course", "a marketing class") -> subjects with the code (look it up in Subjects available).
- A core requirement -> anyAttributes with the code(s). Theology without "first/second" -> ["WKFT","WKDT"]. Philosophy without "first/second" -> ["WKFP","WKSP"]. Mendoza's business broadening requirement -> anyAttributes ["BBRD"].
- Class titles in the message: when the input lists "Real class titles in the student's words", each one is ONE specific class, never separate requirements ("god and business" is the class "God and Business?", not a theology plus a business course). If the student wants it, make it its own item with courseCodes set to ALL the codes listed for it and label = the title. If they said they don't want it, leave it out (code already blocks it).
- A specific course ("CDT 10010") -> courseCodes; never guess a course code. A class named by its exact official-sounding title ("Writing the Half-Hour Comedy") -> titleQuery with the title words.
- A class named by a nickname or a generic name, not its official title ("gen chem II", "orgo", "calc 2", "intro physics", "the physics I need") -> topic with the plain full name ("general chemistry II", "organic chemistry I", "calculus II", "introductory physics"). Many such courses have different versions for different majors; code picks the right one using the real course list and the student's major.
- "upper level" -> levels [3,4]; "intro" -> levels [1,2].
- A topic ("a finance elective about banking", "an econ elective on labor markets", "something about climate change", "biochemistry") -> set topic to the theme in a few plain words (e.g. "banking"), plus any kind/subjects/anyAttributes/levels the student actually stated. Do NOT add subjects the student didn't name just because you think a department teaches it ("biochemistry" alone -> topic only, no subjects): code searches every department. Never put a topic in titleQuery.
- majors: if the student says what they study ("I'm a biology major", "pre-med", "I'm in engineering"), set majors to it in plain words (["Biology"], ["Pre-health"], ["Engineering"]). Keep previous majors on follow-ups.
- Screenshots: the student may attach an image (a degree-progress page, an advisor's note, a photo of a list). Read it exactly like pasted material below. If you can't make out any classes in it, return no items.
- Pasted material: the message may be text the student pasted (an advisor's email, a degree-progress page, a friend's list, notes). Use only what bears on next semester's classes. Classes the text says to take, or requirements it says are still needed, become items (exact codes -> courseCodes; "1 class in ECON 4xxxx" -> subjects ECON, levels [4]). Classes it shows as already completed or in progress go in taken (course codes only, never guessed). Ignore greetings, signatures, names, ID numbers, grades and GPAs. If the text is a long list of everything needed for the degree, keep only what fits one semester (at most 6 items), favoring what the text marks as next or most urgent.
- To rule subjects out ("not in finance or accounting", "outside my own department") -> excludeSubjects with those codes.
- If one count has to be split into different requirements (e.g. "two econ electives, one of them writing intensive" — only ONE of the two needs WRIT), do NOT put count:2 on a single item; make two separate items, each count:1, with its own anyAttributes/levels, so each requirement is actually enforced.
Preferences — most are SOFT (a nudge to ranking; a section is still offered even if it breaks one):
- "later classes", "sleep in", "no mornings", "prefer after 11" -> startAfter "1100" (or the vague default time that phrasing implies).
- "done by 3", "prefer finishing early" -> endBefore "1500".
Use the HARD versions below only when the student is firm and explicit with a number of their own — "don't want", "won't take", "never", "not", or naming a time plus "or earlier/or before/or later/or after". These sections are NEVER offered, even if it means fewer options:
- noClassBefore "HHMM": nothing may start earlier than this (the time itself is fine).
- noClassAfter "HHMM": nothing may end later than this (the time itself is fine).
- When their own wording includes "or" ("9:30 or earlier", "at or before 9:30", "3 or later"), the named time is ALSO excluded: shift the boundary by one minute (so "9:30 or earlier" -> noClassBefore "0931"; "3 or later" -> noClassAfter "1459").
- days off -> noClassDays using M,T,W,R,F (R = Thursday).
- "not writing intensive" -> avoidAttributes ["WRIT"].
- "fewer days", "Tues/Thurs" -> fewerDays true. "open seats" -> openOnly true.
Mode: "find" when they ask to see/list options for one kind of class; otherwise "schedule".
If there is a previous request, the new message is a follow-up: return the FULL updated request (keep what they didn't change, apply the change).
- Turning down a class on screen ("I don't want Labor Economics", "swap out the econ elective", "not that theology"): add its code (from "On screen now") to prefs.avoidCourses and KEEP the item, so a different class fills that slot. Keep earlier avoidCourses.
- Dropping a requirement entirely ("I don't need the theology anymore"): remove the item.
- If, after applying the change, the request comes out identical to the previous one (nothing you can express actually changed), don't just repeat the plan back: say briefly in reply why ("workload and professor quality aren't something I can filter by" / "that's already the only theology option, so nothing to swap").
reply: one short, friendly sentence saying what you did, in plain words ("Swapped out Labor Economics and kept everything else." / "Looking for two econ electives, one FTT class and a theology, with nothing before 11."). No schedule details; code shows those.
If they ask for something you can't express (professor quality, workload), keep the rest and explain briefly in note.

Subjects available: SUBJECTS.
Core attribute codes: ${Object.entries(CORE_ATTRIBUTES).map(([c, l]) => `${c}=${l}`).join(", ")}.`;

const TOOL: Anthropic.Tool = {
  name: "set_request",
  description: "Record the student's structured class request.",
  input_schema: {
    type: "object",
    properties: {
      mode: { type: "string", enum: ["schedule", "find"] },
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            label: { type: "string", description: "Short, student-facing, e.g. 'Econ elective'" },
            count: { type: "integer", minimum: 1, maximum: 6 },
            kind: { type: "string", enum: ["econ_elective", "fin_elective", "ftt_elective", "cdt_elective"] },
            subjects: { type: "array", items: { type: "string" } },
            excludeSubjects: { type: "array", items: { type: "string" } },
            anyAttributes: { type: "array", items: { type: "string" } },
            allAttributes: { type: "array", items: { type: "string" } },
            levels: { type: "array", items: { type: "integer", minimum: 1, maximum: 4 } },
            courseCodes: { type: "array", items: { type: "string", description: "Like 'CDT 10010'" } },
            titleQuery: { type: "string", description: "Course title words when they name a class by title" },
            topic: { type: "string", description: "A theme or a nickname/generic course name, e.g. 'banking', 'general chemistry II', 'introductory physics'. Never set alongside titleQuery." },
          },
          required: ["label", "count"],
        },
      },
      prefs: {
        type: "object",
        properties: {
          startAfter: { type: "string", pattern: "^[0-2][0-9][0-5][0-9]$" },
          endBefore: { type: "string", pattern: "^[0-2][0-9][0-5][0-9]$" },
          noClassBefore: { type: "string", pattern: "^[0-2][0-9][0-5][0-9]$" },
          noClassAfter: { type: "string", pattern: "^[0-2][0-9][0-5][0-9]$" },
          noClassDays: { type: "array", items: { type: "string", enum: ["M", "T", "W", "R", "F"] } },
          avoidAttributes: { type: "array", items: { type: "string" } },
          fewerDays: { type: "boolean" },
          openOnly: { type: "boolean" },
          avoidCourses: { type: "array", items: { type: "string", description: "Course codes the student turned down, like 'ECON 40320'" } },
        },
      },
      majors: { type: "array", items: { type: "string" }, description: "What the student studies, if they said so, e.g. ['Biology']." },
      taken: { type: "array", items: { type: "string" }, description: "Course codes the student has already taken or is taking now, e.g. from a pasted degree-progress page: ['ECON 10010']." },
      reply: { type: "string", description: "One short sentence to the student saying what you did." },
      note: { type: "string", description: "Only if part of the request couldn't be used. One sentence." },
    },
    required: ["mode", "items", "prefs", "reply"],
  },
};

// Each kind implies its own subject; a kind paired with a conflicting subjects
// list would make an item impossible to match, so the subject the student
// actually named wins and the (wrong) kind is dropped.
const KIND_SUBJECT: Record<string, string> = {
  econ_elective: "ECON",
  fin_elective: "FIN",
  ftt_elective: "FTT",
  cdt_elective: "CDT",
};

function sanitize(raw: Record<string, unknown>, subjects: string[]): PlanRequest {
  const core = new Set(Object.keys(CORE_ATTRIBUTES));
  const items: RequestItem[] = ((raw.items as RequestItem[]) ?? []).slice(0, 8).map((i, n) => {
    const itemSubjects = i.subjects?.filter((s) => subjects.includes(s));
    const rawKind = ["econ_elective", "fin_elective", "ftt_elective", "cdt_elective"].includes(i.kind ?? "")
      ? i.kind
      : undefined;
    const kind = rawKind && itemSubjects?.length && !itemSubjects.includes(KIND_SUBJECT[rawKind]) ? undefined : rawKind;
    return {
      id: `ai${n}`,
      label: String(i.label ?? "Class").slice(0, 60),
      count: Math.max(1, Math.min(6, Number(i.count) || 1)),
      kind,
      subjects: itemSubjects,
      excludeSubjects: i.excludeSubjects?.filter((s) => subjects.includes(s)),
      anyAttributes: i.anyAttributes?.filter((a) => core.has(a)),
      allAttributes: i.allAttributes?.filter((a) => core.has(a)),
      levels: i.levels?.filter((l) => l >= 1 && l <= 4),
      courseCodes: i.courseCodes?.map((c) => c.toUpperCase().replace(/^([A-Z]+)\s*(\d{5})$/, "$1 $2")),
      titleQuery: typeof i.titleQuery === "string" ? i.titleQuery.slice(0, 80) : undefined,
      topic: typeof i.topic === "string" && i.topic.trim() ? i.topic.trim().slice(0, 60) : undefined,
    };
  });
  const p = (raw.prefs ?? {}) as PlanRequest["prefs"];
  return {
    mode: raw.mode === "find" ? "find" : "schedule",
    items,
    prefs: {
      startAfter: p.startAfter,
      endBefore: p.endBefore,
      noClassBefore: p.noClassBefore,
      noClassAfter: p.noClassAfter,
      noClassDays: p.noClassDays,
      avoidAttributes: p.avoidAttributes?.filter((a) => core.has(a)),
      fewerDays: p.fewerDays || undefined,
      openOnly: p.openOnly || undefined,
      avoidCourses: p.avoidCourses
        ?.map((c) => String(c).toUpperCase().replace(/^([A-Z]+)\s*(\d{5})$/, "$1 $2"))
        .filter((c) => /^[A-Z]{2,4} \d{5}$/.test(c))
        .slice(0, 40),
    },
    majors: Array.isArray(raw.majors)
      ? raw.majors.filter((m): m is string => typeof m === "string" && m.trim() !== "").map((m) => m.trim().slice(0, 60)).slice(0, 4)
      : undefined,
    taken: Array.isArray(raw.taken)
      ? [...new Set(raw.taken.map((c) => String(c).toUpperCase().replace(/^([A-Z]+)\s*(\d{5})$/, "$1 $2")).filter((c) => /^[A-Z]{2,5} \d{5}$/.test(c)))].slice(0, 120)
      : undefined,
    note: typeof raw.note === "string" ? raw.note.slice(0, 200) : undefined,
  };
}

export async function parseRequest(
  message: string,
  previous: PlanRequest | undefined,
  subjects: string[],
  allowAI = true,
  shown: ShownCourse[] = [],
  image?: { data: string; mediaType: "image/jpeg" | "image/png" | "image/webp" }, // read, never stored
  mentioned: MentionedTitle[] = [], // real class titles code found in the message
): Promise<{ request: PlanRequest; usedAI: boolean; reply?: string }> {
  if (!aiAvailable() || !allowAI) return { request: parseHeuristic(message, previous, shown), usedAI: false };
  try {
    const client = new Anthropic();
    const onScreen = shown.length
      ? `\n\nOn screen now: ${shown.map((c) => `${c.code} ${c.title} (${c.item})`).join("; ")}`
      : "";
    const titles = mentioned.length
      ? `\n\nReal class titles in the student's words: ${mentioned
          .map((m) => `"${m.title}" (${m.codes.join(", ")})${m.negated ? " — the student does NOT want this one" : ""}`)
          .join("; ")}`
      : "";
    const content = (previous
      ? `Previous request (JSON): ${JSON.stringify(previous)}${onScreen}\n\nFollow-up from the student: ${message}`
      : message) + titles;
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 2000, // a pasted degree-progress page can list many courses
      system: [{ type: "text", text: SYSTEM.replace("SUBJECTS", subjects.join(", ")), cache_control: { type: "ephemeral" } }],
      tools: [TOOL],
      tool_choice: { type: "tool", name: "set_request" },
      messages: [
        {
          role: "user",
          content: image
            ? [
                { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } },
                { type: "text", text: content },
              ]
            : content,
        },
      ],
    });
    const call = res.content.find((b) => b.type === "tool_use");
    if (!call || call.type !== "tool_use") throw new Error("no tool call");
    const request = sanitize(call.input as Record<string, unknown>, subjects);
    if (!request.items.length && previous) request.items = previous.items;
    request.majors ??= previous?.majors;
    // Courses taken add up across messages (a pasted list, then "I also took ECON 30010")
    if (previous?.taken?.length) request.taken = [...new Set([...previous.taken, ...(request.taken ?? [])])];
    const raw = call.input as { reply?: unknown };
    const reply = typeof raw.reply === "string" ? raw.reply.slice(0, 240) : undefined;
    return { request, usedAI: true, reply };
  } catch (err) {
    console.error("AI parse failed, using fallback parser:", err);
    return { request: parseHeuristic(message, previous, shown), usedAI: false };
  }
}

// Structured output (not a forced tool call): newer models such as Sonnet 5.5 reject forced tool_choice
const PICK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["strong", "related", "note"],
  properties: {
    strong: { type: "array", items: { type: "string" }, description: "IDs, exactly as listed, clearly and centrally about this topic." },
    related: { type: "array", items: { type: "string" }, description: "IDs that touch the topic but aren't centrally about it. Empty if any strong IDs exist." },
    note: {
      type: "string",
      description: "Only if the right course depends on something you don't know (their major, or whether they've already taken part I): one or two short, plain sentences for the student naming the choices. Otherwise an empty string.",
    },
  },
};

/** Second pass: narrows a student-described topic or course nickname (e.g. "banking", "general
 * chemistry II") to real courses/sections by title, description and audience, for the student's major. */
export async function pickTopicCourses(
  topic: string,
  candidates: TopicCandidate[],
  majors: string[] = [],
  inProgram: Set<string> = new Set(), // candidate IDs the student's own program lists in its requirements
): Promise<{ strong: string[]; related: string[]; note?: string }> {
  if (!aiAvailable() || !candidates.length) return { strong: [], related: [] };
  try {
    const client = new Anthropic();
    const list = candidates
      .slice(0, 60)
      .map((c) => `${c.id}: ${c.title} — ${c.description.slice(0, 260)}${c.audience ? ` [Only for: ${c.audience}]` : ""}${inProgram.has(c.id) ? " [LISTED IN THE STUDENT'S PROGRAM REQUIREMENTS]" : ""}`)
      .join("\n");
    const who = majors.length
      ? `\nThe student studies: ${majors.join(", ")}. Many courses come in versions for different audiences (e.g. engineering physics vs physics for the life sciences, chemistry for science majors vs for engineers). When the list has such versions, mark "strong" ONLY the version meant for this student's major (use the description and any "Only for"), and put the other versions in "related". A version written specifically for their field ("primarily for students in the life sciences" for a Biology or pre-health student) beats a broad one ("for students of science and engineering").${inProgram.size ? ` Courses marked [LISTED IN THE STUDENT'S PROGRAM REQUIREMENTS] come from their major's official requirement list, which is authoritative: if the nickname could mean one of those (e.g. their program's second-semester general chemistry course, whatever its title), that one is "strong" and other versions are "related".` : ""}`
      : `\nYou don't know the student's major. If the topic names a course that comes in versions for different audiences (e.g. engineering vs life-science physics, gen chem for engineers vs for science/pre-health), mark EVERY version "strong" and use note to tell the student which is which.`;
    const res = await client.messages.create({
      model: PICK_MODEL,
      max_tokens: 4000, // room for the model's thinking plus the short JSON answer
      system: `A Notre Dame student wants a class about "${topic}". It may be a theme ("banking") or a common nickname/generic name for a course ("gen chem II" = the second semester of general chemistry, whatever its official title is).${who}
From the list below:
- Mark "strong": the topic (or a clear synonym) is named in the title, the description specifically centers on it, or it IS the course the nickname refers to.
- Mark "related": same general field as the topic, but the topic itself isn't really what the class is about (e.g. a political science seminar on something other than the student's topic).
- Leave an ID off both lists if it has no real connection at all.
Some descriptions are generic boilerplate ("a seminar for first-year students...") that says nothing about the actual topic — that carries no signal either way, so judge by the title alone; a clear title match ("X and ${topic}") should still count as "strong" even with a boilerplate description. Being in the same broad field (e.g. "political science" for "democracy") is NOT by itself a reason to mark something "strong".
Some IDs are "CODE#CRN" — a specific section of a course whose sections cover different topics; judge each one on its own.
Use IDs exactly as listed, nothing invented. If truly nothing fits, return both empty.`,
      output_config: { effort: "medium", format: { type: "json_schema", schema: PICK_SCHEMA } },
      messages: [{ role: "user", content: list }],
    });
    if (res.stop_reason === "refusal") return { strong: [], related: [] };
    const text = res.content.find((b) => b.type === "text");
    if (!text || text.type !== "text") return { strong: [], related: [] };
    const input = JSON.parse(text.text) as { strong?: unknown; related?: unknown; note?: unknown };
    const valid = new Set(candidates.map((c) => c.id));
    const clean = (v: unknown) => (Array.isArray(v) ? v.filter((c): c is string => typeof c === "string" && valid.has(c)) : []);
    const note = typeof input.note === "string" && input.note.trim() ? input.note.trim().slice(0, 400) : undefined;
    return { strong: clean(input.strong), related: clean(input.related), note };
  } catch (err) {
    console.error("Topic pick failed:", err);
    return { strong: [], related: [] };
  }
}

// Transcript screenshots: the AI copies out course codes only. Grades, GPA, names and ID numbers are never asked for or kept.
const TRANSCRIPT_TOOL = {
  name: "set_courses",
  description: "Record every course listed on the transcript screenshots.",
  input_schema: {
    type: "object" as const,
    required: ["courses"],
    properties: {
      courses: {
        type: "array",
        items: {
          type: "object",
          required: ["code", "status"],
          properties: {
            code: { type: "string", description: 'Subject and 5-digit number exactly as shown, e.g. "ECON 10010".' },
            status: {
              type: "string",
              enum: ["completed", "in_progress", "transfer"],
              description:
                "in_progress if it has no final grade yet or is in the current/upcoming term; transfer for AP, transfer or test credit; otherwise completed.",
            },
          },
        },
      },
    },
  },
};

export type TranscriptImage = { data: string; mediaType: "image/jpeg" | "image/png" | "image/webp" };

/** Reads course codes from transcript screenshots (never stored). Returns [] when nothing readable. */
export async function readTranscriptImages(
  images: TranscriptImage[],
): Promise<{ code: string; status: "completed" | "in_progress" | "transfer" }[]> {
  const client = new Anthropic();
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: 4000,
    system:
      "You read screenshots of a Notre Dame student's transcript or degree-progress page and list every course on it. Copy course codes exactly; never guess one you can't read. Ignore grades, GPA, names and ID numbers. If the images aren't a transcript or course list, return an empty list.",
    tools: [TRANSCRIPT_TOOL],
    tool_choice: { type: "tool", name: "set_courses" },
    messages: [
      {
        role: "user",
        content: [
          ...images.map((img) => ({
            type: "image" as const,
            source: { type: "base64" as const, media_type: img.mediaType, data: img.data },
          })),
          { type: "text" as const, text: "List the courses." },
        ],
      },
    ],
  });
  const call = res.content.find((b) => b.type === "tool_use");
  if (!call || call.type !== "tool_use") return [];
  const raw = (call.input as { courses?: unknown }).courses;
  const seen = new Map<string, "completed" | "in_progress" | "transfer">();
  for (const c of Array.isArray(raw) ? raw : []) {
    const m = typeof c?.code === "string" ? c.code.toUpperCase().match(/^\s*([A-Z]{2,5})\s*(\d{5})\s*$/) : null;
    if (!m) continue;
    const status = c.status === "in_progress" || c.status === "transfer" ? c.status : "completed";
    seen.set(`${m[1]} ${m[2]}`, status);
  }
  return [...seen].slice(0, 120).map(([code, status]) => ({ code, status }));
}
