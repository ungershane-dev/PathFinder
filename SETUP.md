# Putting PathFinder online

About 30–40 minutes, once. Everything is free to start. Do the steps in order;
each one tells you which value to copy for a later step. Never paste keys into
chat, email, or code files that get committed. They go only in the places named.

## 1. GitHub: store the code (5 min)

1. Create an account at github.com (use any email).
2. Click **New repository**. Name it `pathfinder`. Choose **Private**. Don't add a README.
3. Claude pushes the code for you once the repository exists (or follow the
   "push an existing repository" commands GitHub shows).

The `.github/workflows` folder sets up two scheduled jobs automatically:
seat refreshes (every 30 min during registration, daily otherwise) and a weekly
full class refresh. You can run either by hand from the repository's **Actions** tab.

## 2. Supabase: login, saved schedules, usage stats (10 min)

1. Create an account at supabase.com → **New project**. Name: `pathfinder`.
   Pick a strong database password and save it in your password manager. Region: East US.
2. When it's ready: **SQL Editor → New query**, paste everything in
   `web/supabase/schema.sql`, click **Run**. You should see "Success".
3. **Project Settings → API**. You'll need three values in step 4:
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` `public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY` (secret: server only)

### Google sign-in (ND accounts only)

1. Go to console.cloud.google.com, create a project called `PathFinder`.
2. **APIs & Services → OAuth consent screen**: External, app name PathFinder,
   your email as support contact. Add scopes `email` and `profile` only.
3. **Credentials → Create credentials → OAuth client ID → Web application**.
   Under **Authorized redirect URIs** add the callback URL Supabase shows in
   **Authentication → Providers → Google** (it looks like
   `https://<project>.supabase.co/auth/v1/callback`).
4. Copy the Client ID and Client secret into Supabase's Google provider and enable it.
5. In Supabase **Authentication → URL Configuration**, set Site URL to your
   Vercel address from step 4 (and add `http://localhost:3000` for testing).

PathFinder itself rejects any account that isn't `@nd.edu`, even if Google lets it through.

## 3. Anthropic: the AI that understands typed requests (5 min)

1. console.anthropic.com → create an account → **Billing**: add $10 of credit.
2. **Limits**: set a monthly spend limit (start with $25).
3. **API Keys → Create key** → `ANTHROPIC_API_KEY` (secret: server only).

Without a key, PathFinder still works using its built-in request reader.

## 4. Vercel: host the website (10 min)

1. vercel.com → sign up **with GitHub** → **Add New → Project** → import `pathfinder`.
2. **Root Directory: `web`**. Framework: Next.js (detected automatically).
3. **Environment Variables**, add:

| Name | Value |
|---|---|
| `ANTHROPIC_API_KEY` | from step 3 |
| `NEXT_PUBLIC_SUPABASE_URL` | from step 2 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | from step 2 |
| `SUPABASE_SERVICE_ROLE_KEY` | from step 2 |
| `ADMIN_EMAILS` | your @nd.edu email, plus any personal email, comma-separated (who can see the stats page) |

Optional limits (defaults shown): `AI_DAILY_LIMIT_ANON=30`, `AI_DAILY_LIMIT_USER=80`, `AI_DAILY_LIMIT_TOTAL=5000`.

4. **Deploy**. Your site is live at `https://pathfinder-<something>.vercel.app`.
   A custom domain (about $12/year) can be added later under **Settings → Domains**.

Every time the data jobs commit fresh seat counts, Vercel redeploys automatically (about a minute).

## 5. Check it works

- Open the site, type "two art and literature classes and a history, no fridays".
- Sign in with your ND Google account; save a schedule; open it again from **Saved schedules**.
- Visit `/admin` while signed in to see usage.
- In GitHub **Actions**, run **Refresh seats** by hand once and check it finishes green.

## Each new semester

1. When ND publishes the next schedule (late October for spring, late March for fall), change
   `TERM_CODE` in both workflow files (`202710` = Fall 2027, `202720` = Spring 2028).
2. Run **Full class refresh** from the Actions tab.
3. Update the registration dates in `collector/refresh_schedule.json` from registrar.nd.edu.
