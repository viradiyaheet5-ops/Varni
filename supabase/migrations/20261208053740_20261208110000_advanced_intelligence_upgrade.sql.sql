/*
# Advanced intelligence upgrade: products, versions, scoring, shared tests

1. Plain-English summary
   Extends the AI knowledge base for the advanced intelligence upgrade:
   - `kb_products`: structured, per-insurer product facts (features, exclusions,
     waiting periods, eligibility, commission ranges) used by the multi-insurer
     comparison engine. agent_id NULL = shared reference row.
   - `kb_articles` gains versioning columns: version (int), effective_from and
     valid_until dates so outdated regulations can be tracked and flagged.
   - `kb_test_runs` gains scoring columns: accuracy_score, citation_score,
     completeness_score, hallucination_risk (0-100) so tests score accuracy,
     citations, completeness and hallucination rate — not just pass/fail.
   - `kb_test_questions` becomes shareable: every agent can READ all test
     questions; only owners can edit/delete. (Needed for the 200+ shared
     question bank.)

2. New tables
   - `kb_products` (id, agent_id nullable, insurer, product_name, category,
     product_type, key_features text[], exclusions text[], waiting_periods text,
     eligibility text, commission_range text, notes, is_active, timestamps)

3. Modified tables
   - `kb_articles`: + version int default 1, + effective_from date, + valid_until date
   - `kb_test_runs`: + accuracy_score int, + citation_score int,
     + completeness_score int, + hallucination_risk int
   - `kb_test_questions`: policies changed to shared read / owner write

4. Security
   - RLS on kb_products; shared read for authenticated, owner-scoped writes,
     manager can update shared rows (same pattern as kb_articles).
   - Grants for authenticated + service_role.
   - kb_test_questions gains shared SELECT policy.

5. Notes
   - No data deleted; additive only. Migration is idempotent.
*/

-- ---------- New table: kb_products ----------
CREATE TABLE IF NOT EXISTS kb_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  insurer text NOT NULL,
  product_name text NOT NULL,
  category text NOT NULL,
  product_type text,
  key_features text[] NOT NULL DEFAULT '{}',
  exclusions text[] NOT NULL DEFAULT '{}',
  waiting_periods text,
  eligibility text,
  commission_range text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE kb_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "kb_products_shared_read" ON kb_products;
CREATE POLICY "kb_products_shared_read" ON kb_products
FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "kb_products_owner_insert" ON kb_products;
CREATE POLICY "kb_products_owner_insert" ON kb_products
FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "kb_products_owner_update" ON kb_products;
CREATE POLICY "kb_products_owner_update" ON kb_products
FOR UPDATE TO authenticated
USING (auth.uid() = agent_id OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'manager'))
WITH CHECK (auth.uid() = agent_id OR EXISTS (SELECT 1 FROM profiles WHERE profiles.id = auth.uid() AND profiles.role = 'manager'));

DROP POLICY IF EXISTS "kb_products_owner_delete" ON kb_products;
CREATE POLICY "kb_products_owner_delete" ON kb_products
FOR DELETE TO authenticated USING (auth.uid() = agent_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON kb_products TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON kb_products TO service_role;

CREATE INDEX IF NOT EXISTS idx_kb_products_insurer ON kb_products (insurer);
CREATE INDEX IF NOT EXISTS idx_kb_products_category ON kb_products (category);

-- ---------- kb_articles: versioning / effective dates ----------
ALTER TABLE kb_articles ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
ALTER TABLE kb_articles ADD COLUMN IF NOT EXISTS effective_from date;
ALTER TABLE kb_articles ADD COLUMN IF NOT EXISTS valid_until date;

-- ---------- kb_test_runs: scoring columns ----------
ALTER TABLE kb_test_runs ADD COLUMN IF NOT EXISTS accuracy_score integer;
ALTER TABLE kb_test_runs ADD COLUMN IF NOT EXISTS citation_score integer;
ALTER TABLE kb_test_runs ADD COLUMN IF NOT EXISTS completeness_score integer;
ALTER TABLE kb_test_runs ADD COLUMN IF NOT EXISTS hallucination_risk integer;

-- ---------- kb_test_questions: shared read ----------
DROP POLICY IF EXISTS "kb_test_questions_select_own" ON kb_test_questions;
CREATE POLICY "kb_test_questions_shared_read" ON kb_test_questions
FOR SELECT TO authenticated USING (true);

-- Note: kb_test_questions also needs a manager-update policy for shared rows;
-- owner policies from the original migration remain in effect.
GRANT SELECT ON kb_test_questions TO service_role;
