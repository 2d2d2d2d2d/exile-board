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

## Tests

```bash
npm test           # node:test unit suite in tests/ (Node >= 22.6)
```

Covers the pure core logic: community points (views excluded, sqrt, cap,
idempotent recompute), canonical-URL dedupe, title normalisation /
similarity / clustering, ranking + trending decay, display-name masking,
ingestion filter + engagement gate, session codec (tamper/expiry),
admin-token compare, and vote-kind validation per category. No extra
dependencies — Node's built-in test runner with type stripping. The
older `scripts/check-*.mjs` assertion scripts still pass standalone.

## Going live — exact steps

### 1. Supabase project + migration

1. Create a project at https://supabase.com (free tier is fine to start).
2. Open **SQL Editor**, paste the contents of
   `supabase/migrations/0001_init.sql`, and run it. Then run
   `supabase/migrations/0002_google_identity.sql` (allows the `google`
   identity provider), then `supabase/migrations/0003_remove_steam_add_reddit.sql,
                      0004_email_identity.sql, 0005_ingestion.sql`
   (providers become google/poe/reddit; drops the old Steam id column), then
   `supabase/migrations/0004_email_identity.sql` (adds the `email` provider
   for email+password accounts), then `0005_ingestion.sql` (ingestion
   tables). `0006_curator_identity.sql` is optional hardening (pins the
   system curator to a manual identity; the app resolves it safely
   without it).
   This creates all tables,
   the vote-counter trigger, `similar_posts` and `merge_posts` RPCs, and
   locks everything down with RLS.
3. In **Project Settings → API**, copy the **Project URL**, the
   **secret / service_role key**, and the **publishable (anon) key** (the
   last one enables email+password accounts, step 6). The secret key is
   server-only — never put it in client code or commit it.

### 2. Environment variables

Copy `.env.example` to `.env.local` for local dev, and set the same variables
in Vercel (**Project → Settings → Environment Variables**) for production:

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | yes | Public base URL, no trailing slash. Must match the real domain in production (OAuth redirect URIs are derived from it). |
| `SESSION_SECRET` | yes (prod) | `openssl rand -hex 32`. Signs session cookies. In production with Supabase configured the app fails closed (refuses to sign/verify sessions) if it is missing or under 32 chars; the forgeable dev fallback only applies to demo/dev. |
| `SUPABASE_URL` | for live mode | Project URL from step 1. |
| `SUPABASE_SECRET_KEY` | for live mode | Secret/service-role key. `SUPABASE_SERVICE_ROLE_KEY` also accepted. |
| `SUPABASE_PUBLISHABLE_KEY` | for email accounts | Publishable (anon) key; enables email+password sign-up/sign-in via Supabase Auth. See step 6. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | optional | Enables "Continue with Google". Both must be set; see step 5. |
| `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET` | optional | Enables "Continue with Reddit". Both must be set; see step 7. |
| `REDDIT_USER_AGENT` | optional | User-Agent sent to Reddit's API. Has a sensible default. |
| `ADMIN_EMAILS` | recommended | Comma-separated emails with moderation rights (status, merge, remove), matched against the verified email from Google or email-account sign-in. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | optional | Cloudflare Turnstile anti-bot on post creation. Note: the widget itself still needs to be added to the form; server verification is already wired. |
| `ALLOW_DEMO_LOGIN` | no | Leave unset in production. `true` re-enables mock login even with Supabase configured. |

When `SUPABASE_URL` + `SUPABASE_SECRET_KEY` are set, demo mode turns off
automatically: real posts/votes/users in Postgres, Google login (plus
email+password and Reddit when configured).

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
sign-in or a confirmed email+password account. Put your own email there,
redeploy, and sign in. (A dedicated admin/test email account works the same
way: create it through the normal sign-up flow — or auto-confirm it in the
Supabase dashboard under **Authentication → Users** — and list its email in
`ADMIN_EMAILS`.)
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

### 6. Email + password accounts

Email accounts are handled by **Supabase Auth** — we never hash/store
passwords or send mail ourselves. Sign-up creates the account and Supabase
emails a confirmation link; clicking it lands back on
`{NEXT_PUBLIC_SITE_URL}/?auth=email-confirmed`, after which the user signs
in with email + password. The Supabase Auth user id is stored as an `email`
identity, same model as the OAuth providers.

Setup:

1. Run `supabase/migrations/0004_email_identity.sql` (step 1).
2. Set `SUPABASE_PUBLISHABLE_KEY` (Project Settings → API → publishable /
   anon key) in Vercel (Production + Preview) and/or `.env.local`.
3. In the Supabase dashboard, **Authentication → Sign In / Providers →
   Email**: keep **Confirm email ON** (accounts must click the link before
   they can sign in).
4. **Authentication → URL Configuration**: set **Site URL** to
   `NEXT_PUBLIC_SITE_URL`, and add redirect URLs
   `{NEXT_PUBLIC_SITE_URL}/?auth=email-confirmed` (and
   `http://localhost:3000/?auth=email-confirmed` for local dev). The app
   passes this as `redirect_to` on sign-up/resend; Supabase only honors
   allow-listed URLs.
5. Redeploy. The login modal gains an email form and the header a
   "Sign in with email" button.

Caveats before public launch:

- Supabase's **built-in email sender is heavily rate-limited** (only a few
  confirmation emails per hour, project-wide) and sends from a Supabase
  address with generic templates. Fine for testing/admin accounts; for real
  users configure **custom SMTP** (Authentication → Emails → SMTP Settings,
  e.g. Resend/Postmark/SES) so confirmations actually arrive and carry your
  domain.
- Passwords must be at least 10 characters (enforced in our API and by
  Supabase's own policy settings, which you can tighten in the dashboard).
- Sign-up answers generically ("check your email") whether or not the email
  was already registered, to prevent account enumeration.
- There is no password-reset UI yet; users who forget a password need a
  dashboard-side reset (Authentication → Users) until one is built.

### 7. Reddit login (optional, gated)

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

### 8. PoE OAuth (future)

GGG's developer docs currently say new OAuth applications can't be processed,
so there is no client ID yet. `lib/poe.ts` documents the full integration
plan: confidential client, `account:profile` scope only, HTTPS redirect on
the registered domain, and linking the PoE identity to the existing user row
via the `identities` table so votes never double-count. `/api/auth/poe`
currently returns 501 with an explanation.

### 9. Community ingestion (seed + daily cron)

Real community issues are imported into a staging table, deduplicated
against existing cards, and reviewed by an admin before anything new is
published — the pipeline **never auto-publishes** and source engagement
(Reddit score, forum replies) feeds derived community points (below); views never count. Full design:
`docs/ingestion-design.md`. Requires migration
`supabase/migrations/0005_ingestion.sql`.

- **Daily cron:** `vercel.json` schedules `GET /api/cron/ingest` at
  14:00 UTC. It politely fetches the first 2 listing pages of four official
  forum boards (PoE2 Early Access Feedback `2213`, EA Bug Reports `2214`,
  PoE1 Feedback `feedback`, PoE1 Bug Reports `bug-reports`; descriptive
  User-Agent, >=1s between requests, sticky/staff threads skipped). Auth:
  `Authorization: Bearer $CRON_SECRET` (set `CRON_SECRET` in Vercel) or a
  signed-in admin session.
- **Dedupe:** level 1 is canonical URL (host lowercased, query/fragment
  and trailing `/page/N` stripped): a thread whose normalized URL already
  exists in `post_sources`, or in `source_items` as linked/queued/
  published, refreshes engagement only and never creates a second queue
  entry — even under a different external id. Exact
  `(source, external_id)` match likewise refreshes only. Then lexical score
  (trigram/full-text RPC + token Jaccard) >= 0.85 auto-links the thread as
  another source on the existing card; 0.55-0.85 is ambiguous — if
  `AI_JUDGE_API_KEY` is set, an OpenAI-compatible model judges same-issue
  (auto-link only at >=0.8 confidence), otherwise it waits in the queue;
  below 0.55 is a new-card candidate, subject to the engagement gate.
  Same-batch duplicates cluster onto one outcome.
- **Engagement gate:** new-card candidates only queue when they clear a
  signal threshold — forum: replies >= 5 OR views >= 1000; Reddit:
  score >= 100 OR comments >= 30 — and at most 30 new candidates queue per
  run, highest engagement first. Below-gate / cap-overflow items are
  rejected as `low_signal`, which is not terminal: later runs re-evaluate
  them, so a thread that gains engagement can still queue. Auto-link and
  ambiguous matches bypass the gate and cap; curated manual import
  bypasses both too. Tune via `INGEST_MIN_REPLIES`, `INGEST_MIN_VIEWS`,
  `INGEST_MIN_SCORE`, `INGEST_MIN_COMMENTS`, `INGEST_MAX_QUEUED_PER_RUN`.
- **Review queue:** `/admin/queue` (admin only, sorted by engagement
  desc) — approve as new seeded card (editable
  title/description/category/tags), link to the candidate card, or reject.
  Backlog clearing: `POST /api/admin/queue/bulk-reject` with
  `{belowReplies, belowViews}` (low-signal, non-terminal) or `{all:true}`
  (terminal), also exposed as a button on the queue page.
- **Reddit / curated import:** Reddit's API and RSS are closed to new
  apps, so curated items enter via `POST /api/admin/import`
  (`{items:[{source,externalId,url,title,bodyExcerpt,author,game,category,engagement}]}`,
  admin session or curator token, below) and run through the same pipeline. Bulk seeding with
  pre-written cards: `POST /api/admin/seed`
  (`{cards:[{game,category,title,description,tags,sources:[...]}]}`) —
  still dedupe-checked; a >=0.85 title match links sources to the existing
  card instead of creating a duplicate.
- **Curator service token:** set `INGEST_ADMIN_TOKEN` in Vercel and the
  queue-review agent can call every `/api/admin/*` endpoint (queue list,
  queue actions, bulk-reject, import, seed) with header
  `x-admin-token: <token>` instead of a browser session. Actions are
  attributed to a dedicated system user, "Exile Board Curator"
  (`is_admin`), created on first use. Unset token = header auth disabled.
  The token never bypasses demo mode. Keep the local copy in
  `.admin-token` (gitignored), never commit or log it.
- Seeded cards show a "Community-sourced" badge and their source threads
  ("Reported in N community threads") on the post page. They are always
  authored by the system curator user ("Exile Board Curator"), whether the
  import ran via curator token or a signed-in admin session. Cards do NOT
  show individual thread numbers (no views/replies lines): the support /
  "I have this too" button shows one combined total (board votes +
  community points, breakdown on hover / post page). Author display names
  never expose an email handle: email-like stored names are masked at read
  time, and new Google/email users get their profile name or a
  non-identifying derivation (first token / "Exile" + short hash).

## How ranking works

Cards rank by the combined total shown on the support / "I have this too"
button: **board votes + community points**. Two strictly separate
quantities, never merged in storage:

- **Board votes** — the `votes` table / cached counters, only real site
  users. Ingestion never touches them. The API exposes them as
  `supportCount` / `affectedCount` (oppose / can't-reproduce are
  board-only; there is no community equivalent).
- **Community points** — DERIVED, never stored as a counter. Computed on
  read (`lib/community.ts`) from the latest engagement snapshot in
  `post_sources.engagement`, which ingestion refreshes by replacement on
  each sync (unique source+external_id / canonical URL). Resyncing a
  thread that gained comments recomputes points from its new totals, so
  it cannot accumulate or double-count; if engagement drops, points drop.
  Views do NOT count — only discussion and Reddit upvotes, aggregated
  across the card's sources first:
  `C = sum(replies+comments)`, `S = sum(max(score,0))`,
  `points = min(300, round(3·sqrt(C) + 2·sqrt(S)))`.
  E.g. 755 replies → 82; 72 → 25; 16 → 12; Reddit 1.4k score + 200
  comments → ~117. API: `communityPoints` plus `displaySupportCount` /
  `displayAffectedCount` (= board + points); tooltip breaks the total down.

- **Combined signal:** bugs `(affected + points) − 0.25 × can't-reproduce`;
  suggestions `(support + points) − oppose`.
- **Trending:** combined signal with ~36h half-life decay, plus a small
  recency floor so new posts are visible.
- **Top this week / Top all time:** combined signal (this week = created
  in the last 7 days). **New:** newest first. Deterministic tie-breaks
  (combined → board votes → points → newest).

Note: the ingestion engagement *gate* (queue filtering) may still use
views internally — that is queue hygiene, not display or scoring.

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
                      0003_remove_steam_add_reddit.sql,
                      0004_email_identity.sql, 0005_ingestion.sql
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
