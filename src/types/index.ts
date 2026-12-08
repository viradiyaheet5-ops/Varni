export type CustomerStatus = 'active' | 'inactive' | 'lead';
export type CustomerType = 'individual' | 'business';
export type Gender = 'male' | 'female' | 'other';
export type Relationship = 'spouse' | 'son' | 'daughter' | 'father' | 'mother' | 'brother' | 'sister' | 'other';

export interface Customer {
  id: string;
  agent_id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string;
  alt_phone: string | null;
  gender: Gender | null;
  date_of_birth: string | null;
  occupation: string | null;
  annual_income: number | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  gst_number: string | null;
  pan_number: string | null;
  aadhaar_last4: string | null;
  customer_type: CustomerType;
  status: CustomerStatus;
  notes: string | null;
  tags: string[];
  whatsapp_opt_out: boolean;
  deleted_at: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface CustomerWithFamily extends Customer {
  family_members: FamilyMember[];
}

export interface FamilyMember {
  id: string;
  customer_id: string;
  agent_id: string;
  first_name: string;
  last_name: string;
  relationship: Relationship;
  gender: Gender | null;
  date_of_birth: string | null;
  occupation: string | null;
  annual_income: number | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  dependent_status: boolean;
  created_at: string;
  updated_at: string;
}

export interface CustomerInput {
  first_name: string;
  last_name: string;
  email?: string | null;
  phone: string;
  alt_phone?: string | null;
  gender?: Gender | null;
  date_of_birth?: string | null;
  occupation?: string | null;
  annual_income?: number | null;
  address_line1?: string | null;
  address_line2?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  gst_number?: string | null;
  pan_number?: string | null;
  aadhaar_last4?: string | null;
  customer_type?: CustomerType;
  status?: CustomerStatus;
  notes?: string | null;
  tags?: string[];
  whatsapp_opt_out?: boolean;
}

export interface FamilyMemberInput {
  customer_id: string;
  first_name: string;
  last_name: string;
  relationship: Relationship;
  gender?: Gender | null;
  date_of_birth?: string | null;
  occupation?: string | null;
  annual_income?: number | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  dependent_status?: boolean;
}

// ============ NOMINEES ============
export interface Nominee {
  id: string;
  customer_id: string;
  agent_id: string;
  name: string;
  relationship: string;
  date_of_birth: string | null;
  percentage: number;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface NomineeInput {
  customer_id: string;
  name: string;
  relationship: string;
  date_of_birth?: string | null;
  percentage?: number;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
}

// ============ POLICIES ============
export type PolicyType = 'life' | 'health' | 'motor' | 'general';
export type PolicyStatus = 'active' | 'expired' | 'pending' | 'lapsed' | 'cancelled';
export type PremiumFrequency = 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'single';

export interface Policy {
  id: string;
  customer_id: string;
  agent_id: string;
  policy_type: PolicyType;
  insurer: string;
  policy_number: string;
  product_name: string | null;
  premium: number | null;
  coverage_amount: number | null;
  sum_assured: number | null;
  premium_frequency: PremiumFrequency | null;
  start_date: string | null;
  expiry_date: string | null;
  status: PolicyStatus;
  renewal_due: string | null;
  notes: string | null;
  details: PolicyDetails | null;
  vehicle_id: string | null;
  deleted_at: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export type MotorPolicyType = 'comprehensive' | 'third_party' | 'own_damage';
export type HealthCoverageType = 'individual' | 'family_floater';

export interface PolicyDetails {
  // LIFE
  death_benefit?: number | null;
  policy_term?: number | null;
  premium_payment_term?: number | null;
  // HEALTH
  coverage_type?: HealthCoverageType | null;
  members_covered?: number | null;
  room_rent_limit?: string | null;
  waiting_period?: string | null;
  // MOTOR
  idv?: number | null;
  motor_policy_type?: MotorPolicyType | null;
  ncb?: string | null;
  vehicle_make_model?: string | null;
  vehicle_registration?: string | null;
  // GENERAL
  risk_details?: string | null;
  policy_specific_info?: string | null;
}

export interface PolicyInput {
  customer_id: string;
  policy_type: PolicyType;
  insurer: string;
  policy_number: string;
  product_name?: string | null;
  premium?: number | null;
  coverage_amount?: number | null;
  sum_assured?: number | null;
  premium_frequency?: PremiumFrequency | null;
  start_date?: string | null;
  expiry_date?: string | null;
  status?: PolicyStatus;
  renewal_due?: string | null;
  notes?: string | null;
  details?: PolicyDetails | null;
  vehicle_id?: string | null;
}

// ============ VEHICLES ============
export type VehicleType = 'car' | 'bike' | 'scooter' | 'commercial' | 'other';
export type FuelType = 'petrol' | 'diesel' | 'cng' | 'electric' | 'lpg' | 'hybrid';

export interface Vehicle {
  id: string;
  customer_id: string;
  agent_id: string;
  registration_number: string;
  vehicle_type: VehicleType | null;
  archived: boolean;
  make: string | null;
  model: string | null;
  variant: string | null;
  manufacturing_year: number | null;
  fuel_type: FuelType | null;
  chassis_number: string | null;
  engine_number: string | null;
  rc_number: string | null;
  rc_expiry: string | null;
  insurance_expiry: string | null;
  puc_expiry: string | null;
  fitness_expiry: string | null;
  permit_expiry: string | null;
  road_tax_expiry: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface VehicleInput {
  customer_id: string;
  registration_number: string;
  vehicle_type?: VehicleType | null;
  archived?: boolean;
  make?: string | null;
  model?: string | null;
  variant?: string | null;
  manufacturing_year?: number | null;
  fuel_type?: FuelType | null;
  chassis_number?: string | null;
  engine_number?: string | null;
  rc_number?: string | null;
  rc_expiry?: string | null;
  insurance_expiry?: string | null;
  puc_expiry?: string | null;
  fitness_expiry?: string | null;
  permit_expiry?: string | null;
  road_tax_expiry?: string | null;
  notes?: string | null;
}

// ============ ACTIVITIES ============
export type ActivityType = 'call' | 'meeting' | 'whatsapp' | 'email' | 'note' | 'visit';

export interface Activity {
  id: string;
  customer_id: string;
  agent_id: string;
  activity_type: ActivityType;
  title: string | null;
  description: string | null;
  next_follow_up: string | null;
  outcome: string | null;
  created_at: string;
  updated_at: string;
}

export interface ActivityInput {
  customer_id: string;
  activity_type: ActivityType;
  title?: string | null;
  description?: string | null;
  next_follow_up?: string | null;
  outcome?: string | null;
}

// ============ DOCUMENTS ============
export type DocumentCategory = 'policy' | 'receipt' | 'kyc' | 'claim' | 'vehicle' | 'medical' | 'other';

export interface CustomerDocument {
  id: string;
  customer_id: string;
  agent_id: string;
  file_name: string;
  file_path: string;
  file_size: number | null;
  file_type: string | null;
  category: DocumentCategory;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentInput {
  customer_id: string;
  file_name: string;
  file_path: string;
  file_size?: number | null;
  file_type?: string | null;
  category: DocumentCategory;
  description?: string | null;
}

// ============ FINANCIAL PROFILES ============
export type RiskProfile = 'low' | 'moderate' | 'high' | 'very_high';

export interface FinancialProfile {
  id: string;
  customer_id: string;
  agent_id: string;
  annual_income: number | null;
  occupation: string | null;
  insurance_requirements: string | null;
  existing_coverage: string | null;
  financial_goals: string | null;
  risk_profile: RiskProfile | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface FinancialProfileInput {
  customer_id: string;
  annual_income?: number | null;
  occupation?: string | null;
  insurance_requirements?: string | null;
  existing_coverage?: string | null;
  financial_goals?: string | null;
  risk_profile?: RiskProfile | null;
  notes?: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
}

// ============ AI ADVISOR (Phase 3) ============
export interface AiAdvisorSession {
  id: string;
  agent_id: string;
  customer_id: string | null;
  title: string;
  customer_age: number | null;
  income_range: string | null;
  occupation: string | null;
  family_composition: string | null;
  requirements: string | null;
  status: 'active' | 'archived';
  created_at: string;
  updated_at: string;
}

export interface AiAdvisorMessage {
  id: string;
  session_id: string;
  agent_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  tokens_used: number | null;
  created_at: string;
}

export interface AiRecommendation {
  id: string;
  session_id: string;
  agent_id: string;
  customer_id: string | null;
  category: string;
  product_name: string | null;
  rationale: string | null;
  estimated_premium: string | null;
  coverage_summary: string | null;
  exclusions: string | null;
  waiting_periods: string | null;
  limitations: string | null;
  approval_status: 'pending' | 'approved' | 'rejected';
  approval_note: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AiProposal {
  id: string;
  session_id: string | null;
  agent_id: string;
  customer_id: string | null;
  title: string;
  content: string;
  proposal_html: string | null;
  status: 'draft' | 'approved' | 'sent';
  created_at: string;
  updated_at: string;
}

// ============ INSURANCE PRODUCTS (comparison) ============
export interface InsuranceProduct {
  id: string;
  agent_id: string;
  product_type: PolicyType;
  insurer: string;
  product_name: string;
  premium_min: number | null;
  premium_max: number | null;
  payment_frequency: string | null;
  sum_insured_min: number | null;
  sum_insured_max: number | null;
  coverage_details: string | null;
  waiting_period: string | null;
  room_rent_limit: string | null;
  copayment: string | null;
  deductibles: string | null;
  exclusions: string | null;
  riders_addons: string | null;
  claim_settlement_ratio: string | null;
  claim_source: string | null;
  claim_reporting_period: string | null;
  policy_conditions: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface InsuranceProductInput {
  product_type: PolicyType;
  insurer: string;
  product_name: string;
  premium_min?: number | null;
  premium_max?: number | null;
  payment_frequency?: string | null;
  sum_insured_min?: number | null;
  sum_insured_max?: number | null;
  coverage_details?: string | null;
  waiting_period?: string | null;
  room_rent_limit?: string | null;
  copayment?: string | null;
  deductibles?: string | null;
  exclusions?: string | null;
  riders_addons?: string | null;
  claim_settlement_ratio?: string | null;
  claim_source?: string | null;
  claim_reporting_period?: string | null;
  policy_conditions?: string | null;
  notes?: string | null;
}

// ============ WHATSAPP (Phase 3) ============
export interface WhatsappTemplate {
  id: string;
  agent_id: string;
  template_key: string;
  name: string;
  category: string;
  language: string;
  body: string;
  variables: Record<string, string> | null;
  status: 'draft' | 'pending' | 'approved' | 'rejected';
  created_at: string;
  updated_at: string;
}

export interface WhatsappOptIn {
  id: string;
  agent_id: string;
  customer_id: string;
  opted_in: boolean;
  method: string | null;
  opted_at: string;
  notes: string | null;
  created_at: string;
}

// ============ RENEWAL TASKS ============
export type RenewalBucket = '30' | '15' | '7' | '3' | 'overdue';
export type RenewalTaskStatus = 'pending' | 'contacted' | 'interested' | 'quotation_sent' | 'renewed' | 'lost';

export interface RenewalTask {
  id: string;
  agent_id: string;
  policy_id: string | null;
  customer_id: string;
  bucket: RenewalBucket;
  due_date: string;
  assigned_agent: string | null;
  message_draft: string | null;
  status: RenewalTaskStatus;
  contacted_at: string | null;
  last_action_at: string | null;
  reminder_sent_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// ============ DOCUMENT SCANS ============
export interface DocumentScan {
  id: string;
  agent_id: string;
  customer_id: string | null;
  file_name: string;
  file_path: string;
  file_size: number | null;
  file_type: string | null;
  extracted: Record<string, unknown> | null;
  verified: boolean;
  verified_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// ============ AI BUSINESS QUERIES + AUDIT LOG ============
export interface AiBusinessQuery {
  id: string;
  agent_id: string;
  question: string;
  answer: string;
  data: Record<string, unknown> | null;
  created_at: string;
}

export interface AuditLog {
  id: string;
  agent_id: string;
  module: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

// ============ RENEWAL COMMUNICATIONS ============
export type CommunicationLanguage = 'english' | 'gujarati' | 'hinglish';
export type CommunicationStatus = 'prepared' | 'whatsapp_opened' | 'contacted' | 'interested' | 'renewal_completed' | 'follow_up_required';
export type CommunicationChannel = 'whatsapp' | 'sms';
export type DeliveryStatus = 'pending' | 'sent' | 'delivered' | 'failed';
export type InsuranceCategory = 'life' | 'health' | 'motor' | 'general';

export interface Communication {
  id: string;
  customer_id: string;
  agent_id: string;
  policy_id: string | null;
  vehicle_id: string | null;
  channel: CommunicationChannel;
  template_key: string;
  language: CommunicationLanguage;
  message_text: string;
  recipient_phone: string | null;
  status: CommunicationStatus;
  delivery_status: DeliveryStatus | null;
  delivery_note: string | null;
  agent_name: string | null;
  note: string | null;
  category: InsuranceCategory | null;
  created_at: string;
  updated_at: string;
}

export interface CommunicationInput {
  customer_id: string;
  policy_id?: string | null;
  vehicle_id?: string | null;
  channel?: CommunicationChannel;
  template_key: string;
  language: CommunicationLanguage;
  message_text: string;
  recipient_phone?: string | null;
  status: CommunicationStatus;
  delivery_status?: DeliveryStatus | null;
  delivery_note?: string | null;
  agent_name?: string | null;
  note?: string | null;
  category?: InsuranceCategory | null;
}

// ============ CLAIMS ============
export type ClaimStatus = 'initiated' | 'submitted' | 'under_review' | 'additional_info_required' | 'approved' | 'rejected' | 'settled';

export interface Claim {
  id: string;
  agent_id: string;
  customer_id: string;
  policy_id: string | null;
  claim_number: string;
  claim_type: string | null;
  insurer: string | null;
  incident_date: string | null;
  reported_date: string | null;
  description: string | null;
  amount_claimed: number | null;
  amount_approved: number | null;
  settlement_amount: number | null;
  settlement_date: string | null;
  status: ClaimStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClaimEvent {
  id: string;
  claim_id: string;
  agent_id: string;
  status: ClaimStatus;
  note: string | null;
  created_at: string;
}

// ============ COMMISSIONS ============
export interface Commission {
  id: string;
  agent_id: string;
  customer_id: string | null;
  policy_id: string | null;
  policy_number: string | null;
  insurer: string | null;
  period: string | null;
  commission_amount: number | null;
  expected_amount: number | null;
  rate_percent: number | null;
  entry_month: string;
  unique_ref: string | null;
  gst_amount: number | null;
  tds_amount: number | null;
  net_amount: number | null;
  paid: boolean;
  paid_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CommissionRate {
  id: string;
  agent_id: string;
  insurer: string;
  product_type: string;
  rate_percent: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// ============ ACCOUNTS / TRANSACTIONS ============
export type TransactionType = 'income' | 'expense';
export type PaymentMethod = 'cash' | 'bank_transfer' | 'upi' | 'cheque' | 'card' | 'other';

export interface Transaction {
  id: string;
  agent_id: string;
  type: TransactionType;
  category: string;
  amount: number;
  transaction_date: string;
  payment_method: PaymentMethod | null;
  reference: string | null;
  description: string | null;
  customer_id: string | null;
  policy_id: string | null;
  created_at: string;
  updated_at: string;
}

// ============ AI KNOWLEDGE BASE ============
export interface KbArticle {
  id: string;
  agent_id: string | null;
  title: string;
  category: string;
  tags: string[];
  content: string;
  is_active: boolean;
  version: number;
  effective_from: string | null;
  valid_until: string | null;
  created_at: string;
  updated_at: string;
}

export interface KbProduct {
  id: string;
  agent_id: string | null;
  insurer: string;
  product_name: string;
  category: string;
  product_type: string | null;
  key_features: string[];
  exclusions: string[];
  waiting_periods: string[];
  eligibility: string | null;
  commission_range: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface KbCorrection {
  id: string;
  agent_id: string;
  article_id: string;
  previous_content: string;
  new_content: string;
  note: string | null;
  created_at: string;
}

export interface KbTestQuestion {
  id: string;
  agent_id: string | null;
  question: string;
  expected_keywords: string[];
  category: string;
  created_at: string;
}

export interface KbTestRun {
  id: string;
  agent_id: string;
  question_id: string | null;
  question: string;
  ai_answer: string;
  passed: boolean;
  accuracy_score: number | null;
  citation_score: number | null;
  completeness_score: number | null;
  hallucination_risk: number | null;
  created_at: string;
}

export interface AiFeedback {
  id: string;
  agent_id: string;
  agent: string;
  question: string;
  answer: string;
  rating: 'helpful' | 'not_helpful';
  comment: string | null;
  created_at: string;
}

// ============ KB INGESTION PIPELINE ============
export interface KbDocument {
  id: string;
  agent_id: string | null;
  title: string;
  doc_type: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'image' | 'url' | 'text';
  source_url: string | null;
  storage_path: string | null;
  insurer: string | null;
  product_name: string | null;
  category: string;
  subject: string | null;
  publication_date: string | null;
  effective_date: string | null;
  valid_until: string | null;
  version_label: string | null;
  page_count: number | null;
  content_hash: string | null;
  status: 'uploaded' | 'processing' | 'extracted' | 'pending_approval' | 'approved' | 'failed' | 'superseded';
  supersedes_id: string | null;
  error_message: string | null;
  chunk_count: number;
  created_at: string;
  updated_at: string;
}

export interface KbIngestionLog {
  id: string;
  document_id: string;
  agent_id: string;
  stage: string;
  level: 'info' | 'warning' | 'error';
  message: string;
  created_at: string;
}
