-- Optional hardening: give the system curator a real identity row.
--
-- NOT required for the code path: getOrCreateCuratorUser() resolves the
-- curator safely without this migration (earliest "Exile Board Curator"
-- user with NO identity rows — human accounts always have identities, so
-- a name-squatter is never selected or promoted). Applying this migration
-- additionally pins the curator to a manual identity
-- (provider='manual', provider_user_id='curator-agent'), which the code
-- then resolves first. Safe to re-run (idempotent).
--
-- Deliberately NO unique index on the curator display name: if a squatter
-- claimed the name first, such an index would either fail to build or
-- block creating the real curator row. Reserved-name checks in the app
-- (lib/displayName.ts) prevent new squatters; the identity pin below is
-- the durable fix. unique(provider, provider_user_id) from 0001 already
-- guarantees at most one curator-agent identity.

alter table public.identities
  drop constraint if exists identities_provider_check;
alter table public.identities
  add constraint identities_provider_check
  check (provider in ('google', 'poe', 'reddit', 'email', 'manual'));

-- Lookup index for curator resolution by name (fallback path).
create index if not exists users_display_name_created_idx
  on public.users (display_name, created_at);

-- Backfill: attach the manual identity to the existing curator row —
-- earliest same-named user with no identity rows (never a squatter).
-- No-op when the curator row does not exist yet or is already pinned;
-- in that case the app creates the curator on first token-auth use and
-- this insert can simply be re-run afterwards.
insert into public.identities (user_id, provider, provider_user_id)
select u.id, 'manual', 'curator-agent'
from public.users u
where u.display_name = 'Exile Board Curator'
  and not exists (select 1 from public.identities i where i.user_id = u.id)
order by u.created_at asc
limit 1
on conflict (provider, provider_user_id) do nothing;
