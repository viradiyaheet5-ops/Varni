import { supabase } from '@/lib/supabase';
import { MODULES, type ModuleKey } from './columns';
import type { MappedRow, ModulePreview } from './engine';
import { customerKey, policyKey, vehicleKey, markInFileDuplicates } from './engine';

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

export const IMPORT_BATCH_SIZE = 50;

// ---------- existing-data lookup for duplicate detection ----------

export async function fetchExistingKeys(): Promise<{
  customerPhones: Map<string, string>;
  customerNames: Map<string, string>;
  policyNumbers: Map<string, string>;
  vehicleRegNos: Map<string, string>;
}> {
  const customerPhones = new Map<string, string>();
  const customerNames = new Map<string, string>();
  const policyNumbers = new Map<string, string>();
  const vehicleRegNos = new Map<string, string>();

  const { data: customers, error: e1 } = await supabase.from('customers').select('id, phone, first_name, last_name');
  if (e1) throw e1;
  for (const c of (customers ?? []) as { id: string; phone: string; first_name: string; last_name: string | null }[]) {
    if (c.phone) customerPhones.set(c.phone.replace(/\D/g, ''), c.id);
    const name = `${c.first_name} ${c.last_name ?? ''}`.trim().toLowerCase();
    if (name) customerNames.set(name, c.id);
  }

  const { data: policies, error: e2 } = await supabase.from('policies').select('id, policy_number, insurer');
  if (e2) throw e2;
  for (const p of (policies ?? []) as { id: string; policy_number: string; insurer: string }[]) {
    // duplicate = policy number + insurer (same number can exist at two insurers)
    policyNumbers.set(`${p.policy_number.replace(/\s+/g, '').toUpperCase()}|${p.insurer.trim().toUpperCase()}`, p.id);
  }

  const { data: vehicles, error: e3 } = await supabase.from('vehicles').select('id, registration_number');
  if (e3) throw e3;
  for (const v of (vehicles ?? []) as { id: string; registration_number: string }[]) {
    vehicleRegNos.set(v.registration_number.replace(/\s+/g, '').toUpperCase(), v.id);
  }

  return { customerPhones, customerNames, policyNumbers, vehicleRegNos };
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
  existing: { customerPhones: Map<string, string>; customerNames: Map<string, string>; policyNumbers: Map<string, string>; vehicleRegNos: Map<string, string> },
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
    // policies: also try matching without insurer if number+insurer not found
    let existingId: string | undefined = map.get(k);
    if (!existingId && preview.module === 'policies') {
      const numOnly = k.split('|')[0];
      for (const [key, id] of existing.policyNumbers.entries()) {
        if (key.startsWith(`${numOnly}|`)) { existingId = id; break; }
      }
    }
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

// merge mapped custom-field values (keyed by field name) into the row's jsonb column
function mergeCustomFields(
  values: Record<string, unknown>,
  customByModule: Map<string, { column: string }>,
): Record<string, unknown> {
  const custom = values['_custom'] as Record<string, unknown> | undefined;
  const out = { ...values };
  delete out['_custom'];
  if (custom && customByModule.size > 0) {
    // all custom fields for this module share the module's jsonb column
    const col = customByModule.values().next().value?.column;
    if (col) {
      out[col] = { ...((out[col] as Record<string, unknown>) ?? {}), ...custom };
    }
  }
  return out;
}

// jsonb column that stores custom-field values for each table
const CUSTOM_FIELD_COLUMN: Record<string, string> = {
  customers: 'custom_fields',
  vehicles: 'custom_fields',
  claims: 'custom_fields',
  policies: 'details',
  renewal_tasks: 'notes',
  activities: 'description',
  commissions: 'notes',
};

export async function runModuleImport(
  module: ModuleKey,
  preview: ModulePreview,
  resolvedLinks: Map<number, { customerId?: string; policyId?: string }>,
  onProgress: (p: ImportProgress) => void,
): Promise<ModuleImportResult> {
  // renewal_format rows are customer+policy pairs handled by the dedicated dual
  // importer — never write to a table named after this module
  if (module === 'renewal_format') {
    return runRenewalFormatImport(preview, { customerPhones: new Map(), customerNames: new Map(), policyNumbers: new Map() }, { duplicateAction: 'update', policyDuplicateAction: 'update' }, onProgress);
  }

  const table = MODULES[module].table as TableName;
  if (!table || table.startsWith('_')) {
    return { module, imported: 0, updated: 0, skipped: 0, errors: [{ module, rowNumber: 0, message: `Module ${module} has no import table configured` }] };
  }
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
    const col = CUSTOM_FIELD_COLUMN[table];
    const customByModule = new Map<string, { column: string }>([[module, { column: col }]]);
    const values = mergeCustomFields(stripLinkCols(row.values), customByModule);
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
      // fall back to row-by-row so one bad row doesn't lose the whole batch
      for (const b of batch) {
        const { error: rowErr } = await supabase.from(table).insert(b.values);
        if (rowErr) {
          result.errors.push({ module, rowNumber: b.row.rowNumber, message: rowErr.message });
        } else {
          result.imported++;
        }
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

// ---------- renewal-format dual import: customer + policy per row ----------

interface RenewalSplit {
  customerValues: Record<string, unknown>;
  policyValues: Record<string, unknown>;
  details: Record<string, unknown>;
  raw: Record<string, unknown>;
}

export function splitRenewalRow(row: MappedRow): RenewalSplit {
  const v = row.values;
  const raw = (v['_raw'] as Record<string, unknown> | undefined) ?? {};
  const name = String(v['first_name'] ?? '').trim();

  const customerValues: Record<string, unknown> = {};
  if (name) {
    // split "First Last" — the CRM requires first_name; extra words go to last_name
    const parts = name.split(/\s+/);
    customerValues['first_name'] = parts[0];
    if (parts.length > 1) customerValues['last_name'] = parts.slice(1).join(' ');
  }
  if (v['phone']) customerValues['phone'] = v['phone'];

  const policyValues: Record<string, unknown> = {};
  if (v['policy_number']) policyValues['policy_number'] = v['policy_number'];
  if (v['insurer']) policyValues['insurer'] = v['insurer'];
  if (v['premium'] !== undefined && v['premium'] !== null) policyValues['premium'] = v['premium'];
  if (v['sum_insured'] !== undefined && v['sum_insured'] !== null) policyValues['coverage_amount'] = v['sum_insured'];
  if (v['renewal_date']) policyValues['expiry_date'] = v['renewal_date'];

  // policy category -> policy_type enum where recognizable, product_name always
  const cat = String(v['policy_category'] ?? '').trim();
  if (cat) {
    policyValues['product_name'] = cat;
    const lower = cat.toLowerCase();
    if (lower.includes('life')) policyValues['policy_type'] = 'life';
    else if (lower.includes('health') || lower.includes('mediclam') || lower.includes('mediclaim')) policyValues['policy_type'] = 'health';
    else if (lower.includes('motor') || lower.includes('car') || lower.includes('bike') || lower.includes('vehicle')) policyValues['policy_type'] = 'motor';
    else policyValues['policy_type'] = 'general';
  }

  // preserved raw values + HASTAK + reference + month + vehicle go in details JSON
  // HASTAK rule: blank = direct office business, filled = referred by that agent/friend
  const hastakRaw = String(v['hastak'] ?? '').trim();
  const details: Record<string, unknown> = {
    hastak: hastakRaw || 'Our Office',
    business_source: hastakRaw ? 'referral' : 'office',
  };
  if (v['renewal_month']) details['renewal_month'] = v['renewal_month'];
  if (v['vehicle_details']) details['vehicle_details'] = v['vehicle_details'];
  if (v['reference']) details['reference'] = v['reference'];
  // CODE DETAILS = responsible insurance agent (distinct from HASTAK referral)
  if (v['responsible_agent']) details['responsible_agent'] = v['responsible_agent'];
  // FRESH PORT = Fresh / Port / Renew classification, original text preserved
  if (v['fresh_port']) details['fresh_port'] = v['fresh_port'];
  // PAYOUT = commission expected on this policy (drives commission reports)
  if (v['payout'] !== undefined && v['payout'] !== null) details['payout'] = v['payout'];
  // "TP" in sum insured = Third Party cover, keep as text
  if (v['sum_insured'] === 'TP') { details['coverage_type'] = 'Third Party'; delete policyValues['coverage_amount']; }
  if (Object.keys(raw).length > 0) details['import_raw'] = raw;
  if (v['_custom']) details['custom_fields'] = v['_custom'];

  const notesParts: string[] = [];
  if (v['reference']) notesParts.push(`Reference: ${v['reference']}`);
  if (v['vehicle_details']) notesParts.push(`Vehicle: ${v['vehicle_details']}`);
  if (v['hastak']) notesParts.push(`HASTAK: ${v['hastak']}`);
  if (v['renewal_month']) notesParts.push(`Month: ${v['renewal_month']}`);
  if (notesParts.length > 0) policyValues['notes'] = notesParts.join(' | ');

  return { customerValues, policyValues, details, raw };
}

export interface RenewalFormatOptions {
  // what to do when the customer already exists in the CRM
  duplicateAction: 'skip' | 'update' | 'new';
  // what to do when the policy (number+insurer) already exists
  policyDuplicateAction: 'skip' | 'update' | 'new';
}

export async function runRenewalFormatImport(
  preview: ModulePreview,
  existing: { customerPhones: Map<string, string>; customerNames: Map<string, string>; policyNumbers: Map<string, string> },
  options: RenewalFormatOptions,
  onProgress: (p: ImportProgress) => void,
): Promise<ModuleImportResult> {
  const result: ModuleImportResult = { module: 'renewal_format', imported: 0, updated: 0, skipped: 0, errors: [] };
  const rows = preview.rows.filter((r) => r.action !== 'skip');
  const total = rows.length;

  onProgress({ module: 'renewal_format', done: 0, total, phase: 'checking' });

  // cache lookups to avoid re-fetching per row
  const phoneCache = new Map(existing.customerPhones);
  const nameCache = new Map(existing.customerNames);
  const policyCache = new Map(existing.policyNumbers);

  let done = 0;
  for (const row of rows) {
    // policy number + insurer are mandatory: without them no complete policy can
    // be imported, so reject the row BEFORE creating any customer record
    const polNumPre = String(row.values['policy_number'] ?? '').trim();
    const insurerPre = String(row.values['insurer'] ?? '').trim();
    if (!polNumPre || !insurerPre) {
      result.errors.push({
        module: 'renewal_format', rowNumber: row.rowNumber,
        message: `Policy number and insurance company are required${!polNumPre ? ' — policy number is blank' : ''}${!insurerPre ? ' — insurance company is blank' : ''}`,
      });
      result.skipped++;
      done++;
      onProgress({ module: 'renewal_format', done, total, phase: 'importing' });
      continue;
    }

    const split = splitRenewalRow(row);
    let customerId: string | undefined;
    let customerWasNew = false;

    // --- resolve policy key first: skip rows whose policy already exists BEFORE
    // creating any customer, so no orphan/dummy customer is ever inserted ---
    const polNum = polNumPre.replace(/\s+/g, '').toUpperCase();
    const insurer = insurerPre.toUpperCase();
    const polKey = `${polNum}|${insurer}`;
    const existingPolId = policyCache.get(polKey);

    if (existingPolId && options.policyDuplicateAction === 'skip') {
      result.skipped++;
      done++;
      onProgress({ module: 'renewal_format', done, total, phase: 'importing' });
      continue;
    }

    // --- resolve customer ---
    const phone = typeof split.customerValues['phone'] === 'string' ? (split.customerValues['phone'] as string) : null;
    const name = String(split.customerValues['first_name'] ?? '').trim().toLowerCase();
    const existingCustId = phone ? phoneCache.get(phone) : name ? nameCache.get(name) : undefined;

    if (existingCustId && options.duplicateAction === 'skip') {
      customerId = existingCustId;
    } else if (existingCustId && options.duplicateAction === 'update') {
      const patch: Record<string, unknown> = {};
      if (split.customerValues['phone']) patch['phone'] = split.customerValues['phone'];
      if (split.customerValues['last_name']) patch['last_name'] = split.customerValues['last_name'];
      if (Object.keys(patch).length > 0) {
        const { error } = await supabase.from('customers').update(patch).eq('id', existingCustId);
        if (error) result.errors.push({ module: 'renewal_format', rowNumber: row.rowNumber, message: `Customer update: ${error.message}` });
      }
      customerId = existingCustId;
    } else if (existingCustId && options.duplicateAction === 'new') {
      const { data, error } = await supabase.from('customers').insert(split.customerValues).select('id').single();
      if (error) {
        result.errors.push({ module: 'renewal_format', rowNumber: row.rowNumber, message: `Customer insert: ${error.message}` });
      } else {
        customerId = data!.id;
        customerWasNew = true;
      }
    } else {
      // brand new customer — a real name is mandatory; never invent one
      if (!split.customerValues['first_name']) {
        result.errors.push({ module: 'renewal_format', rowNumber: row.rowNumber, message: 'Customer name is required — row skipped, no customer created' });
        result.skipped++;
        done++;
        onProgress({ module: 'renewal_format', done, total, phase: 'importing' });
        continue;
      }
      const insertPayload = { ...split.customerValues };
      if (!insertPayload['phone']) insertPayload['phone'] = '';
      const { data, error } = await supabase.from('customers').insert(insertPayload).select('id').single();
      if (error) {
        result.errors.push({ module: 'renewal_format', rowNumber: row.rowNumber, message: `Customer insert: ${error.message}` });
      } else {
        const newId: string = data!.id;
        customerId = newId;
        customerWasNew = true;
        if (phone) phoneCache.set(phone, newId);
        if (name) nameCache.set(name, newId);
      }
    }

    if (!customerId) {
      // customer failed — policy can't be linked, count as error not silent skip
      done++;
      onProgress({ module: 'renewal_format', done, total, phase: 'importing' });
      continue;
    }
    if (customerWasNew) result.imported++;

    // --- resolve policy ---
    if (existingPolId && options.policyDuplicateAction === 'update') {
      const patch: Record<string, unknown> = { ...split.policyValues, customer_id: customerId };
      patch['details'] = split.details;
      const { error } = await supabase.from('policies').update(patch).eq('id', existingPolId);
      if (error) {
        result.errors.push({ module: 'renewal_format', rowNumber: row.rowNumber, message: `Policy update: ${error.message}` });
      } else {
        result.updated++;
      }
    } else {
      const policyId = crypto.randomUUID();
      const payload = { id: policyId, ...split.policyValues, customer_id: customerId, details: split.details };
      const { error } = await supabase.from('policies').insert(payload);
      if (error) {
        result.errors.push({ module: 'renewal_format', rowNumber: row.rowNumber, message: `Policy insert: ${error.message}` });
      } else {
        result.imported++;
        policyCache.set(polKey, policyId);
        // PAYOUT on the sheet = expected commission for this policy
        if (split.details['payout'] !== undefined && split.details['payout'] !== null) {
          const { error: commErr } = await supabase.from('commissions').insert({
            policy_id: policyId,
            policy_number: String(split.policyValues['policy_number'] ?? ''),
            insurer: String(split.policyValues['insurer'] ?? ''),
            customer_id: customerId,
            expected_amount: split.details['payout'],
            commission_amount: split.details['payout'],
            unique_ref: `${polKey}|${String(split.details['renewal_month'] ?? '')}`,
            notes: 'Imported from renewal register (PAYOUT column)',
          });
          if (commErr) {
            result.errors.push({ module: 'renewal_format', rowNumber: row.rowNumber, message: `Commission record: ${commErr.message}` });
          }
        }
      }
    }

    done++;
    onProgress({ module: 'renewal_format', done, total, phase: 'importing' });
  }

  onProgress({ module: 'renewal_format', done: total, total, phase: result.errors.length ? 'error' : 'done' });
  return result;
}

// ---------- import history (import_jobs + audit_logs) ----------

export interface ImportJobRecord {
  id: string;
  file_name: string;
  status: string;
  imported_count: number;
  updated_count: number;
  skipped_count: number;
  error_count: number;
  started_at: string;
  completed_at: string | null;
}

export async function startImportJob(fileName: string, fileSize: number): Promise<string | null> {
  const { data, error } = await supabase
    .from('import_jobs')
    .insert({ file_name: fileName, file_size: fileSize, status: 'in_progress' })
    .select('id')
    .single();
  if (error) return null; // job tracking is best-effort; import continues without it
  return data.id;
}

export async function completeImportJob(
  jobId: string | null,
  status: 'completed' | 'failed' | 'interrupted',
  results: ModuleImportResult[],
): Promise<void> {
  if (!jobId) return;
  const totals = results.reduce(
    (acc, r) => ({
      imported: acc.imported + r.imported,
      updated: acc.updated + r.updated,
      skipped: acc.skipped + r.skipped,
      errors: acc.errors + r.errors.length,
    }),
    { imported: 0, updated: 0, skipped: 0, errors: 0 },
  );
  await supabase
    .from('import_jobs')
    .update({
      status,
      imported_count: totals.imported,
      updated_count: totals.updated,
      skipped_count: totals.skipped,
      error_count: totals.errors,
      modules: results.map((r) => ({ module: r.module, imported: r.imported, updated: r.updated, skipped: r.skipped, errors: r.errors.slice(0, 20) })),
      errors: results.flatMap((r) => r.errors).slice(0, 100),
      completed_at: new Date().toISOString(),
    })
    .eq('id', jobId);
}

export async function fetchImportHistory(limit = 20): Promise<ImportJobRecord[]> {
  const { data, error } = await supabase
    .from('import_jobs')
    .select('id, file_name, status, imported_count, updated_count, skipped_count, error_count, started_at, completed_at')
    .order('started_at', { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data ?? []) as ImportJobRecord[];
}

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
      if (row.issues.length === 0 && row.warnings.length === 0) continue;
      const flat: Record<string, string> = { module: mk, excel_row: String(row.rowNumber) };
      for (const [k, v] of Object.entries(row.rawValues)) flat[k] = v === null || v === undefined ? '' : String(v);
      if (row.issues.length > 0) flat.errors = row.issues.map((i) => `${i.column}: ${i.message}`).join(' | ');
      if (row.warnings.length > 0) flat.warnings = row.warnings.map((i) => `${i.column}: ${i.message}`).join(' | ');
      out.push(flat);
    }
  }
  return out;
}
