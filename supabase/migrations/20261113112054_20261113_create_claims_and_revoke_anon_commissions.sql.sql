/*
# Create claims table and tighten commissions access

1. Summary
   - Adds the final missing CRM module table (`claims`) so the app can track
     insurance claims end to end.
   - Removes an unnecessary anonymous-role grant on the `commissions` table.
   - No existing tables, columns or rows are modified or deleted.

2. New Tables
   - `claims`
     - `id` (uuid, primary key, auto-generated)
     - `agent_id` (uuid, NOT NULL, defaults to the signed-in user - owner of the claim)
     - `customer_id` (uuid, NOT NULL, references `customers.id` on delete cascade)
     - `policy_id` (uuid, nullable, references `policies.id` on delete set null)
     - `claim_number` (text, nullable)
     - `insurer` (text, nullable)
     - `incident_date` (date, nullable)
     - `reported_date` (date, nullable, defaults to today)
     - `description` (text, nullable)
     - `amount_claimed` (numeric, nullable)
     - `amount_approved` (numeric, nullable)
     - `status` (text, NOT NULL, default 'submitted', one of:
       submitted / under_review / additional_info_required / approved / rejected / settled)
     - `notes` (text, nullable)
     - `created_at`, `updated_at` (timestamps, auto-managed)

3. Modified Tables
   - `commissions`: REVOKE all privileges from the `anon` role. The table was
     never meant to be reachable without signing in; its row-level security
     policies already restrict everything to the owning agent. The `anon`
     grant was leftover surface area and is now removed. No data changes.

4. Security
   - Row Level Security enabled on `claims`.
   - Grants: SELECT/INSERT/UPDATE/DELETE for `authenticated` only; `service_role`
     gets full access for server-side jobs. `anon` gets nothing.
   - Four owner-scoped policies (SELECT / INSERT / UPDATE / DELETE) so each
     agent sees and manages only their own claims:
     - select_own_claims / delete_own_claims: USING (auth.uid() = agent_id)
     - insert_own_claims: WITH CHECK (auth.uid() = agent_id AND customer owned by agent)
     - update_own_claims: USING + WITH CHECK (auth.uid() = agent_id)
   - Indexes on `agent_id`, `customer_id`, `policy_id` and `status` for fast lookups.

5. Notes
   - Fully idempotent: safe to re-run. No transaction control statements.
   - The `updated_at` trigger reuses the existing `update_updated_at_column`
     function created by an earlier migration (created here only if missing).
   - Ownership of the linked customer is enforced by the insert policy instead
     of a CHECK constraint, because Postgres does not allow subqueries in
     CHECK constraints.
*/

-- 1. Remove excess anon grant on commissions (authenticated policies remain intact)
REVOKE ALL PRIVILEGES ON TABLE public.commissions FROM anon;

-- 2. Create claims table
CREATE TABLE IF NOT EXISTS public.claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  policy_id uuid REFERENCES public.policies(id) ON DELETE SET NULL,
  claim_number text,
  insurer text,
  incident_date date,
  reported_date date DEFAULT CURRENT_DATE,
  description text,
  amount_claimed numeric(12,2),
  amount_approved numeric(12,2),
  status text NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted','under_review','additional_info_required','approved','rejected','settled')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_claims_agent_id ON public.claims(agent_id);
CREATE INDEX IF NOT EXISTS idx_claims_customer_id ON public.claims(customer_id);
CREATE INDEX IF NOT EXISTS idx_claims_policy_id ON public.claims(policy_id);
CREATE INDEX IF NOT EXISTS idx_claims_status ON public.claims(status);

-- 3. Keep updated_at fresh (reuse existing trigger function if present)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'update_updated_at_column'
  ) THEN
    CREATE FUNCTION public.update_updated_at_column()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = public
    AS $fn$
    BEGIN
      NEW.updated_at = now();
      RETURN NEW;
    END;
    $fn$;
  END IF;
END $$;

DROP TRIGGER IF EXISTS set_updated_at_claims ON public.claims;
CREATE TRIGGER set_updated_at_claims
BEFORE UPDATE ON public.claims
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 4. Row Level Security
ALTER TABLE public.claims ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.claims TO authenticated;
GRANT ALL PRIVILEGES ON public.claims TO service_role;

DROP POLICY IF EXISTS "select_own_claims" ON public.claims;
CREATE POLICY "select_own_claims" ON public.claims
FOR SELECT TO authenticated
USING (auth.uid() = agent_id);

DROP POLICY IF EXISTS "insert_own_claims" ON public.claims;
CREATE POLICY "insert_own_claims" ON public.claims
FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = agent_id
  AND EXISTS (
    SELECT 1 FROM public.customers c
    WHERE c.id = claims.customer_id AND c.agent_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "update_own_claims" ON public.claims;
CREATE POLICY "update_own_claims" ON public.claims
FOR UPDATE TO authenticated
USING (auth.uid() = agent_id)
WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "delete_own_claims" ON public.claims;
CREATE POLICY "delete_own_claims" ON public.claims
FOR DELETE TO authenticated
USING (auth.uid() = agent_id);
