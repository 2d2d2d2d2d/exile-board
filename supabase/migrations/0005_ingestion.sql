-- Community ingestion (seed + daily cron). See docs/ingestion-design.md.
-- Run after 0004_email_identity.sql; safe to re-run (idempotent).
-- RLS is enabled with NO policies on the new tables, same as 0001: only the
-- server-side secret/service-role key can read or write them.

-- Seeded/curated cards are labelled so the UI can distinguish them from
-- organic user posts. Never set for user-created posts.
alter table public.posts
  add column if not exists is_seeded boolean not null default false;

-- ------------------------------------------------------------ post_sources
-- Evidence links attached to a card: the external threads (Reddit/forum/
-- manual) that report the same issue. Engagement is display metadata only —
-- it is never converted into board votes.
create table if not exists public.post_sources (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  source text not null check (source in ('reddit', 'forum', 'manual')),
  external_id text not null,
  url text not null,
  title text,
  author text,
  engagement jsonb not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (source, external_id)
);
create index if not exists post_sources_post_idx on public.post_sources(post_id);

-- ------------------------------------------------------------ source_items
-- Staging area for everything ingestion fetches, before (and after) it is
-- linked to a card. unique(source, external_id) makes re-runs idempotent:
-- a thread seen again updates engagement instead of duplicating.
-- state: new -> queued (awaiting admin review) -> published (became a card)
--        new -> linked (matched an existing card) | rejected (filtered/admin)
create table if not exists public.source_items (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('reddit', 'forum', 'manual')),
  external_id text not null,
  url text not null,
  title text not null,
  body_excerpt text,
  author text,
  game text not null check (game in ('poe1', 'poe2')),
  category text check (category in (
    'bugs', 'qol-ui', 'gameplay-balance', 'performance-technical', 'other-feedback'
  )),
  engagement jsonb not null default '{}'::jsonb,
  content_hash text,
  state text not null default 'new'
    check (state in ('new', 'linked', 'queued', 'rejected', 'published')),
  matched_post_id uuid references public.posts(id) on delete set null,
  match_score double precision,
  judge_verdict jsonb,
  fetched_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, external_id)
);
create index if not exists source_items_state_idx on public.source_items(state);
create index if not exists source_items_matched_post_idx on public.source_items(matched_post_id);

-- ----------------------------------------------------------- ingestion_runs
-- One row per pipeline run (cron, manual import, seed) for observability.
create table if not exists public.ingestion_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  source text not null,
  fetched integer not null default 0,
  linked integer not null default 0,
  queued integer not null default 0,
  published integer not null default 0,
  rejected integer not null default 0,
  errors jsonb not null default '[]'::jsonb
);

-- ------------------------------------------------------------------- RLS
alter table public.post_sources enable row level security;
alter table public.source_items enable row level security;
alter table public.ingestion_runs enable row level security;
