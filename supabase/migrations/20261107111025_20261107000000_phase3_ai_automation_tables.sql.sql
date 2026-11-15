/*
# Varni Insurance CRM - Phase 3: AI and Intelligent Automation

## Overview
Adds six new capabilities to the CRM without touching existing Phase 1/2 data:
  1. AI Insurance Advisor - conversational AI sessions with recommendations and proposals.
  2. Smart Policy Comparison - insurer product catalog for side-by-side comparison.
  3. WhatsApp Business - approved templates and opt-in tracking for Cloud API messaging.
  4. Intelligent Renewal Assistant - renewal follow-up tasks with status tracking.
  5. AI Document Scanner - uploaded document scans with extracted fields awaiting verification.
  6. AI Business Assistant - audit-logged natural-language queries over CRM records.
  7. Audit log - append-only record of important agent actions across modules.

## New Tables
  - ai_advisor_sessions, ai_advisor_messages, ai_recommendations, ai_proposals
  - insurance_products
  - whatsapp_templates, whatsapp_opt_ins
  - renewal_tasks
  - document_scans
  - ai_business_queries
  - audit_logs

## Security
  - RLS enabled on every new table; grants scoped to authenticated + service_role.
  - Ownership enforced via agent_id = auth.uid().
  - audit_logs and ai_business_queries are append-only (INSERT + SELECT, no UPDATE/DELETE).
*/

-- 1. AI ADVISOR
CREATE TABLE IF NOT EXISTS ai_advisor_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  title text NOT NULL DEFAULT 'New consultation',
  customer_age integer,
  income_range text,
  occupation text,
  family_composition text,
  requirements text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE ai_advisor_sessions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_advisor_sessions TO authenticated, service_role;
DROP POLICY IF EXISTS "select_own_ai_sessions" ON ai_advisor_sessions;
CREATE POLICY "select_own_ai_sessions" ON ai_advisor_sessions FOR SELECT TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_ai_sessions" ON ai_advisor_sessions;
CREATE POLICY "insert_own_ai_sessions" ON ai_advisor_sessions FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_ai_sessions" ON ai_advisor_sessions;
CREATE POLICY "update_own_ai_sessions" ON ai_advisor_sessions FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_ai_sessions" ON ai_advisor_sessions;
CREATE POLICY "delete_own_ai_sessions" ON ai_advisor_sessions FOR DELETE TO authenticated USING (auth.uid() = agent_id);

CREATE TABLE IF NOT EXISTS ai_advisor_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES ai_advisor_sessions(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant','system')),
  content text NOT NULL,
  tokens_used integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE ai_advisor_messages ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON ai_advisor_messages TO authenticated, service_role;
DROP POLICY IF EXISTS "select_own_ai_messages" ON ai_advisor_messages;
CREATE POLICY "select_own_ai_messages" ON ai_advisor_messages FOR SELECT TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_ai_messages" ON ai_advisor_messages;
CREATE POLICY "insert_own_ai_messages" ON ai_advisor_messages FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_ai_messages" ON ai_advisor_messages;
CREATE POLICY "delete_own_ai_messages" ON ai_advisor_messages FOR DELETE TO authenticated USING (auth.uid() = agent_id);

CREATE TABLE IF NOT EXISTS ai_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES ai_advisor_sessions(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  category text NOT NULL,
  product_name text,
  rationale text,
  estimated_premium text,
  coverage_summary text,
  exclusions text,
  waiting_periods text,
  limitations text,
  approval_status text NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending','approved','rejected')),
  approval_note text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE ai_recommendations ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_recommendations TO authenticated, service_role;
DROP POLICY IF EXISTS "select_own_recommendations" ON ai_recommendations;
CREATE POLICY "select_own_recommendations" ON ai_recommendations FOR SELECT TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_recommendations" ON ai_recommendations;
CREATE POLICY "insert_own_recommendations" ON ai_recommendations FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_recommendations" ON ai_recommendations;
CREATE POLICY "update_own_recommendations" ON ai_recommendations FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_recommendations" ON ai_recommendations;
CREATE POLICY "delete_own_recommendations" ON ai_recommendations FOR DELETE TO authenticated USING (auth.uid() = agent_id);

CREATE TABLE IF NOT EXISTS ai_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid REFERENCES ai_advisor_sessions(id) ON DELETE SET NULL,
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  title text NOT NULL,
  content text NOT NULL,
  proposal_html text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','sent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE ai_proposals ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_proposals TO authenticated, service_role;
DROP POLICY IF EXISTS "select_own_proposals" ON ai_proposals;
CREATE POLICY "select_own_proposals" ON ai_proposals FOR SELECT TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_proposals" ON ai_proposals;
CREATE POLICY "insert_own_proposals" ON ai_proposals FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_proposals" ON ai_proposals;
CREATE POLICY "update_own_proposals" ON ai_proposals FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_proposals" ON ai_proposals;
CREATE POLICY "delete_own_proposals" ON ai_proposals FOR DELETE TO authenticated USING (auth.uid() = agent_id);

-- 2. INSURANCE PRODUCTS
CREATE TABLE IF NOT EXISTS insurance_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  product_type text NOT NULL CHECK (product_type IN ('life','health','motor','general')),
  insurer text NOT NULL,
  product_name text NOT NULL,
  premium_min numeric,
  premium_max numeric,
  payment_frequency text,
  sum_insured_min numeric,
  sum_insured_max numeric,
  coverage_details text,
  waiting_period text,
  room_rent_limit text,
  copayment text,
  deductibles text,
  exclusions text,
  riders_addons text,
  claim_settlement_ratio text,
  claim_source text,
  claim_reporting_period text,
  policy_conditions text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE insurance_products ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON insurance_products TO authenticated, service_role;
DROP POLICY IF EXISTS "select_own_products" ON insurance_products;
CREATE POLICY "select_own_products" ON insurance_products FOR SELECT TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_products" ON insurance_products;
CREATE POLICY "insert_own_products" ON insurance_products FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_products" ON insurance_products;
CREATE POLICY "update_own_products" ON insurance_products FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_products" ON insurance_products;
CREATE POLICY "delete_own_products" ON insurance_products FOR DELETE TO authenticated USING (auth.uid() = agent_id);

-- 3. WHATSAPP
CREATE TABLE IF NOT EXISTS whatsapp_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  template_key text NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  language text NOT NULL DEFAULT 'en',
  body text NOT NULL,
  variables jsonb,
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('draft','pending','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE whatsapp_templates ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_templates TO authenticated, service_role;
DROP POLICY IF EXISTS "select_own_wa_templates" ON whatsapp_templates;
CREATE POLICY "select_own_wa_templates" ON whatsapp_templates FOR SELECT TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_wa_templates" ON whatsapp_templates;
CREATE POLICY "insert_own_wa_templates" ON whatsapp_templates FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_wa_templates" ON whatsapp_templates;
CREATE POLICY "update_own_wa_templates" ON whatsapp_templates FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_wa_templates" ON whatsapp_templates;
CREATE POLICY "delete_own_wa_templates" ON whatsapp_templates FOR DELETE TO authenticated USING (auth.uid() = agent_id);

CREATE TABLE IF NOT EXISTS whatsapp_opt_ins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  opted_in boolean NOT NULL DEFAULT true,
  method text,
  opted_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE whatsapp_opt_ins ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_opt_ins TO authenticated, service_role;
DROP POLICY IF EXISTS "select_own_optins" ON whatsapp_opt_ins;
CREATE POLICY "select_own_optins" ON whatsapp_opt_ins FOR SELECT TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_optins" ON whatsapp_opt_ins;
CREATE POLICY "insert_own_optins" ON whatsapp_opt_ins FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_optins" ON whatsapp_opt_ins;
CREATE POLICY "update_own_optins" ON whatsapp_opt_ins FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_optins" ON whatsapp_opt_ins;
CREATE POLICY "delete_own_optins" ON whatsapp_opt_ins FOR DELETE TO authenticated USING (auth.uid() = agent_id);

-- 4. RENEWAL TASKS
CREATE TABLE IF NOT EXISTS renewal_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  policy_id uuid REFERENCES policies(id) ON DELETE SET NULL,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  bucket text NOT NULL CHECK (bucket IN ('30','15','7','3','overdue')),
  due_date date NOT NULL,
  assigned_agent text,
  message_draft text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','contacted','interested','quotation_sent','renewed','lost')),
  contacted_at timestamptz,
  last_action_at timestamptz,
  reminder_sent_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE renewal_tasks ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON renewal_tasks TO authenticated, service_role;
DROP POLICY IF EXISTS "select_own_renewal_tasks" ON renewal_tasks;
CREATE POLICY "select_own_renewal_tasks" ON renewal_tasks FOR SELECT TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_renewal_tasks" ON renewal_tasks;
CREATE POLICY "insert_own_renewal_tasks" ON renewal_tasks FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_renewal_tasks" ON renewal_tasks;
CREATE POLICY "update_own_renewal_tasks" ON renewal_tasks FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_renewal_tasks" ON renewal_tasks;
CREATE POLICY "delete_own_renewal_tasks" ON renewal_tasks FOR DELETE TO authenticated USING (auth.uid() = agent_id);

-- 5. DOCUMENT SCANS
CREATE TABLE IF NOT EXISTS document_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  file_name text NOT NULL,
  file_path text NOT NULL,
  file_size integer,
  file_type text,
  extracted jsonb,
  verified boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE document_scans ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON document_scans TO authenticated, service_role;
DROP POLICY IF EXISTS "select_own_doc_scans" ON document_scans;
CREATE POLICY "select_own_doc_scans" ON document_scans FOR SELECT TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_doc_scans" ON document_scans;
CREATE POLICY "insert_own_doc_scans" ON document_scans FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "update_own_doc_scans" ON document_scans;
CREATE POLICY "update_own_doc_scans" ON document_scans FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);
DROP POLICY IF EXISTS "delete_own_doc_scans" ON document_scans;
CREATE POLICY "delete_own_doc_scans" ON document_scans FOR DELETE TO authenticated USING (auth.uid() = agent_id);

-- 6. AI BUSINESS QUERIES
CREATE TABLE IF NOT EXISTS ai_business_queries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  question text NOT NULL,
  answer text NOT NULL,
  data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE ai_business_queries ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON ai_business_queries TO authenticated, service_role;
DROP POLICY IF EXISTS "select_own_biz_queries" ON ai_business_queries;
CREATE POLICY "select_own_biz_queries" ON ai_business_queries FOR SELECT TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_biz_queries" ON ai_business_queries;
CREATE POLICY "insert_own_biz_queries" ON ai_business_queries FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);

-- 7. AUDIT LOG (append-only)
CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  module text NOT NULL,
  action text NOT NULL,
  entity_type text,
  entity_id uuid,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON audit_logs TO authenticated, service_role;
DROP POLICY IF EXISTS "select_own_audit" ON audit_logs;
CREATE POLICY "select_own_audit" ON audit_logs FOR SELECT TO authenticated USING (auth.uid() = agent_id);
DROP POLICY IF EXISTS "insert_own_audit" ON audit_logs;
CREATE POLICY "insert_own_audit" ON audit_logs FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);

-- Updated-at triggers
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ai_advisor_sessions','ai_recommendations','ai_proposals',
    'insurance_products','whatsapp_templates','whatsapp_opt_ins',
    'renewal_tasks','document_scans'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON %I;', t, t);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at();', t, t);
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_ai_messages_session ON ai_advisor_messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_renewal_tasks_status ON renewal_tasks(agent_id, status);
CREATE INDEX IF NOT EXISTS idx_renewal_tasks_bucket ON renewal_tasks(agent_id, bucket);
CREATE INDEX IF NOT EXISTS idx_audit_logs_agent ON audit_logs(agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_doc_scans_agent ON document_scans(agent_id, created_at DESC);
