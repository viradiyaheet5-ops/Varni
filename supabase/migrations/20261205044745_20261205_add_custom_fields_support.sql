/*
# Add custom fields support

1. New Tables
- `custom_fields` — user-defined field definitions created during Excel import.
  Each row: which module it belongs to (customer/policy/vehicle/claim), the field
  name, its data type (text/number/decimal/date/boolean/dropdown), and dropdown
  choices. Lets agents map unmapped Excel columns to their own fields.

2. Modified Tables
- `customers.custom_fields` (jsonb, nullable, default '{}') — holds values for
  custom fields as {"<field name>": value}.
- `vehicles.custom_fields` (jsonb, nullable, default '{}') — same.
- `claims.custom_fields` (jsonb, nullable, default '{}') — same.
  (`policies` already has a `details` jsonb column and does not need one.)

3. Security
- RLS enabled on `custom_fields`; owner-scoped policies (agent_id = auth.uid())
  for SELECT / INSERT / UPDATE / DELETE, authenticated only.
- Grants: full CRUD on custom_fields to authenticated. No anon grant.
- The new jsonb columns inherit each table's existing RLS automatically.

All changes are additive; no existing columns or data are touched.
*/

CREATE TABLE IF NOT EXISTS public.custom_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  module text NOT NULL CHECK (module = ANY (ARRAY['customer'::text, 'policy'::text, 'vehicle'::text, 'claim'::text])),
  name text NOT NULL,
  field_type text NOT NULL DEFAULT 'text' CHECK (field_type = ANY (ARRAY['text'::text, 'number'::text, 'decimal'::text, 'date'::text, 'boolean'::text, 'dropdown'::text])),
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_id, module, name)
);

ALTER TABLE public.custom_fields ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.custom_fields TO authenticated;

DROP POLICY IF EXISTS "Agents can view own custom fields" ON public.custom_fields;
CREATE POLICY "Agents can view own custom fields"
ON public.custom_fields FOR SELECT
TO authenticated
USING (auth.uid() = agent_id);

DROP POLICY IF EXISTS "Agents can create own custom fields" ON public.custom_fields;
CREATE POLICY "Agents can create own custom fields"
ON public.custom_fields FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "Agents can update own custom fields" ON public.custom_fields;
CREATE POLICY "Agents can update own custom fields"
ON public.custom_fields FOR UPDATE
TO authenticated
USING (auth.uid() = agent_id)
WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "Agents can delete own custom fields" ON public.custom_fields;
CREATE POLICY "Agents can delete own custom fields"
ON public.custom_fields FOR DELETE
TO authenticated
USING (auth.uid() = agent_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'customers' AND column_name = 'custom_fields') THEN
    ALTER TABLE public.customers ADD COLUMN custom_fields jsonb DEFAULT '{}'::jsonb;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'vehicles' AND column_name = 'custom_fields') THEN
    ALTER TABLE public.vehicles ADD COLUMN custom_fields jsonb DEFAULT '{}'::jsonb;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'claims' AND column_name = 'custom_fields') THEN
    ALTER TABLE public.claims ADD COLUMN custom_fields jsonb DEFAULT '{}'::jsonb;
  END IF;
END $$;
