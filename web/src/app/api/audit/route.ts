import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  auditProgram,
  nextTerms,
  outline,
  type CourseFacts,
} from "@/lib/audit";
import { loadDataset, loadPrograms } from "@/lib/data";
import { CATALOG_PREFIX, toAuditProgram } from "@/lib/catalogPrograms";
import { PROGRAMS, type Program } from "@/lib/programs";
import type { TakenCourse } from "@/lib/transcript";

// Course facts: titles, credits and attributes for courses a student took in
// earlier terms. Comes from this term's class data plus the catalog file
// (data/catalog_courses.json) when it's been collected.
let factsCache: Map<string, CourseFacts> | null = null;

function factsMap(): Map<string, CourseFacts> {
  if (factsCache) return factsCache;
  const map = new Map<string, CourseFacts>();
  const catalogFile = path.join(process.cwd(), "data", "catalog_courses.json");
  if (existsSync(catalogFile)) {
    const cat = JSON.parse(readFileSync(catalogFile, "utf-8")) as {
      courses: Record<
        string,
        { title: string; credits: string; core: string[] }
      >;
    };
    for (const [code, c] of Object.entries(cat.courses)) {
      map.set(code, {
        title: c.title,
        credits: parseFloat(c.credits) || null,
        attributes: c.core ?? [],
      });
    }
  }
  for (const s of loadDataset().sections) {
    const prev = map.get(s.code);
    const attrs = new Set([
      ...(prev?.attributes ?? []),
      ...s.attributes.map((a) => a.code),
    ]);
    map.set(s.code, {
      title: prev?.title ?? s.title,
      credits: prev?.credits ?? s.credits,
      attributes: [...attrs],
    });
  }
  factsCache = map;
  return map;
}

interface Body {
  taken?: { code: string; status: string; term?: string }[];
  programs?: string[];
  firstTerm?: string | null;
  gradTerm?: string; // e.g. "Spring 2029"
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Body;
  const taken: TakenCourse[] = (body.taken ?? [])
    .filter(
      (t) => typeof t?.code === "string" && /^[A-Z]{2,5} \d{5}$/.test(t.code),
    )
    .slice(0, 200)
    .map((t) => ({
      code: t.code,
      term: typeof t.term === "string" ? t.term.slice(0, 30) : "",
      status: (["transfer", "completed", "in_progress"].includes(t.status)
        ? t.status
        : "completed") as TakenCourse["status"],
      credits: null,
    }));

  const wanted = (body.programs ?? [])
    .filter((id) => typeof id === "string")
    .slice(0, 8);
  const selected: Program[] = PROGRAMS.filter(
    (p) => p.kind === "core" || wanted.includes(p.id),
  );
  // Any other major or minor, straight from its catalog page
  const catalog = loadPrograms();
  for (const id of wanted) {
    if (!id.startsWith(CATALOG_PREFIX) || !catalog) continue;
    const [key, tab] = id.slice(CATALOG_PREFIX.length).split("#");
    const p = catalog.programs[key];
    if (p) selected.splice(selected.length - 1, 0, toAuditProgram(key, p, tab));
    // The college's shared requirements (Engineering's first year, Mendoza's business core), once
    const college = p?.college ? catalog.programs[p.college] : undefined;
    if (college && !selected.some((x) => x.id === CATALOG_PREFIX + p!.college))
      selected.splice(selected.length - 1, 0, toAuditProgram(p!.college!, college));
  }
  const facts = factsMap();
  const lookup = (code: string) => facts.get(code);
  const results = selected.map((p) => auditProgram(p, taken, lookup));

  // Remaining semesters: after the latest term on the transcript, through graduation
  const termOrder = (t: string) => {
    const m = t.match(/(Spring|Summer|Fall)\D+(\d{4})/);
    return m
      ? parseInt(m[2], 10) * 10 +
          ({ Spring: 1, Summer: 2, Fall: 3 } as Record<string, number>)[m[1]]
      : 0;
  };
  const latest = taken
    .map((t) => t.term)
    .filter((t) => termOrder(t) > 0)
    .sort((a, b) => termOrder(b) - termOrder(a))[0];
  // Graduation: what the student chose, else four years after their first term
  let gradSeason: "Spring" | "Fall" | null = null;
  let gradYear: number | null = null;
  const chosen = body.gradTerm?.match(/^(Spring|Fall) (\d{4})$/);
  if (chosen) {
    gradSeason = chosen[1] as "Spring" | "Fall";
    gradYear = parseInt(chosen[2], 10);
  } else {
    const first = body.firstTerm?.match(/(Fall|Spring)\D+(\d{4})/);
    if (first) {
      gradSeason = first[1] === "Fall" ? "Spring" : "Fall";
      gradYear = parseInt(first[2], 10) + (first[1] === "Fall" ? 4 : 3);
    }
  }
  const terms =
    latest && gradSeason && gradYear
      ? nextTerms(latest, gradYear, gradSeason)
      : [];

  const unknown = taken.filter((t) => !facts.has(t.code)).map((t) => t.code);

  return NextResponse.json({
    results: results.map((r) => ({
      id: r.program.id,
      name: r.program.name,
      kind: r.program.kind,
      source: r.program.source,
      notes: r.program.notes ?? [],
      done: r.done,
      total: r.total,
      rules: r.rules.map((x) => ({
        id: x.rule.id,
        label: x.rule.label,
        count: x.rule.count,
        state: x.state,
        remaining: x.remaining,
        note: x.rule.note ?? null,
        manual: Boolean(x.rule.manual),
        matched: x.matched,
        filter: x.rule.filter,
      })),
    })),
    outline: outline(results, terms),
    gradTerm: gradSeason && gradYear ? `${gradSeason} ${gradYear}` : null,
    unknownCourses: unknown,
    catalogLoaded: existsSync(
      path.join(process.cwd(), "data", "catalog_courses.json"),
    ),
  });
}
