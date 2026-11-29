# PathFinder issues to fix

Logged from Shane's testing. Fix in one build unless marked otherwise.

## #1: Talk instead of type: mic button in the chat box (logged Nov 16) — BUILT Nov 16 (`src/components/MicButton.tsx`)
**What:** a small microphone icon inside the chat box, next to Send. Tap, speak, and the words fill the box live (browser's built-in speech-to-text); it stops on a pause or a second tap; the student checks the words and taps Send.
**Rules:** no new text on screen (the browser's own "Allow microphone?" prompt is enough). Hide the mic where the browser can't do speech-to-text (e.g. Firefox). Track mic taps. PathFinder never receives audio, only the words.
**Note:** phones only allow the mic on https, so a real phone test needs the live (Vercel) site. Laptop mic works on localhost.
**Estimate:** about 1 to 1.5 hours.

## #2: A turned-down class still shows up (logged Nov 16) — FIXED Nov 16
**Cause found:** the AI understood the "no" but guessed the wrong course number (MARK 30100 instead of MARK 20100). **Fix:** `src/lib/titles.ts` finds real class titles in the message and spots "not / don't want / except / skip …" before them; code blocks every course with that title by its real numbers.
**What happened:** Shane asked for "2 marketing electives" and said not Foundations of Marketing. PathFinder's own reply repeated it ("two marketing electives (not Foundations of Marketing)"), but the Best fit schedule still included **Foundations of Marketing (MARK 20100)**.
**Expected:** a class the student says no to never appears, in any option.
**Likely cause to check:** the AI understood the "no" (it says so in the reply) but probably didn't record it where code enforces it: `prefs.avoidCourses` or the item's `excludeCodes`. It may have only noted it in the reply. Also check that an exclusion said in the *first* message (not a follow-up "I don't want X") is enforced.
**Screenshot:** Best fit = FIN 40620, FTT 30202, FTT 40410, MARK 20100, MARK 30470, THEO 10001.

## #3: A real class title read as two requirements (logged Nov 16, found in the #2 screenshot; Shane confirmed he meant the class "God and Business?") — FIXED Nov 16
**Fix:** titles found in the message are handed to the AI as "each of these is ONE class", so "god and business" becomes the class (THEO 20677 / BES 20702 / CST 20702). Honors versions, including Honors cross-listings like THEO 20687, are offered only if the student says "honors".
**What happened:** Shane wrote "i know i need to take god and business". **"God and Business?" is a real course** (THEO 20677, cross-listed as BES 20702 / CST 20702; honors THEO 20687 / BES 20687). PathFinder split it into "theology" + "business broadening" and scheduled THEO 10001 and FIN 40620 Trading and Markets instead.
**Expected:** a phrase that matches a real course title is treated as that course, even typed casually (lowercase, no question mark).
**Likely cause to check:** the AI parse should prefer titleQuery/topic when the words match an offered title; code could check the typed text against real titles before the AI splits it into requirements.

## #4: Link to ND's CIFs (course evaluations) for each class (logged Nov 16)
**What:** a small "CIFs" link next to each class (like the Ratings link) that opens that course's Course Instructor Feedback results on Notre Dame's own site. The student logs in there; PathFinder never fetches, sees or stores CIF data (it's behind ND login and meant to stay inside ND).
**Blocked on Shane:** while logged in, open one course's CIF results and paste just the page address (not the contents), so we can see whether ND has a link format that goes straight to a course or instructor. If it doesn't, skip this.
**Rules:** link only; never collect CIFs, never use Shane's ND login. Keep `track()` for clicks, like the Ratings link.
**Estimate:** about 30 minutes once the link format is known.

## #5: Seat alerts, email first (logged Nov 16; not now, later)
**What:** "Text me if ECON 40150 opens up" (or a small "Tell me when a seat opens" on a full class). Saved in Supabase for the signed-in student; after each seat check, anyone watching a class that just opened gets ONE email: "A seat opened in ECON 40150. [Add to PATH plan]". Then that alert turns off. Alerts expire after registration. Unsubscribe link in every email.
**Decisions:** email first (free tier, e.g. Resend). Texts later only if students ask: needs Twilio (~1¢/text + ~$1–2/month number) and US carrier registration (~$20 + monthly, days to weeks to approve) plus consent/STOP handling.
**Speed:** check only watched CRNs every 5–10 min (few NOVO requests, still 1/sec, honest user agent); GitHub scheduled runs can be 5–15 min late.
**Blocked on:** go-live steps (GitHub repo, Supabase, Vercel) and a free email-service account (Shane, ~10 min).
**Estimate:** about 3–4 hours for email; ~2 more hours for texts.

## #6: Double-counters: one class that covers two requirements (logged Nov 16) — PHASE 1 BUILT Nov 16 (`src/lib/doublecount.ts`, `schedule.ts`)
**What:** when nothing stronger decides between classes, prefer one that satisfies more than one of the student's requirements. If one class honestly covers two requested items, it fills both: the schedule has **one fewer class** and the reply says so ("…covers your theology and an econ elective, so you have room for one more class"). A double-counting class shows **two colored dots** (one per requirement); no new text.
**Rules:** follow the catalog's double-counting rules, conservatively: major/elective + core OK; two University core requirements from one class not OK (except stacking tags like Writing Intensive); only overlaps the catalog clearly allows.
**Phase 2 (later):** also prefer classes that knock out unmet core/major requirements from the transcript or /plan programs.

## #7: Lock and shuffle (logged Nov 25) — BUILT Nov 25 (`src/lib/shuffle.ts`, `alternatives.ts`, `WeekCalendar.tsx`)
**What:** keep the classes you like (🔒), shuffle the ones you don't (🔀), like a color-palette app. Same page and week view; the Best fit / Option tabs are gone. Locked cards get their class color border, a faint tint, a snapping lock, and a mini lock in the week view. Shuffle button + undo arrow (space bar on a laptop). Looser fits with one grey line when perfect ones run out; "No classes available" when nothing fits. Hover (or tap) a week-view block for name, code, CRN, time, room, professor and requirement.
**Also found and fixed while building:** classes only for certain programs (e.g. Business Honors) or needing an application were offered first to students without a transcript; now they quietly go last. Mic and screenshot taps weren't being counted. Without the AI, "no classes after 3" was also read as "nothing before 3".
**Not done:** the "related classes" tier for topic requests (the AI doesn't return a separate related list when it finds strong matches).
