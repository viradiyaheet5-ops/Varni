/*
# Add nominees, policies, vehicles, activities, documents, and financial_profiles tables

This migration extends the Insurance Agent CRM with 6 new tables linked to customers.
All tables use agent_id with DEFAULT auth.uid() and owner-scoped RLS, matching the existing pattern.
The existing family_members table is also altered to add a dependent_status column.

## 1. Modified Tables
- `family_members` — adds `dependent_status` column (boolean, default false)

## 2. New Tables
- `nominees` — nominee name, relationship, DOB, nomination percentage, linked to customer
- `policies` — insurance policies (life, health, motor, general) with insurer, policy number, premium, coverage, dates, status
- `vehicles` — complete vehicle management with registration, make/model, fuel type, chassis/engine, RC, insurance/PUC/fitness/permit/road tax expiry
- `activities` — customer interaction log: calls, meetings, WhatsApp follow-ups, notes, next follow-up date
- `documents` — uploaded document metadata (file name, category, storage path) for policy PDFs, receipts, KYC
- `financial_profiles` — one per customer: annual income, occupation, insurance requirements, existing coverage, financial goals

## 3. Security
- RLS enabled on all new tables
- Grant CRUD to authenticated only
- Owner-scoped: agent_id = auth.uid()
- updated_at triggers on all tables
*/

-- Add dependent_status to family_members (non-destructive)
ALTER TABLE family_members ADD COLUMN IF NOT EXISTS dependent_status boolean DEFAULT false;

-- ============ NOMINEES ============
CREATE TABLE IF NOT EXISTS nominees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  relationship text NOT NULL,
  date_of_birth date,
  percentage numeric(5,2) NOT NULL DEFAULT 100 CHECK (percentage >= 0 AND percentage <= 100),
  phone text,
  email text,
  address text,
  notes text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE nominees ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON nominees TO authenticated;

CREATE INDEX IF NOT EXISTS idx_nominees_customer_id ON nominees(customer_id);
CREATE INDEX IF NOT EXISTS idx_nominees_agent_id ON nominees(agent_id);

DROP TRIGGER IF EXISTS update_nominees_updated_at ON nominees;
CREATE TRIGGER update_nominees_updated_at BEFORE UPDATE ON nominees
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS "select_own_nominees" ON nominees;
CREATE POLICY "select_own_nominees" ON nominees FOR SELECT
  TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_nominees" ON nominees;
CREATE POLICY "insert_own_nominees" ON nominees FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_nominees" ON nominees;
CREATE POLICY "update_own_nominees" ON nominees FOR UPDATE
  TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_nominees" ON nominees;
CREATE POLICY "delete_own_nominees" ON nominees FOR DELETE
  TO authenticated USING (auth.uid() = agent_id);

-- ============ POLICIES ============
CREATE TABLE IF NOT EXISTS policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  policy_type text NOT NULL CHECK (policy_type IN ('life', 'health', 'motor', 'general')),
  insurer text NOT NULL,
  policy_number text NOT NULL,
  product_name text,
  premium numeric(14,2),
  coverage_amount numeric(14,2),
  sum_assured numeric(14,2),
  premium_frequency text CHECK (premium_frequency IN ('monthly', 'quarterly', 'half_yearly', 'yearly', 'single')),
  start_date date,
  expiry_date date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'pending', 'lapsed', 'cancelled')),
  renewal_due date,
  notes text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE policies ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON policies TO authenticated;

CREATE INDEX IF NOT EXISTS idx_policies_customer_id ON policies(customer_id);
CREATE INDEX IF NOT EXISTS idx_policies_agent_id ON policies(agent_id);
CREATE INDEX IF NOT EXISTS idx_policies_status ON policies(status);
CREATE INDEX IF NOT EXISTS idx_policies_type ON policies(policy_type);

DROP TRIGGER IF EXISTS update_policies_updated_at ON policies;
CREATE TRIGGER update_policies_updated_at BEFORE UPDATE ON policies
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS "select_own_policies" ON policies;
CREATE POLICY "select_own_policies" ON policies FOR SELECT
  TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_policies" ON policies;
CREATE POLICY "insert_own_policies" ON policies FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_policies" ON policies;
CREATE POLICY "update_own_policies" ON policies FOR UPDATE
  TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_policies" ON policies;
CREATE POLICY "delete_own_policies" ON policies FOR DELETE
  TO authenticated USING (auth.uid() = agent_id);

-- ============ VEHICLES ============
CREATE TABLE IF NOT EXISTS vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  registration_number text NOT NULL,
  make text,
  model text,
  variant text,
  manufacturing_year integer,
  fuel_type text CHECK (fuel_type IN ('petrol', 'diesel', 'cng', 'electric', 'lpg', 'hybrid')),
  chassis_number text,
  engine_number text,
  rc_number text,
  rc_expiry date,
  insurance_expiry date,
  puc_expiry date,
  fitness_expiry date,
  permit_expiry date,
  road_tax_expiry date,
  notes text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON vehicles TO authenticated;

CREATE INDEX IF NOT EXISTS idx_vehicles_customer_id ON vehicles(customer_id);
CREATE INDEX IF NOT EXISTS idx_vehicles_agent_id ON vehicles(agent_id);

DROP TRIGGER IF EXISTS update_vehicles_updated_at ON vehicles;
CREATE TRIGGER update_vehicles_updated_at BEFORE UPDATE ON vehicles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS "select_own_vehicles" ON vehicles;
CREATE POLICY "select_own_vehicles" ON vehicles FOR SELECT
  TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_vehicles" ON vehicles;
CREATE POLICY "insert_own_vehicles" ON vehicles FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_vehicles" ON vehicles;
CREATE POLICY "update_own_vehicles" ON vehicles FOR UPDATE
  TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_vehicles" ON vehicles;
CREATE POLICY "delete_own_vehicles" ON vehicles FOR DELETE
  TO authenticated USING (auth.uid() = agent_id);

-- ============ ACTIVITIES ============
CREATE TABLE IF NOT EXISTS activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_type text NOT NULL CHECK (activity_type IN ('call', 'meeting', 'whatsapp', 'email', 'note', 'visit')),
  title text,
  description text,
  next_follow_up date,
  outcome text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE activities ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON activities TO authenticated;

CREATE INDEX IF NOT EXISTS idx_activities_customer_id ON activities(customer_id);
CREATE INDEX IF NOT EXISTS idx_activities_agent_id ON activities(agent_id);
CREATE INDEX IF NOT EXISTS idx_activities_next_followup ON activities(next_follow_up);

DROP TRIGGER IF EXISTS update_activities_updated_at ON activities;
CREATE TRIGGER update_activities_updated_at BEFORE UPDATE ON activities
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS "select_own_activities" ON activities;
CREATE POLICY "select_own_activities" ON activities FOR SELECT
  TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_activities" ON activities;
CREATE POLICY "insert_own_activities" ON activities FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_activities" ON activities;
CREATE POLICY "update_own_activities" ON activities FOR UPDATE
  TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_activities" ON activities;
CREATE POLICY "delete_own_activities" ON activities FOR DELETE
  TO authenticated USING (auth.uid() = agent_id);

-- ============ DOCUMENTS ============
CREATE TABLE IF NOT EXISTS documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  file_path text NOT NULL,
  file_size bigint,
  file_type text,
  category text NOT NULL CHECK (category IN ('policy', 'receipt', 'kyc', 'claim', 'vehicle', 'medical', 'other')),
  description text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON documents TO authenticated;

CREATE INDEX IF NOT EXISTS idx_documents_customer_id ON documents(customer_id);
CREATE INDEX IF NOT EXISTS idx_documents_agent_id ON documents(agent_id);

DROP TRIGGER IF EXISTS update_documents_updated_at ON documents;
CREATE TRIGGER update_documents_updated_at BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS "select_own_documents" ON documents;
CREATE POLICY "select_own_documents" ON documents FOR SELECT
  TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_documents" ON documents;
CREATE POLICY "insert_own_documents" ON documents FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_documents" ON documents;
CREATE POLICY "update_own_documents" ON documents FOR UPDATE
  TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_documents" ON documents;
CREATE POLICY "delete_own_documents" ON documents FOR DELETE
  TO authenticated USING (auth.uid() = agent_id);

-- ============ FINANCIAL_PROFILES ============
CREATE TABLE IF NOT EXISTS financial_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL UNIQUE REFERENCES customers(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  annual_income numeric(14,2),
  occupation text,
  insurance_requirements text,
  existing_coverage text,
  financial_goals text,
  risk_profile text CHECK (risk_profile IN ('low', 'moderate', 'high', 'very_high')),
  notes text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE financial_profiles ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON financial_profiles TO authenticated;

CREATE INDEX IF NOT EXISTS idx_financial_profiles_customer_id ON financial_profiles(customer_id);
CREATE INDEX IF NOT EXISTS idx_financial_profiles_agent_id ON financial_profiles(agent_id);

DROP TRIGGER IF EXISTS update_financial_profiles_updated_at ON financial_profiles;
CREATE TRIGGER update_financial_profiles_updated_at BEFORE UPDATE ON financial_profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP POLICY IF EXISTS "select_own_financial_profiles" ON financial_profiles;
CREATE POLICY "select_own_financial_profiles" ON financial_profiles FOR SELECT
  TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_financial_profiles" ON financial_profiles;
CREATE POLICY "insert_own_financial_profiles" ON financial_profiles FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_financial_profiles" ON financial_profiles;
CREATE POLICY "update_own_financial_profiles" ON financial_profiles FOR UPDATE
  TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_financial_profiles" ON financial_profiles;
CREATE POLICY "delete_own_financial_profiles" ON financial_profiles FOR DELETE
  TO authenticated USING (auth.uid() = agent_id);

-- ============ STORAGE BUCKET for documents ============
INSERT INTO storage.buckets (id, name, public)
VALUES ('customer-documents', 'customer-documents', false)
ON CONFLICT (id) DO NOTHING;

-- Storage policies: agents can manage their own documents
DROP POLICY IF EXISTS "Agents upload own documents" ON storage.objects;
CREATE POLICY "Agents upload own documents" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'customer-documents' AND auth.uid() = owner);

DROP POLICY IF EXISTS "Agents read own documents" ON storage.objects;
CREATE POLICY "Agents read own documents" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'customer-documents' AND auth.uid() = owner);

DROP POLICY IF EXISTS "Agents delete own documents" ON storage.objects;
CREATE POLICY "Agents delete own documents" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'customer-documents' AND auth.uid() = owner);

DROP POLICY IF EXISTS "Agents update own documents" ON storage.objects;
CREATE POLICY "Agents update own documents" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'customer-documents' AND auth.uid() = owner)
  WITH CHECK (bucket_id = 'customer-documents' AND auth.uid() = owner);
