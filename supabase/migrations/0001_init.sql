-- Exile Board initial schema.
-- Run this in the Supabase SQL editor (or via the Supabase CLI) once.
-- The app connects server-side with the secret/service-role key only;
-- RLS is enabled with NO anon policies, so the publishable/anon key
-- cannot read or write anything.

create extension if not exists pg_trgm;
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- users
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  steam_id text unique,
  poe_account_name text unique,
  is_admin boolean not null default false,
  is_banned boolean not null default false,
  created_at timestamptz not null default now()
);

-- External identities. provider + provider_user_id is unique, so one Steam
-- account (later: one PoE account) maps to exactly one app user, and a user
-- can link both providers to the same row — votes never double-count.
create table if not exists public.identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  provider text not null check (provider in ('steam', 'poe')),
  provider_user_id text not null,
  created_at timestamptz not null default now(),
  unique (provider, provider_user_id)
);
create index if not exists identities_user_idx on public.identities(user_id);

-- ---------------------------------------------------------------- posts
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  game text not null check (game in ('poe1', 'poe2')),
  category text not null check (category in (
    'bugs', 'qol-ui', 'gameplay-balance', 'performance-technical', 'other-feedback'
  )),
  title text not null check (char_length(title) between 10 and 140),
  description text not null check (char_length(description) between 20 and 5000),
  status text not null default 'open'
    check (status in ('open', 'fixed', 'implemented', 'duplicate', 'closed')),
  author_id uuid not null references public.users(id),
  patch_label text,
  -- Cached counters, maintained by the votes trigger below.
  affected_count integer not null default 0,
  cant_reproduce_count integer not null default 0,
  support_count integer not null default 0,
  oppose_count integer not null default 0,
  duplicate_of uuid references public.posts(id),
  removed boolean not null default false,
  search_tsv tsvector generated always as (
    setweight(to_tsvector('english', title), 'A') ||
    setweight(to_tsvector('english', description), 'B')
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists posts_game_created_idx on public.posts(game, created_at desc) where not removed;
create index if not exists posts_game_category_idx on public.posts(game, category) where not removed;
create index if not exists posts_title_trgm_idx on public.posts using gin (title gin_trgm_ops);
create index if not exists posts_search_idx on public.posts using gin (search_tsv);

create table if not exists public.tags (
  id uuid primary key default gen_random_uuid(),
  name text not null unique
);

create table if not exists public.post_tags (
  post_id uuid not null references public.posts(id) on delete cascade,
  tag_id uuid not null references public.tags(id) on delete cascade,
  primary key (post_id, tag_id)
);

-- ---------------------------------------------------------------- votes
-- One vote per user per post, enforced by the primary key.
create table if not exists public.votes (
  user_id uuid not null references public.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  kind text not null check (kind in ('affected', 'cant_reproduce', 'support', 'oppose')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index if not exists votes_post_idx on public.votes(post_id);

-- Keep cached counters on posts in sync with votes.
create or replace function public.apply_vote_delta(p_post_id uuid, p_kind text, p_delta integer)
returns void language sql as $$
  update public.posts set
    affected_count = greatest(0, affected_count + case when p_kind = 'affected' then p_delta else 0 end),
    cant_reproduce_count = greatest(0, cant_reproduce_count + case when p_kind = 'cant_reproduce' then p_delta else 0 end),
    support_count = greatest(0, support_count + case when p_kind = 'support' then p_delta else 0 end),
    oppose_count = greatest(0, oppose_count + case when p_kind = 'oppose' then p_delta else 0 end),
    updated_at = now()
  where id = p_post_id;
$$;

create or replace function public.votes_counter_trigger()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    perform public.apply_vote_delta(new.post_id, new.kind, 1);
    return new;
  elsif tg_op = 'DELETE' then
    perform public.apply_vote_delta(old.post_id, old.kind, -1);
    return old;
  elsif tg_op = 'UPDATE' then
    if old.kind is distinct from new.kind then
      perform public.apply_vote_delta(old.post_id, old.kind, -1);
      perform public.apply_vote_delta(new.post_id, new.kind, 1);
    end if;
    new.updated_at = now();
    return new;
  end if;
  return null;
end;
$$;

drop trigger if exists votes_counter on public.votes;
create trigger votes_counter
  after insert or update or delete on public.votes
  for each row execute function public.votes_counter_trigger();

-- ------------------------------------------------------- follows/reports
create table if not exists public.follows (
  user_id uuid not null references public.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  reason text not null default '',
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists reports_open_idx on public.reports(created_at desc) where not resolved;

create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts(id) on delete set null,
  admin_id uuid not null references public.users(id),
  action text not null,
  detail text,
  created_at timestamptz not null default now()
);

-- Domain synonyms for duplicate detection (alias -> canonical).
-- The app-side copy lives in lib/similarity.ts; keep them roughly in sync.
create table if not exists public.synonyms (
  alias text primary key,
  canonical text not null
);
insert into public.synonyms (alias, canonical) values
  ('dc', 'disconnect'), ('dcs', 'disconnect'), ('disconnected', 'disconnect'),
  ('disconnecting', 'disconnect'), ('crashes', 'crash'), ('crashed', 'crash'),
  ('crashing', 'crash'), ('ctd', 'crash'), ('freezes', 'freeze'),
  ('frozen', 'freeze'), ('laggy', 'lag'), ('lagging', 'lag'),
  ('framerate', 'fps'), ('stuttering', 'stutter'), ('maps', 'map'),
  ('mapping', 'map'), ('bosses', 'boss'), ('minions', 'minion'),
  ('summons', 'minion'), ('trading', 'trade'), ('whispers', 'whisper'),
  ('lootfilter', 'loot-filter'), ('passives', 'passive'), ('skills', 'skill'),
  ('gems', 'gem'), ('gamepad', 'controller'), ('ps5', 'console'),
  ('xbox', 'console'), ('portals', 'portal'), ('instances', 'instance'),
  ('queues', 'queue'), ('currencies', 'currency')
on conflict (alias) do nothing;

-- ------------------------------------------------------------ RPC: similar
-- Lexical duplicate candidates: trigram title similarity + full-text rank,
-- same game, optional same-category boost. No AI/embeddings.
create or replace function public.similar_posts(
  p_game text,
  p_title text,
  p_category text default null,
  p_limit integer default 5
)
returns table (post_id uuid, score double precision)
language sql stable as $$
  select
    p.id as post_id,
    (
      0.55 * greatest(
        similarity(lower(p.title), lower(p_title)),
        word_similarity(lower(p_title), lower(p.title))
      )
      + 0.45 * least(1.0, ts_rank(p.search_tsv, plainto_tsquery('english', p_title)) * 4)
    ) * case when p_category is not null and p.category = p_category then 1.0 else 0.85 end
    as score
  from public.posts p
  where p.game = p_game
    and not p.removed
    and p.status not in ('duplicate', 'closed')
    and (
      similarity(lower(p.title), lower(p_title)) > 0.15
      or p.search_tsv @@ plainto_tsquery('english', p_title)
    )
  order by score desc
  limit greatest(1, least(p_limit, 10));
$$;

-- -------------------------------------------------------------- RPC: merge
-- Merge source into target as a duplicate: union of voters (a user who voted
-- on both keeps their target vote), then mark the source duplicate.
create or replace function public.merge_posts(p_source_id uuid, p_target_id uuid)
returns void language plpgsql as $$
begin
  if p_source_id = p_target_id then
    raise exception 'Cannot merge a post into itself';
  end if;
  -- Move votes the target doesn't already have (trigger updates counters).
  insert into public.votes (user_id, post_id, kind)
  select v.user_id, p_target_id, v.kind
  from public.votes v
  where v.post_id = p_source_id
  on conflict (user_id, post_id) do nothing;
  -- Remove the source's votes (trigger decrements its counters).
  delete from public.votes where post_id = p_source_id;
  -- Follows move over too.
  insert into public.follows (user_id, post_id)
  select f.user_id, p_target_id from public.follows f where f.post_id = p_source_id
  on conflict do nothing;
  delete from public.follows where post_id = p_source_id;

  update public.posts
  set status = 'duplicate', duplicate_of = p_target_id, updated_at = now()
  where id = p_source_id;
end;
$$;

-- ------------------------------------------------------------------- RLS
-- Enabled with no policies: only the service-role/secret key (server-side)
-- can access these tables. The anon/publishable key gets nothing.
alter table public.users enable row level security;
alter table public.identities enable row level security;
alter table public.posts enable row level security;
alter table public.tags enable row level security;
alter table public.post_tags enable row level security;
alter table public.votes enable row level security;
alter table public.follows enable row level security;
alter table public.reports enable row level security;
alter table public.moderation_actions enable row level security;
alter table public.synonyms enable row level security;
