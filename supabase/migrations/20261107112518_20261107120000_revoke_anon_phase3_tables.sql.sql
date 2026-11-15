/*
# Revoke ALL anon privileges on Phase 3 AI/automation tables

## Summary
This migration removes every table-level privilege the `anon` (unauthenticated/public)
role holds on the 11 Phase 3 tables. The app requires authentication (sign-in screen),
so the anon role should have zero access to these tables.

## Why
- The `anon` role had ALL 7 privileges (SELECT, INSERT, UPDATE, DELETE, TRUNCATE,
  REFERENCES, TRIGGER) on every Phase 3 table.
- **TRUNCATE bypasses RLS entirely** — a single request with the anon key could wipe
  all rows from any of these tables. No RLS policy can prevent TRUNCATE.
- REFERENCES and TRIGGER on anon are unnecessary and expand the attack surface.
- None of these tables have `anon`-scoped policies, so the CRUD grants were never
  intended for anon use — they were inherited from a broad GRANT and never revoked.

## Tables affected (11)
1. ai_advisor_messages
2. ai_advisor_sessions
3. ai_business_queries
4. ai_proposals
5. ai_recommendations
6. audit_logs
7. document_scans
8. insurance_products
9. renewal_tasks
10. whatsapp_opt_ins
11. whatsapp_templates

## Security changes
- REVOKE ALL on each of the 11 tables FROM anon.
- No changes to authenticated or service_role grants.
- No changes to RLS policies.

## Impact
- None on authenticated (signed-in) users — they retain all their grants and policies.
- None on service_role — edge functions continue to work.
- Anon can no longer read, modify, truncate, or reference these tables.
*/

REVOKE ALL ON ai_advisor_messages FROM anon;
REVOKE ALL ON ai_advisor_sessions FROM anon;
REVOKE ALL ON ai_business_queries FROM anon;
REVOKE ALL ON ai_proposals FROM anon;
REVOKE ALL ON ai_recommendations FROM anon;
REVOKE ALL ON audit_logs FROM anon;
REVOKE ALL ON document_scans FROM anon;
REVOKE ALL ON insurance_products FROM anon;
REVOKE ALL ON renewal_tasks FROM anon;
REVOKE ALL ON whatsapp_opt_ins FROM anon;
REVOKE ALL ON whatsapp_templates FROM anon;
