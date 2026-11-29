# PathFinder (website)

The Next.js app behind PathFinder. See the [main README](../README.md) for what it does and how it works.

## Run it locally

```
cd web
npm install
npm run dev
```

Then open http://localhost:3000. It works without any keys: requests are read by a built-in parser, and accounts and usage tracking stay off.

To turn on the AI, put an Anthropic API key in `web/.env.local` (never commit this file) and restart:

```
ANTHROPIC_API_KEY=your-key-here
```

For accounts and usage stats, see [`SETUP.md`](../SETUP.md) (Supabase keys go in the same file).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Run the site with live reload |
| `npm test` | All tests, including the lock-and-shuffle stress test on real class data |
| `npx tsc --noEmit` | Type check |
| `npx eslint src` | Lint |
| `npm run build` | Production build |

## Where things are

| File | What it does |
|---|---|
| `src/components/Planner.tsx` | The main page: start screen, schedule, lock and shuffle, chat bar |
| `src/components/WeekCalendar.tsx` | Week view with hover/tap details |
| `src/app/api/plan/route.ts` | Request → structured plan → schedules, alternatives and a one-sentence reply |
| `src/lib/ai.ts` | Claude reads typed text, pastes and screenshots into a structured request |
| `src/lib/request.ts` | The request format, the built-in parser, requirement matching |
| `src/lib/schedule.ts` | Conflict-free schedule search and ranking |
| `src/lib/alternatives.ts` | Every requirement's other classes, ranked, for shuffling |
| `src/lib/shuffle.ts` | Lock, shuffle, Shuffle-all and undo (runs in the browser) |
| `src/lib/doublecount.ts` | Which two requirements one class may fill |
| `src/lib/restrictions.ts`, `prereqs.ts` | Class-year/college restrictions and prerequisite rules |
| `src/lib/catalogPrograms.ts`, `audit.ts` | Every major and minor's requirements; the degree plan page |
| `src/lib/transcript.ts` | Reads a transcript PDF inside the browser |
| `data/` | Class data (`sections_<term>.json`) and program requirements, refreshed by GitHub Actions |
