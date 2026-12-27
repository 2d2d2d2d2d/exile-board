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
- **Steam OpenID** login now; **PoE OAuth** linking later (GGG registration is
  currently closed — see `lib/poe.ts`)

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
   `supabase/migrations/0001_init.sql`, and run it. This creates all tables,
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
| `NEXT_PUBLIC_SITE_URL` | yes | Public base URL, no trailing slash. Must match the real domain in production (Steam OpenID return URL is derived from it). |
| `SESSION_SECRET` | yes (prod) | `openssl rand -hex 32`. Signs session cookies. Without it a forgeable dev fallback is used. |
| `SUPABASE_URL` | for live mode | Project URL from step 1. |
| `SUPABASE_SECRET_KEY` | for live mode | Secret/service-role key. `SUPABASE_SERVICE_ROLE_KEY` also accepted. |
| `STEAM_API_KEY` | optional | Only fetches Steam display names; login works without it. https://steamcommunity.com/dev/apikey |
| `ADMIN_STEAM_IDS` | recommended | Comma-separated SteamID64s with moderation rights (status, merge, remove). |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | optional | Cloudflare Turnstile anti-bot on post creation. Note: the widget itself still needs to be added to the form; server verification is already wired. |
| `ALLOW_DEMO_LOGIN` | no | Leave unset in production. `true` re-enables mock login even with Supabase configured. |

When `SUPABASE_URL` + `SUPABASE_SECRET_KEY` are set, demo mode turns off
automatically: real posts/votes/users in Postgres, Steam login only.

### 3. Vercel project

1. Push this repo to GitHub (create the repo yourself; nothing here pushes).
2. In Vercel: **Add New → Project → Import** the repo. Framework preset:
   Next.js (auto-detected). No build settings to change.
3. Add the env vars above, then deploy.
4. Add your domain under **Project → Settings → Domains**, and set
   `NEXT_PUBLIC_SITE_URL` to `https://your-domain` (redeploy after changing).

### 4. Steam login notes

- Flow: `/api/auth/steam` redirects to `steamcommunity.com/openid`; the
  callback verifies Steam's signed assertion server-side
  (`check_authentication`) before trusting the SteamID64. Passwords are never
  seen by this site.
- `NEXT_PUBLIC_SITE_URL` must be the exact public origin, or Steam will
  reject the return URL.
- To make yourself admin: sign in once, find your SteamID64 (your profile
  URL / steamid.io), put it in `ADMIN_STEAM_IDS`, redeploy.

### 5. PoE OAuth (future)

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
                      similar, auth/steam, auth/poe, auth/demo, auth/me)
components/           Board, VoteButtons, NewPostForm, Header, AuthContext
lib/                  types, constants, similarity, ranking, seed (sample
                      data), store (demo + Supabase data layer), session,
                      steam, poe (placeholder), env, ratelimit
supabase/migrations/  0001_init.sql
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
