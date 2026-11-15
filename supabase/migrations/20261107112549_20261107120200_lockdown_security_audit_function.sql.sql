/*
# Lock down security_audit() function — revoke EXECUTE from PUBLIC and anon

## Summary
The `security_audit()` function is SECURITY DEFINER (runs with owner privileges).
By default, Postgres grants EXECUTE to PUBLIC, which includes the anon role.
This migration revokes EXECUTE from PUBLIC and anon, keeping it for authenticated
and service_role only.

## Why
- SECURITY DEFINER functions callable by anon are a Supabase Advisor warning.
- The function only reads catalog metadata (no user-data mutation), so the actual
  risk is low — but the principle stands: SECURITY DEFINER functions should have
  minimal EXECUTE grants.
- The SecurityAdvisor component calls this as an authenticated user, so authenticated
  EXECUTE must be preserved.

## Security changes
- REVOKE EXECUTE ON FUNCTION public.security_audit() FROM PUBLIC, anon.
- authenticated and service_role retain EXECUTE (already granted).

## Impact
- The Security Advisor dashboard continues to work for signed-in users.
- Anonymous callers can no longer invoke the function via the REST API.
*/

REVOKE EXECUTE ON FUNCTION public.security_audit() FROM PUBLIC, anon;
