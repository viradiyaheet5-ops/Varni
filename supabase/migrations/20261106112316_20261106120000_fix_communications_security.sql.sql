/*
# Fix communications table security: revoke anon, strengthen UPDATE policy

## Purpose
The `communications` table was created AFTER the security-hardening migration
that revoked `anon` privileges from all other tables. As a result, `anon` still
holds SELECT, INSERT, UPDATE, DELETE on `communications`. RLS policies are scoped
to `authenticated` only, so `anon` gets zero rows (deny-by-default), but the
grant is unnecessary and should be revoked for least-privilege hygiene.

Additionally, the `communications` UPDATE policy has a weaker WITH CHECK than
every other child table: it only checks `auth.uid() = agent_id` but does NOT
re-verify that `customer_id` still belongs to the same agent. Every other child
table (family_members, nominees, policies, vehicles, activities, documents,
financial_profiles) includes an `EXISTS` subquery in both INSERT and UPDATE
checks to prevent repointing a row to another agent's customer. This migration
brings `communications` UPDATE policy in line with the rest.

## Changes
1. Revoke ALL privileges from `anon` on `communications`.
2. Replace the `update_own_communications` policy with one that includes
   `EXISTS (SELECT 1 FROM customers c WHERE c.id = communications.customer_id
   AND c.agent_id = auth.uid())` in both USING and WITH CHECK.

## Security
- No changes to RLS enablement (already enabled).
- No changes to `authenticated` grants (already has CRUD).
- `anon` is fully revoked, matching all other tables.
- The UPDATE policy now matches the cross-agent prevention pattern used by
  every other child table.

## Important notes
1. No data is removed, no columns are dropped or changed in type.
2. The migration is safe to re-run (DROP IF EXISTS before CREATE POLICY).
3. The INSERT and DELETE policies are unchanged — INSERT already has the
   customer-ownership EXISTS check; DELETE only needs USING (agent_id match).
*/

-- 1. Revoke anon privileges on communications (matches all other tables)
REVOKE ALL ON communications FROM anon;

-- 2. Replace UPDATE policy with cross-agent-safe version
DROP POLICY IF EXISTS "update_own_communications" ON communications;

CREATE POLICY "update_own_communications" ON communications
  FOR UPDATE TO authenticated
  USING (auth.uid() = agent_id)
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers c
      WHERE c.id = communications.customer_id
        AND c.agent_id = auth.uid()
    )
  );
