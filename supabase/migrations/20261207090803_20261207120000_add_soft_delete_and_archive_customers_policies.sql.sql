-- Soft delete for customers and policies: deleted_at IS NULL = live record.
-- Existing rows are untouched (all NULL), so nothing is hidden after this change.
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.policies  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

-- "Archive" = flag; deletion stays reversible
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;
ALTER TABLE public.policies  ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_customers_deleted_at ON public.customers (deleted_at);
CREATE INDEX IF NOT EXISTS idx_policies_deleted_at ON public.policies (deleted_at);
CREATE INDEX IF NOT EXISTS idx_customers_archived ON public.customers (archived) WHERE archived = true;
CREATE INDEX IF NOT EXISTS idx_policies_archived ON public.policies (archived) WHERE archived = true;
