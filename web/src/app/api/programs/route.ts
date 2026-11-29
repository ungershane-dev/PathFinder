import { NextResponse } from "next/server";
import { CATALOG_PREFIX, programName } from "@/lib/catalogPrograms";
import { loadPrograms } from "@/lib/data";
import { PROGRAMS } from "@/lib/programs";

/** Every major and minor PathFinder has requirements for, for the degree plan page's picker. */
export async function GET() {
  const catalog = loadPrograms();
  // Programs already written out by hand (Economics, Finance, FTT, CDT) are offered from that list instead
  const handMade = new Set(PROGRAMS.map((p) => p.source));
  const list = Object.entries(catalog?.programs ?? {})
    .filter(([, p]) => !handMade.has(p.url) && p.kind !== "college")
    .flatMap(([key, p]) =>
      p.sections.length > 1
        ? p.sections.map((s) => ({
            id: `${CATALOG_PREFIX}${key}#${s.tab}`,
            label: `${programName(p)} ${p.kind}, ${s.tab}`,
          }))
        : [{ id: CATALOG_PREFIX + key, label: `${programName(p)} ${p.kind}` }],
    );
  list.sort((a, b) => a.label.localeCompare(b.label));
  return NextResponse.json({ programs: list });
}
