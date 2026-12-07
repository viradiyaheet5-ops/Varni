import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, Download, FileText, RefreshCw, Search, Shield, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatINR, formatDate } from '@/lib/utils';
import { exportRows } from '@/lib/exportRows';
import { deleteSavedFilter, loadSavedFilters, saveFilter, hardDeletePolicies, hardDeletePoliciesBatched, deleteAllPolicies, useIsManager, type BulkResult, type SavedFilter, type SortKey } from '@/lib/bulk';
import BulkActionBar, { Pagination, RowCheckbox, SaveFilterButton, SavedFilterChips, SelectAllCheckbox } from '@/components/BulkActionBar';
import DeleteAllDialog from '@/components/DeleteAllDialog';
import { logAudit } from '@/lib/ai';
import { daysUntil } from '@/lib/renewalMessages';
import type { Policy, PolicyStatus, PolicyType } from '@/types';

const TYPE_COLORS: Record<PolicyType, string> = {
  life: 'bg-teal-50 text-teal-700', health: 'bg-rose-50 text-rose-700',
  motor: 'bg-blue-50 text-blue-700', general: 'bg-amber-50 text-amber-700',
};
const STATUS_COLORS: Record<PolicyStatus, string> = {
  active: 'bg-emerald-50 text-emerald-700', expired: 'bg-rose-50 text-rose-700',
  pending: 'bg-amber-50 text-amber-700', lapsed: 'bg-slate-100 text-slate-600',
  cancelled: 'bg-slate-100 text-slate-600',
};

type View = 'active' | 'trash';
type RenewalState = 'all' | 'upcoming' | 'overdue' | 'renewed';
type VehicleKlass = 'all' | 'two' | 'four';

const PAGE_SIZE = 25;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const POLICY_EXPORT_HEADERS = [
  'customer_name', 'customer_phone', 'policy_number', 'policy_type', 'insurer', 'product_name',
  'premium', 'commission', 'renewal_due_date', 'status', 'agent', 'hastak', 'fresh_port', 'archived', 'created_at',
];

interface PolicyRow extends Policy {
  customers: { id: string; first_name: string; last_name: string; phone: string } | null;
}

interface Filters {
  search: string;
  type: PolicyType | 'all';
  status: PolicyStatus | 'all';
  renewalState: RenewalState;
  renewalMonth: string; // '' or 1-12
  renewalYear: string; // '' or yyyy
  vehicleClass: VehicleKlass;
  insurer: string; // 'all' or insurer name
  agent: string; // CODE DETAILS, 'all' or value
  hastak: string; // 'all' or value
  freshPort: string; // 'all' | 'fresh' | 'port' | 'renew'
  premiumMin: string;
  premiumMax: string;
  commissionMin: string;
  commissionMax: string;
}

const DEFAULT_FILTERS: Filters = {
  search: '', type: 'all', status: 'all', renewalState: 'all', renewalMonth: '', renewalYear: '',
  vehicleClass: 'all', insurer: 'all', agent: 'all', hastak: 'all', freshPort: 'all',
  premiumMin: '', premiumMax: '', commissionMin: '', commissionMax: '',
};

const SORT_HEADERS: { key: SortKey; label: string }[] = [
  { key: 'name', label: 'Customer' },
  { key: 'category', label: 'Category' },
  { key: 'insurer', label: 'Insurer' },
  { key: 'premium', label: 'Premium' },
  { key: 'commission', label: 'Commission' },
  { key: 'expiry', label: 'Renewal Due' },
  { key: 'agent', label: 'Agent' },
  { key: 'created', label: 'Created' },
];

export default function PoliciesPage() {
  const [rows, setRows] = useState<PolicyRow[]>([]);
  const [commissionByPolicy, setCommissionByPolicy] = useState<Map<string, number>>(new Map());
  const [vehicleClassById, setVehicleClassById] = useState<Map<string, VehicleKlass | 'none'>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>({ ...DEFAULT_FILTERS });
  const [showFilters, setShowFilters] = useState(false);
  const [view, setView] = useState<View>('active');
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'expiry', asc: true });
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>(() => loadSavedFilters('policies'));
  const isManager = useIsManager();
  const [showDeleteAll, setShowDeleteAll] = useState(false);
  const [deleteAllBusy, setDeleteAllBusy] = useState(false);

  const today = new Date().toISOString().split('T')[0];
  const thirtyAhead = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    let query = supabase
      .from('policies')
      .select('*, customers(id, first_name, last_name, phone)')
      .limit(2000);
    if (view === 'trash') query = query.not('deleted_at', 'is', null);
    else query = query.is('deleted_at', null);

    const [{ data, error: err }, { data: commissions }, { data: vehicles }] = await Promise.all([
      query,
      supabase.from('commissions').select('policy_id, commission_amount'),
      supabase.from('vehicles').select('id, vehicle_type'),
    ]);
    if (err) setError('Could not load policies. Please try again.');
    else setRows((data ?? []) as unknown as PolicyRow[]);

    const cMap = new Map<string, number>();
    for (const c of (commissions ?? []) as { policy_id: string | null; commission_amount: number | null }[]) {
      if (!c.policy_id) continue;
      cMap.set(c.policy_id, (cMap.get(c.policy_id) ?? 0) + (c.commission_amount ?? 0));
    }
    setCommissionByPolicy(cMap);

    const vMap = new Map<string, VehicleKlass | 'none'>();
    for (const v of (vehicles ?? []) as { id: string; vehicle_type: string | null }[]) {
      const t = v.vehicle_type;
      vMap.set(v.id, t === 'car' || t === 'commercial' ? 'four' : t === 'bike' || t === 'scooter' ? 'two' : 'none');
    }
    setVehicleClassById(vMap);
    setLoading(false);
  }, [view]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [filters, sort, view]);

  // distinct option lists from loaded data (no extra queries, always in sync)
  const options = useMemo(() => {
    const insurers = new Set<string>();
    const agents = new Set<string>();
    const hastaks = new Set<string>();
    for (const r of rows) {
      if (r.insurer) insurers.add(r.insurer);
      const d = (r.details ?? {}) as Record<string, unknown>;
      if (d['responsible_agent']) agents.add(String(d['responsible_agent']));
      if (d['hastak']) hastaks.add(String(d['hastak']));
    }
    return { insurers: [...insurers].sort(), agents: [...agents].sort(), hastaks: [...hastaks].sort() };
  }, [rows]);

  const years = useMemo(() => {
    const ys = new Set<string>();
    for (const r of rows) if (r.expiry_date) ys.add(r.expiry_date.slice(0, 4));
    return [...ys].sort();
  }, [rows]);

  const filtered = useMemo(() => {
    const f = filters;
    return rows.filter((r) => {
      if (f.type !== 'all' && r.policy_type !== f.type) return false;
      if (f.status !== 'all' && r.status !== f.status) return false;

      if (f.renewalState !== 'all') {
        if (r.status !== 'active' || !r.expiry_date) return false;
        if (f.renewalState === 'upcoming' && !(r.expiry_date >= today && r.expiry_date <= thirtyAhead)) return false;
        if (f.renewalState === 'overdue' && !(r.expiry_date < today)) return false;
        if (f.renewalState === 'renewed' && !(r.expiry_date > thirtyAhead)) return false;
      }
      if (f.renewalMonth || f.renewalYear) {
        if (!r.expiry_date) return false;
        if (f.renewalMonth && Number(r.expiry_date.slice(5, 7)) !== Number(f.renewalMonth)) return false;
        if (f.renewalYear && r.expiry_date.slice(0, 4) !== f.renewalYear) return false;
      }
      if (f.vehicleClass !== 'all') {
        // motor only; classify via linked vehicle, policies without a vehicle can't match
        if (r.policy_type !== 'motor') return false;
        const cls = r.vehicle_id ? vehicleClassById.get(r.vehicle_id) ?? 'none' : 'none';
        if (cls !== f.vehicleClass) return false;
      }
      if (f.insurer !== 'all' && r.insurer !== f.insurer) return false;

      const d = (r.details ?? {}) as Record<string, unknown>;
      if (f.agent !== 'all' && String(d['responsible_agent'] ?? '') !== f.agent) return false;
      if (f.hastak !== 'all' && String(d['hastak'] ?? '') !== f.hastak) return false;
      if (f.freshPort !== 'all') {
        const fp = String(d['fresh_port'] ?? '').toLowerCase();
        if (f.freshPort === 'fresh' && !fp.includes('fresh')) return false;
        if (f.freshPort === 'port' && !fp.includes('port')) return false;
        if (f.freshPort === 'renew' && !fp.includes('renew')) return false;
      }
      if (f.premiumMin && (r.premium ?? 0) < Number(f.premiumMin)) return false;
      if (f.premiumMax && (r.premium ?? 0) > Number(f.premiumMax)) return false;
      const comm = commissionByPolicy.get(r.id) ?? 0;
      if (f.commissionMin && comm < Number(f.commissionMin)) return false;
      if (f.commissionMax && comm > Number(f.commissionMax)) return false;

      if (f.search) {
        const q = f.search.toLowerCase();
        const name = r.customers ? `${r.customers.first_name} ${r.customers.last_name}`.toLowerCase() : '';
        const dd = (r.details ?? {}) as Record<string, unknown>;
        const match =
          r.policy_number.toLowerCase().includes(q) ||
          r.insurer.toLowerCase().includes(q) ||
          name.includes(q) ||
          String(dd['hastak'] ?? '').toLowerCase().includes(q) ||
          String(dd['responsible_agent'] ?? '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [rows, filters, commissionByPolicy, vehicleClassById, today, thirtyAhead]);

  const sorted = useMemo(() => {
    const getAgent = (r: PolicyRow) => String(((r.details ?? {}) as Record<string, unknown>)['responsible_agent'] ?? '');
    const list = [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sort.key) {
        case 'name': cmp = (a.customers?.first_name ?? '').localeCompare(b.customers?.first_name ?? ''); break;
        case 'expiry': cmp = (a.expiry_date ?? '9999').localeCompare(b.expiry_date ?? '9999'); break;
        case 'premium': cmp = (a.premium ?? 0) - (b.premium ?? 0); break;
        case 'commission': cmp = (commissionByPolicy.get(a.id) ?? 0) - (commissionByPolicy.get(b.id) ?? 0); break;
        case 'insurer': cmp = a.insurer.localeCompare(b.insurer); break;
        case 'category': cmp = a.policy_type.localeCompare(b.policy_type); break;
        case 'agent': cmp = getAgent(a).localeCompare(getAgent(b)); break;
        case 'created': cmp = (a.created_at ?? '').localeCompare(b.created_at ?? ''); break;
      }
      return sort.asc ? cmp : -cmp;
    });
    return list;
  }, [filtered, sort, commissionByPolicy]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const pageRows = useMemo(() => sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [sorted, page]);

  const allPageSelected = pageRows.length > 0 && pageRows.every((r) => selectedIds.has(r.id));
  const somePageSelected = pageRows.some((r) => selectedIds.has(r.id));
  const allFilteredSelected = sorted.length > 0 && sorted.every((r) => selectedIds.has(r.id));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) pageRows.forEach((r) => next.delete(r.id));
      else pageRows.forEach((r) => next.add(r.id));
      return next;
    });
  };

  // Select / deselect ALL policies matching the current filters (every page).
  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(sorted.map((r) => r.id)));
  };

  const toggleSort = (key: SortKey) => {
    if (sort.key === key) setSort((s) => ({ key, asc: !s.asc }));
    else setSort({ key, asc: true });
  };

  const handleBulkDone = (result: BulkResult) => {
    if (result.ok) {
      setSelectedIds(new Set());
      setNotice(result.message);
      load();
    } else {
      setNotice(null);
      setError(result.message);
    }
  };

  const handleDeleteAll = async () => {
    setDeleteAllBusy(true);
    // filtered scope: delete exactly the matching ids in safe batches;
    // unfiltered scope: server-side manager-gated all-records delete
    const result = hasActiveFilters
      ? await hardDeletePoliciesBatched(sorted.map((r) => r.id))
      : await deleteAllPolicies();
    setDeleteAllBusy(false);
    if (result.ok) {
      setShowDeleteAll(false);
      setNotice(result.message);
      setError(null);
      setSelectedIds(new Set());
      load();
    } else {
      setError(result.message);
    }
    return result;
  };

  const exportSelectedOrFiltered = (format: 'csv' | 'xlsx') => {
    const base = selectedIds.size > 0 ? sorted.filter((r) => selectedIds.has(r.id)) : sorted;
    const rowsOut = base.map((r) => {
      const d = (r.details ?? {}) as Record<string, unknown>;
      return {
        customer_name: r.customers ? `${r.customers.first_name} ${r.customers.last_name}` : '',
        customer_phone: r.customers?.phone ?? '',
        policy_number: r.policy_number,
        policy_type: r.policy_type,
        insurer: r.insurer,
        product_name: r.product_name ?? '',
        premium: r.premium ?? '',
        commission: commissionByPolicy.get(r.id) ?? '',
        // single renewal date column (expiry_date, the field the whole CRM runs on)
        renewal_due_date: r.expiry_date ?? '',
        status: r.status,
        agent: String(d['responsible_agent'] ?? ''),
        hastak: String(d['hastak'] ?? ''),
        fresh_port: String(d['fresh_port'] ?? ''),
        archived: r.archived ? 'yes' : 'no',
        created_at: r.created_at,
      };
    });
    exportRows(rowsOut, POLICY_EXPORT_HEADERS, `varni_policies_${new Date().toISOString().slice(0, 10)}`, format);
  };

  const clearFilters = () => setFilters({ ...DEFAULT_FILTERS });
  const hasActiveFilters = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);

  const applySaved = (id: string) => {
    const f = savedFilters.find((s) => s.id === id);
    if (f) setFilters({ ...DEFAULT_FILTERS, ...(f.state as Partial<Filters>) });
  };

  const totals = useMemo(() => ({
    premium: sorted.reduce((s, p) => s + (p.premium ?? 0), 0),
    commission: sorted.reduce((s, p) => s + (commissionByPolicy.get(p.id) ?? 0), 0),
    dueSoon: sorted.filter((p) => p.status === 'active' && p.expiry_date && (daysUntil(p.expiry_date) ?? 999) <= 30 && (daysUntil(p.expiry_date) ?? 999) >= 0).length,
    overdue: sorted.filter((p) => p.status === 'active' && p.expiry_date && (daysUntil(p.expiry_date) ?? -999) < 0).length,
  }), [sorted, commissionByPolicy]);

  const sel = (v: string, cb: (v: string) => void, opts: [string, string][]) => (
    <select
      value={v}
      onChange={(e) => cb(e.target.value)}
      className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:border-teal-500 outline-none text-slate-900 text-sm"
    >
      {opts.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
    </select>
  );

  const numInput = (v: string, cb: (v: string) => void, placeholder: string) => (
    <input
      type="number"
      value={v}
      onChange={(e) => cb(e.target.value)}
      placeholder={placeholder}
      className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:border-teal-500 outline-none text-slate-900 text-sm"
    />
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Policies</h2>
          <p className="text-sm text-slate-500 mt-0.5">All policies across your customers</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => exportSelectedOrFiltered('csv')} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Export CSV" title="Export filtered or selected to CSV">
            <Download className="w-4 h-4" />
          </button>
          <button onClick={() => exportSelectedOrFiltered('xlsx')} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Export Excel" title="Export filtered or selected to Excel">
            <Archive className="w-4 h-4" />
          </button>
          <button onClick={load} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* view toggle + search */}
      <div className="flex gap-3">
        <div className="flex gap-2">
          <button onClick={() => setView('active')} className={`px-4 py-2 rounded-full text-sm font-semibold transition-colors ${view === 'active' ? 'bg-teal-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            Policies
          </button>
          <button onClick={() => setView('trash')} className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold transition-colors ${view === 'trash' ? 'bg-slate-800 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            <Trash2 className="w-3.5 h-3.5" /> Trash
          </button>
        </div>
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
          <input
            type="text" value={filters.search} onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
            placeholder="Search policy, insurer, customer, agent, HASTAK..."
            className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400"
          />
        </div>
        <button
          onClick={() => setShowFilters(!showFilters)}
          className={`p-3 rounded-xl border transition-colors ${showFilters || hasActiveFilters ? 'bg-teal-50 border-teal-300 text-teal-600' : 'bg-white border-slate-200 text-slate-600'}`}
        >
          <SlidersHorizontal className="w-5 h-5" />
        </button>
      </div>

      {/* Advanced filters panel */}
      {showFilters && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Filters</h3>
            <div className="flex items-center gap-3">
              <SaveFilterButton onSave={(name) => setSavedFilters(saveFilter('policies', name, { ...filters }))} />
              {hasActiveFilters && (
                <button onClick={clearFilters} className="text-xs font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-1">
                  <X className="w-3.5 h-3.5" /> Reset all
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Type</label>
              {sel(filters.type, (v) => setFilters((f) => ({ ...f, type: v as Filters['type'] })), [
                ['all', 'All Types'], ['life', 'Life'], ['health', 'Health'], ['motor', 'Motor'], ['general', 'General'],
              ])}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Status</label>
              {sel(filters.status, (v) => setFilters((f) => ({ ...f, status: v as Filters['status'] })), [
                ['all', 'All Status'], ['active', 'Active'], ['pending', 'Pending'], ['expired', 'Expired'], ['lapsed', 'Lapsed'], ['cancelled', 'Cancelled'],
              ])}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Renewal state</label>
              {sel(filters.renewalState, (v) => setFilters((f) => ({ ...f, renewalState: v as Filters['renewalState'] })), [
                ['all', 'All'], ['upcoming', 'Upcoming (30d)'], ['overdue', 'Overdue'], ['renewed', 'Renewed (later)'],
              ])}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Vehicle</label>
              {sel(filters.vehicleClass, (v) => setFilters((f) => ({ ...f, vehicleClass: v as Filters['vehicleClass'] })), [
                ['all', 'All Vehicles'], ['two', 'Two Wheeler'], ['four', 'Four Wheeler'],
              ])}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Renewal month</label>
              {sel(filters.renewalMonth, (v) => setFilters((f) => ({ ...f, renewalMonth: v })), [
                ['', 'Any month'], ...MONTHS.map((m, i) => [String(i + 1), m] as [string, string]),
              ])}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Renewal year</label>
              {sel(filters.renewalYear, (v) => setFilters((f) => ({ ...f, renewalYear: v })), [
                ['', 'Any year'], ...years.map((y) => [y, y] as [string, string]),
              ])}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Insurance company</label>
              {sel(filters.insurer, (v) => setFilters((f) => ({ ...f, insurer: v })), [
                ['all', 'All insurers'], ...options.insurers.map((i) => [i, i] as [string, string]),
              ])}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Agent (Code Details)</label>
              {sel(filters.agent, (v) => setFilters((f) => ({ ...f, agent: v })), [
                ['all', 'All agents'], ...options.agents.map((a) => [a, a] as [string, string]),
              ])}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">HASTAK</label>
              {sel(filters.hastak, (v) => setFilters((f) => ({ ...f, hastak: v })), [
                ['all', 'All HASTAKs'], ...options.hastaks.map((h) => [h, h] as [string, string]),
              ])}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Business type</label>
              {sel(filters.freshPort, (v) => setFilters((f) => ({ ...f, freshPort: v })), [
                ['all', 'All'], ['fresh', 'Fresh'], ['port', 'Port'], ['renew', 'Renew'],
              ])}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Premium range</label>
              <div className="flex gap-2">
                {numInput(filters.premiumMin, (v) => setFilters((f) => ({ ...f, premiumMin: v })), 'Min')}
                {numInput(filters.premiumMax, (v) => setFilters((f) => ({ ...f, premiumMax: v })), 'Max')}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Commission range</label>
              <div className="flex gap-2">
                {numInput(filters.commissionMin, (v) => setFilters((f) => ({ ...f, commissionMin: v })), 'Min')}
                {numInput(filters.commissionMax, (v) => setFilters((f) => ({ ...f, commissionMax: v })), 'Max')}
              </div>
            </div>
          </div>
          <SavedFilterChips names={savedFilters} onApply={applySaved} onDelete={(id) => setSavedFilters(deleteSavedFilter(id))} />
        </div>
      )}

      {/* quick type pills */}
      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {(['all', 'life', 'health', 'motor', 'general'] as const).map((t) => (
          <button key={t} onClick={() => setFilters((f) => ({ ...f, type: t }))}
            className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap capitalize transition-colors ${filters.type === t ? 'bg-teal-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            {t === 'all' ? 'All Types' : t}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Policies</p>
          <p className="text-lg font-bold text-slate-900">{sorted.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Total Premium</p>
          <p className="text-lg font-bold text-slate-900">{formatINR(totals.premium)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Total Commission</p>
          <p className="text-lg font-bold text-slate-900">{formatINR(totals.commission)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Due in 30d / Overdue</p>
          <p className="text-lg font-bold text-amber-600">{totals.dueSoon} / <span className="text-rose-600">{totals.overdue}</span></p>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>}
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-700 flex items-center justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Manager-only delete all (with typed confirmation) */}
      {showDeleteAll && (
        <DeleteAllDialog
          scope="policies"
          count={sorted.length}
          busy={deleteAllBusy}
          error={error}
          onCancel={() => { setShowDeleteAll(false); setError(null); }}
          onConfirm={handleDeleteAll}
        />
      )}

      {selectedIds.size > 0 && (
        <BulkActionBar
          table="policies"
          selectedCount={selectedIds.size}
          agents={[]}
          trashedRecords={
            view === 'trash'
              ? sorted.filter((r) => selectedIds.has(r.id)).map((r) => ({ id: r.id, first_name: r.customers?.first_name ?? '', last_name: r.customers?.last_name ?? '', agent_id: r.agent_id, deleted_at: r.deleted_at, archived: r.archived }))
              : undefined
          }
          onDone={handleBulkDone}
          onClearSelection={() => setSelectedIds(new Set())}
          onExport={() => exportSelectedOrFiltered('csv')}
        />
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading policies...</p>
        </div>
      ) : sorted.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <Shield className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No policies match your filters.</p>
        </div>
      ) : (
        <>
          {/* Mobile: card list; Desktop: table */}
          <div className="lg:hidden space-y-3">
            {pageRows.map((p) => {
              const days = p.expiry_date ? daysUntil(p.expiry_date) : null;
              const dueSoon = p.status === 'active' && days != null && days <= 30;
              const d = (p.details ?? {}) as Record<string, unknown>;
              return (
                <div key={p.id} className={`bg-white rounded-2xl border border-slate-200 p-4 ${selectedIds.has(p.id) ? 'ring-2 ring-teal-500/40' : ''}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900 truncate">{p.customers ? `${p.customers.first_name} ${p.customers.last_name}` : '—'}</p>
                      <p className="text-xs text-slate-400">{p.customers?.phone}</p>
                    </div>
                    <RowCheckbox checked={selectedIds.has(p.id)} onChange={() => toggleSelect(p.id)} />
                  </div>
                  <div className="flex items-center gap-2 flex-wrap mt-2">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full capitalize ${TYPE_COLORS[p.policy_type]}`}>{p.policy_type}</span>
                    <span className="text-xs font-medium text-slate-900 flex items-center gap-1"><FileText className="w-3 h-3 text-slate-400" />{p.policy_number}</span>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize ${STATUS_COLORS[p.status]}`}>{p.status}</span>
                    {p.archived && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-800 text-white uppercase">Arch</span>}
                  </div>
                  <p className="text-xs text-slate-400 mt-1 truncate">{p.insurer}{p.product_name ? ` · ${p.product_name}` : ''}</p>
                  <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-100 text-xs">
                    <div>
                      <p className="text-slate-400">Premium</p>
                      <p className="font-semibold text-slate-900">{formatINR(p.premium)}</p>
                      {p.premium_frequency && <p className="text-[10px] text-slate-400 capitalize">{p.premium_frequency.replace('_', '-')}</p>}
                    </div>
                    <div>
                      <p className="text-slate-400">Commission</p>
                      <p className="font-semibold text-slate-900">{commissionByPolicy.has(p.id) ? formatINR(commissionByPolicy.get(p.id)!) : '—'}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Renewal Due</p>
                      <p className="font-semibold text-slate-900">{p.expiry_date ? formatDate(p.expiry_date) : '—'}</p>
                      {dueSoon && (
                        <p className={`text-[10px] font-semibold ${days! < 0 ? 'text-rose-600' : 'text-amber-600'}`}>
                          {days! < 0 ? `${Math.abs(days!)}d overdue` : `${days}d left`}
                        </p>
                      )}
                    </div>
                  </div>
                  {(String(d['responsible_agent'] ?? '') || String(d['hastak'] ?? '')) !== '' && (
                    <p className="text-[11px] text-slate-500 mt-2">
                      {String(d['responsible_agent'] ?? '')}{d['hastak'] ? ` · HASTAK: ${String(d['hastak'])}` : ''}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="hidden lg:block bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs text-slate-500 uppercase tracking-wide">
                    <th className="px-4 py-3">
                      <SelectAllCheckbox checked={allPageSelected} indeterminate={somePageSelected} onChange={toggleSelectAll} />
                    </th>                    {SORT_HEADERS.map((h) => (
                      <th key={h.key} className="px-4 py-3 font-semibold cursor-pointer select-none" onClick={() => toggleSort(h.key)}>
                        <span className="flex items-center gap-1">
                          {h.label}
                          {sort.key === h.key && (sort.asc ? <SortUp /> : <SortDown />)}
                        </span>
                      </th>
                    ))}
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageRows.map((p) => {
                    const days = p.expiry_date ? daysUntil(p.expiry_date) : null;
                    const dueSoon = p.status === 'active' && days != null && days <= 30;
                    const d = (p.details ?? {}) as Record<string, unknown>;
                    return (
                      <tr key={p.id} className={`hover:bg-slate-50 transition-colors ${selectedIds.has(p.id) ? 'bg-teal-50/40' : ''}`}>
                        <td className="px-4 py-3">
                          <RowCheckbox checked={selectedIds.has(p.id)} onChange={() => toggleSelect(p.id)} />
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">{p.customers ? `${p.customers.first_name} ${p.customers.last_name}` : '—'}</p>
                          <p className="text-xs text-slate-400">{p.customers?.phone}</p>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full capitalize ${TYPE_COLORS[p.policy_type]}`}>{p.policy_type}</span>
                            <span className="font-medium text-slate-900 flex items-center gap-1"><FileText className="w-3 h-3 text-slate-400" />{p.policy_number}</span>
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">{p.insurer}{p.product_name ? ` · ${p.product_name}` : ''}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span className="flex items-center gap-1 text-slate-900 font-medium">{formatINR(p.premium)}</span>
                          {p.premium_frequency && <span className="text-xs text-slate-400 capitalize">{p.premium_frequency.replace('_', '-')}</span>}
                        </td>
                        <td className="px-4 py-3">
                          <span className="text-slate-900 font-medium">{commissionByPolicy.has(p.id) ? formatINR(commissionByPolicy.get(p.id)!) : '—'}</span>
                        </td>
                        <td className="px-4 py-3">
                          <span className="flex items-center gap-1 text-slate-900">{p.expiry_date ? formatDate(p.expiry_date) : '—'}</span>
                          {dueSoon && (
                            <span className={`text-xs font-semibold ${days! < 0 ? 'text-rose-600' : 'text-amber-600'}`}>
                              {days! < 0 ? `${Math.abs(days!)}d overdue` : `${days}d left`}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {String(d['responsible_agent'] ?? '') || '—'}
                          {d['hastak'] ? <span className="block text-slate-400">HASTAK: {String(d['hastak'])}</span> : null}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">{formatDate(p.created_at)}</td>
                        <td className="px-4 py-3">
                          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full capitalize ${STATUS_COLORS[p.status]}`}>{p.status}</span>
                          {p.archived && <span className="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-800 text-white uppercase">Arch</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          <Pagination page={page} pageSize={PAGE_SIZE} total={sorted.length} onPage={setPage} />
          <div className="bg-white rounded-xl border border-slate-200 px-4 py-2 flex items-center gap-3 flex-wrap">
            <button onClick={toggleSelectAllFiltered} className="text-xs font-semibold text-teal-600 hover:text-teal-700">
              {allFilteredSelected ? 'Deselect all' : `Select all ${sorted.length} matching filters`}
            </button>
            {isManager && sorted.length > 0 && (
              <button
                onClick={async () => {
                  await logAudit('data-management', 'delete_all_opened', 'policies', null, { count: sorted.length });
                  setShowDeleteAll(true);
                }}
                className="ml-auto text-xs font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete all
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function SortUp() {
  return <span className="text-[10px]">▲</span>;
}
function SortDown() {
  return <span className="text-[10px]">▼</span>;
}
