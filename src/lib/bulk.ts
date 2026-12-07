import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

// Current user's profiles.role ('manager' = Primary Manager). Cached per session.
export function useIsManager(): boolean {
  const [isManager, setIsManager] = useState(false);
  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user || !active) { if (active) setIsManager(false); return; }
      supabase.from('profiles').select('role').eq('id', data.user.id).maybeSingle()
        .then(({ data: p }) => { if (active) setIsManager(p?.role === 'manager'); });
    });
    return () => { active = false; };
  }, []);
  return isManager;
}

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
  if (error) return { ok: false, affected: 0, message: 'Could not move customers to trash. Please try again.' };
  await auditDelete('bulk_soft_delete', 'customers', ids[0], { count: ids.length, customer_ids: ids.slice(0, 100) });
  return { ok: true, affected: ids.length, message: `${ids.length} customer${ids.length !== 1 ? 's' : ''} moved to trash` };
}

export async function bulkSoftDeletePolicies(ids: string[]): Promise<BulkResult> {
  if (ids.length === 0) return { ok: true, affected: 0, message: '' };
  const { error } = await supabase
    .from('policies')
    .update({ deleted_at: new Date().toISOString() })
    .in('id', ids);
  if (error) return { ok: false, affected: 0, message: 'Could not move policies to trash. Please try again.' };
  await auditDelete('bulk_soft_delete', 'policies', ids[0], { count: ids.length, policy_ids: ids.slice(0, 100) });
  return { ok: true, affected: ids.length, message: `${ids.length} polic${ids.length !== 1 ? 'ies' : 'y'} moved to trash` };
}

export async function restoreCustomers(ids: string[]): Promise<BulkResult> {
  if (ids.length === 0) return { ok: true, affected: 0, message: '' };
  const { error } = await supabase.from('customers').update({ deleted_at: null }).in('id', ids);
  if (error) return { ok: false, affected: 0, message: 'Could not restore customers. Please try again.' };
  await auditDelete('bulk_restore', 'customers', ids[0], { count: ids.length });
  return { ok: true, affected: ids.length, message: `${ids.length} customer${ids.length !== 1 ? 's' : ''} restored` };
}

export async function restorePolicies(ids: string[]): Promise<BulkResult> {
  if (ids.length === 0) return { ok: true, affected: 0, message: '' };
  const { error } = await supabase.from('policies').update({ deleted_at: null }).in('id', ids);
  if (error) return { ok: false, affected: 0, message: 'Could not restore policies. Please try again.' };
  await auditDelete('bulk_restore', 'policies', ids[0], { count: ids.length });
  return { ok: true, affected: ids.length, message: `${ids.length} polic${ids.length !== 1 ? 'ies' : 'y'} restored` };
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

// Permanent delete by ids, server-side and atomic (replaces the old plain
// client-side delete that hid real FK/RLS errors).
export async function bulkPermanentDelete(table: 'customers' | 'policies', ids: string[]): Promise<BulkResult> {
  return table === 'customers' ? hardDeleteCustomers(ids) : hardDeletePolicies(ids);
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

// ---------- permanent + all-record deletion (server-side, atomic) ----------

// Audit log for deletions; failure never blocks the delete itself.
async function auditDelete(
  action: string,
  entityType: string,
  entityId: string | null,
  details: Record<string, unknown>,
): Promise<void> {
  const { logAudit } = await import('@/lib/ai');
  await logAudit('data-management', action, entityType, entityId, details);
}

function describeDeleteError(table: string, err: { message?: string; code?: string } | null): string {
  const code = err?.code ?? '';
  if (code === '42501' || /row-level security/i.test(err?.message ?? '')) {
    return `You can only delete ${table} that belong to your own account.`;
  }
  if (code === '23503' || /foreign key/i.test(err?.message ?? '')) {
    return `These ${table} are linked to other records that must be removed or reassigned first.`;
  }
  if (code === 'P0001') return err?.message ?? 'The database refused this delete.';
  return `Could not delete ${table}: ${err?.message ?? 'unknown error'}. Please try again.`;
}

// Deletes policies permanently by ids via the atomic server-side function.
// RLS still scopes every deleted row to the signed-in agent.
export async function hardDeletePolicies(ids: string[]): Promise<BulkResult> {
  if (ids.length === 0) return { ok: true, affected: 0, message: '' };
  const { data, error } = await supabase.rpc('delete_policies_by_ids', { p_ids: ids });
  if (error) return { ok: false, affected: 0, message: describeDeleteError('policies', error) };
  const affected = typeof data === 'number' ? data : ids.length;
  await auditDelete('bulk_permanent_delete', 'policies', ids[0], { count: affected, policy_ids: ids.slice(0, 100) });
  return { ok: true, affected, message: `${affected} polic${affected !== 1 ? 'ies' : 'y'} permanently deleted` };
}

// Deletes customers permanently by ids. Linked policies, vehicles, documents,
// claims and similar records are removed by database cascade rules in the
// same atomic statement.
export async function hardDeleteCustomers(ids: string[]): Promise<BulkResult> {
  if (ids.length === 0) return { ok: true, affected: 0, message: '' };
  const { data, error } = await supabase.rpc('delete_customers_by_ids', { p_ids: ids });
  if (error) return { ok: false, affected: 0, message: describeDeleteError('customers', error) };
  const affected = typeof data === 'number' ? data : ids.length;
  await auditDelete('bulk_permanent_delete', 'customers', ids[0], { count: affected, customer_ids: ids.slice(0, 100) });
  return { ok: true, affected, message: `${affected} customer${affected !== 1 ? 's' : ''} permanently deleted` };
}

// Primary-Manager-only: delete ALL of the agent's policies (customers kept).
export async function deleteAllPolicies(): Promise<BulkResult> {
  const { data, error } = await supabase.rpc('delete_all_policies');
  if (error) return { ok: false, affected: 0, message: describeDeleteError('policies', error) };
  const affected = typeof data === 'number' ? data : 0;
  await auditDelete('delete_all', 'policies', null, { count: affected });
  return { ok: true, affected, message: `${affected} polic${affected !== 1 ? 'ies' : 'y'} permanently deleted` };
}

// Primary-Manager-only: delete ALL customers and everything linked to them.
export async function deleteAllCustomers(): Promise<BulkResult> {
  const { data, error } = await supabase.rpc('delete_all_customers');
  if (error) return { ok: false, affected: 0, message: describeDeleteError('customers', error) };
  const affected = typeof data === 'number' ? data : 0;
  await auditDelete('delete_all', 'customers', null, { count: affected });
  return { ok: true, affected, message: `${affected} customer${affected !== 1 ? 's' : ''} permanently deleted` };
}

// Deletes in safe ID batches so huge selections never hit query limits.
// Stops at the first failure and reports how many were already removed.
const DELETE_BATCH = 500;

export async function hardDeleteCustomersBatched(ids: string[]): Promise<BulkResult> {
  let total = 0;
  for (let i = 0; i < ids.length; i += DELETE_BATCH) {
    const res = await hardDeleteCustomers(ids.slice(i, i + DELETE_BATCH));
    if (!res.ok) {
      return { ok: false, affected: total, message: `${res.message} ${total} customer${total !== 1 ? 's were' : ' was'} deleted before the failure — the rest are untouched.` };
    }
    total += res.affected;
  }
  return { ok: true, affected: total, message: `${total} customer${total !== 1 ? 's' : ''} permanently deleted` };
}

export async function hardDeletePoliciesBatched(ids: string[]): Promise<BulkResult> {
  let total = 0;
  for (let i = 0; i < ids.length; i += DELETE_BATCH) {
    const res = await hardDeletePolicies(ids.slice(i, i + DELETE_BATCH));
    if (!res.ok) {
      return { ok: false, affected: total, message: `${res.message} ${total} polic${total !== 1 ? 'ies were' : 'y was'} deleted before the failure — the rest are untouched.` };
    }
    total += res.affected;
  }
  return { ok: true, affected: total, message: `${total} polic${total !== 1 ? 'ies' : 'y'} permanently deleted` };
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
