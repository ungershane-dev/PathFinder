#!/usr/bin/env python3
"""PathFinder - NOVO class data collector.

Collects one term's sections for a small set of subjects from Notre Dame's
public NOVO "Browse Classes" (no login), politely and honestly labeled.

Run from the macOS Terminal:
    cd ~/Documents/PathFinder
    python3 collect_novo.py                 # full collection, Spring 2027
    python3 collect_novo.py --from-cache    # rebuild the output from saved downloads, no network
    python3 collect_novo.py --seats-only    # quick refresh of seats/waitlists in an existing file

Modes:
  full (default)  list sections, then fetch details for each (cached; resumable)
  --seats-only    re-run only the list searches (~100 requests) and update seat
                  counts in the existing output file. Used by the scheduled job.
  --from-cache    never touches the network; builds the output from data/raw/
  --if-due FILE   with --seats-only: exit quietly unless a refresh is due per FILE

Politeness rules built in:
  * one request at a time, ~1 second apart
  * honest User-Agent identifying the project
  * every response cached in data/raw/, so re-running never re-downloads
  * stops immediately on 401/403/429 or a redirect to a login page
"""
import argparse
import html
import http.cookiejar
import json
import random
import re
import ssl
import string
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE = "https://bxeregprod.oit.nd.edu/StudentRegistration/ssb"
UA = "PathFinder-ND/0.1 (student course-planning project)"
DEFAULT_SUBJECTS = ["ECON", "FIN", "FTT", "CDT", "THEO"]
# University core requirement attributes (from PATH's "Core Requirements" menu)
CORE_ATTRIBUTES = ["WKAL", "WKCD", "WKDT", "WKFP", "WKFT", "WKHI", "WKIN", "WKLC",
                   "WKQR", "WKSP", "WKSS", "WKST", "WRIT", "WRRH", "USEM"]
DELAY_SECONDS = 1.0
PAGE_SIZE = 50

ROOT = Path(__file__).resolve().parent
DAYS = [("M", "monday"), ("T", "tuesday"), ("W", "wednesday"), ("R", "thursday"),
        ("F", "friday"), ("S", "saturday"), ("U", "sunday")]

try:
    import certifi  # type: ignore

    CTX = ssl.create_default_context(cafile=certifi.where())
except Exception:
    CTX = ssl.create_default_context()


SERVER_ERROR_WAITS = (60, 300, 900)  # seconds; then give up


class Refused(Exception):
    pass


class NotCached(Exception):
    pass


class Client:
    def __init__(self, term, raw_dir, offline=False, use_cache=True):
        self.term = term
        self.raw_dir = Path(raw_dir)
        self.offline = offline
        self.use_cache = use_cache
        self.session = "pf" + "".join(random.choices(string.ascii_lowercase + string.digits, k=10))
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),
            urllib.request.HTTPSHandler(context=CTX),
        )
        self.requests_made = 0
        self.cache_hits = 0

    def _fetch(self, path, params=None, form=None):
        if self.offline:
            raise NotCached(path)
        url = BASE + path + ("?" + urllib.parse.urlencode(params) if params else "")
        data = urllib.parse.urlencode(form).encode() if form is not None else None
        req = urllib.request.Request(url, data=data, headers={
            "User-Agent": UA,
            "Accept": "application/json, text/html, */*; q=0.01",
            "X-Requested-With": "XMLHttpRequest",
        })
        # A brief NOVO outage (HTTP 5xx or a dropped connection) gets a few patient retries;
        # a refusal (401/403/429 or a login page) still stops immediately.
        waits = list(SERVER_ERROR_WAITS)
        while True:
            time.sleep(DELAY_SECONDS)
            self.requests_made += 1
            try:
                with self.opener.open(req, timeout=45) as r:
                    final, status, body = r.geturl(), r.status, r.read().decode("utf-8", "replace")
            except urllib.error.HTTPError as e:
                final, status, body = url, e.code, e.read().decode("utf-8", "replace")
            except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
                final, status, body = url, 599, str(e)
            if status in (401, 403, 429) or "login" in final.lower() or "okta" in final.lower():
                raise Refused(f"NOVO refused {path} (HTTP {status}, {final})")
            if status >= 500:
                if not waits:
                    raise Refused(f"NOVO server error on {path} (HTTP {status}) - try again later")
                wait = waits.pop(0)
                print(f"  NOVO server error (HTTP {status}); waiting {wait // 60} min, then trying again", flush=True)
                time.sleep(wait)
                continue
            return body

    def cached(self, kind, key, path, params=None, form=None):
        """Fetch once; afterwards read from the raw cache (unless use_cache is off)."""
        safe = re.sub(r"[^A-Za-z0-9_-]", "_", key)
        f = self.raw_dir / self.term / kind / f"{safe}.txt"
        if self.use_cache and f.exists():
            self.cache_hits += 1
            return f.read_text()
        body = self._fetch(path, params, form)
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(body)
        return body

    def select_term(self):
        if self.offline:
            return
        self._fetch("/term/search", {"mode": "search"}, form={
            "term": self.term, "studyPath": "", "studyPathText": "",
            "startDatepicker": "", "endDatepicker": "", "uniqueSessionId": self.session,
        })

    def reset(self):
        if self.offline:
            return
        self._fetch("/classSearch/resetDataForm", form={})


def strip_html(fragment):
    text = re.sub(r"<!--.*?-->", " ", fragment, flags=re.S)
    text = re.sub(r"<br\s*/?>|</(p|div|li|tr|h\d)>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    lines = [" ".join(l.split()) for l in text.splitlines()]
    return "\n".join(l for l in lines if l).strip()


class SearchIgnored(Exception):
    pass


def search(client, field, value):
    """Search NOVO by one criterion: field is 'subject' or 'attribute'."""
    sections, offset, total = [], 0, None
    client.select_term()
    while total is None or offset < total:
        body = client.cached("search", f"{field}_{value}_{offset}", "/searchResults/searchResults", params={
            f"txt_{field}": value, "txt_term": client.term, "startDatepicker": "", "endDatepicker": "",
            "uniqueSessionId": client.session, "pageOffset": offset, "pageMaxSize": PAGE_SIZE,
            "sortColumn": "subjectDescription", "sortDirection": "asc",
        })
        j = json.loads(body)
        if not j.get("success"):
            raise Refused(f"search for {field}={value} did not succeed: {body[:200]}")
        page = j.get("data") or []
        # Safety check: if NOVO ignored our filter we'd page through the whole catalog.
        if offset == 0 and page:
            if field == "subject":
                ok = all(s.get("subject") == value for s in page)
            else:
                ok = all(any(a.get("code") == value for a in s.get("sectionAttributes") or []) for s in page)
            if not ok:
                client.reset()
                raise SearchIgnored(f"NOVO ignored the {field} filter '{value}'")
        total = j.get("totalCount") or 0
        sections.extend(page)
        offset += PAGE_SIZE
    client.reset()
    return sections, total


def parse_meetings(body):
    out, instructors = [], []
    for m in json.loads(body).get("fmt", []):
        mt = m.get("meetingTime") or {}
        out.append({
            "days": "".join(c for c, k in DAYS if mt.get(k)),
            "start": mt.get("beginTime"),          # "0930"
            "end": mt.get("endTime"),              # "1045"
            "building": mt.get("buildingDescription"),
            "room": mt.get("room"),
            "type": mt.get("meetingTypeDescription"),
            "start_date": mt.get("startDate"),
            "end_date": mt.get("endDate"),
        })
        for f in m.get("faculty") or []:
            name = html.unescape(f.get("displayName") or "")
            if name and name not in instructors:
                instructors.append(name)
    return out, instructors


def fetch_subjects(client):
    """Every subject code NOVO lists for the term (saved, so re-runs don't re-download)."""
    body = client.cached("subjects", "all", "/classSearch/get_subject",
                         params={"searchTerm": "", "term": client.term, "offset": 1, "max": 500})
    codes = [x.get("code") for x in json.loads(body) if x.get("code")]
    if not codes:
        raise Refused("NOVO returned no subjects")
    return codes


def list_sections(client, args):
    """Step 1: run the list searches. Returns {crn: raw section}."""
    found = {}
    searches = [("subject", s) for s in args.subjects] + [("attribute", a) for a in args.attributes]
    for field, value in searches:
        try:
            raw, total = search(client, field, value)
        except SearchIgnored as e:
            print(f"SKIPPED {field} {value}: {e}", flush=True)
            continue
        except NotCached:
            print(f"SKIPPED {field} {value}: not in the saved downloads", flush=True)
            continue
        if args.undergrad_only:
            raw = [s for s in raw if int(s["courseNumber"][:1] or 0) < 6]
        if not args.all_campuses:
            raw = [s for s in raw if html.unescape(s.get("campusDescription") or "Main") == "Main"]
        new = sum(1 for s in raw if s["courseReferenceNumber"] not in found)
        for s in raw:
            found.setdefault(s["courseReferenceNumber"], s)
        if not args.quiet:
            print(f"{field} {value}: {total} listed, {len(raw)} kept, {new} new (total so far: {len(found)})", flush=True)
    return found


def seat_fields(s):
    return {
        "capacity": s.get("maximumEnrollment"),
        "enrolled": s.get("enrollment"),
        "seats_available": s.get("seatsAvailable"),
        "waitlist_count": s.get("waitCount"),
        "waitlist_capacity": s.get("waitCapacity"),
        "open": s.get("openSection"),
    }


def build_section(client, term, s, course_info, offline):
    crn = s["courseReferenceNumber"]
    code = f"{s['subject']} {s['courseNumber']}"
    form = {"term": term, "courseReferenceNumber": crn}

    def get(kind, path, params=None, form=None):
        try:
            return client.cached(kind, crn, path, params=params, form=form)
        except NotCached:
            return None

    meetings_body = get("meetings", "/searchResults/getFacultyMeetingTimes",
                        params={"term": term, "courseReferenceNumber": crn})
    meetings, instructors = parse_meetings(meetings_body) if meetings_body else ([], [])
    restrictions_body = get("restrictions", "/searchResults/getRestrictions", form=form)

    if code not in course_info:
        desc = get("description", "/searchResults/getCourseDescription", form=form)
        pre = get("prereqs", "/searchResults/getSectionPrerequisites", form=form)
        if desc is not None or not offline:
            course_info[code] = {
                "description": strip_html(desc or ""),
                "prerequisites": strip_html(pre or ""),
            }

    return {
        "term": term,
        "crn": crn,
        "code": code,
        "subject": s["subject"],
        "number": s["courseNumber"],
        "section": s.get("sequenceNumber"),
        "title": html.unescape(s.get("courseTitle") or ""),
        "credits": s.get("creditHours") if s.get("creditHours") is not None else s.get("creditHourLow"),
        "credits_max": s.get("creditHourHigh"),
        "schedule_type": s.get("scheduleTypeDescription"),
        "instruction_method": s.get("instructionalMethodDescription"),
        "part_of_term": s.get("partOfTerm"),
        "campus": html.unescape(s.get("campusDescription") or ""),
        **seat_fields(s),
        "attributes": [{"code": a.get("code"), "description": html.unescape(a.get("description") or "")}
                       for a in s.get("sectionAttributes") or []],
        "cross_list": s.get("crossList"),
        "linked": s.get("isSectionLinked"),
        "link_identifier": s.get("linkIdentifier"),
        "meetings": meetings,
        "instructors": instructors,
        "restrictions": strip_html(restrictions_body or ""),
    }


def flagged_codes(sections, course_info):
    """Course codes whose sections likely have their own, different topic rather than
    one shared course description: sections under the code have different titles, or
    the shared description names a section-specific topic ("Section information text")."""
    titles = {}
    for s in sections:
        titles.setdefault(s["code"], set()).add(s["title"])
    flagged = {code for code, t in titles.items() if len(t) > 1}
    flagged |= {code for code, info in course_info.items()
                if "Section information text" in (info.get("description") or "")}
    return flagged


def fetch_section_description(client, term, crn):
    """A section's own description (as opposed to the one shared course-wide in course_info)."""
    try:
        body = client.cached("description", crn, "/searchResults/getCourseDescription",
                             form={"term": term, "courseReferenceNumber": crn})
    except NotCached:
        return None
    return strip_html(body or "")


def fetch_flagged_descriptions(client, term, all_sections, course_info, quiet=False):
    """For courses whose sections may each cover a different topic, fetch and store a
    description on every section itself (not just once per course code)."""
    flagged = flagged_codes(all_sections, course_info)
    if not flagged:
        return
    to_fetch = [s for s in all_sections if s["code"] in flagged]
    if not quiet:
        print(f"\nFetching per-section descriptions for {len(flagged)} courses "
              f"({len(to_fetch)} sections)...", flush=True)
    for i, s in enumerate(to_fetch, 1):
        desc = fetch_section_description(client, term, s["crn"])
        if desc is not None:
            s["description"] = desc
        if not quiet and (i % 25 == 0 or i == len(to_fetch)):
            print(f"  {i}/{len(to_fetch)} section descriptions ({client.requests_made} requests so far)", flush=True)


def refresh_due(schedule_file, out_file):
    """Decide whether a seats refresh should run now, per the schedule file."""
    cfg = json.loads(Path(schedule_file).read_text())
    now = datetime.now(timezone.utc)
    every = cfg.get("default_every_minutes", 1440)
    for w in cfg.get("windows", []):
        start = datetime.fromisoformat(w["start"]).replace(tzinfo=timezone.utc)
        end = datetime.fromisoformat(w["end"]).replace(tzinfo=timezone.utc)
        if start <= now <= end:
            every = w.get("every_minutes", every)
    if not out_file.exists():
        return True
    last = json.loads(out_file.read_text()).get("seats_updated_at") or json.loads(out_file.read_text()).get("collected_at")
    if not last:
        return True
    age = (now - datetime.fromisoformat(last)).total_seconds() / 60
    return age >= every - 5  # small slack for scheduler jitter


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--term", default="202620", help="Banner term code (202620 = Spring 2027)")
    ap.add_argument("--subjects", nargs="+", default=DEFAULT_SUBJECTS)
    ap.add_argument("--all-subjects", action="store_true",
                    help="Collect every subject NOVO lists (plus the core attributes)")
    ap.add_argument("--attributes", nargs="*", default=CORE_ATTRIBUTES,
                    help="Also collect every section carrying these attributes (default: all core)")
    ap.add_argument("--undergrad-only", action="store_true", default=True)
    ap.add_argument("--all-campuses", action="store_true",
                    help="Include study-abroad sections (default: main campus only)")
    ap.add_argument("--data-dir", default=str(ROOT / "data"), help="Where raw downloads are cached")
    ap.add_argument("--out", help="Output file (default: <data-dir>/sections_<term>.json)")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--from-cache", action="store_true", help="Build output from saved downloads only")
    mode.add_argument("--seats-only", action="store_true", help="Refresh seat counts in an existing output")
    ap.add_argument("--if-due", metavar="SCHEDULE_JSON", help="With --seats-only: only run if a refresh is due")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args()

    data_dir = Path(args.data_dir)
    out_file = Path(args.out) if args.out else data_dir / f"sections_{args.term}.json"
    started = time.time()

    if args.seats_only:
        if not out_file.exists():
            sys.exit(f"No existing {out_file} to update. Run a full collection first.")
        if args.if_due and not refresh_due(args.if_due, out_file):
            print("Seats refresh not due yet.")
            return
        client = Client(args.term, data_dir / "raw", use_cache=False)
        args.quiet = True
        if args.all_subjects:
            args.subjects = fetch_subjects(client)
        try:
            found = list_sections(client, args)
        except Refused as e:
            sys.exit(f"STOPPED: {e}")
        data = json.loads(out_file.read_text())
        changed = 0
        for sec in data["sections"]:
            fresh = found.get(sec["crn"])
            if fresh:
                new = seat_fields(fresh)
                if any(sec.get(k) != v for k, v in new.items()):
                    changed += 1
                sec.update(new)
        data["seats_updated_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
        out_file.write_text(json.dumps(data, indent=1))
        print(f"Seats refreshed: {changed} sections changed, {client.requests_made} requests, "
              f"{(time.time() - started) / 60:.1f} min")
        return

    client = Client(args.term, data_dir / "raw", offline=args.from_cache)
    all_sections, course_info = [], {}
    try:
        if args.all_subjects:
            args.subjects = fetch_subjects(client)
            print(f"{len(args.subjects)} subjects in NOVO for this term", flush=True)
        found = list_sections(client, args)
        raw_sections = sorted(found.values(), key=lambda s: (s["subject"], s["courseNumber"], s["sequenceNumber"] or ""))
        if not args.from_cache:
            print(f"\nCollecting details for {len(raw_sections)} sections "
                  f"(roughly {len(raw_sections) * 2.6 / 60:.0f} minutes if nothing is saved yet)...", flush=True)
        for i, s in enumerate(raw_sections, 1):
            all_sections.append(build_section(client, args.term, s, course_info, args.from_cache))
            if not args.from_cache and (i % 25 == 0 or i == len(raw_sections)):
                print(f"  {i}/{len(raw_sections)} sections detailed ({client.requests_made} requests so far)", flush=True)
        fetch_flagged_descriptions(client, args.term, all_sections, course_info, quiet=args.from_cache)
    except Refused as e:
        print(f"\nSTOPPED: {e}\nNothing was retried. Partial data is saved in {data_dir / 'raw'}.", flush=True)
        sys.exit(1)
    except KeyboardInterrupt:
        print("\nPaused. Re-run the same command to continue where it left off.", flush=True)
        sys.exit(1)

    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    out = {
        "source": "NOVO Browse Classes (public), University of Notre Dame",
        "term": args.term,
        "subjects": args.subjects,
        "collected_at": now,
        "seats_updated_at": now,
        "sections": all_sections,
        "courses": course_info,
    }
    out_file.parent.mkdir(parents=True, exist_ok=True)
    out_file.write_text(json.dumps(out, indent=1))
    timed = sum(1 for s in all_sections if s["meetings"])
    print(f"\nDone: {len(all_sections)} sections ({timed} with meeting times), {len(course_info)} courses -> {out_file}")
    print(f"{client.requests_made} requests ({client.cache_hits} from saved downloads) in {(time.time() - started) / 60:.1f} min")


if __name__ == "__main__":
    main()
