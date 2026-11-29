#!/usr/bin/env python3
"""PathFinder - Notre Dame major and minor requirements collector.

Reads every undergraduate program page in the public catalog (catalog.nd.edu)
and saves each major's and minor's requirement lists (required courses, "or"
choices, "pick N from" lists, elective rules) to one JSON file the site reads.

Run from the macOS Terminal (about 5-6 minutes the first time):
    cd ~/Documents/PathFinder
    python3 collector/collect_programs.py

Same rules as the other collectors: one request per second, honestly labeled,
only public pages the site's robots.txt allows, every page saved to
collector/data/catalog_raw/programs/ (re-runs never re-download), and it stops
immediately if the site refuses.
    python3 collector/collect_programs.py --from-cache   # re-read saved pages, no network
"""
import argparse
import html
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from collect_catalog import BASE, ROOT, Refused, fetch

SITEMAP = BASE + "/sitemap.xml"
SKIP_PREFIXES = ("/undergraduate/courses/",)
# College pages hold requirements shared by every major in the college
# (Engineering's first year, Science's basic sequence, Mendoza's business core)
COLLEGES = ["architecture", "arts-letters", "business", "engineering", "keough-school-global-affairs", "science"]
CODE = re.compile(r"\b([A-Z]{2,5})(?:\s|&#160;|&nbsp;|\xa0)(\d{5})\b")


def page_list(sitemap_xml):
    urls = re.findall(r"<loc>https://catalog\.nd\.edu(/undergraduate/[^<]*)</loc>", sitemap_xml)
    return sorted({u for u in urls if u.count("/") >= 4 and not u.startswith(SKIP_PREFIXES)})


def cache_name(path):
    return path.strip("/").replace("undergraduate/", "", 1).replace("/", "__")


def clean(fragment):
    t = re.sub(r"<sup[^>]*>.*?</sup>", "", fragment, flags=re.S | re.I)  # footnote markers
    t = re.sub(r"<[^>]+>", " ", t)
    t = html.unescape(t).replace("\xa0", " ")
    return " ".join(t.split())


def parse_table(table_html):
    """One CourseLeaf course list -> rows of {kind, text, codes, hours}.

    kind: "course" (a course line; "CHEM 10171 & CHEM 11171" = lecture + lab taken together),
    "or" (an alternative to the line above), "header", "comment" (e.g. "Select three of the following"),
    "subcomment" (an indented remark about the line above).
    """
    rows = []
    for cls, body in re.findall(r"<tr[^>]*class=\"([^\"]*)\"[^>]*>(.*?)</tr>", table_html, flags=re.S):
        if "listsum" in cls or "plangridsum" in cls or "plangridtotal" in cls:
            continue
        tds = re.findall(r"<td([^>]*)>(.*?)</td>", body, flags=re.S)
        if not tds:
            continue
        hours = next((clean(c) for a, c in tds if "hourscol" in a), "")
        content = [(a, c) for a, c in tds if "hourscol" not in a]
        code_html = next((c for a, c in content if "codecol" in a), "")
        codes = list(dict.fromkeys(f"{s} {n}" for s, n in CODE.findall(code_html)))
        # Title cell: "Physics for Life Sciences I<br/>and Physics for Life Sciences I Lab" -> the lecture's title
        others = " ".join(clean(re.split(r"<br\s*/?>", c)[0] if codes[1:] else c) for a, c in content if "codecol" not in a)
        if "areaheader" in cls or "areasubheader" in cls:
            rows.append({"kind": "header", "text": clean(" ".join(c for _, c in content)), "hours": hours})
        elif "courselistcomment" in body and not codes:
            text = clean(" ".join(c for _, c in content))
            if text:
                rows.append({"kind": "subcomment" if "commentindent" in body else "comment", "text": text, "hours": hours})
        elif codes:
            rows.append({"kind": "or" if "orclass" in cls else "course", "codes": codes, "text": others, "hours": hours})
        elif others:
            rows.append({"kind": "comment", "text": others, "hours": hours})
    return rows


TRACK = re.compile(r"\b(concentration|track|option|emphasis|pathway|sequence)\b", re.I)


def track_name(heading):
    # "FTT Major with Film Concentration" -> "Film Concentration"
    m = re.search(r"\bwith (?:an? |the )?(.+)$", heading, re.I)
    return (m.group(1) if m else heading).strip()


def parse_program(path, page):
    h1 = re.search(r"<h1[^>]*class=\"page-title\"[^>]*>(.*?)</h1>", page, flags=re.S)
    title = clean(h1.group(1)) if h1 else clean(re.search(r"<title>(.*?)</title>", page, flags=re.S).group(1)).split("<")[0]
    # Tabs ("Requirements", "Film Concentration", ...) each hold their own lists
    tab_names = dict(re.findall(r"<li[^>]*>\s*<a href=\"#([a-z0-9-]+)\"[^>]*role=\"tab\"[^>]*>(.*?)</a>", page, flags=re.S))
    sections = []
    for tab_id, tab_html in re.findall(
        r"<div id=\"([a-z0-9-]+)\" class=\"[^\"]*tab_content[^\"]*\"[^>]*>(.*?)(?=<div id=\"[a-z0-9-]+\" class=\"[^\"]*tab_content|<footer|<div id=\"footer)",
        page,
        flags=re.S,
    ) or [("main", page)]:
        tables = re.findall(r"<table[^>]*sc_courselist[^>]*>(.*?)</table>", tab_html, flags=re.S)
        if not tables:
            # Engineering pages give a semester-by-semester plan instead of a course list
            tables = re.findall(r"<table[^>]*sc_plangrid[^>]*>(.*?)</table>", tab_html, flags=re.S)
        if not tables:
            continue
        lists = []
        for t in tables:
            # The nearest heading above the table names it ("FTT Major with Film Concentration")
            before = tab_html[: tab_html.find(t)]
            heads = re.findall(r"<h[2-5][^>]*>(.*?)</h[2-5]>", before, flags=re.S)
            rows = parse_table(t)
            if rows:
                lists.append({"heading": clean(heads[-1]) if heads else "", "rows": rows})
        if not lists:
            continue
        tab = clean(tab_names.get(tab_id, tab_id))
        # Separate tables for each concentration/track are separate ways through the program
        tracks = [l for l in lists if TRACK.search(l["heading"])]
        if len(tracks) >= 2 and len({l["heading"] for l in tracks}) == len(tracks):
            shared = [l for l in lists if l not in tracks]
            for l in tracks:
                sections.append({"tab": track_name(l["heading"]), "lists": shared + [l]})
        else:
            sections.append({"tab": tab, "lists": lists})
    for s in sections:
        s["rules"] = to_rules(s["lists"])
    prose = False
    if not sections:
        rules = prose_rules(page) or [{"label": "This program's requirements are written out in paragraphs; read them on the catalog page.",
                                       "count": 1, "codes": [], "manual": True}]
        sections, prose = [{"tab": "Requirements", "lists": [], "rules": rules}], True
    out = {"title": title, "url": BASE + path, "kind": program_kind(path, title), "sections": sections}
    if prose:
        out["fromProse"] = True  # written as paragraphs; read as best we can
    return out


PROGRAM_SLUG = re.compile(r"-(ba|bs|bba|bfa|barch|minor|major|supp|bs[a-z]{2}|bga)/$|minor", re.I)
STOP_HEADINGS = re.compile(r"note|track|honou?rs|outcome|sample|advis|abroad|recommend|overview|admission|declar", re.I)


def prose_rules(page):
    """Requirements written as bullet lists ("Political Theory (POLS 10600 or POLS 20600)") rather than a
    course table. Each innermost bullet becomes one rule; bullets under notes/tracks/honors headings are skipped."""
    start = page.find('<div id="requirementstextcontainer"')
    if start < 0:
        return []
    body = page[start:]
    end = re.search(r'<div id="(?!requirementstext)[a-z]+container"|<footer|<div id="footer', body[10:])
    body = body[: end.start() + 10] if end else body
    cut = next((h.start() for h in re.finditer(r"<h[2-5][^>]*>(.*?)</h[2-5]>", body, flags=re.S) if STOP_HEADINGS.search(clean(h.group(1)))), None)
    body = body[:cut] if cut else body
    # Innermost bullets: the text after each <li> up to its </li>, skipping bullets that hold a nested list
    raw_items = [chunk.split(">", 1)[1].split("</li>")[0] for chunk in body.split("<li")[1:] if ">" in chunk]
    raw_items = [li for li in raw_items if "<ul" not in li and "<ol" not in li]
    items = [clean(li) for li in raw_items]
    all_codes = [c for li in raw_items for c in CODE.findall(li)]
    counts = {}
    for subj, _ in all_codes:
        counts[subj] = counts.get(subj, 0) + 1
    main = max(counts, key=counts.get) if counts and max(counts.values()) / len(all_codes) >= 0.6 else None
    rules = []
    for text, li in zip(items, raw_items):
        if not text or SKIP_TEXT.search(text):
            continue
        codes = list(dict.fromkeys(f"{a} {b}" for a, b in CODE.findall(li)))
        label = re.split(r"(?<=[a-z\)])\.\s", text)[0][:140]
        count = choice_count(text, "")
        if codes:
            # "CHEM 10171/CHEM 11171" = lecture + lab: keep the lecture; "X or Y" / "two of X, Y, Z" = choices
            if count == 1 and not re.search(r"\bor\b|\bone of\b", text, re.I):
                codes = codes[:1]
            rules.append({"label": label, "count": count, "codes": codes})
            continue
        levels = level_filter(text, main)
        if levels:
            rules.append({"label": label, "count": count, "codes": [], **levels})
        else:
            rules.append({"label": label, "count": count, "codes": [], "manual": True})
    return rules


NUMBER_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
                "a": 1, "an": 1, "any": 1}
CHOICE = re.compile(
    r"\b(select|choose|complete|take|pick)\b|\bof the following\b|\bfrom the following\b|\bone course from\b|\bfrom among\b",
    re.I,
)
SKIP_TEXT = re.compile(r"^total (credit )?hours|^total$|^hours$|^code\b|university core|^(first|second) semester$|^(first|second|third|fourth) year$|^college of [a-z ]+ requirements?$", re.I)


def choice_count(text, hours):
    """'Select two of the following' -> 2; 'Complete 6 credit hours from' -> 2 (3-credit courses)."""
    m = re.search(r"\b(\d+)\s*(credit|hour|cr\b)", text, re.I)
    if m:
        return max(1, round(int(m.group(1)) / 3))
    m = re.search(r"\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an|any)\b\s+(?:[\w-]+\s+){0,3}?(courses?|classes|electives?|seminars?|of|from)\b", text, re.I)
    if m:
        w = m.group(1).lower()
        return int(w) if w.isdigit() else NUMBER_WORDS[w]
    if hours and re.fullmatch(r"\d+(\.\d+)?", hours):
        return max(1, round(float(hours) / 3))
    return 1


LEVEL_DIGITS = re.compile(r"\b(?:[A-Z]{2,5}\s)?([1-4])0000\b|\b([1-4])xxxx\b", re.I)
HIGHER = re.compile(r"\b(or|and) (higher|above)\b|\bor more advanced\b|\bupper[- ]level\b", re.I)


def level_filter(text, main_subject):
    """'Three courses at the 30000-level or higher' -> {subjects: [main], levels: [3, 4]}.
    'CLLA 20000 and higher' -> {subjects: [CLLA], levels: [2, 3, 4]}. None if the text has no level."""
    digits = sorted({int(a or b) for a, b in LEVEL_DIGITS.findall(text)})
    named_any = re.findall(r"\b([A-Z]{3,5})\s(?:courses?|electives?)\b", text)
    if not digits:
        if re.search(r"\bupper[- ]level\b", text, re.I):
            digits = [3]
        elif named_any or (main_subject and re.search(r"\bat any level\b", text, re.I)):
            return {"subjects": sorted(set(named_any)) or [main_subject], "levels": [1, 2, 3, 4]}
        else:
            return None
    levels = list(range(digits[0], 5)) if HIGHER.search(text) else digits
    named = re.findall(r"\b([A-Z]{2,5})\s[1-4]0000\b", text)
    subjects = sorted(set(named)) or ([main_subject] if main_subject else [])
    if not subjects:
        return None
    return {"subjects": subjects, "levels": levels}


def looks_like_title(text):
    """'Global Cinema I' or 'Critical Approaches to Screen Cultures' (a course named without its number),
    not 'One course approved by the director' or '6 electives (3 at the 40000 level)'."""
    words = text.split()
    if not 1 <= len(words) <= 9 or re.search(r"\d|[():;,]|\b(course|courses|elective|electives|credit|credits|approved|or|any)\b", text, re.I):
        return False
    small = {"of", "and", "the", "to", "in", "for", "a", "an", "on", "&"}
    return all(w[0].isupper() or w.lower() in small for w in words)


def main_subject_of(lists):
    """The department most of a program's listed courses come from, if one clearly dominates."""
    counts = {}
    for lst in lists:
        for row in lst["rows"]:
            for c in row.get("codes", [])[:1]:
                subj = c.split(" ")[0]
                counts[subj] = counts.get(subj, 0) + 1
    if not counts:
        return None
    subj, n = max(counts.items(), key=lambda kv: kv[1])
    return subj if n / sum(counts.values()) >= 0.6 else None


def to_rules(lists):
    """Turn course-list rows into simple requirement rules:
    {label, count, codes, subjects?, levels?, note?, group?, manual?}.
    `codes`: any of these exact courses. `subjects` + `levels`: any course in that department at that level.
    `manual`: written only in words (e.g. "approved by the director"), shown to the student but not checked."""
    main_subject = main_subject_of(lists)
    rules = []
    for lst in lists:
        header = lst["heading"]
        group = None  # an open "select N of the following" rule
        rows = lst["rows"]
        # A table with no courses at all is a credit summary ("Theology 6", "Free Electives 24"), not requirements
        if not any(r.get("codes") or (r["kind"] == "comment" and looks_like_title(r.get("text", ""))) for r in rows):
            continue
        for i, row in enumerate(rows):
            kind, text, hours = row["kind"], row.get("text", ""), row.get("hours", "")
            if kind == "header":
                if SKIP_TEXT.search(text):
                    continue
                if group is not None and TRACK.search(text):
                    # "Concentration Option 2: ..." under "4 courses from one concentration": more choices for that rule
                    continue
                header, group = text, None
                # A heading with nothing under it ("Core II: Genetics") is a requirement described elsewhere on the page
                nxt = rows[i + 1]["kind"] if i + 1 < len(rows) else None
                if nxt in (None, "header") and hours:
                    rules.append({"label": text, "count": choice_count(text, hours), "codes": [], "manual": True})
                continue
            if kind == "subcomment":
                if rules:
                    rules[-1]["note"] = (rules[-1].get("note", "") + " " + text).strip()
                continue
            if kind == "comment":
                if SKIP_TEXT.search(text):
                    continue
                count = choice_count(text, hours)
                levels = level_filter(text, main_subject)
                is_choice = CHOICE.search(text) or text.rstrip().endswith(":")
                rule = {"label": text.rstrip(":"), "count": count, "codes": [], "group": header or None}
                if levels:
                    rule.update(levels)
                elif not is_choice and looks_like_title(text):
                    rule["titles"] = [text]
                elif not is_choice:
                    rule["manual"] = True
                rules.append(rule)
                group = rule if is_choice else None
                continue
            codes = row.get("codes") or []
            if not codes:
                continue
            if kind == "or" and rules and group is None:
                rules[-1]["codes"].append(codes[0])
                continue
            if group is not None:
                group["codes"].append(codes[0])
                continue
            rules.append({"label": text or codes[0], "count": 1, "codes": [codes[0]], "group": header or None})
    out = []
    for r in rules:
        r["codes"] = list(dict.fromkeys(r["codes"]))
        if not r["codes"] and not r.get("subjects") and not r.get("titles"):
            r["manual"] = True
            r.pop("levels", None)
        out.append({k: v for k, v in r.items() if v not in (None, False) and (v != [] or k == "codes")})
    return out


def program_kind(path, title):
    slug = path.rstrip("/").rsplit("/", 1)[-1]
    t = title.lower()
    if "minor" in slug or "minor" in t:
        return "minor"
    if slug.endswith("-supp") or "supplementary" in t:
        return "supplementary major"
    if "concentration" in t:
        return "concentration"
    return "major"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data-dir", default=str(ROOT / "data"))
    ap.add_argument("--from-cache", action="store_true", help="Read saved pages only; no network")
    ap.add_argument("--out", default=str(ROOT.parent / "web" / "data" / "programs.json"))
    args = ap.parse_args()
    raw = Path(args.data_dir) / "catalog_raw"
    started = time.time()
    programs = {}
    try:
        sitemap = fetch(SITEMAP, raw, "_sitemap", args.from_cache)
        if not sitemap:
            sys.exit("Couldn't load the catalog's site map.")
        paths = page_list(sitemap)
        print(f"{len(paths)} undergraduate pages to check", flush=True)
        for i, path in enumerate(paths, 1):
            page = fetch(BASE + path, raw / "programs", cache_name(path), args.from_cache)
            if page and ("sc_courselist" in page or PROGRAM_SLUG.search(path)):
                p = parse_program(path, page)
                if p["sections"]:
                    for s in p["sections"]:
                        del s["lists"]  # raw rows stay in the saved page; the site only needs the rules
                    programs[cache_name(path)] = p
            if i % 25 == 0 or i == len(paths):
                print(f"  {i}/{len(paths)} pages, {len(programs)} with requirements", flush=True)
        for college in COLLEGES:
            path = f"/undergraduate/{college}/"
            page = fetch(BASE + path, raw / "programs", f"_college_{college}", args.from_cache)
            if page and ("sc_courselist" in page or "sc_plangrid" in page):
                p = parse_program(path, page)
                if p["sections"] and not p.get("fromProse"):
                    for s in p["sections"]:
                        del s["lists"]
                    p["kind"] = "college"
                    programs[college] = p
        for key, p in programs.items():
            college = key.split("__")[0]
            if p["kind"] != "college" and college in programs:
                p["college"] = college
    except Refused as e:
        sys.exit(f"STOPPED: {e}. Nothing was retried.")
    except KeyboardInterrupt:
        sys.exit("\nPaused. Run the same command again to continue.")

    out = {
        "source": "University of Notre Dame Undergraduate Catalog (catalog.nd.edu)",
        "collected_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "programs": programs,
    }
    Path(args.out).write_text(json.dumps(out, indent=1))
    kinds = {}
    for p in programs.values():
        kinds[p["kind"]] = kinds.get(p["kind"], 0) + 1
    print(f"\nDone: {len(programs)} programs ({', '.join(f'{v} {k}s' for k, v in sorted(kinds.items()))}) -> {args.out}")
    print(f"Took {(time.time() - started) / 60:.1f} min.")


if __name__ == "__main__":
    main()
