-- Allow Google as an identity provider (0001 restricted provider to
-- 'steam' / 'poe'). Run after 0001_init.sql; safe to re-run.
alter table public.identities
  drop constraint if exists identities_provider_check;
alter table public.identities
  add constraint identities_provider_check
  check (provider in ('steam', 'poe', 'google'));
