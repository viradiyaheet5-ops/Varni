/*
# Commission management + accounts (transactions)

1. Modified Tables
- `commissions`:
  - `expected_amount` (numeric(12,2), nullable) — commission expected from the
    insurer for this policy/period, before reconciliation.
  - `rate_percent` (numeric(5,2), nullable) — the commission rate applied when
    the entry was created (informational snapshot).
  - `entry_month` (date, NOT NULL, default date_trunc('month', created_at)) —
    first day of the month this commission belongs to, for monthly/yearly
    summaries. Backfilled from created_at for existing rows.
  - `unique_ref` (text, nullable) — caller-supplied deduplication reference.
  - UNIQUE partial index on (agent_id, policy_id, period, entry_month) where
    policy_id is not null and period is not null — prevents duplicate commission
    entries for the same policy + period + month.
  - UNIQUE index on (agent_id, unique_ref) where unique_ref is not null —
    prevents duplicate imports/references.

2. New Tables
- `commission_rates` — configurable per-insurer, per-product-type rates.
  - `id` (uuid, PK)
  - `agent_id` (uuid, NOT NULL, default auth.uid())
  - `insurer` (text, NOT NULL)
  - `product_type` (text, NOT NULL) — life / health / motor / general / other
  - `rate_percent` (numeric(5,2), NOT NULL)
  - `notes` (text)
  - `created_at` / `updated_at` (timestamptz)
  - UNIQUE (agent_id, insurer, product_type) — one rate per insurer+type.

- `transactions` — business income and expense records for Accounts.
  - `id` (uuid, PK)
  - `agent_id` (uuid, NOT NULL, default auth.uid())
  - `type` (text, NOT NULL, CHECK in ('income','expense'))
  - `category` (text, NOT NULL) — e.g. Commission, New Business, Office, Travel
  - `amount` (numeric(12,2), NOT NULL, CHECK amount >= 0)
  - `transaction_date` (date, NOT NULL, default CURRENT_DATE)
  - `payment_method` (text, CHECK in ('cash','bank_transfer','upi','cheque','card','other'))
  - `reference` (text) — cheque no / UTR / invoice ref
  - `description` (text)
  - `customer_id` (uuid, FK customers ON DELETE SET NULL, nullable)
  - `policy_id` (uuid, FK policies ON DELETE SET NULL, nullable)
  - `created_at` / `updated_at` (timestamptz)

3. Security changes
- RLS enabled on both new tables.
- Grants: full CRUD to `authenticated` only (anon gets nothing).
- Policies: owner-scoped via agent_id = auth.uid(), 4 separate policies per
  table (SELECT/INSERT/UPDATE/DELETE), matching the existing CRM pattern.
- Existing commissions RLS/grants unchanged; new columns inherit the same
  owner-scoped protection.

4. Important notes
- No data is dropped or deleted. All new commissions columns are nullable or
  have safe defaults; entry_month is backfilled for existing rows.
- Migration is idempotent: conditional column adds, DROP POLICY IF EXISTS,
  DO-block guards, and CREATE INDEX IF NOT EXISTS / DROP INDEX IF EXISTS.
*/

-- ===== commissions: new columns =====
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='commissions' AND column_name='expected_amount') THEN
    ALTER TABLE public.commissions ADD COLUMN expected_amount numeric(12,2);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='commissions' AND column_name='rate_percent') THEN
    ALTER TABLE public.commissions ADD COLUMN rate_percent numeric(5,2);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='commissions' AND column_name='unique_ref') THEN
    ALTER TABLE public.commissions ADD COLUMN unique_ref text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='commissions' AND column_name='entry_month') THEN
    ALTER TABLE public.commissions ADD COLUMN entry_month date NOT NULL DEFAULT date_trunc('month', CURRENT_DATE);
    UPDATE public.commissions SET entry_month = date_trunc('month', created_at)::date;
  END IF;
END $$;

DROP INDEX IF EXISTS idx_commissions_dedup_policy_period;
CREATE UNIQUE INDEX IF NOT EXISTS idx_commissions_dedup_policy_period
  ON public.commissions (agent_id, policy_id, period, entry_month)
  WHERE policy_id IS NOT NULL AND period IS NOT NULL;

DROP INDEX IF EXISTS idx_commissions_dedup_ref;
CREATE UNIQUE INDEX IF NOT EXISTS idx_commissions_dedup_ref
  ON public.commissions (agent_id, unique_ref)
  WHERE unique_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_commissions_entry_month ON public.commissions(agent_id, entry_month);

-- ===== commission_rates =====
CREATE TABLE IF NOT EXISTS public.commission_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  insurer text NOT NULL,
  product_type text NOT NULL,
  rate_percent numeric(5,2) NOT NULL CHECK (rate_percent >= 0 AND rate_percent <= 100),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_id, insurer, product_type)
);

ALTER TABLE public.commission_rates ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.commission_rates TO authenticated;

DROP POLICY IF EXISTS "select_own_commission_rates" ON public.commission_rates;
CREATE POLICY "select_own_commission_rates" ON public.commission_rates
  FOR SELECT TO authenticated USING (auth.uid() = agent_id);

DROP POLICY IF EXISTS "insert_own_commission_rates" ON public.commission_rates;
CREATE POLICY "insert_own_commission_rates" ON public.commission_rates
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "update_own_commission_rates" ON public.commission_rates;
CREATE POLICY "update_own_commission_rates" ON public.commission_rates
  FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "delete_own_commission_rates" ON public.commission_rates;
CREATE POLICY "delete_own_commission_rates" ON public.commission_rates
  FOR DELETE TO authenticated USING (auth.uid() = agent_id);

DROP TRIGGER IF EXISTS set_commission_rates_updated_at ON public.commission_rates;
CREATE TRIGGER set_commission_rates_updated_at
  BEFORE UPDATE ON public.commission_rates
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== transactions =====
CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('income','expense')),
  category text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  transaction_date date NOT NULL DEFAULT CURRENT_DATE,
  payment_method text CHECK (payment_method IN ('cash','bank_transfer','upi','cheque','card','other')),
  reference text,
  description text,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  policy_id uuid REFERENCES public.policies(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.transactions TO authenticated;

DROP POLICY IF EXISTS "select_own_transactions" ON public.transactions;
CREATE POLICY "select_own_transactions" ON public.transactions
  FOR SELECT TO authenticated USING (auth.uid() = agent_id);

DROP POLICY IF EXISTS "insert_own_transactions" ON public.transactions;
CREATE POLICY "insert_own_transactions" ON public.transactions
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "update_own_transactions" ON public.transactions;
CREATE POLICY "update_own_transactions" ON public.transactions
  FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "delete_own_transactions" ON public.transactions;
CREATE POLICY "delete_own_transactions" ON public.transactions
  FOR DELETE TO authenticated USING (auth.uid() = agent_id);

DROP TRIGGER IF EXISTS set_transactions_updated_at ON public.transactions;
CREATE TRIGGER set_transactions_updated_at
  BEFORE UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX IF NOT EXISTS idx_transactions_agent_date ON public.transactions(agent_id, transaction_date);
CREATE INDEX IF NOT EXISTS idx_transactions_agent_type ON public.transactions(agent_id, type);
