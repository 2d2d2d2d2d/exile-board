-- Email+password accounts (2026-12-27): credentials + confirmation emails are
-- handled by Supabase Auth; the app stores only the Supabase Auth user id as
-- an 'email' identity, same model as google/reddit/poe. Run after
-- 0003_remove_steam_add_reddit.sql, ideally before deploying the code that
-- offers email sign-in; safe to re-run.
alter table public.identities
  drop constraint if exists identities_provider_check;
alter table public.identities
  add constraint identities_provider_check
  check (provider in ('google', 'poe', 'reddit', 'email'));
