/*
# Revoke EXECUTE on security_audit() from authenticated

## Summary
The security_audit() SECURITY DEFINER function was callable by the authenticated
role via /rest/v1/rpc/security_audit. Although the function has an internal
manager role check, the Supabase security advisor flags any SECURITY DEFINER
function executable by authenticated.

## Change
- REVOKE EXECUTE ON FUNCTION security_audit() FROM authenticated.
- The function is now only callable by service_role (used by the new
  security-audit edge function, which performs its own manager verification
  before invoking the RPC).

## Impact
- The SecurityAdvisor frontend component now calls the edge function instead
  of the RPC directly.
- Managers still see the full audit. Agents see the restricted message.
- No data loss, no schema changes.
*/

REVOKE EXECUTE ON FUNCTION public.security_audit() FROM authenticated;
