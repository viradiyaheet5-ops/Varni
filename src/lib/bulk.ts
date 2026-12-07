import { supabase } from '@/lib/supabase';

// ---------- types ----------

export interface BulkResult {
  ok: boolean;
  affected: number;
  message: string;
}

export interface CustomerFilters {
  search?: string;
  status?: string;
  type?: string;
  archived?: boolean;
  city?: string;
}

export interface PolicyFilters {
  search?: string;
  type?: string; // policy_type, or 'two_wheeler' | 'four_wheeler' resolved via vehicles
  status?: string; // status or '__upcoming' | '__overdue' | '__renewed'
  insurer?: string;
  responsibleAgent?: string;
  hastak?: string;
  freshPort?: string;
  renewalFrom?: string;
  renewalTo?: string;
  premiumMin?: string;
  premiumMax?: string;
  commissionMin?: string;
  commissionMax?: string;
  archived?: boolean;
}

export type SortKey =
  | 'name' | 'expiry' | 'premium' | 'commission' | 'insurer'
  | 'category' | 'agent' | 'created';

export interface SortState {
  key: SortKey;
  asc: boolean;
}

// ---------- soft delete / restore / archive (customers + policies) ----------

export async function bulkSoftDeleteCustomers(ids: string[]): Promise<BulkResult> {
  if (ids.length === 0) return { ok: true, affected: 0, message: '' };
  const { error } = await supabase
    .from('customers')
    .update({ deleted_at: new Date().toISOString() })
    .in('id', ids);
  return error
    ? { ok: false, affected: 0, message: 'Could not move customers to trash. Please try again.' }
    : { ok: true, affected: ids.length, message: `${ids.length} customer${ids.length !== 1 ? 's' : ''} moved to trash` };
}

export async function bulkSoftDeletePolicies(ids: string[]): Promise<BulkResult> {
  if (ids.length === 0) return { ok: true, affected: 0, message: '' };
  const { error } = await supabase
    .from('policies')
    .update({ deleted_at: new Date().toISOString() })
    .in('id', ids);
  return error
    ? { ok: false, affected: 0, message: 'Could not move policies to trash. Please try again.' }
    : { ok: true, affected: ids.length, message: `${ids.length} polic${ids.length !== 1 ? 'ies' : 'y'} moved to trash` };
}

export async function restoreCustomers(ids: string[]): Promise<BulkResult> {
  if (ids.length === 0) return { ok: true, affected: 0, message: '' };
  const { error } = await supabase.from('customers').update({ deleted_at: null }).in('id', ids);
  return error
    ? { ok: false, affected: 0, message: 'Could not restore customers. Please try again.' }
    : { ok: true, affected: ids.length, message: `${ids.length} customer${ids.length !== 1 ? 's' : ''} restored` };
}

export async function restorePolicies(ids: string[]): Promise<BulkResult> {
  if (ids.length === 0) return { ok: true, affected: 0, message: '' };
  const { error } = await supabase.from('policies').update({ deleted_at: null }).in('id', ids);
  return error
    ? { ok: false, affected: 0, message: 'Could not restore policies. Please try again.' }
    : { ok: true, affected: ids.length, message: `${ids.length} polic${ids.length !== 1 ? 'ies' : 'y'} restored` };
}

export async function bulkArchive(ids: string[], table: 'customers' | 'policies', archived: boolean): Promise<BulkResult> {
  if (ids.length === 0) return { ok: true, affected: 0, message: '' };
  const { error } = await supabase.from(table).update({ archived }).in('id', ids);
  const label = table === 'customers' ? 'customers' : 'policies';
  const verb = archived ? 'archived' : 'unarchived';
  return error
    ? { ok: false, affected: 0, message: `Could not ${verb} ${label}. Please try again.` }
    : { ok: true, affected: ids.length, message: `${ids.length} ${label} ${verb}` };
}

export async function bulkAssignAgent(ids: string[], table: 'customers' | 'policies', agentId: string): Promise<BulkResult> {
  if (ids.length === 0 || !agentId) return { ok: true, affected: 0, message: '' };
  const { error } = await supabase.from(table).update({ agent_id: agentId }).in('id', ids);
  return error
    ? { ok: false, affected: 0, message: 'Could not assign the agent. Please try again.' }
    : { ok: true, affected: ids.length, message: `Agent assigned to ${ids.length} record${ids.length !== 1 ? 's' : ''}` };
}

// Permanent delete is only ever offered for already-trashed records, and for
// customers it runs only after the caller verified there are no linked policies.
export async function bulkPermanentDelete(table: 'customers' | 'policies', ids: string[]): Promise<BulkResult> {
  if (ids.length === 0) return { ok: true, affected: 0, message: '' };
  const { error } = await supabase.from(table).delete().in('id', ids);
  return error
    ? { ok: false, affected: 0, message: `Could not permanently delete ${table === 'customers' ? 'customers' : 'policies'}. Records linked to other data cannot be removed — restore them instead.` }
    : { ok: true, affected: ids.length, message: `${ids.length} record${ids.length !== 1 ? 's' : ''} permanently deleted` };
}

// Which of these customers still have live (non-trashed) policies linked to them.
// Used to block permanent deletion and explain the dependency.
export async function customersWithLinkedPolicies(ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (ids.length === 0) return out;
  const { data, error } = await supabase
    .from('policies')
    .select('customer_id')
    .is('deleted_at', null)
    .in('customer_id', ids);
  if (error) return out;
  for (const row of (data ?? []) as { customer_id: string }[]) {
    out.set(row.customer_id, (out.get(row.customer_id) ?? 0) + 1);
  }
  return out;
}

// ---------- shared query helpers ----------

// Numeric range from "min,max" strings; returns null when both blank.
export function numericRange(min?: string, max?: string): { gte?: number; lte?: number } | null {
  const lo = min ? Number(min) : undefined;
  const hi = max ? Number(max) : undefined;
  const res: { gte?: number; lte?: number } = {};
  if (lo !== undefined && !Number.isNaN(lo)) res.gte = lo;
  if (hi !== undefined && !Number.isNaN(hi)) res.lte = hi;
  return Object.keys(res).length > 0 ? res : null;
}

// Supabase order string for a shared sort key mapped onto each table's columns.
export function orderForSort(sort: SortState): { column: string; ascending: boolean } {
  switch (sort.key) {
    case 'name': return { column: 'first_name', ascending: sort.asc };
    case 'created': return { column: 'created_at', ascending: sort.asc };
    case 'expiry': return { column: 'expiry_date', ascending: sort.asc };
    case 'premium': return { column: 'premium', ascending: sort.asc };
    default: return { column: 'created_at', ascending: false };
  }
}

// ---------- saved filters (localStorage) ----------

export interface SavedFilter {
  id: string;
  name: string;
  module: 'customers' | 'policies';
  // arbitrary JSON-safe filter payload; each page defines its own shape
  state: Record<string, unknown>;
  createdAt: string;
}

const LS_KEY = 'varni_saved_filters_v1';

export function loadSavedFilters(module: 'customers' | 'policies'): SavedFilter[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const all = JSON.parse(raw) as SavedFilter[];
    return all.filter((f) => f.module === module);
  } catch {
    return [];
  }
}

function loadAll(): SavedFilter[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as SavedFilter[]) : [];
  } catch {
    return [];
  }
}

export function saveFilter(module: 'customers' | 'policies', name: string, state: Record<string, unknown>): SavedFilter[] {
  const all = loadAll();
  const entry: SavedFilter = {
    id: crypto.randomUUID(),
    name,
    module,
    state,
    createdAt: new Date().toISOString(),
  };
  const next = [...all, entry];
  localStorage.setItem(LS_KEY, JSON.stringify(next));
  return next.filter((f) => f.module === module);
}

export function deleteSavedFilter(id: string): SavedFilter[] {
  const next = loadAll().filter((f) => f.id !== id);
  localStorage.setItem(LS_KEY, JSON.stringify(next));
  return next;
}
