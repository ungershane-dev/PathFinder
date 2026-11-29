# PathFinder

A free, public course-planning site for Notre Dame students, built by Shane Unger (ND sophomore; Film, Television & Theatre and Economics majors, Computing & Digital Technologies minor). Claude does most of the coding. Shane is new to coding, so explain steps in plain words, say what a command does before asking him to run it, and avoid jargon.

## The idea
Students brain-dump what they need into one big text box ("later classes, two econ electives, one FTT class and a theology"). PathFinder returns conflict-free schedule options. Every change happens by typing in the chat ("I don't want Labor Economics", "no Fridays"). Each class has a big **Add to PATH plan** button (deep link into PATH) and a RateMyProfessors link. **The design goal is extreme simplicity: it must feel easier than PATH, never busier.** No filter panels, checkboxes, chips or instruction paragraphs.

## Where things are
- `web/`: the site. Next.js 16 (App Router, cacheComponents, so dynamic content needs Suspense), React 19, TypeScript, Tailwind 4, vitest.
  - `src/components/Planner.tsx`: the main page (start screen + results + bottom chat bar)
  - `src/components/ClassActions.tsx`: Add to PATH button + professor/Ratings link
  - `src/app/api/plan/route.ts`: request → parsed plan → schedules + one-sentence reply
  - `src/lib/ai.ts`: Claude (claude-haiku-5-5, forced `set_request` tool) turns typed text into a PlanRequest; falls back to `parseHeuristic` with no API key
  - `src/lib/request.ts`: PlanRequest types, heuristic parser, `rejectedCourses` ("I don't want X" → `prefs.avoidCourses`)
  - `src/lib/schedule.ts`: conflict-free schedule search; `restrictions.ts`: eligibility; `audit.ts` + `programs.ts`: degree plan page (`/plan`)
  - `src/lib/prereqs.ts`: NOVO prerequisite text -> and/or rules. Only with a transcript (or pasted "already taken" classes) are classes with a clearly missing prerequisite quietly left out; a class named by number always shows. Unknown parts (placement tests) count as met. No on-screen text about prerequisites, ever.
  - Paste anything: the chat box takes up to 6,000 characters (advisor emails, degree-progress text) and pasted/dropped screenshots (shrunk in the browser, sent to the AI once, never saved; a one-line privacy note shows only while one is attached). The AI's `taken` list feeds the prerequisite check like transcript courses.
  - `src/lib/doublecount.ts`: which two requested requirements one class may fill (core + major/college/named class, or a plain Writing Intensive/USEM tag on top of anything; never two core requirements, never twice within majors). `schedule.ts` prefers such classes (bonus 20) and lets one pick fill both slots: one fewer class, two colored dots on the card, one reply sentence ("…covers your X and Y, so you have room for one more class"). Phase 2 (unmet transcript/program requirements) not built yet.
  - `src/lib/titles.ts`: finds real class titles typed in a message ("god and business"); passed to the AI as one class each, and "not/except/skip <title>" is blocked by real course numbers. Honors versions only if the student says honors.
  - Lock and shuffle (Nov 25; top bar Nov 26: the line "Lock 🔒 what you like. Shuffle 🔀 the rest." always shows, with Undo and "Shuffle N classes" next to it; each card has labeled Keep/Kept and Shuffle buttons): one schedule, no option tabs. `src/lib/alternatives.ts` (server) sends every requirement's other classes, ordered perfect fits → time near-misses (grey line like "Starts at 10:30am") → full or program-only/application classes. `src/lib/shuffle.ts` (browser) does lock, shuffle one class (same requirement, no clashes, no repeats until all shown, double-counters try another double first then split), Shuffle button (next-best whole schedule keeping locks, then class by class), undo, and "No classes available" when nothing fits. Chat sends `locked` CRNs; `buildSchedules(..., {locked})` keeps them if they still fit. `WeekCalendar.tsx` shows a details pop-up on hover/tap. Stress test: `shuffle.stress.test.ts`. Firm rules (writing intensive, open only, turned down, taken, prerequisites) never bend; only time wishes do.
  - `src/components/MicButton.tsx`: talk instead of type (browser speech-to-text; hidden where unsupported).
  - `src/lib/transcript.ts` + `TranscriptImport.tsx`: transcript PDF read in the browser only, never uploaded, grades ignored. Screenshots also accepted (up to 6): shrunk in the browser, sent once to `/api/transcript` where the AI copies course codes only (`readTranscriptImages` in `ai.ts`), never saved; a one-line privacy note shows only while they're read
  - `supabase/schema.sql`: accounts, saved schedules, usage events (for tracking hits/interactions)
  - `data/sections_202620.json`: class data the site reads (Spring 2027)
  - `data/programs.json` + `src/lib/catalogPrograms.ts`: every major/minor's requirement lists from catalog.nd.edu (193 programs). Used to pick the version of a class the student's program lists ("physics" for Biology -> PHYS 20210) and by `/plan` for any program (`cat:<key>` ids)
- `collector/collect_programs.py`: reads every undergraduate program page + college pages (Engineering first year, Mendoza core) from catalog.nd.edu's sitemap into `web/data/programs.json`. Same honest rules (1 req/sec, cached in `collector/data/catalog_raw/programs/`, `--from-cache` to re-read without network). ~6 min. Rules marked `manual` are word-only ("check yourself"); `fromProse` programs were read from paragraphs. Re-run once a year when the new catalog is published.
- `collector/collect_novo.py`: downloads classes from NOVO's public class search. Rules: 1 request/second, honest user agent, cache everything in `data/raw`, stop on 401/403/429. Never disguise it as a browser and never use Shane's ND login for collection.
- `.github/workflows/`: seat refresh every 30 min during registration; weekly full refresh.
- `SETUP.md`: account setup steps.

## Key facts
- Term codes: 202620 = Spring 2027, 202710 = Fall 2027.
- PATH deep link that works: `https://classsearch.nd.edu/?details&srcdb=<term>&crn=<CRN>` (catalog.nd.edu's copy is broken).
- AI only parses the request; code does matching, conflicts, eligibility and audits.
- Never put API keys in chat or in code; they go in `web/.env.local` (local) and Vercel env vars.
- Don't run `sudo` or `npm audit fix --force`.

## Commands (from `web/`)
- `npm run dev` → http://localhost:3000
- `npx vitest run` (tests), `npx tsc --noEmit`, `npx eslint src`, `npm run build`
- After a class download: `cp ../data/sections_202620.json data/`

## Decisions already made (don't reopen without asking Shane)
- Shane rejected a PATH-style filter/checkbox layout. Everything goes through the chat box.
- RateMyProfessors is a link only (no scraped ratings).
- Classes come from NOVO's public class search, collected honestly. Never disguise the collector as a browser.
- PATH can't be written to directly (it needs the student's ND login), so the handoff is a deep link per class; PATH asks them to log in once.
- Transcript parsing happens only in the browser. Don't add server upload. (Screenshots are the one exception Shane approved, Nov 14: read by the AI, never stored, with the privacy note.)
- Simplicity above all else (Shane, Nov 14): no explanatory lines, caveats or notices on screen; checks happen silently. Never mention AP scores.
- Don't send Shane's email address to outside services.
- Design: lake teal #1f6a73, paper #f6f7f9, ink #1c2632, Public Sans (via @fontsource, since Google Fonts was blocked). Big, calm, few words.
- Usage tracking (hits, requests, PATH and Ratings clicks) is important. Keep `track()` calls when changing UI.
- The collector waits and retries brief NOVO server errors (1, 5, 15 min) but stops immediately on 401/403/429 or a login redirect.

## Known data gap: per-section descriptions (found Nov 12)
The collector saves ONE description per course number, but 235 timed courses need one per section.
- 25 course numbers run genuinely different classes this term (HIST 13184 = "Beloved Adversary" / "Eastern Wisdom/Modern Life" / "England's Voyages"; ENGL 13186; CSEM 23102; PHIL 30304). These are mostly first-year University Seminars — every freshman takes one and would search them by topic.
- 259 course descriptions contain "Section information text", meaning the real topic is section-specific.
Fix: in `collect_novo.py`, fetch `getCourseDescription` per CRN (not per course code) for courses whose sections have differing titles or whose description contains "Section information text", and store it on the section. ~842 sections, ~14 min at 1 req/sec. Keep the existing cache and retry behaviour. Then the topic-matching feature can pick a specific section, not just a course number.
Find them with: group sections by code; flag any code with >1 distinct section title, or whose description contains "Section information text".

## Status (Nov 29, 2026)
- Live at https://pathfinder-taupe-sigma.vercel.app (Vercel, root `web`), Supabase connected, AI on. Seat counts refresh automatically via GitHub Actions; tests run on every code change.
- Built: chat-first planner, lock and shuffle, double-counters, transcript import (PDF or screenshots), paste anything, mic, degree plan page for all 193 programs, silent prerequisite and eligibility checks, usage tracking.
- Sign-in buttons are hidden until Google sign-in is set up (`NEXT_PUBLIC_GOOGLE_SIGNIN=on` in Vercel turns them on).
- Open items: see `ISSUES.md` (#4 CIF links, #5 seat alerts, #6 phase 2). Later ideas: "ask about a class" Q&A, corequisite labs, Fall 2027 term switch, per-section descriptions (above).
