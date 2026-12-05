import * as XLSX from 'xlsx';
import { MODULES, MODULE_ORDER, LINK_COLUMN_ALIASES, type ModuleKey, type ColumnDef } from './columns';

export interface RawSheet {
  name: string;
  headers: string[];
  rows: Record<string, unknown>[];
}

// 'single' sheets map one row to one module row; 'renewal' sheets map one row to
// a customer AND a policy (the agent's legacy renewal register format).
export type SheetMode = 'single' | 'renewal';

export interface ScannedWorkbook {
  sheets: RawSheet[];
  // heuristic guess of which module each sheet belongs to
  guessedModule: Record<string, ModuleKey | null>;
}

export interface CellIssue {
  row: number;
  column: string;
  message: string;
}

export interface ImportError {
  row: number;
  message: string;
}

export type DuplicateStatus = 'new' | 'existing_match' | 'in_file_dup';
export type RowAction = 'import' | 'update' | 'skip';

export interface MappedRow {
  rowNumber: number;
  values: Record<string, unknown>;
  // exact text of every mapped cell, for display/editing and preserved columns
  rawValues: Record<string, unknown>;
  issues: CellIssue[];
  warnings: CellIssue[];
  duplicateStatus: DuplicateStatus;
  // existing db row id when duplicateStatus === 'existing_match'
  existingId?: string;
  inFileDupOf?: number;
  action: RowAction;
}

export interface ModulePreview {
  module: ModuleKey;
  rows: MappedRow[];
  counts: { total: number; valid: number; invalid: number; duplicates: number; updates: number };
}

export interface ParsedWorkbook {
  workbook: ScannedWorkbook;
  previews: Partial<Record<ModuleKey, ModulePreview>>;
  sheetToModule: Record<string, ModuleKey>;
}

// ---------- workbook scan ----------

export function scanWorkbook(buffer: ArrayBuffer): ScannedWorkbook {
  const wb = XLSX.read(buffer, { cellDates: true, raw: false, codepage: 65001 });
  const sheets: RawSheet[] = [];
  const guessedModule: Record<string, ModuleKey | null> = {};

  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    // sheet_to_json with header:1 to find the header row heuristically
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false, defval: null });
    if (matrix.length === 0) {
      sheets.push({ name, headers: [], rows: [] });
      guessedModule[name] = null;
      continue;
    }

    // find first row with >= 2 non-empty cells as header row
    let headerIdx = 0;
    for (let i = 0; i < Math.min(matrix.length, 10); i++) {
      const filled = (matrix[i] ?? []).filter((c) => c !== null && c !== '').length;
      if (filled >= 2) {
        headerIdx = i;
        break;
      }
    }
    const headers = (matrix[headerIdx] ?? []).map((h, i) => String(h ?? `Column ${i + 1}`).trim());
    const rows: Record<string, unknown>[] = [];
    for (let i = headerIdx + 1; i < matrix.length; i++) {
      const arr = matrix[i] ?? [];
      const obj: Record<string, unknown> = {};
      let hasValue = false;
      headers.forEach((h, ci) => {
        const v = arr[ci] ?? null;
        if (v !== null && v !== '') hasValue = true;
        obj[h] = v;
      });
      if (hasValue) rows.push(obj);
    }
    sheets.push({ name, headers, rows });

    const lower = name.toLowerCase();
    let guess: ModuleKey | null = null;
    for (const mk of MODULE_ORDER) {
      if (MODULES[mk].sheetKeywords.some((k) => lower.includes(k))) {
        guess = mk;
        break;
      }
    }
    guessedModule[name] = guess;
  }

  return { sheets, guessedModule };
}

// ---------- normalization + type coercion ----------

export function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function normalizePhone(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  let s = String(v).replace(/[^\d+]/g, '');
  if (s.startsWith('+91')) s = s.slice(3);
  else if (s.startsWith('91') && s.length > 10) s = s.slice(2);
  s = s.replace(/\D/g, '');
  if (s.length === 0) return null;
  return s;
}

export function isValidPhone(p: string | null): boolean {
  return p !== null && /^[6-9]\d{9}$/.test(p);
}

export function toISODate(v: unknown): { value: string | null; error?: string } {
  if (v === null || v === undefined || v === '') return { value: null };
  if (v instanceof Date && !isNaN(v.getTime())) {
    return { value: v.toISOString().slice(0, 10) };
  }
  const s = String(v).trim();
  if (!s) return { value: null };

  // excel serial number
  const num = Number(s);
  if (!isNaN(num) && num > 20000 && num < 60000) {
    const d = new Date(Date.UTC(1899, 11, 30) as unknown as number);
    d.setUTCDate(d.getUTCDate() + Math.floor(num));
    return { value: d.toISOString().slice(0, 10) };
  }

  // dd/mm/yyyy or dd-mm-yyyy (common in Indian workbooks)
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (dmy) {
    let [, d, m, y] = dmy;
    let day = parseInt(d, 10);
    let month = parseInt(m, 10);
    let year = parseInt(y, 10);
    if (year < 100) year += 2000;
    if (month > 12 && day <= 12) [day, month] = [month, day];
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day) {
      return { value: dt.toISOString().slice(0, 10) };
    }
    return { value: null, error: `Invalid date: ${s}` };
  }

  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const dt = new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
    if (!isNaN(dt.getTime())) return { value: dt.toISOString().slice(0, 10) };
  }

  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) return { value: parsed.toISOString().slice(0, 10) };

  return { value: null, error: `Invalid date: ${s}` };
}

export function coerceValue(col: ColumnDef, v: unknown): { value: unknown; error?: string } {
  if (v === null || v === undefined || v === '') return { value: null };

  switch (col.type) {
    case 'number': {
      const s = String(v).replace(/[₹,\s]/g, '');
      if (s === '') return { value: null };
      // "TP" = Third Party insurance — valid text, not a numeric error
      if (/^tp$/i.test(s)) return { value: 'TP' };
      const n = Number(s);
      if (isNaN(n)) return { value: null, error: `Not a number: ${v}` };
      return { value: n };
    }
    case 'date':
      return toISODate(v);
    case 'boolean': {
      const s = String(v).trim().toLowerCase();
      if (['yes', 'true', '1', 'paid', 'y'].includes(s)) return { value: true };
      if (['no', 'false', '0', 'unpaid', 'n', 'pending'].includes(s)) return { value: false };
      return { value: null, error: `Not a yes/no value: ${v}` };
    }
    case 'phone': {
      const p = normalizePhone(v);
      if (p && !isValidPhone(p)) return { value: null, error: `Invalid mobile number: ${v}` };
      return { value: p };
    }
    case 'email': {
      const s = String(v).trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return { value: null, error: `Invalid email: ${v}` };
      return { value: s.toLowerCase() };
    }
    case 'enum': {
      const s = String(v).trim().toLowerCase().replace(/[\s-]+/g, '_');
      const match = col.enumValues?.find((e) => e === s || e.startsWith(s) || s.startsWith(e));
      if (!match) {
        return { value: null, error: `"${v}" is not one of: ${col.enumValues?.join(', ')}` };
      }
      return { value: match };
    }
    default:
      return { value: String(v).trim() || null };
  }
}

// ---------- header mapping ----------

export interface HeaderMapping {
  // excel header -> db column
  [excelHeader: string]: string;
}

export function guessMapping(sheet: RawSheet, module: ModuleKey, sheetKind: 'primary' | 'link'): HeaderMapping {
  const mapping: HeaderMapping = {};
  const candidates = sheetKind === 'primary' ? MODULES[module].columns : Object.values(LINK_COLUMN_ALIASES);
  const usedDb = new Set<string>();

  for (const header of sheet.headers) {
    const nh = normalizeHeader(header);
    let best: ColumnDef | undefined;
    let bestScore = 0;
    for (const col of candidates) {
      if (usedDb.has(col.dbColumn)) continue;
      for (const alias of col.aliases) {
        const na = normalizeHeader(alias);
        let score = 0;
        if (nh === na) score = 100;
        else if (nh.replace(/\s/g, '') === na.replace(/\s/g, '')) score = 95;
        else if (nh.includes(na) || na.includes(nh)) score = Math.min(nh.length, na.length) >= 4 ? 70 : 40;
        if (score > bestScore) {
          bestScore = score;
          best = col;
        }
      }
    }
    if (best && bestScore >= 70) {
      mapping[header] = best.dbColumn;
      usedDb.add(best.dbColumn);
    }
  }
  return mapping;
}

// ---------- row mapping + validation ----------

export function mapRows(
  sheet: RawSheet,
  module: ModuleKey,
  mapping: HeaderMapping,
  includeLinks: boolean,
): MappedRow[] {
  const moduleCols = MODULES[module].columns;
  const colByDb = new Map(moduleCols.map((c) => [c.dbColumn, c]));
  const linkByDb = new Map(Object.values(LINK_COLUMN_ALIASES).map((c) => [c.dbColumn, c]));

  return sheet.rows.map((row, idx) => {
    const rowNumber = idx + 2; // +2 for 1-based + header row
    const values: Record<string, unknown> = {};
    const issues: CellIssue[] = [];
    const rawValues: Record<string, unknown> = {};

    for (const [header, dbCol] of Object.entries(mapping)) {
      const raw = row[header];

      if (dbCol === '_preserve') {
        // preserved original column: keep exact text, never coerced
        rawValues[header] = raw === null || raw === undefined ? null : String(raw);
        continue;
      }

      if (dbCol.startsWith('_custom:')) {
        // user-created custom field: stored by name, merged into the target record's jsonb at import
        if (raw === null || raw === undefined || raw === '') continue;
        const fieldName = dbCol.slice('_custom:'.length);
        if (!values['_custom']) values['_custom'] = {};
        (values['_custom'] as Record<string, unknown>)[fieldName] = String(raw);
        rawValues[header] = String(raw);
        continue;
      }

      // skip overwriting with blanks — preserve existing data on updates
      if (raw === null || raw === undefined || raw === '') continue;

      // keep the original text of every mapped cell for display, editing and warnings
      rawValues[header] = String(raw);

      const col = colByDb.get(dbCol) ?? (includeLinks ? linkByDb.get(dbCol) : undefined);
      if (!col) continue;

      const { value, error } = coerceValue(col, raw);
      if (error) {
        issues.push({ row: rowNumber, column: col.label, message: error });
        continue;
      }
      values[dbCol] = value;
    }

    if (Object.keys(rawValues).length > 0) values['_raw'] = rawValues;

    // required field check (name, policy number, insurer etc. — rows missing
    // these are flagged for correction, never imported with invented values)
    for (const col of moduleCols) {
      if (col.required && (values[col.dbColumn] === undefined || values[col.dbColumn] === null || values[col.dbColumn] === '')) {
        issues.push({ row: rowNumber, column: col.label, message: `${col.label} is required but missing or blank` });
      }
    }

    return { rowNumber, values, rawValues, issues, warnings: [], duplicateStatus: 'new', action: 'import' };
  });
}

export function markWarnings(rows: MappedRow[], mapping?: HeaderMapping, module?: ModuleKey): void {
  // establish each column's date convention from unambiguous evidence (day > 12)
  const dateFmtKnown = new Set<string>();
  for (const r of rows) {
    for (const [header, raw] of Object.entries(r.rawValues)) {
      const m = String(raw ?? '').trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
      if (m && (parseInt(m[1], 10) > 12 || parseInt(m[2], 10) > 12)) dateFmtKnown.add(header);
    }
  }

  // motor evidence comes from the policy category text
  const isMotor = (r: MappedRow): boolean =>
    /motor|car|bike|scooter|vehicle|two.wheeler|four.wheeler/.test(String(r.values['policy_category'] ?? '').toLowerCase());

  // blank-but-mapped optional fields: warn for review instead of rejecting the row
  const BLANK_MESSAGES: Record<string, string> = {
    premium: 'Premium is blank',
    payout: 'Payout (commission) is blank',
    sum_insured: 'Sum insured is blank',
    renewal_date: 'Renewal due date is blank',
    phone: 'Mobile number is blank',
  };

  for (const r of rows) {
    r.warnings = [];
    for (const [header, raw] of Object.entries(r.rawValues)) {
      const s = String(raw ?? '').trim();
      const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
      if (m) {
        const a = parseInt(m[1], 10);
        const b = parseInt(m[2], 10);
        if (a === b) continue;
        // only warn when the day/month order can't be confirmed from the file itself
        if (a <= 12 && b <= 12 && !dateFmtKnown.has(header)) {
          r.warnings.push({ row: r.rowNumber, column: header, message: `Ambiguous date "${s}" — assumed day/month order` });
        }
      }
    }
    if (mapping && module === 'renewal_format') {
      for (const [header, dbCol] of Object.entries(mapping)) {
        if (dbCol.startsWith('_')) continue; // links, preserved and custom columns
        if (r.rawValues[header] !== undefined) continue; // cell has a value
        if (dbCol === 'hastak') {
          r.warnings.push({ row: r.rowNumber, column: header, message: 'HASTAK is blank — recorded as "Our Office" (direct business)' });
        } else if (dbCol === 'vehicle_details') {
          // Life/Health never need a vehicle; only review Motor
          if (isMotor(r)) {
            r.warnings.push({ row: r.rowNumber, column: header, message: 'Motor policy with blank vehicle details — review' });
          }
        } else if (BLANK_MESSAGES[dbCol]) {
          r.warnings.push({ row: r.rowNumber, column: header, message: BLANK_MESSAGES[dbCol] });
        }
      }
    }

    // suspicious vehicle text: digits-free or very short entries
    const veh = r.values['_raw_vehicle'] ?? r.values['vehicle_details'];
    if (typeof veh === 'string' && veh.trim() && veh.replace(/\s/g, '').length < 4) {
      r.warnings.push({ row: r.rowNumber, column: 'Vehicle', message: `Vehicle detail "${veh}" looks incomplete` });
    }
  }
}

// ---------- duplicate detection (vs DB) ----------

export function customerKey(mr: MappedRow): string | null {
  const p = mr.values['phone'];
  return typeof p === 'string' && p ? p : null;
}

export function policyKey(mr: MappedRow): string | null {
  const p = mr.values['policy_number'];
  return typeof p === 'string' && p ? p.replace(/\s+/g, '').toUpperCase() : null;
}

export function vehicleKey(mr: MappedRow): string | null {
  const p = mr.values['registration_number'];
  return typeof p === 'string' && p ? p.replace(/\s+/g, '').toUpperCase() : null;
}

export function markInFileDuplicates(rows: MappedRow[], keyFn: (r: MappedRow) => string | null): void {
  const seen = new Map<string, number>();
  for (const r of rows) {
    const k = keyFn(r);
    if (!k) continue;
    if (seen.has(k)) {
      r.duplicateStatus = 'in_file_dup';
      r.inFileDupOf = seen.get(k);
      if (r.action === 'import') r.action = 'skip';
    } else {
      seen.set(k, r.rowNumber);
    }
  }
}

// ---------- module guessing from headers ----------

// score a sheet's headers against every module's aliases; used when the sheet
// name alone is not enough (e.g. a CSV named "data.csv")
export function guessModuleFromHeaders(headers: string[]): ModuleKey | null {
  const normalized = headers.map(normalizeHeader);
  let best: ModuleKey | null = null;
  let bestScore = 0;
  for (const mk of MODULE_ORDER) {
    let score = 0;
    for (const col of MODULES[mk].columns) {
      for (const alias of col.aliases) {
        const na = normalizeHeader(alias);
        if (normalized.includes(na)) score += col.required ? 3 : 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = mk;
    }
  }
  return bestScore >= 4 ? best : null;
}

// ---------- preserved (raw) column tracking ----------

// excel header -> stable key used inside policies.details.import_raw
export function preservedKey(excelHeader: string): string {
  return excelHeader.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'col';
}
