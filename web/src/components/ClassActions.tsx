"use client";

import { track } from "@/lib/client/track";
import { displayName, pathSectionUrl, rmpSearchUrl } from "@/lib/search";
import type { Section } from "@/lib/types";

/** The professor (with a ratings link) for one section. */
export function Professors({ section }: { section: Section }) {
  if (!section.instructors.length) return <p className="text-muted">Professor not posted yet</p>;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {section.instructors.slice(0, 2).map((name) => (
        <span key={name} className="inline-flex items-center gap-2">
          <span>{displayName(name)}</span>
          <a
            onClick={() => track("rmp_click")}
            href={rmpSearchUrl(name)}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-full border border-line px-2.5 py-0.5 text-sm text-lake hover:border-lake hover:bg-lake-soft"
          >
            Ratings ↗<span className="sr-only"> for {displayName(name)} on RateMyProfessors (opens in a new tab)</span>
          </a>
        </span>
      ))}
      {section.instructors.length > 2 && <span className="text-muted">+{section.instructors.length - 2} more</span>}
    </p>
  );
}

/** The one button that matters: open this exact section in PATH so they can click Add to Plan. */
export function AddToPath({ section, where }: { section: Section; where: string }) {
  return (
    <a
      onClick={() => track("path_click", { where })}
      href={pathSectionUrl(section.term, section.crn)}
      target="_blank"
      rel="noopener noreferrer"
      className="flex w-full items-center justify-center rounded-xl bg-lake px-4 py-3 text-base font-semibold text-white hover:bg-lake-dark"
    >
      Add to PATH plan<span className="sr-only"> (opens PATH in a new tab)</span>
    </a>
  );
}
