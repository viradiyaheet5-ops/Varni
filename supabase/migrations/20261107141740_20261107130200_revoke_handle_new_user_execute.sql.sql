/*
# Revoke EXECUTE on handle_new_user() from authenticated

## Summary
The handle_new_user() trigger function is SECURITY DEFINER and was callable by
the authenticated role via the REST API. It should only be invoked by the
auth.users INSERT trigger, never directly by users.

## Why
- handle_new_user() creates profile rows. Calling it manually could create
  duplicate or orphaned profiles.
- SECURITY DEFINER functions should have minimal EXECUTE grants.
- The trigger fires it automatically — no role needs direct EXECUTE access.

## Security Changes
- REVOKE EXECUTE ON FUNCTION handle_new_user() FROM authenticated.
- EXECUTE already revoked from PUBLIC and anon in the previous migration.

## Impact
- New signups still work — the trigger fires the function internally,
  trigger-invoked functions don't require explicit EXECUTE grants.
- No impact on any existing functionality.
*/

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM authenticated;
