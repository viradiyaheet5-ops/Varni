/*
# Create import jobs and import mapping templates

1. New Tables
- `import_jobs` — one row per Excel/CSV import run. Tracks file details, per-module
  counts (imported/updated/skipped/errors), the error report, and a status of
  'in_progress' | 'completed' | 'failed' | 'interrupted' so an import that was
  cut off mid-run is visible in history instead of silently disappearing.
- `import_mapping_templates` — reusable column-mapping templates (Excel header ->
  CRM field) so agents can re-apply a saved mapping to future files.

2. Columns (import_jobs)
- `id` (uuid, primary key)
- `agent_id` (uuid, not null, default auth.uid(), FK to auth.users)
- `file_name` (text, not null), `file_size` (bigint)
- `status` (text, default 'in_progress', check in in_progress/completed/failed/interrupted)
- `modules` (jsonb) — summary per module
- `total_rows`, `imported_count`, `updated_count`, `skipped_count`, `error_count` (integers)
- `errors` (jsonb) — capped error report with Excel row numbers
- `started_at` (timestamptz, default now()), `completed_at` (timestamptz)

3. Columns (import_mapping_templates)
- `id` (uuid, primary key), `agent_id` (uuid, not null, default auth.uid(), FK to auth.users)
- `name` (text, not null), `module` (text, not null), `mapping` (jsonb, not null)
- `created_at` (timestamptz, default now())

4. Security
- RLS enabled on both tables.
- Owner-scoped policies for authenticated users only (agent_id = auth.uid()):
  SELECT / INSERT / UPDATE on both; DELETE on templates only so agents can
  remove their saved mappings.
- Grants: SELECT, INSERT, UPDATE (and DELETE for templates) to authenticated.
  No anon grant: the app requires sign-in.
*/

CREATE TABLE IF NOT EXISTS public.import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  file_size bigint,
  status text NOT NULL DEFAULT 'in_progress'
    CHECK (status = ANY (ARRAY['in_progress'::text, 'completed'::text, 'failed'::text, 'interrupted'::text])),
  modules jsonb,
  total_rows integer NOT NULL DEFAULT 0,
  imported_count integer NOT NULL DEFAULT 0,
  updated_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  error_count integer NOT NULL DEFAULT 0,
  errors jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.import_mapping_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  module text NOT NULL,
  mapping jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_mapping_templates ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.import_jobs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.import_mapping_templates TO authenticated;

DROP POLICY IF EXISTS "Agents can view own import jobs" ON public.import_jobs;
CREATE POLICY "Agents can view own import jobs"
ON public.import_jobs FOR SELECT
TO authenticated
USING (auth.uid() = agent_id);

DROP POLICY IF EXISTS "Agents can create own import jobs" ON public.import_jobs;
CREATE POLICY "Agents can create own import jobs"
ON public.import_jobs FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "Agents can update own import jobs" ON public.import_jobs;
CREATE POLICY "Agents can update own import jobs"
ON public.import_jobs FOR UPDATE
TO authenticated
USING (auth.uid() = agent_id)
WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "Agents can view own mapping templates" ON public.import_mapping_templates;
CREATE POLICY "Agents can view own mapping templates"
ON public.import_mapping_templates FOR SELECT
TO authenticated
USING (auth.uid() = agent_id);

DROP POLICY IF EXISTS "Agents can create own mapping templates" ON public.import_mapping_templates;
CREATE POLICY "Agents can create own mapping templates"
ON public.import_mapping_templates FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "Agents can update own mapping templates" ON public.import_mapping_templates;
CREATE POLICY "Agents can update own mapping templates"
ON public.import_mapping_templates FOR UPDATE
TO authenticated
USING (auth.uid() = agent_id)
WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "Agents can delete own mapping templates" ON public.import_mapping_templates;
CREATE POLICY "Agents can delete own mapping templates"
ON public.import_mapping_templates FOR DELETE
TO authenticated
USING (auth.uid() = agent_id);
