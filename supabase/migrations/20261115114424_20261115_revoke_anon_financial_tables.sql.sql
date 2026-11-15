/*
# Revoke anon privileges on commission_rates and transactions

1. Modified Tables
- `commission_rates`, `transactions`: removes default `anon` role privileges.
  The app requires sign-in, so only `authenticated` should reach these tables.
  RLS already blocked anonymous row access (no anon policies exist); this is a
  least-privilege cleanup with no behavior change.

2. Security changes
- REVOKE ALL on both tables FROM anon.
- No data changes; idempotent.
*/

REVOKE ALL ON public.commission_rates FROM anon;
REVOKE ALL ON public.transactions FROM anon;
