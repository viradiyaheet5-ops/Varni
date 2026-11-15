/*
# Create commissions table for bulk import

1. New Tables
- `commissions`
  - `id` (uuid, PK, default gen_random_uuid())
  - `agent_id` (uuid, NOT NULL, default auth.uid()) — owning agent/manager
  - `customer_id` (uuid, FK to customers, ON DELETE CASCADE)
  - `policy_id` (uuid, FK to policies, ON DELETE SET NULL)
  - `policy_number` (text) — denormalized policy number from import source
  - `insurer` (text) — insurer name
  - `period` (text) — e.g. "2025-26" or "Q1 FY26"
  - `commission_amount` (numeric) — commission earned
  - `gst_amount` (numeric) — GST component if provided
  - `tds_amount` (numeric) — TDS deducted if provided
  - `net_amount` (numeric) — net payable
  - `paid` (boolean, default false) — whether commission received
  - `paid_date` (date)
  - `notes` (text)
  - `created_at` / `updated_at` (timestamptz)

2. Security
- RLS enabled: authenticated-only, owner-scoped via agent_id (same as all CRM tables)
- 4 policies (select/insert/update/delete) scoped TO authenticated
- Grants: SELECT/INSERT/UPDATE/DELETE to authenticated; anon has NO access
- updated_at trigger via existing update_updated_at_column()

3. Notes
- agent_id defaults to auth.uid() so imports/inserts never need to pass it
- policy_number is denormalized so commission rows can be imported before
  policy matching is resolved, and linked to policy_id when known
*/

CREATE TABLE IF NOT EXISTS public.commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid(),
  customer_id uuid REFERENCES public.customers(id) ON DELETE CASCADE,
  policy_id uuid REFERENCES public.policies(id) ON DELETE SET NULL,
  policy_number text,
  insurer text,
  period text,
  commission_amount numeric,
  gst_amount numeric,
  tds_amount numeric,
  net_amount numeric,
  paid boolean NOT NULL DEFAULT false,
  paid_date date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.commissions ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.commissions TO authenticated;

DROP POLICY IF EXISTS "select_own_commissions" ON public.commissions;
CREATE POLICY "select_own_commissions" ON public.commissions
  FOR SELECT TO authenticated
  USING (auth.uid() = agent_id);

DROP POLICY IF EXISTS "insert_own_commissions" ON public.commissions;
CREATE POLICY "insert_own_commissions" ON public.commissions
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "update_own_commissions" ON public.commissions;
CREATE POLICY "update_own_commissions" ON public.commissions
  FOR UPDATE TO authenticated
  USING (auth.uid() = agent_id)
  WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "delete_own_commissions" ON public.commissions;
CREATE POLICY "delete_own_commissions" ON public.commissions
  FOR DELETE TO authenticated
  USING (auth.uid() = agent_id);

DROP TRIGGER IF EXISTS set_commissions_updated_at ON public.commissions;
CREATE TRIGGER set_commissions_updated_at
  BEFORE UPDATE ON public.commissions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX IF NOT EXISTS idx_commissions_agent ON public.commissions(agent_id);
CREATE INDEX IF NOT EXISTS idx_commissions_customer ON public.commissions(customer_id);
CREATE INDEX IF NOT EXISTS idx_commissions_policy ON public.commissions(policy_id);
CREATE INDEX IF NOT EXISTS idx_commissions_policy_number ON public.commissions(policy_number);
