# Exile Board

Community feedback board for Path of Exile 1 & 2: bugs ranked by how many
players actually hit them ("I have this too"), suggestions ranked by
support/oppose, one account one vote, and live duplicate suggestions while
posting (lexical similarity only — no AI).

> This product isn't affiliated with or endorsed by Grinding Gear Games in any way.

## Stack

- **Next.js** (App Router, TypeScript, plain CSS) — deploy target: **Vercel**
- **Supabase Postgres** — accessed server-side only with the secret/service-role
  key; RLS is enabled with no anon policies
- **Google OAuth** login now, **Reddit OAuth** code gated behind env
  config, and **PoE OAuth** linking later (GGG registration is currently
  closed — see `lib/poe.ts`). Steam login was removed 2026-12-27.

## Demo mode (no setup)

With no Supabase env vars set, the app runs fully on seeded **sample data**
(labelled in the UI) with a mock "Demo login" (which is an admin, so
moderation can be exercised). State is in-memory and resets on restart.
This is what a fresh Vercel preview shows before Supabase is wired up.
Demo data is never real community data.

```bash
npm install
npm run dev        # http://localhost:3000
```

## Going live — exact steps

### 1. Supabase project + migration

1. Create a project at https://supabase.com (free tier is fine to start).
2. Open **SQL Editor**, paste the contents of
   `supabase/migrations/0001_init.sql`, and run it. Then run
   `supabase/migrations/0002_google_identity.sql` (allows the `google`
   identity provider), then `supabase/migrations/0003_remove_steam_add_reddit.sql`
   (providers become google/poe/reddit; drops the old Steam id column).
   This creates all tables,
   the vote-counter trigger, `similar_posts` and `merge_posts` RPCs, and
   locks everything down with RLS.
3. In **Project Settings → API**, copy the **Project URL** and the
   **secret / service_role key**. The secret key is server-only — never put
   it in client code or commit it.

### 2. Environment variables

Copy `.env.example` to `.env.local` for local dev, and set the same variables
in Vercel (**Project → Settings → Environment Variables**) for production:

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | yes | Public base URL, no trailing slash. Must match the real domain in production (OAuth redirect URIs are derived from it). |
| `SESSION_SECRET` | yes (prod) | `openssl rand -hex 32`. Signs session cookies. Without it a forgeable dev fallback is used. |
| `SUPABASE_URL` | for live mode | Project URL from step 1. |
| `SUPABASE_SECRET_KEY` | for live mode | Secret/service-role key. `SUPABASE_SERVICE_ROLE_KEY` also accepted. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | optional | Enables "Continue with Google". Both must be set; see step 5. |
| `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET` | optional | Enables "Continue with Reddit". Both must be set; see step 5. |
| `REDDIT_USER_AGENT` | optional | User-Agent sent to Reddit's API. Has a sensible default. |
| `ADMIN_EMAILS` | recommended | Comma-separated emails with moderation rights (status, merge, remove), matched against the verified email from Google sign-in. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | optional | Cloudflare Turnstile anti-bot on post creation. Note: the widget itself still needs to be added to the form; server verification is already wired. |
| `ALLOW_DEMO_LOGIN` | no | Leave unset in production. `true` re-enables mock login even with Supabase configured. |

When `SUPABASE_URL` + `SUPABASE_SECRET_KEY` are set, demo mode turns off
automatically: real posts/votes/users in Postgres, Google (and Reddit, if configured) login.

### 3. Vercel project

1. Push this repo to GitHub (create the repo yourself; nothing here pushes).
2. In Vercel: **Add New → Project → Import** the repo. Framework preset:
   Next.js (auto-detected). No build settings to change.
3. Add the env vars above, then deploy.
4. Add your domain under **Project → Settings → Domains**, and set
   `NEXT_PUBLIC_SITE_URL` to `https://your-domain` (redeploy after changing).

### 4. Admin rights

Admin/moderation rights (status, merge, remove) come from `ADMIN_EMAILS`:
a comma-separated list matched against the **verified email** from Google
sign-in. Put your own email there, redeploy, and sign in with Google.
An `is_admin` flag already stored in the DB is preserved (OR-merged), so
removing an email from the env never silently demotes an existing admin.

### 5. Google login setup

Google sign-in only appears when `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` are both set. To create them:

1. Go to https://console.cloud.google.com and create a project (or pick an
   existing one).
2. **APIs & Services → OAuth consent screen**: choose **External**, fill in
   the app name and your support/developer emails, save. (While the app is
   in "Testing" publishing status, only accounts you add as test users can
   sign in — publish it when you're ready for the public. The scopes used,
   `openid email profile`, are non-sensitive.)
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**,
   application type **Web application**.
4. Under **Authorized redirect URIs**, add exactly:
   - Production: `{NEXT_PUBLIC_SITE_URL}/api/auth/google/callback`
     (e.g. `https://your-domain.example/api/auth/google/callback`)
   - Local dev (optional): `http://localhost:3000/api/auth/google/callback`
5. Copy the **Client ID** and **Client secret** into `GOOGLE_CLIENT_ID` /
   `GOOGLE_CLIENT_SECRET` in Vercel (**Project → Settings → Environment
   Variables**, Production + Preview) and/or `.env.local`, then redeploy.
   Never commit the secret.

Flow notes: `/api/auth/google` redirects to Google with a random `state`
(kept in a short-lived httpOnly cookie, verified on callback for CSRF); the
callback exchanges the code server-side and reads the profile from Google's
userinfo endpoint — the stable `sub` claim is the identity id, so changing
your Google email/name never creates a duplicate account. The verified
email is used only for the `ADMIN_EMAILS` admin check.

### 6. Reddit login (optional, gated)

Reddit sign-in code is in place but **hidden unless both
`REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET` are set**. Reddit closed new
public API access requests on 2026-10-31, so this only activates if you
already have (or later obtain) credentials from an approved Reddit app —
there is currently no self-serve way to get new ones.

If you have credentials: create/select a **web app** whose redirect URI is
exactly `{NEXT_PUBLIC_SITE_URL}/api/auth/reddit/callback`, copy the client
id/secret into Vercel (Production + Preview) and/or `.env.local`, optionally
set `REDDIT_USER_AGENT` to a unique descriptive value, then redeploy.
Flow: `/api/auth/reddit` redirects to Reddit (`identity` scope only,
temporary token, random `state` in an httpOnly cookie verified on
callback); the callback exchanges the code server-side with HTTP Basic
client credentials and reads `/api/v1/me` — the profile `id` is the
identity id, the username is the display name. No Reddit token is stored.

### 7. PoE OAuth (future)

GGG's developer docs currently say new OAuth applications can't be processed,
so there is no client ID yet. `lib/poe.ts` documents the full integration
plan: confidential client, `account:profile` scope only, HTTPS redirect on
the registered domain, and linking the PoE identity to the existing user row
via the `identities` table so votes never double-count. `/api/auth/poe`
currently returns 501 with an explanation.

## How ranking works

- **Bugs:** affected count ("I have this too"), slightly dampened by
  can't-reproduce. No downvotes on bugs.
- **Suggestions/feedback:** Wilson-score lower bound of support vs oppose,
  scaled by volume.
- **Trending:** signal strength with ~36h half-life decay.
- **Top this week / Top all time / New:** as labelled.

Duplicate suggestions combine synonym-normalised token overlap with
character-trigram similarity (`lib/similarity.ts`; SQL equivalent in the
`similar_posts` RPC using `pg_trgm` + `tsvector`). Same game only, category
match boosts the score.

## Project layout

```
app/                  pages + API routes (posts, vote, report, moderate,
                      similar, auth/google, auth/reddit, auth/poe, auth/demo, auth/me)
components/           Board, VoteButtons, NewPostForm, Header, AuthContext
lib/                  types, constants, similarity, ranking, seed (sample
                      data), store (demo + Supabase data layer), session,
                      google, reddit, poe (placeholder), env, ratelimit
supabase/migrations/  0001_init.sql, 0002_google_identity.sql,
                      0003_remove_steam_add_reddit.sql
```

## Known limitations (MVP)

- Rate limiting is in-memory per instance — abuse friction, not a hard
  guarantee on serverless.
- Turnstile server verification is wired but the form widget isn't rendered
  yet; honeypot + rate limits are active regardless.
- No comments (discussion lives on Reddit/forums; this site is the signal),
  no email notifications, follows table exists but no follow UI yet.
- Privacy/Terms pages are placeholders — replace before public launch.
- Demo-mode state resets on restart/cold start.
