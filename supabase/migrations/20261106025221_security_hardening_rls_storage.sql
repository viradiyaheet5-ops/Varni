-- Security hardening: cross-agent prevention, revoke anon, storage restrictions
-- Non-destructive: no data removed, no columns dropped, no tables renamed.

-- ============================================================
-- 1. Revoke ALL privileges from anon on all 8 public tables
-- ============================================================
REVOKE ALL ON customers FROM anon;
REVOKE ALL ON family_members FROM anon;
REVOKE ALL ON nominees FROM anon;
REVOKE ALL ON policies FROM anon;
REVOKE ALL ON vehicles FROM anon;
REVOKE ALL ON activities FROM anon;
REVOKE ALL ON documents FROM anon;
REVOKE ALL ON financial_profiles FROM anon;

-- Revoke ALL on storage.objects from anon (authenticated keeps its grants)
REVOKE ALL ON storage.objects FROM anon;

-- ============================================================
-- 2. Prevent cross-agent customer references on child tables
--    Replace INSERT WITH CHECK and UPDATE WITH CHECK on all 6 child
--    tables so they verify customer_id belongs to a customer owned
--    by the same agent (auth.uid()).
-- ============================================================

-- ---- family_members ----
DROP POLICY IF EXISTS insert_own_family_members ON family_members;
DROP POLICY IF EXISTS update_own_family_members ON family_members;

CREATE POLICY insert_own_family_members ON family_members
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = family_members.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

CREATE POLICY update_own_family_members ON family_members
  FOR UPDATE TO authenticated
  USING (auth.uid() = agent_id)
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = family_members.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

-- ---- nominees ----
DROP POLICY IF EXISTS insert_own_nominees ON nominees;
DROP POLICY IF EXISTS update_own_nominees ON nominees;

CREATE POLICY insert_own_nominees ON nominees
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = nominees.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

CREATE POLICY update_own_nominees ON nominees
  FOR UPDATE TO authenticated
  USING (auth.uid() = agent_id)
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = nominees.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

-- ---- policies ----
DROP POLICY IF EXISTS insert_own_policies ON policies;
DROP POLICY IF EXISTS update_own_policies ON policies;

CREATE POLICY insert_own_policies ON policies
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = policies.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

CREATE POLICY update_own_policies ON policies
  FOR UPDATE TO authenticated
  USING (auth.uid() = agent_id)
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = policies.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

-- ---- vehicles ----
DROP POLICY IF EXISTS insert_own_vehicles ON vehicles;
DROP POLICY IF EXISTS update_own_vehicles ON vehicles;

CREATE POLICY insert_own_vehicles ON vehicles
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = vehicles.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

CREATE POLICY update_own_vehicles ON vehicles
  FOR UPDATE TO authenticated
  USING (auth.uid() = agent_id)
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = vehicles.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

-- ---- activities ----
DROP POLICY IF EXISTS insert_own_activities ON activities;
DROP POLICY IF EXISTS update_own_activities ON activities;

CREATE POLICY insert_own_activities ON activities
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = activities.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

CREATE POLICY update_own_activities ON activities
  FOR UPDATE TO authenticated
  USING (auth.uid() = agent_id)
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = activities.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

-- ---- documents ----
DROP POLICY IF EXISTS insert_own_documents ON documents;
DROP POLICY IF EXISTS update_own_documents ON documents;

CREATE POLICY insert_own_documents ON documents
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = documents.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

CREATE POLICY update_own_documents ON documents
  FOR UPDATE TO authenticated
  USING (auth.uid() = agent_id)
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = documents.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

-- ---- financial_profiles ----
DROP POLICY IF EXISTS insert_own_financial_profiles ON financial_profiles;
DROP POLICY IF EXISTS update_own_financial_profiles ON financial_profiles;

CREATE POLICY insert_own_financial_profiles ON financial_profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = financial_profiles.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

CREATE POLICY update_own_financial_profiles ON financial_profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = agent_id)
  WITH CHECK (
    auth.uid() = agent_id
    AND EXISTS (
      SELECT 1 FROM customers
      WHERE customers.id = financial_profiles.customer_id
        AND customers.agent_id = auth.uid()
    )
  );

-- ============================================================
-- 3. Storage bucket: file-size limit + allowed MIME types
-- ============================================================
UPDATE storage.buckets
SET
  file_size_limit = 10485760,  -- 10 MB
  allowed_mime_types = ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp'
  ]
WHERE id = 'customer-documents';
