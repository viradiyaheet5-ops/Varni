/*
# Fix policy gaps and remove excess table privileges from authenticated role

## Summary
1. Add missing UPDATE policy on ai_advisor_messages.
2. Revoke unused UPDATE and DELETE on ai_business_queries (only SELECT/INSERT are used).
3. Revoke UPDATE and DELETE on audit_logs (append-only — agents must never modify).
4. Revoke TRUNCATE, REFERENCES, and TRIGGER from authenticated on ALL 20 tables
   (these verbs are never needed by the frontend; TRUNCATE bypasses RLS).

## Why
- ai_advisor_messages had only 3 policies (SELECT/INSERT/DELETE) but authenticated held
  the UPDATE grant — adding the policy makes UPDATE functional and consistent.
- ai_business_queries and audit_logs had UPDATE/DELETE grants with no matching policies.
  RLS blocked both, but the grants are latent risk: an accidental policy addition would
  immediately grant tampering. Removing the grants makes the intent explicit.
- TRUNCATE on authenticated is dangerous (bypasses RLS). REFERENCES and TRIGGER are
  never used by the frontend Data API. Removing them follows least-privilege.

## Tables affected (all 20)
Phase 1/2: customers, family_members, nominees, policies, vehicles, activities,
  documents, financial_profiles, communications
Phase 3: ai_advisor_messages, ai_advisor_sessions, ai_business_queries, ai_proposals,
  ai_recommendations, audit_logs, document_scans, insurance_products, renewal_tasks,
  whatsapp_opt_ins, whatsapp_templates

## Security changes
- New UPDATE policy on ai_advisor_messages (TO authenticated, ownership check).
- REVOKE UPDATE, DELETE ON ai_business_queries FROM authenticated.
- REVOKE UPDATE, DELETE ON audit_logs FROM authenticated.
- REVOKE TRUNCATE, REFERENCES, TRIGGER ON all 20 tables FROM authenticated.
- authenticated keeps SELECT, INSERT, UPDATE, DELETE (where applicable) on all tables.
- service_role grants unchanged (server-side edge functions need full access).

## Impact
- Signed-in agents and managers retain full CRUD on all tables they own.
- The AI Advisor chat can now update messages (if needed).
- Audit logs are append-only at both the grant and policy level.
- No frontend functionality changes — the Data API never uses TRUNCATE/REFERENCES/TRIGGER.
*/

-- 1. Add missing UPDATE policy on ai_advisor_messages
DROP POLICY IF EXISTS "update_own_ai_messages" ON ai_advisor_messages;
CREATE POLICY "update_own_ai_messages" ON ai_advisor_messages
  FOR UPDATE TO authenticated
  USING (auth.uid() = agent_id)
  WITH CHECK (auth.uid() = agent_id);

-- 2. Revoke unused UPDATE and DELETE on ai_business_queries
REVOKE UPDATE, DELETE ON ai_business_queries FROM authenticated;

-- 3. Revoke UPDATE and DELETE on audit_logs (append-only)
REVOKE UPDATE, DELETE ON audit_logs FROM authenticated;

-- 4. Revoke TRUNCATE, REFERENCES, TRIGGER from authenticated on all 20 tables
REVOKE TRUNCATE, REFERENCES, TRIGGER ON customers FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON family_members FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON nominees FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON policies FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON vehicles FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON activities FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON documents FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON financial_profiles FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON communications FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ai_advisor_messages FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ai_advisor_sessions FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ai_business_queries FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ai_proposals FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ai_recommendations FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON audit_logs FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON document_scans FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON insurance_products FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON renewal_tasks FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON whatsapp_opt_ins FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON whatsapp_templates FROM authenticated;
