import { supabase } from '@/lib/supabase';
import { MODULES, type ModuleKey } from './columns';
import type { MappedRow, ModulePreview } from './engine';
import { customerKey, policyKey, vehicleKey, markInFileDuplicates } from './engine';
import type { Customer, Policy, Vehicle, RenewalTask, Activity, Commission } from '@/types';

export interface ImportError {
  module: ModuleKey;
  rowNumber: number;
  message: string;
}

export interface ModuleImportResult {
  module: ModuleKey;
  imported: number;
  updated: number;
  skipped: number;
  errors: ImportError[];
}

export interface ImportProgress {
  module: ModuleKey;
  done: number;
  total: number;
  phase: 'checking' | 'importing' | 'done' | 'error';
}

export interface ImportHistoryEntry {
  module: ModuleKey;
  imported: number;
  updated: number;
  skipped: number;
}

export const IMPORT_BATCH_SIZE = 50;

// ---------- existing-data lookup for duplicate detection ----------

export async function fetchExistingKeys(): Promise<{
  customerPhones: Map<string, string>;
  policyNumbers: Map<string, string>;
  vehicleRegNos: Map<string, string>;
}> {
  const customerPhones = new Map<string, string>();
  const policyNumbers = new Map<string, string>();
  const vehicleRegNos = new Map<string, string>();

  const { data: customers, error: e1 } = await supabase.from('customers').select('id, phone');
  if (e1) throw e1;
  for (const c of (customers ?? []) as Pick<Customer, 'id' | 'phone'>[]) {
    customerPhones.set(c.phone.replace(/\D/g, ''), c.id);
  }

  const { data: policies, error: e2 } = await supabase.from('policies').select('id, policy_number');
  if (e2) throw e2;
  for (const p of (policies ?? []) as Pick<Policy, 'id' | 'policy_number'>[]) {
    policyNumbers.set(p.policy_number.replace(/\s+/g, '').toUpperCase(), p.id);
  }

  const { data: vehicles, error: e3 } = await supabase.from('vehicles').select('id, registration_number');
  if (e3) throw e3;
  for (const v of (vehicles ?? []) as Pick<Vehicle, 'id' | 'registration_number'>[]) {
    vehicleRegNos.set(v.registration_number.replace(/\s+/g, '').toUpperCase(), v.id);
  }

  return { customerPhones, policyNumbers, vehicleRegNos };
}

function keyFnFor(module: ModuleKey): ((r: MappedRow) => string | null) | null {
  switch (module) {
    case 'customers': return customerKey;
    case 'policies': return policyKey;
    case 'vehicles': return vehicleKey;
    default: return null;
  }
}

export function matchExistingDuplicates(
  preview: ModulePreview,
  existing: { customerPhones: Map<string, string>; policyNumbers: Map<string, string>; vehicleRegNos: Map<string, string> },
): void {
  const keyFn = keyFnFor(preview.module);
  if (!keyFn) return;
  const map =
    preview.module === 'customers' ? existing.customerPhones :
    preview.module === 'policies' ? existing.policyNumbers :
    existing.vehicleRegNos;

  for (const row of preview.rows) {
    const k = keyFn(row);
    if (!k) continue;
    const existingId = map.get(k);
    if (existingId) {
      row.duplicateStatus = 'existing_match';
      row.existingId = existingId;
      if (row.action === 'import') row.action = 'update';
    }
  }
  markInFileDuplicates(preview.rows, keyFn);
}

// ---------- build db-ready rows ----------

type TableName = 'customers' | 'policies' | 'vehicles' | 'renewal_tasks' | 'activities' | 'commissions';

function stripLinkCols(values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (!k.startsWith('_')) out[k] = v;
  }
  return out;
}

export async function runModuleImport(
  module: ModuleKey,
  preview: ModulePreview,
  resolvedLinks: Map<number, { customerId?: string; policyId?: string }>,
  onProgress: (p: ImportProgress) => void,
): Promise<ModuleImportResult> {
  const table = MODULES[module].table as TableName;
  const result: ModuleImportResult = { module, imported: 0, updated: 0, skipped: 0, errors: [] };
  const rows = preview.rows;
  const total = rows.length;

  onProgress({ module, done: 0, total, phase: 'checking' });

  const toInsert: { row: MappedRow; values: Record<string, unknown> }[] = [];
  const toUpdate: { row: MappedRow; values: Record<string, unknown> }[] = [];

  for (const row of rows) {
    if (row.action === 'skip') {
      result.skipped++;
      continue;
    }
    const values = stripLinkCols(row.values);
    const link = resolvedLinks.get(row.rowNumber) ?? {};
    if (link.customerId) values.customer_id = link.customerId;
    if (link.policyId) values.policy_id = link.policyId;

    if (row.action === 'update' && row.existingId) {
      toUpdate.push({ row, values });
    } else if (row.action === 'import') {
      toInsert.push({ row, values });
    } else {
      result.skipped++;
    }
  }

  onProgress({ module, done: 0, total, phase: 'importing' });

  // inserts in batches
  for (let i = 0; i < toInsert.length; i += IMPORT_BATCH_SIZE) {
    const batch = toInsert.slice(i, i + IMPORT_BATCH_SIZE);
    const payload = batch.map((b) => b.values);
    const { data, error } = await supabase.from(table).insert(payload).select('id');
    if (error) {
      for (const b of batch) {
        result.errors.push({ module, rowNumber: b.row.rowNumber, message: error.message });
      }
    } else if (data) {
      result.imported += data.length;
    }
    onProgress({ module, done: Math.min(i + IMPORT_BATCH_SIZE, toInsert.length), total, phase: 'importing' });
  }

  // updates one-by-one (safe: only sets non-blank mapped columns, never nulls)
  for (let i = 0; i < toUpdate.length; i++) {
    const { row, values } = toUpdate[i];
    const { error } = await supabase.from(table).update(values).eq('id', row.existingId!);
    if (error) {
      result.errors.push({ module, rowNumber: row.rowNumber, message: error.message });
    } else {
      result.updated++;
    }
    onProgress({ module, done: i + 1, total, phase: 'importing' });
  }

  onProgress({ module, done: total, total, phase: result.errors.length ? 'error' : 'done' });
  return result;
}

// ---------- import history (audit_logs) ----------

export async function logImportHistory(
  fileName: string,
  results: ModuleImportResult[],
  errors: ImportError[],
): Promise<void> {
  const details = {
    source: 'excel_migration',
    file_name: fileName,
    modules: results.map((r) => ({ module: r.module, imported: r.imported, updated: r.updated, skipped: r.skipped })),
    error_count: errors.length,
    errors: errors.slice(0, 50),
  };
  await supabase.from('audit_logs').insert({
    module: 'excel_migration',
    action: 'bulk_import',
    entity_type: 'workbook',
    details,
  });
}

// ---------- invalid rows export ----------

export function buildInvalidRowsExport(previews: Partial<Record<ModuleKey, ModulePreview>>): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (const mk of Object.keys(previews) as ModuleKey[]) {
    const p = previews[mk];
    if (!p) continue;
    for (const row of p.rows) {
      if (row.issues.length === 0) continue;
      const flat: Record<string, string> = { module: mk, row_number: String(row.rowNumber) };
      for (const [k, v] of Object.entries(row.values)) flat[k] = v === null || v === undefined ? '' : String(v);
      flat.issues = row.issues.map((i) => `${i.column}: ${i.message}`).join(' | ');
      out.push(flat);
    }
  }
  return out;
}
