-- Auth direction change (2026-12-27): Steam login removed; Google is
-- primary, Reddit is gated behind env config, PoE linking comes when GGG
-- reopens OAuth registration. Run after 0002_google_identity.sql; safe to
-- re-run. App code no longer references users.steam_id, so this can run
-- before or after deploying the code change.
alter table public.identities
  drop constraint if exists identities_provider_check;
alter table public.identities
  add constraint identities_provider_check
  check (provider in ('google', 'poe', 'reddit'));

alter table public.users
  drop column if exists steam_id;
