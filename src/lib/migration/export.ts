import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';
import type { PolicyType } from '@/types';

export type ExportEntity = 'customers' | 'policies' | 'vehicles' | 'claims' | 'combined';

export interface ExportFilters {
  insurer?: string;
  policyType?: PolicyType | '';
  hastak?: string;
  renewalFrom?: string; // YYYY-MM-DD
  renewalTo?: string;
  search?: string;
}

const POLICY_EXPORT_COLS = [
  'policy_number', 'policy_type', 'insurer', 'product_name', 'premium',
  'coverage_amount', 'sum_assured', 'premium_frequency', 'start_date',
  'expiry_date', 'renewal_due', 'status', 'notes',
];

function applyCsv(cells: (string | number | null)[]): string {
  return cells
    .map((c) => {
      const s = c === null || c === undefined ? '' : String(c);
      // quote when the value contains delimiter, quote or newline; double any quotes
      if (/[",\n\r;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    })
    .join(',');
}

function downloadBlob(content: string | ArrayBuffer, fileName: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function rowsToCsv(headers: string[], rows: Record<string, unknown>[]): string {
  const lines = [applyCsv(headers)];
  for (const r of rows) {
    lines.push(applyCsv(headers.map((h) => (r[h] === null || r[h] === undefined ? '' : (r[h] as string | number)))));
  }
  // \r\n line endings for Excel compatibility; \uFEFF BOM so Excel opens UTF-8 correctly
  return '\uFEFF' + lines.join('\r\n');
}

function rowsToXlsx(rows: Record<string, unknown>[], sheetName: string, fileName: string): void {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName);
}

// fetch rows for an entity with optional filters, respecting RLS
async function fetchRows(entity: ExportEntity, filters: ExportFilters, selectedIds?: string[]): Promise<{ headers: string[]; rows: Record<string, unknown>[] }> {
  if (entity === 'combined') {
    const { data, error } = await supabase
      .from('policies')
      .select(`policy_number, policy_type, insurer, product_name, premium, coverage_amount,
               start_date, expiry_date, renewal_due, status,
               details,
               customers!inner(first_name, last_name, phone, email, city)`)
      .order('renewal_due', { ascending: true });
    if (error) throw new Error(error.message);
    const rows: Record<string, unknown>[] = [];
    for (const p of (data ?? []) as Record<string, unknown>[]) {
      const c = (p['customers'] ?? {}) as Record<string, unknown>;
      const details = (p['details'] ?? {}) as Record<string, unknown>;
      rows.push({
        customer_name: `${c['first_name'] ?? ''} ${c['last_name'] ?? ''}`.trim(),
        customer_mobile: c['phone'] ?? '',
        customer_email: c['email'] ?? '',
        city: c['city'] ?? '',
        policy_number: p['policy_number'],
        policy_type: p['policy_type'],
        insurer: p['insurer'],
        product_name: p['product_name'] ?? '',
        premium: p['premium'] ?? '',
        sum_insured: p['coverage_amount'] ?? '',
        start_date: p['start_date'] ?? '',
        expiry_date: p['expiry_date'] ?? '',
        renewal_due: p['renewal_due'] ?? '',
        hastak: details['hastak'] ?? '',
        business_source: details['business_source'] === 'office' ? 'Our Office' : details['business_source'] === 'referral' ? 'Referral' : '',
        vehicle_details: details['vehicle_details'] ?? '',
        renewal_month: details['renewal_month'] ?? '',
        status: p['status'],
      });
    }
    const headers = ['customer_name', 'customer_mobile', 'customer_email', 'city', 'policy_number', 'policy_type',
      'insurer', 'product_name', 'premium', 'sum_insured', 'start_date', 'expiry_date', 'renewal_due',
      'hastak', 'business_source', 'vehicle_details', 'renewal_month', 'status'];
    return { headers, rows: filterCombined(rows, filters, selectedIds) };
  }

  const table = entity;
  let cols: string[];
  switch (entity) {
    case 'customers': cols = ['id', 'first_name', 'last_name', 'phone', 'alt_phone', 'email', 'gender', 'date_of_birth', 'city', 'state', 'customer_type', 'status', 'notes']; break;
    case 'policies': cols = ['id', 'customer_id', ...POLICY_EXPORT_COLS]; break;
    case 'vehicles': cols = ['id', 'customer_id', 'registration_number', 'vehicle_type', 'make', 'model', 'variant', 'manufacturing_year', 'fuel_type', 'insurance_expiry', 'notes']; break;
    case 'claims': cols = ['id', 'customer_id', 'policy_id', 'claim_number', 'claim_type', 'insurer', 'incident_date', 'status', 'amount_claimed', 'amount_approved', 'settlement_amount', 'settlement_date', 'notes']; break;
  }

  let query = supabase.from(table).select(cols.join(','));
  if (selectedIds && selectedIds.length > 0) query = query.in('id', selectedIds);
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  let rows = (data ?? []) as unknown as Record<string, unknown>[];

  // attach details-based hastak + business source to policies
  if (entity === 'policies') {
    rows = rows.map((r) => {
      const details = (r['details'] ?? {}) as Record<string, unknown>;
      return {
        ...r,
        hastak: details['hastak'] ?? '',
        business_source: details['business_source'] === 'office' ? 'Our Office' : details['business_source'] === 'referral' ? 'Referral' : '',
      };
    });
    if (!cols.includes('hastak')) cols = [...cols, 'hastak', 'business_source'];
    else if (!cols.includes('business_source')) cols = [...cols, 'business_source'];
  }

  // post-fetch filters the DB can't easily express
  if (filters.hastak && entity === 'policies') {
    const h = filters.hastak.toLowerCase();
    rows = rows.filter((r) => String(r['hastak'] ?? '').toLowerCase().includes(h));
  }
  if (filters.search) {
    const s = filters.search.toLowerCase();
    rows = rows.filter((r) => Object.values(r).some((v) => v !== null && String(v).toLowerCase().includes(s)));
  }
  if (entity === 'policies' && filters.policyType) {
    rows = rows.filter((r) => r['policy_type'] === filters.policyType);
  }
  if (entity === 'policies' && (filters.renewalFrom || filters.renewalTo)) {
    rows = rows.filter((r) => {
      const d = String(r['renewal_due'] ?? '');
      if (!d) return false;
      if (filters.renewalFrom && d < filters.renewalFrom) return false;
      if (filters.renewalTo && d > filters.renewalTo) return false;
      return true;
    });
  }

  return { headers: cols, rows };
}

function filterCombined(rows: Record<string, unknown>[], filters: ExportFilters, selectedIds?: string[]): Record<string, unknown>[] {
  let out = rows;
  if (selectedIds && selectedIds.length > 0) {
    // combined rows have no id; selection not applicable
  }
  if (filters.insurer) {
    const f = filters.insurer.toLowerCase();
    out = out.filter((r) => String(r['insurer'] ?? '').toLowerCase().includes(f));
  }
  if (filters.policyType) out = out.filter((r) => r['policy_type'] === filters.policyType);
  if (filters.hastak) {
    const h = filters.hastak.toLowerCase();
    out = out.filter((r) => String(r['hastak'] ?? '').toLowerCase().includes(h));
  }
  if (filters.search) {
    const s = filters.search.toLowerCase();
    out = out.filter((r) => Object.values(r).some((v) => v !== null && String(v).toLowerCase().includes(s)));
  }
  if (filters.renewalFrom || filters.renewalTo) {
    out = out.filter((r) => {
      const d = String(r['renewal_due'] ?? '');
      if (!d) return false;
      if (filters.renewalFrom && d < filters.renewalFrom) return false;
      if (filters.renewalTo && d > filters.renewalTo) return false;
      return true;
    });
  }
  return out;
}

export async function exportEntity(
  entity: ExportEntity,
  format: 'csv' | 'xlsx',
  filters: ExportFilters = {},
  selectedIds?: string[],
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  try {
    const { headers, rows } = await fetchRows(entity, filters, selectedIds);
    if (rows.length === 0) return { ok: false, error: 'No records match these filters.' };
    const date = new Date().toISOString().slice(0, 10);

    if (format === 'csv') {
      downloadBlob(rowsToCsv(headers, rows), `varni_${entity}_${date}.csv`, 'text/csv;charset=utf-8');
    } else {
      rowsToXlsx(rows, entity, `varni_${entity}_${date}.xlsx`);
    }
    return { ok: true, count: rows.length };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

// reusable import templates with correct headings
const IMPORT_TEMPLATES: Record<string, { headers: string[]; sample: (string | number)[] }> = {
  customers: {
    headers: ['Name', 'Mobile', 'Email', 'Date of Birth', 'City', 'State', 'Address', 'Notes'],
    sample: ['Rajesh Patel', '9876543210', 'rajesh@example.com', '1985-03-14', 'Ahmedabad', 'Gujarat', 'B-12 Satellite', 'Preferred customer'],
  },
  policies: {
    headers: ['Policy Number', 'Policy Type (life/health/motor/general)', 'Insurance Company', 'Product Name', 'Premium', 'Sum Insured', 'Start Date', 'Expiry Date', 'Renewal Due', 'Status', 'HASTAK', 'Notes'],
    sample: ['POL/2026/00123', 'health', 'LIC of India', 'Jeevan Anand', 12500, 500000, '2025-04-01', '2026-03-31', '2026-03-20', 'active', 'Bhaveshbhai', 'Via referral'],
  },
  vehicles: {
    headers: ['Registration Number', 'Make', 'Model', 'Variant', 'Year', 'Fuel Type', 'Chassis Number', 'Engine Number', 'Insurance Expiry', 'Notes'],
    sample: ['GJ01AB1234', 'Maruti Suzuki', 'Swift', 'VXi', 2021, 'petrol', 'MA3EWD51S00', 'K10B123456', '2026-05-10', ''],
  },
  claims: {
    headers: ['Claim Number', 'Insurer', 'Incident Date', 'Claim Type', 'Amount Claimed', 'Status', 'Notes'],
    sample: ['CLM/2026/00789', 'ICICI Lombard', '2026-02-10', 'motor own damage', 45000, 'submitted', 'Cashless garage'],
  },
  renewal_format: {
    headers: ['RENEWAL DATE', 'NAME', 'COMPANY NAME', 'POLICY NUMBER', 'POLICY DETAIL', 'SUM INSURED', 'WITH GST PREMIUM', 'FRESH PORT', 'MOBILE NO.', 'CODE DETAILS', 'MONTH', 'VEHICAL', 'HASTAL', 'REFERENCE'],
    sample: ['05/01/2026', 'Rajesh Patel', 'LIC of India', 'POL/2026/00123', 'Jeevan Anand', 500000, 12500, '', '9876543210', '', 'Jan', 'GJ01AB1234', 'Bhaveshbhai', ''],
  },
};

export function downloadImportTemplate(entity: keyof typeof IMPORT_TEMPLATES, format: 'csv' | 'xlsx'): void {
  const t = IMPORT_TEMPLATES[entity];
  if (!t) return;
  const rows = [Object.fromEntries(t.headers.map((h, i) => [h, t.sample[i]]))];
  if (format === 'csv') {
    downloadBlob(rowsToCsv(t.headers, rows), `varni_import_template_${entity}.csv`, 'text/csv;charset=utf-8');
  } else {
    rowsToXlsx(rows, entity, `varni_import_template_${entity}.xlsx`);
  }
}
