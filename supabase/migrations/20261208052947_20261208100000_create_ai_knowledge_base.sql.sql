/*
# AI Knowledge Base for Varni Insurance Agents

1. Plain-English summary
   Gives every Varni AI agent (AI Advisor, Blitz AI / Biz AI, Renewals AI) a shared,
   verified knowledge base of Indian-insurance product knowledge. Agents retrieve
   matching articles before answering, cite them, and agents can rate answers,
   request corrections, and run test questions with accuracy analytics.

2. New tables
   - `kb_articles`: verified knowledge articles (title, category, tags, markdown
     content). `agent_id` NULL = system-seeded shared article; otherwise owned by
     the creating agent. All signed-in agents can READ every article (shared
     knowledge); only the owner can edit or delete their own.
   - `kb_corrections`: audit trail of admin corrections (previous content, new
     content, note) linked to an article.
   - `kb_test_questions`: golden test questions with expected keywords and a
     category, used to measure agent accuracy.
   - `kb_test_runs`: one row per automated test run (question, AI answer, pass/fail).
   - `ai_feedback`: thumbs up/down feedback on AI answers, with optional comment
     (used to drive corrections).

3. Seed data
   - ~12 starter `kb_articles` rows with `agent_id` NULL covering IRDAI conduct,
     life/health/motor products, exclusions, waiting periods, claims, portability,
     endorsements, commission norms and Varni CRM terminology.

4. Security
   - RLS enabled on all five tables.
   - `kb_articles`: SELECT for all authenticated (shared knowledge); INSERT with
     owner check; UPDATE/DELETE owner-only.
   - Other tables: full owner-scoped CRUD for authenticated.
   - `service_role` (edge functions) granted the SELECT/INSERT it needs.
   - Sequences: none needed (uuid defaults).
*/

-- ---------- Tables ----------
CREATE TABLE IF NOT EXISTS kb_articles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  category text NOT NULL DEFAULT 'general',
  tags text[] NOT NULL DEFAULT '{}',
  content text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kb_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  article_id uuid NOT NULL REFERENCES kb_articles(id) ON DELETE CASCADE,
  previous_content text NOT NULL,
  new_content text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kb_test_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  question text NOT NULL,
  expected_keywords text[] NOT NULL DEFAULT '{}',
  category text NOT NULL DEFAULT 'general',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kb_test_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id uuid REFERENCES kb_test_questions(id) ON DELETE CASCADE,
  question text NOT NULL,
  ai_answer text NOT NULL,
  passed boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  agent text NOT NULL,
  question text NOT NULL,
  answer text NOT NULL,
  rating text NOT NULL CHECK (rating IN ('helpful', 'not_helpful')),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_kb_articles_category ON kb_articles (category);
CREATE INDEX IF NOT EXISTS idx_kb_articles_active ON kb_articles (is_active);
CREATE INDEX IF NOT EXISTS idx_kb_test_runs_question ON kb_test_runs (question_id);
CREATE INDEX IF NOT EXISTS idx_ai_feedback_agent ON ai_feedback (agent_id);

-- ---------- RLS ----------
ALTER TABLE kb_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE kb_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE kb_test_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE kb_test_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_feedback ENABLE ROW LEVEL SECURITY;

-- kb_articles: shared read, owner-scoped writes
DROP POLICY IF EXISTS "kb_articles_shared_read" ON kb_articles;
CREATE POLICY "kb_articles_shared_read" ON kb_articles
FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "kb_articles_owner_insert" ON kb_articles;
CREATE POLICY "kb_articles_owner_insert" ON kb_articles
FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "kb_articles_owner_update" ON kb_articles;
CREATE POLICY "kb_articles_owner_update" ON kb_articles
FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "kb_articles_owner_delete" ON kb_articles;
CREATE POLICY "kb_articles_owner_delete" ON kb_articles
FOR DELETE TO authenticated USING (auth.uid() = agent_id);

-- kb_corrections: owner-scoped full CRUD
DROP POLICY IF EXISTS "kb_corrections_select_own" ON kb_corrections;
CREATE POLICY "kb_corrections_select_own" ON kb_corrections
FOR SELECT TO authenticated USING (auth.uid() = agent_id);

DROP POLICY IF EXISTS "kb_corrections_insert_own" ON kb_corrections;
CREATE POLICY "kb_corrections_insert_own" ON kb_corrections
FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "kb_corrections_update_own" ON kb_corrections;
CREATE POLICY "kb_corrections_update_own" ON kb_corrections
FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "kb_corrections_delete_own" ON kb_corrections;
CREATE POLICY "kb_corrections_delete_own" ON kb_corrections
FOR DELETE TO authenticated USING (auth.uid() = agent_id);

-- kb_test_questions: owner-scoped full CRUD
DROP POLICY IF EXISTS "kb_test_questions_select_own" ON kb_test_questions;
CREATE POLICY "kb_test_questions_select_own" ON kb_test_questions
FOR SELECT TO authenticated USING (auth.uid() = agent_id);

DROP POLICY IF EXISTS "kb_test_questions_insert_own" ON kb_test_questions;
CREATE POLICY "kb_test_questions_insert_own" ON kb_test_questions
FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "kb_test_questions_update_own" ON kb_test_questions;
CREATE POLICY "kb_test_questions_update_own" ON kb_test_questions
FOR UPDATE TO authenticated USING (auth.uid() = agent_id) WITH CHECK (auth.uid() = agent_id);

DROP POLICY IF EXISTS "kb_test_questions_delete_own" ON kb_test_questions;
CREATE POLICY "kb_test_questions_delete_own" ON kb_test_questions
FOR DELETE TO authenticated USING (auth.uid() = agent_id);

-- kb_test_runs: owner-scoped read + insert (runs are immutable results)
DROP POLICY IF EXISTS "kb_test_runs_select_own" ON kb_test_runs;
CREATE POLICY "kb_test_runs_select_own" ON kb_test_runs
FOR SELECT TO authenticated USING (auth.uid() = agent_id);

DROP POLICY IF EXISTS "kb_test_runs_insert_own" ON kb_test_runs;
CREATE POLICY "kb_test_runs_insert_own" ON kb_test_runs
FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);

-- ai_feedback: owner-scoped read + insert (feedback is immutable)
DROP POLICY IF EXISTS "ai_feedback_select_own" ON ai_feedback;
CREATE POLICY "ai_feedback_select_own" ON ai_feedback
FOR SELECT TO authenticated USING (auth.uid() = agent_id);

DROP POLICY IF EXISTS "ai_feedback_insert_own" ON ai_feedback;
CREATE POLICY "ai_feedback_insert_own" ON ai_feedback
FOR INSERT TO authenticated WITH CHECK (auth.uid() = agent_id);

-- ---------- Grants ----------
GRANT SELECT, INSERT, UPDATE, DELETE ON kb_articles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON kb_corrections TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON kb_test_questions TO authenticated;
GRANT SELECT, INSERT ON kb_test_runs TO authenticated;
GRANT SELECT, INSERT ON ai_feedback TO authenticated;

GRANT SELECT ON kb_articles TO service_role;
GRANT SELECT, INSERT ON kb_corrections, kb_test_runs, ai_feedback TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON kb_test_questions TO service_role;

-- ---------- Seed: shared starter knowledge (agent_id NULL = system article) ----------
INSERT INTO kb_articles (agent_id, title, category, tags, content) VALUES
(NULL, 'IRDAI rules every agent must follow', 'regulatory',
 ARRAY['irdai','compliance','conduct','rules'],
 '- IRDAI regulates all insurance in India. Agents must never promise guaranteed returns, bonuses, or claim approval.
- Every recommendation must suit the customer''s needs (need-based selling). Suitability comes first, commission never influences the recommendation.
- Free-look period: 15 days for regular policies, 30 days for life policies sold digitally — customer can cancel and get a refund minus medical/proportional costs.
- Grievance escalation: insurer → Bima Bharosa (IRDAI portal) → ombudsman.
- Always collect premium by proper channel; never accept cash without a receipt.'),

(NULL, 'Life insurance product types in India', 'life',
 ARRAY['term','endowment','ulip','life','cover'],
 '- Term insurance: pure protection, lowest premium, no maturity benefit. Best for income replacement; sum assured typically 10-15x annual income.
- Endowment / money-back: savings + protection, modest guaranteed returns, bonuses not guaranteed.
- ULIP: market-linked, returns depend on fund performance; charges apply; 5-year lock-in.
- Whole life: cover up to age 99/100, can support legacy planning.
- Annuity/pension: converts corpus into regular income; used at retirement.
- Riders: accidental death, critical illness, waiver of premium. Riders add cover, never replace base policy.
- Tax: premium deductible up to Rs.1.5 lakh u/s 80C; death proceeds generally tax-free u/s 10(10D) subject to conditions.'),

(NULL, 'Life insurance claim process and documents', 'claims',
 ARRAY['claim','death','documents','nominee','life'],
 '- Death claim: nominee submits claim form, death certificate, policy document, ID proof, and nominee bank details.
- Early claims (within 3 years of issue) are investigated extra carefully; insurer may verify cause of death.
- Insurer must settle a death claim or repudiate with written reason within 30 days of full documentation; investigations may extend to 90 days with written justification.
- Maturity claim: discharge form + original policy + bank details.
- Never guarantee claim approval — approval depends on disclosure honesty at proposal stage.'),

(NULL, 'Health insurance: waiting periods and exclusions', 'health',
 ARRAY['health','waiting','exclusion','pre-existing','maternity'],
 '- Initial waiting period: usually 30 days for accidents-illness from policy start (accidents often covered day 1).
- Pre-existing diseases (PED): typically 36-month waiting (some insurers 24). Must be disclosed honestly; non-disclosure is the top claim-rejection cause.
- Specific exclusions with waiting periods: maternity (usually 24-36 months), cataract, hernia, joint replacement (often 24 months).
- Excluded generally: cosmetic surgery, self-inflicted injury, experimental treatment, OPD unless add-on.
- Portability: apply 30-45 days before renewal; waiting-period credit for PED carries to the new insurer under IRDAI portability rules.
- No-claim bonus: cumulative bonus typically 5-50% sum-insured increase per claim-free year.'),

(NULL, 'Health insurance claim process (cashless and reimbursement)', 'claims',
 ARRAY['cashless','reimbursement','hospital','tpa','health'],
 '- Cashless: treatment at network hospital; hospital sends pre-authorisation to insurer/TPA. Planned: 3-4 days ahead; emergency: within 24-48 hours of admission.
- Reimbursement: pay the hospital, then submit claim form, bills, discharge summary, prescriptions, diagnostics, ID and policy copy within the policy timeframe (often 15-30 days from discharge).
- Check room-rent sub-limits, co-pay and deductibles before hospitalisation — these change the payable amount.
- Never promise the claim will be approved; coverage depends on policy terms, disclosures and documentation.'),

(NULL, 'Motor insurance: TP vs Comprehensive and add-ons', 'motor',
 ARRAY['motor','third party','tp','comprehensive','idv','zero dep'],
 '- Third Party (TP): mandatory minimum cover, pays for third-party death/injury and property damage (max Rs.7.5 lakh for property). Does NOT cover own vehicle damage.
- Comprehensive (package): TP + own damage (accident, theft, fire, natural calamity) plus personal accident cover for owner-driver.
- IDV = Insured Declared Value: the max the insurer pays for total loss/theft; roughly current market value minus depreciation.
- Popular add-ons: Zero Depreciation (full parts value, usually for vehicles under 5 years), Engine Protect, Roadside Assistance, Return to Invoice, Consumables Cover.
- NCB (No Claim Bonus): 20-50% own-damage premium discount, earned claim-free; transfers when switching insurer; lost after a claim (unless NCB protect add-on).
- TP = Third Party. Always confirm whether the customer means TP-only or comprehensive when quoting.'),

(NULL, 'Motor claim process', 'claims',
 ARRAY['motor','accident','fir','garage','claim'],
 '- Accident: note the other vehicle number, take photos, note the spot and time. For major accidents/injury, file an FIR.
- Intimate the insurer within 48 hours (policy usually requires prompt intimation).
- Cashless repair: take the vehicle to a network garage; surveyor inspects; insurer approves repair estimate.
- Reimbursement repair: pay the garage, submit claim form, RC, licence, FIR (if applicable), bills and payment proof.
- Theft: FIR + untraceable report from police + RC and keys to insurer; settled at IDV.
- Never guarantee claim approval; repairs covered depend on add-ons (e.g. zero-dep) and policy terms.'),

(NULL, 'Policy issuance, renewals and endorsements', 'renewals',
 ARRAY['renewal','endorsement','nomination','issuance','grace'],
 '- Issuance: proposal form + premium payment + medicals (if required) → policy document. Honesty in the proposal form is critical; hiding facts voids claims.
- Grace period for renewal: usually 30 days for health/motor comprehensive (motor TP: no grace since 2022 de-tariff rules — policy can lapse), 15-30 days for life.
- Renewal within grace keeps continuity (waiting-period credit, NCB); after lapse, health policies may need fresh underwriting and lose waiting-period credit.
- Renewal Due Date in this CRM = the date the next renewal payment is due (different from the policy Expiry Date).
- Endorsement: any policy change after issuance (address, sum insured, add-on, correction). Done via endorsement request to insurer.
- Nomination: Section 39 (life) — nominee receives the death benefit; keep nominations current after life events.'),

(NULL, 'Health insurance portability rules (IRDAI)', 'health',
 ARRAY['portability','switch','transfer','health'],
 '- Customer can switch health insurers at renewal and carry credit for the pre-existing-disease waiting period already served.
- Apply to the new insurer at least 30 days before renewal (45+ days is safer); the new insurer must decide within 15 days of the portability request.
- Late portability requests may be treated as a fresh proposal — waiting periods start again.
- Portability applies within the same product type; upgrading products may involve underwriting.
- Never promise portability will be accepted — the receiving insurer underwrites the risk.'),

(NULL, 'Agent commission structure and payout norms (India)', 'commissions',
 ARRAY['commission','payout','income','irdai'],
 '- PAYOUT = commission in this CRM. Commission is a percentage of premium, set by insurer product grids within IRDAI ceilings.
- Typical first-year vs renewal commission: life products often pay higher first-year commission then lower renewals; health/motor pay a flat percentage each year.
- IRDAI commission ceilings (2023 regulations): general categories up to ~20-35% depending on product; life first year up to ~35% depending on product; exact grids are insurer-specific.
- Commission is paid only on premiums actually received; clawbacks apply if the policy lapses or is cancelled in early months.
- TDS applies to commission income; agents should track expected vs received vs pending payouts in the CRM Commission module.
- NEVER recommend a product because it pays more — suitability comes first.'),

(NULL, 'Varni CRM terminology', 'crm',
 ARRAY['hastak','payout','code details','renewal due date','crm'],
 '- "Renewal Due Date" = the date the next renewal payment is due for a policy. It is NOT the same as the policy Expiry/Start dates.
- "PAYOUT" = commission earned on a policy.
- "CODE DETAILS" = the responsible agent (the agent whose code the policy is booked under).
- "HASTAK" = referring agent. Blank HASTAK means "Our Office" (booked directly by the office); a filled HASTAK names the referring agent/friend.
- "TP" = Third Party (motor cover type).
- One customer can hold multiple policies; always ask which policy a question refers to when unclear.'),

(NULL, 'Customer needs analysis and product suitability', 'advisory',
 ARRAY['needs','suitability','gap','recommendation','family'],
 '- Build the picture first: age, dependents, income, loans, existing covers, health conditions, vehicle and assets.
- Life cover rule of thumb: 10-15x annual income plus loans, minus existing covers.
- Health cover: at least a city hospital-room-level sum insured (often Rs.5-10 lakh base plus super top-up for larger needs); family floater vs individual depends on family health history.
- Motor: comprehensive for vehicles worth insuring; zero-dep for newer vehicles; TP-only only when the vehicle value is very low.
- Match product type to the goal: protection → term; savings with protection → endowment; market growth → ULIP (explain risk).
- Present 2-3 objective options with pros, cons and exclusions; recommend but let the agent and customer decide. Never let commission drive the recommendation.');
