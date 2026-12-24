# PathFinder

[![Tests](https://github.com/ungershane-dev/PathFinder/actions/workflows/tests.yml/badge.svg)](https://github.com/ungershane-dev/PathFinder/actions/workflows/tests.yml)

**A course planner for Notre Dame students that's easier than the official one.** Type what you need the way you'd text a friend, and PathFinder builds a conflict-free schedule from every class offered next semester. Keep the classes you like, shuffle the rest, and send each one to PATH (Notre Dame's registration planner) in one click.

**Live:** [pathfinder-taupe-sigma.vercel.app](https://pathfinder-taupe-sigma.vercel.app)

![A built schedule: week view, one class locked, details pop-up](docs/screenshots/schedule.png)

> "two econ electives, one FTT class and a theology, nothing before 11"

<img src="docs/screenshots/phone.png" alt="PathFinder on a phone" width="280" align="right">

## What it does

- **One text box.** Students brain-dump requirements, time rules and preferences in plain English, or paste an advisor's email or a screenshot of their degree progress. Every change happens the same way: "no Fridays," "add a theology," "something about banking."
- **Lock and shuffle.** Lock the classes you like; shuffle any other one to swap in a different class for the same requirement that still fits your week. When perfect fits run out, PathFinder offers near misses ("Starts at 10:30am") before saying nothing is available.
- **Real requirements.** Knows the Economics, Finance, FTT and CDT elective rules, University Core attributes, and the requirement lists of about 190 majors and minors in the catalog, so "physics" picks the version a Biology major actually needs.
- **Double-counters.** When one class honestly fills two requirements (a film class that's also Art & Literature core), it's preferred and counts for both, under the catalog's double-counting rules.
- **Quiet checks.** With a transcript, classes already taken and classes whose prerequisites are clearly missing are left out, and class-year and college restrictions are respected.
- **One click to PATH.** Every class links straight to its PATH page, plus a RateMyProfessors link.

<br clear="right">

## How it works

```
 student's words ──► Claude (Haiku) ──► structured request ──► plain code ──► schedules
 (text, paste,        reads intent only     items + rules        matching, conflicts,
  screenshot)                                                    eligibility, ranking
```

1. **The AI only reads.** Claude turns the message into a structured request (requirements, counts, time rules, classes turned down) through a forced tool call. It never builds the schedule. For topic requests, it also picks which courses match. Without an API key, a built-in parser handles common phrasings.
2. **Code decides everything that must be right.** Requirement matching, time conflicts, eligibility, prerequisites and degree audits are deterministic TypeScript, covered by tests.
3. **Schedule search** is a depth-first search over the most constrained requirements first, with ranking for stated preferences, seats and double-counters. It returns up to eight genuinely different schedules.
4. **Shuffling runs in the browser.** With each schedule, the server sends every requirement's alternatives, already filtered and ranked: perfect fits, then time near-misses, then full classes. Lock, shuffle and undo are then instant, with no server round trip and no AI cost. ([`shuffle.ts`](web/src/lib/shuffle.ts))

## Data, collected honestly

Class data comes from Notre Dame's **public** class search and catalog. No login, no student data. The collectors ([`collector/`](collector/)):

- send one request per second with a user agent that names the project;
- cache every response so nothing is downloaded twice;
- stop immediately on 401/403/429 or a login redirect.

GitHub Actions refresh seat counts every 30 minutes during registration and re-collect everything weekly. Current term (Spring 2027): nearly 5,000 sections of about 2,500 courses in more than 100 subjects.

## Privacy

- **Transcript PDFs are read inside the student's browser** and never uploaded; grades are ignored.
- **Screenshots are read once by the AI and never stored.**
- **Usage tracking records actions only** (a schedule was built, a PATH link was clicked), never what a student typed or which classes they've taken.

## Testing

106 tests run on every change ([workflow](.github/workflows/tests.yml)), including a **stress test** against the real Spring 2027 class list: about 20 realistic requests and thousands of random lock / shuffle presses. After every press it checks that:

- there are no time conflicts and no duplicate classes;
- every class counts for its requirement;
- firm rules never bend;
- locked classes never move;
- every fitting class is shown before any repeats.

```
cd web && npm test                                                    # website
python3 -m unittest collector/test_collect.py collector/test_programs.py   # collectors
```

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Anthropic Claude API · Supabase (Postgres, auth, usage events) · Vercel · GitHub Actions · Python (standard library only) for data collection · Vitest

## Run it locally

See [`web/README.md`](web/README.md). Setup for your own deployment is in [`SETUP.md`](SETUP.md).

---

Built by Shane Unger, Notre Dame '29, with [Claude Code](https://claude.com/claude-code) as a coding partner. Student-built; not affiliated with or endorsed by the University of Notre Dame.
