/*
# Revoke anon privileges on claim_events

1. Modified Tables
- `claim_events`: removes the default `anon` role privileges. The app requires
  sign-in, so only `authenticated` should reach this table. Row level security
  already blocked all anonymous access (no anon policy exists), so this is a
  least-privilege cleanup with no behavior change.

2. Security changes
- REVOKE SELECT, INSERT, UPDATE, DELETE ON claim_events FROM anon.
- No data changes; idempotent.
*/

REVOKE SELECT, INSERT, UPDATE, DELETE ON public.claim_events FROM anon;
