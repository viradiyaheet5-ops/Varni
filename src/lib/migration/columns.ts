// Column definitions for each importable module, mapped to real Supabase columns.

export type ModuleKey = 'customers' | 'policies' | 'vehicles' | 'renewals' | 'followups' | 'commissions' | 'renewal_format';

export interface ColumnDef {
  dbColumn: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'boolean' | 'email' | 'phone' | 'enum';
  required?: boolean;
  enumValues?: string[];
  aliases: string[];
  sensitive?: boolean;
}

export interface ModuleDef {
  key: ModuleKey;
  table: string;
  label: string;
  columns: ColumnDef[];
  // column whose value links a child row to its customer within the import
  customerLinkColumns?: string[];
  // heuristic keywords used to guess which sheet belongs to this module
  sheetKeywords: string[];
}

const CUSTOMER_COLUMNS: ColumnDef[] = [
  { dbColumn: 'first_name', label: 'First Name', type: 'text', required: true, aliases: ['first name', 'firstname', 'fname', 'given name', 'name', 'customer name', 'customer'] },
  { dbColumn: 'last_name', label: 'Last Name', type: 'text', aliases: ['last name', 'lastname', 'lname', 'surname', 'family name'] },
  { dbColumn: 'phone', label: 'Mobile Number', type: 'phone', required: true, aliases: ['mobile', 'mobile number', 'phone', 'phone number', 'contact', 'contact number', 'cell', 'whatsapp number'] },
  { dbColumn: 'alt_phone', label: 'Alternate Phone', type: 'phone', aliases: ['alt phone', 'alternate phone', 'alternate mobile', 'alt mobile', 'secondary phone', 'phone 2'] },
  { dbColumn: 'email', label: 'Email', type: 'email', aliases: ['email', 'email id', 'e-mail', 'mail'] },
  { dbColumn: 'gender', label: 'Gender', type: 'enum', enumValues: ['male', 'female', 'other'], aliases: ['gender', 'sex'] },
  { dbColumn: 'date_of_birth', label: 'Date of Birth', type: 'date', aliases: ['dob', 'date of birth', 'birth date', 'birthday'] },
  { dbColumn: 'occupation', label: 'Occupation', type: 'text', aliases: ['occupation', 'profession', 'job', 'work'] },
  { dbColumn: 'annual_income', label: 'Annual Income', type: 'number', aliases: ['annual income', 'income', 'yearly income'] },
  { dbColumn: 'address_line1', label: 'Address Line 1', type: 'text', aliases: ['address', 'address line 1', 'address1', 'street', 'address 1'] },
  { dbColumn: 'address_line2', label: 'Address Line 2', type: 'text', aliases: ['address line 2', 'address2', 'locality', 'area', 'address 2'] },
  { dbColumn: 'city', label: 'City', type: 'text', aliases: ['city', 'town', 'district'] },
  { dbColumn: 'state', label: 'State', type: 'text', aliases: ['state', 'province'] },
  { dbColumn: 'pincode', label: 'Pincode', type: 'text', aliases: ['pincode', 'pin code', 'pin', 'zip', 'zipcode', 'postal code'] },
  { dbColumn: 'gst_number', label: 'GST Number', type: 'text', aliases: ['gst', 'gst number', 'gstin', 'gst no'] },
  { dbColumn: 'pan_number', label: 'PAN Number', type: 'text', sensitive: true, aliases: ['pan', 'pan number', 'pan no', 'pan card'] },
  { dbColumn: 'aadhaar_last4', label: 'Aadhaar Last 4', type: 'text', sensitive: true, aliases: ['aadhaar', 'aadhar', 'aadhaar last 4', 'aadhaar number', 'aadhar number', 'uid'] },
  { dbColumn: 'customer_type', label: 'Customer Type', type: 'enum', enumValues: ['individual', 'business'], aliases: ['customer type', 'type', 'individual/business'] },
  { dbColumn: 'status', label: 'Status', type: 'enum', enumValues: ['active', 'inactive', 'lead'], aliases: ['status', 'customer status'] },
  { dbColumn: 'notes', label: 'Notes', type: 'text', aliases: ['notes', 'remarks', 'comments', 'remarks/notes'] },
];

const POLICY_COLUMNS: ColumnDef[] = [
  { dbColumn: 'policy_number', label: 'Policy Number', type: 'text', required: true, aliases: ['policy number', 'policy no', 'policy no.', 'policy #', 'policynumber', 'policy id'] },
  { dbColumn: 'policy_type', label: 'Policy Type', type: 'enum', enumValues: ['life', 'health', 'motor', 'general'], required: true, aliases: ['policy type', 'type of policy', 'segment', 'product type', 'plan type'] },
  { dbColumn: 'insurer', label: 'Insurer', type: 'text', required: true, aliases: ['insurer', 'insurance company', 'company', 'insurance co', 'carrier', 'insurer name'] },
  { dbColumn: 'product_name', label: 'Product Name', type: 'text', aliases: ['product name', 'plan name', 'product', 'scheme', 'plan'] },
  { dbColumn: 'premium', label: 'Premium', type: 'number', aliases: ['premium', 'premium amount', 'premium amt', 'modal premium'] },
  { dbColumn: 'coverage_amount', label: 'Coverage Amount', type: 'number', aliases: ['coverage amount', 'coverage', 'insured amount', 'sum insured', 'sum assured'] },
  { dbColumn: 'sum_assured', label: 'Sum Assured', type: 'number', aliases: ['sum assured', 'life cover'] },
  { dbColumn: 'premium_frequency', label: 'Premium Frequency', type: 'enum', enumValues: ['monthly', 'quarterly', 'half_yearly', 'yearly', 'single'], aliases: ['premium frequency', 'frequency', 'mode', 'payment mode', 'premium mode'] },
  { dbColumn: 'start_date', label: 'Start Date', type: 'date', aliases: ['start date', 'commencement date', 'policy start', 'issue date', 'date of commencement', 'from date'] },
  { dbColumn: 'expiry_date', label: 'Expiry Date', type: 'date', aliases: ['expiry date', 'maturity date', 'policy expiry', 'end date', 'to date'] },
  { dbColumn: 'status', label: 'Status', type: 'enum', enumValues: ['active', 'expired', 'pending', 'lapsed', 'cancelled'], aliases: ['status', 'policy status'] },
  { dbColumn: 'renewal_due', label: 'Renewal Due Date', type: 'date', aliases: ['renewal due', 'renewal date', 'next renewal', 'renewal due date', 'due date'] },
  { dbColumn: 'hastak', label: 'HASTAK (Referring Agent/Friend)', type: 'text', aliases: ['hastak', 'hastal', 'hast hak', 'referral agent', 'referring agent', 'agent friend'] },
  { dbColumn: 'notes', label: 'Notes', type: 'text', aliases: ['notes', 'remarks', 'comments'] },
];

const VEHICLE_COLUMNS: ColumnDef[] = [
  { dbColumn: 'registration_number', label: 'Registration Number', type: 'text', required: true, aliases: ['registration number', 'reg no', 'reg number', 'vehicle number', 'vehicle no', 'regd no', 'plate number', 'reg.'] },
  { dbColumn: 'make', label: 'Make', type: 'text', aliases: ['make', 'manufacturer', 'brand', 'company'] },
  { dbColumn: 'model', label: 'Model', type: 'text', aliases: ['model', 'model name'] },
  { dbColumn: 'variant', label: 'Variant', type: 'text', aliases: ['variant', 'trim'] },
  { dbColumn: 'manufacturing_year', label: 'Manufacturing Year', type: 'number', aliases: ['manufacturing year', 'year', 'year of manufacture', 'mfg year', 'model year'] },
  { dbColumn: 'fuel_type', label: 'Fuel Type', type: 'enum', enumValues: ['petrol', 'diesel', 'cng', 'electric', 'lpg', 'hybrid'], aliases: ['fuel type', 'fuel'] },
  { dbColumn: 'chassis_number', label: 'Chassis Number', type: 'text', aliases: ['chassis number', 'chassis no', 'chassis'] },
  { dbColumn: 'engine_number', label: 'Engine Number', type: 'text', aliases: ['engine number', 'engine no', 'engine'] },
  { dbColumn: 'rc_number', label: 'RC Number', type: 'text', aliases: ['rc number', 'rc no', 'rc'] },
  { dbColumn: 'rc_expiry', label: 'RC Expiry', type: 'date', aliases: ['rc expiry', 'rc expiry date'] },
  { dbColumn: 'insurance_expiry', label: 'Insurance Expiry', type: 'date', aliases: ['insurance expiry', 'insurance expiry date', 'insurance valid till'] },
  { dbColumn: 'puc_expiry', label: 'PUC Expiry', type: 'date', aliases: ['puc expiry', 'puc', 'pollution expiry'] },
  { dbColumn: 'fitness_expiry', label: 'Fitness Expiry', type: 'date', aliases: ['fitness expiry', 'fitness'] },
  { dbColumn: 'permit_expiry', label: 'Permit Expiry', type: 'date', aliases: ['permit expiry', 'permit'] },
  { dbColumn: 'road_tax_expiry', label: 'Road Tax Expiry', type: 'date', aliases: ['road tax expiry', 'road tax'] },
  { dbColumn: 'notes', label: 'Notes', type: 'text', aliases: ['notes', 'remarks'] },
];

const RENEWAL_COLUMNS: ColumnDef[] = [
  { dbColumn: 'bucket', label: 'Bucket (days)', type: 'enum', enumValues: ['30', '15', '7', '3', 'overdue'], required: true, aliases: ['bucket', 'renewal bucket', 'days to renewal'] },
  { dbColumn: 'due_date', label: 'Due Date', type: 'date', required: true, aliases: ['due date', 'renewal due date', 'renewal date', 'expiry date'] },
  { dbColumn: 'status', label: 'Status', type: 'enum', enumValues: ['pending', 'contacted', 'interested', 'quotation_sent', 'renewed', 'lost'], aliases: ['status', 'renewal status'] },
  { dbColumn: 'assigned_agent', label: 'Assigned Agent', type: 'text', aliases: ['assigned agent', 'agent', 'agent name', 'advisor'] },
  { dbColumn: 'notes', label: 'Notes', type: 'text', aliases: ['notes', 'remarks', 'comments'] },
];

const FOLLOWUP_COLUMNS: ColumnDef[] = [
  { dbColumn: 'activity_type', label: 'Activity Type', type: 'enum', enumValues: ['call', 'meeting', 'whatsapp', 'email', 'note', 'visit'], required: true, aliases: ['activity type', 'type', 'followup type', 'follow-up type'] },
  { dbColumn: 'title', label: 'Title', type: 'text', aliases: ['title', 'subject', 'summary'] },
  { dbColumn: 'description', label: 'Description', type: 'text', aliases: ['description', 'details', 'remarks', 'outcome', 'discussion'] },
  { dbColumn: 'next_follow_up', label: 'Next Follow-up Date', type: 'date', aliases: ['next follow up', 'next followup', 'next follow-up', 'follow up date', 'next action date'] },
  { dbColumn: 'outcome', label: 'Outcome', type: 'text', aliases: ['outcome', 'result', 'status'] },
];

const COMMISSION_COLUMNS: ColumnDef[] = [
  { dbColumn: 'policy_number', label: 'Policy Number', type: 'text', aliases: ['policy number', 'policy no', 'policy no.', 'policy #'] },
  { dbColumn: 'insurer', label: 'Insurer', type: 'text', aliases: ['insurer', 'insurance company', 'company', 'carrier'] },
  { dbColumn: 'period', label: 'Period', type: 'text', aliases: ['period', 'financial year', 'fy', 'month', 'quarter'] },
  { dbColumn: 'commission_amount', label: 'Commission Amount', type: 'number', required: true, aliases: ['commission', 'commission amount', 'commission amt', 'comm'] },
  { dbColumn: 'gst_amount', label: 'GST Amount', type: 'number', aliases: ['gst', 'gst amount', 'gst amt'] },
  { dbColumn: 'tds_amount', label: 'TDS Amount', type: 'number', aliases: ['tds', 'tds amount', 'tds amt'] },
  { dbColumn: 'net_amount', label: 'Net Amount', type: 'number', aliases: ['net amount', 'net payable', 'net'] },
  { dbColumn: 'paid', label: 'Paid', type: 'boolean', aliases: ['paid', 'payment status', 'received'] },
  { dbColumn: 'paid_date', label: 'Paid Date', type: 'date', aliases: ['paid date', 'payment date', 'received date'] },
  { dbColumn: 'notes', label: 'Notes', type: 'text', aliases: ['notes', 'remarks'] },
];

const RENEWAL_FORMAT_COLUMNS: ColumnDef[] = [
  // customer side
  { dbColumn: 'first_name', label: 'Customer Name', type: 'text', required: true, aliases: ['name', 'customer name', 'client name', 'party name', 'insured name'] },
  { dbColumn: 'phone', label: 'Mobile', type: 'phone', aliases: ['mobile', 'mobile no', 'mobile no.', 'phone', 'contact', 'mobile number'] },
  // policy side
  { dbColumn: 'policy_number', label: 'Policy Number', type: 'text', required: true, aliases: ['policy number', 'policy no', 'policy no.', 'policy #'] },
  { dbColumn: 'insurer', label: 'Insurance Company', type: 'text', required: true, aliases: ['company name', 'insurance company', 'insurer', 'company', 'carrier', 'insurance co'] },
  { dbColumn: 'policy_category', label: 'Policy Category', type: 'text', aliases: ['policy detail', 'policy details', 'policy category', 'category', 'product', 'plan'] },
  { dbColumn: 'sum_insured', label: 'Sum Insured', type: 'number', aliases: ['sum insured', 'sum assured', 'coverage', 'coverage amount', 'idv'] },
  { dbColumn: 'premium', label: 'Premium', type: 'number', aliases: ['with gst premium', 'premium', 'premium amount', 'premium with gst', 'total premium'] },
  { dbColumn: 'renewal_date', label: 'Renewal Due Date', type: 'date', aliases: ['renewal date', 'renewal due', 'renewal due date', 'due date', 'expiry date', 'next renewal'] },
  { dbColumn: 'renewal_month', label: 'Renewal Month', type: 'text', aliases: ['month', 'renewal month', 'renewal mth'] },
  // HASTAK: the referring agent/friend (HASTAL is the legacy misspelling)
  { dbColumn: 'hastak', label: 'HASTAK (Referring Agent/Friend)', type: 'text', aliases: ['hastak', 'hastal', 'hast hak', 'referral agent', 'referring agent', 'agent friend'] },
  { dbColumn: 'vehicle_details', label: 'Vehicle Details', type: 'text', aliases: ['vehical', 'vehicle', 'vehicle details', 'vehical no', 'vehicle no', 'car/bike'] },
  { dbColumn: 'reference', label: 'Reference/Notes', type: 'text', aliases: ['reference', 'remarks', 'notes', 'comment'] },
  // PAYOUT is the agent's commission — separate from premium, feeds the commissions table
  { dbColumn: 'payout', label: 'Payout (Commission)', type: 'number', aliases: ['payout', 'payout amount', 'commission', 'commission amount', 'payout %'] },
  // FRESH PORT: Fresh / Port / Renew business classification
  { dbColumn: 'fresh_port', label: 'Fresh/Port/Renew', type: 'text', aliases: ['fresh port', 'fresh/port', 'port', 'business type', 'fresh renew'] },
  // CODE DETAILS: the responsible insurance agent (distinct from HASTAK referral)
  { dbColumn: 'responsible_agent', label: 'Responsible Agent', type: 'text', aliases: ['code details', 'agent code', 'responsible agent', 'agent name', 'code'] },
];

export const MODULES: Record<ModuleKey, ModuleDef> = {
  renewal_format: {
    key: 'renewal_format',
    table: '_dual', // special: one sheet row creates a customer AND a policy
    label: 'Renewal Register (Customer + Policy)',
    columns: RENEWAL_FORMAT_COLUMNS,
    sheetKeywords: ['renewal', 'register', 'policy renewal'],
  },
  customers: {
    key: 'customers',
    table: 'customers',
    label: 'Customers',
    columns: CUSTOMER_COLUMNS,
    sheetKeywords: ['customer', 'client', 'contact', 'party', 'member', 'personal'],
  },
  policies: {
    key: 'policies',
    table: 'policies',
    label: 'Policies',
    columns: POLICY_COLUMNS,
    customerLinkColumns: ['phone', 'mobile', 'customer id', 'customer phone'],
    sheetKeywords: ['policy', 'policies', 'insurance', 'plan'],
  },
  vehicles: {
    key: 'vehicles',
    table: 'vehicles',
    label: 'Vehicles',
    columns: VEHICLE_COLUMNS,
    customerLinkColumns: ['phone', 'mobile', 'customer id', 'customer phone'],
    sheetKeywords: ['vehicle', 'car', 'motor', 'rc', 'four wheeler', 'two wheeler'],
  },
  renewals: {
    key: 'renewals',
    table: 'renewal_tasks',
    label: 'Renewals',
    columns: RENEWAL_COLUMNS,
    customerLinkColumns: ['phone', 'mobile', 'customer id', 'customer phone', 'policy number'],
    sheetKeywords: ['renewal', 'renewals', 'renewal task', 'renewal due'],
  },
  followups: {
    key: 'followups',
    table: 'activities',
    label: 'Follow-ups',
    columns: FOLLOWUP_COLUMNS,
    customerLinkColumns: ['phone', 'mobile', 'customer id', 'customer phone'],
    sheetKeywords: ['followup', 'follow up', 'follow-up', 'activity', 'activities', 'task', 'reminder'],
  },
  commissions: {
    key: 'commissions',
    table: 'commissions',
    label: 'Commissions',
    columns: COMMISSION_COLUMNS,
    customerLinkColumns: ['phone', 'mobile', 'customer id', 'customer phone', 'policy number'],
    sheetKeywords: ['commission', 'commissions', 'payout', 'earnings', 'income'],
  },
};

export const MODULE_ORDER: ModuleKey[] = ['renewal_format', 'customers', 'policies', 'vehicles', 'renewals', 'followups', 'commissions'];

// Relationship-linking helper columns that the engine recognizes in any sheet
export const LINK_COLUMN_ALIASES: Record<string, ColumnDef> = {
  customer_id: { dbColumn: '_customer_id', label: 'Customer ID', type: 'text', aliases: ['customer id', 'customerid', 'cust id', 'client id', 'cid'] },
  customer_phone: { dbColumn: '_customer_phone', label: 'Customer Mobile', type: 'phone', aliases: ['customer mobile', 'customer phone', 'mobile', 'mobile number', 'phone', 'contact number', 'contact', 'cust phone'] },
  policy_number_ref: { dbColumn: '_policy_number', label: 'Policy Number', type: 'text', aliases: ['policy number', 'policy no', 'policy no.', 'policy #'] },
};
