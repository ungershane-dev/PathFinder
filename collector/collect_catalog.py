#!/usr/bin/env python3
"""PathFinder - Notre Dame course catalog collector.

Saves every undergraduate course's prerequisites, credits and the University
core requirements it satisfies, from the public catalog (catalog.nd.edu).
NOVO doesn't provide these, and the degree planner needs them to credit
courses a student took in earlier semesters.

Run once from the macOS Terminal (about 3-4 minutes):
    cd ~/Documents/PathFinder
    python3 collect_catalog.py

Same rules as the class collector: one request per second, honestly labeled,
every page saved to data/catalog_raw/ (re-runs never re-download), and it
stops immediately if the site refuses.
    python3 collect_catalog.py --from-cache   # re-parse saved pages, no network
"""
import argparse
import html
import json
import re
import ssl
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://catalog.nd.edu"
INDEX = BASE + "/undergraduate/courses/"
UA = "PathFinder-ND/0.1 (student course-planning project)"
DELAY_SECONDS = 1.0
ROOT = Path(__file__).resolve().parent

# Program pages (requirements), saved for reference and checking
PROGRAM_PAGES = {
    "economics-major": "/undergraduate/arts-letters/economics/economics-ba/",
    "finance-major": "/undergraduate/business/finance/finance-bba/",
    "ftt-major": "/undergraduate/arts-letters/film-television-theatre/film-television-theatre-ba/",
    "cdt-minor": "/undergraduate/arts-letters/tech-digital-studies-pgrm/computing-digital-technologies-minor/",
    "university-core": "/undergraduate/general-information/university-requirements/",
    "arts-letters": "/undergraduate/arts-letters/",
    "mendoza": "/undergraduate/business/",
}

try:
    import certifi  # type: ignore

    CTX = ssl.create_default_context(cafile=certifi.where())
except Exception:
    CTX = ssl.create_default_context()


class Refused(Exception):
    pass


def fetch(url, raw_dir, name, offline):
    f = raw_dir / f"{name}.html"
    if f.exists():
        return f.read_text()
    if offline:
        return None
    time.sleep(DELAY_SECONDS)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html"})
    try:
        with urllib.request.urlopen(req, timeout=45, context=CTX) as r:
            body = r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 429):
            raise Refused(f"catalog refused {url} (HTTP {e.code})")
        if e.code == 404:
            body = ""
        else:
            raise Refused(f"catalog error {e.code} on {url}")
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(body)
    return body


def text_of(fragment):
    t = re.sub(r"<br\s*/?>|</(p|div|li|tr|h\d)>", "\n", fragment, flags=re.I)
    t = re.sub(r"<[^>]+>", " ", t)
    t = html.unescape(t).replace("\xa0", " ")
    return "\n".join(" ".join(l.split()) for l in t.splitlines() if l.strip())


COURSE_HEAD = re.compile(r"^([A-Z]{2,5})\s+(\d{5})\s+(.+?)\s*\((\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?)\s+Credit Hours?\)\s*$")
CORE_CODE = re.compile(r"\b(WK[A-Z]{2}|WRIT|WRRH|USEM)\b")
CODE = re.compile(r"\b([A-Z]{2,5})\s(\d{5})\b")


def parse_courses(page_html):
    """Parse CourseLeaf 'courseblock' entries into dicts."""
    # Split at each course entry; robust to extra nested markup inside an entry.
    blocks = re.split(r'<div class="courseblock(?=[\s"])', page_html)[1:]
    blocks = [re.split(r'<div class="(?!courseblock)[^"]*sc_|<footer|<div id="footer', b)[0] for b in blocks]
    blocks = [b.split(">", 1)[1] if ">" in b else b for b in blocks]  # drop the rest of the opening tag
    courses = []
    for b in blocks:
        lines = text_of(b).splitlines()
        if not lines:
            continue
        head = COURSE_HEAD.match(lines[0])
        if not head:
            continue
        subject, number, title, credits = head.groups()
        body = lines[1:]
        course = {
            "code": f"{subject} {number}",
            "title": title,
            "credits": credits,
            "description": "",
            "prerequisites": "",
            "prerequisite_codes": [],
            "corequisites": [],
            "core": [],
            "restrictions": [],
            "repeatable": False,
        }
        desc = []
        for line in body:
            if line.startswith("Prerequisites:"):
                course["prerequisites"] = line.split(":", 1)[1].strip()
                course["prerequisite_codes"] = sorted({f"{s} {n}" for s, n in CODE.findall(line)})
            elif line.startswith("Corequisites:"):
                course["corequisites"] = sorted({f"{s} {n}" for s, n in CODE.findall(line)})
            elif line.startswith("Satisfies the following University Core Requirements"):
                course["core"] = sorted(set(CORE_CODE.findall(line)))
            elif re.match(r"^(Enrollment|Students (cannot|in the)|Must be)", line):
                course["restrictions"].append(line)
            elif line.startswith("Course may be repeated"):
                course["repeatable"] = True
            else:
                desc.append(line)
        course["description"] = " ".join(desc).strip()
        courses.append(course)
    return courses


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default=str(ROOT / "data"))
    ap.add_argument("--from-cache", action="store_true", help="Parse saved pages only; no network")
    ap.add_argument("--only", nargs="*", help="Only these subject codes (default: all)")
    args = ap.parse_args()
    data_dir = Path(args.data_dir)
    raw = data_dir / "catalog_raw"
    started = time.time()

    try:
        index = fetch(INDEX, raw, "_index", args.from_cache)
        if not index:
            sys.exit("Couldn't load the catalog's course index.")
        subjects = sorted(set(re.findall(r'href="/undergraduate/courses/([a-z0-9-]+)/"', index)))
        if args.only:
            wanted = {s.lower() for s in args.only}
            subjects = [s for s in subjects if s in wanted]
        print(f"{len(subjects)} subjects in the catalog", flush=True)

        all_courses = {}
        for i, slug in enumerate(subjects, 1):
            page = fetch(f"{INDEX}{slug}/", raw / "courses", slug, args.from_cache)
            if page:
                for c in parse_courses(page):
                    all_courses[c["code"]] = c
            if i % 20 == 0 or i == len(subjects):
                print(f"  {i}/{len(subjects)} subjects, {len(all_courses)} courses so far", flush=True)

        for name, path in PROGRAM_PAGES.items():
            fetch(BASE + path, raw / "programs", name, args.from_cache)
    except Refused as e:
        sys.exit(f"STOPPED: {e}. Nothing was retried.")
    except KeyboardInterrupt:
        sys.exit("\nPaused. Run the same command again to continue.")

    out = {
        "source": "University of Notre Dame Undergraduate Catalog (catalog.nd.edu)",
        "collected_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "courses": all_courses,
    }
    out_file = data_dir / "catalog_courses.json"
    out_file.write_text(json.dumps(out, indent=1))
    with_core = sum(1 for c in all_courses.values() if c["core"])
    with_pre = sum(1 for c in all_courses.values() if c["prerequisites"])
    print(f"\nDone: {len(all_courses)} courses ({with_core} count for core requirements, "
          f"{with_pre} have prerequisites) -> {out_file}")
    print(f"Took {(time.time() - started) / 60:.1f} min. Tell Claude the catalog script finished.")


if __name__ == "__main__":
    main()
