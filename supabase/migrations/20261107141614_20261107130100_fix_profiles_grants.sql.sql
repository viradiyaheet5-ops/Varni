/*
# Fix excessive grants on profiles table

## Summary
The profiles table was created with default Postgres/Supabase grants that gave
anon ALL privileges and authenticated table-level UPDATE on all columns —
including the `role` column, which users must never be able to change.

## Why
- anon should have zero access to profiles (the app requires sign-in).
- authenticated should only have SELECT and UPDATE(email) — not UPDATE on `role`.
- A table-level UPDATE grant overrides a column-restricted UPDATE(email) grant.
  We must REVOKE the table-level UPDATE first, then re-grant UPDATE(email) only.
- TRUNCATE, REFERENCES, and TRIGGER are never needed by the frontend.

## Security Changes
- REVOKE ALL ON profiles FROM anon (zero access for unauthenticated).
- REVOKE ALL ON profiles FROM authenticated, then re-grant only SELECT and
  UPDATE(email) — users cannot change their own role.
- service_role retains full access.

## Impact
- Users can still read their own profile (SELECT policy + grant).
- Users can still update their own email (UPDATE(email) grant + policy).
- Users cannot change their role — the column grant excludes it.
- No impact on the 20 CRM tables or their policies.
*/

REVOKE ALL ON public.profiles FROM anon;
REVOKE ALL ON public.profiles FROM authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (email) ON public.profiles TO authenticated;
