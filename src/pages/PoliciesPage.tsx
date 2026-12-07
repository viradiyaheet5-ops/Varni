import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Shield, FileText, IndianRupee, Calendar, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatINR, formatDate } from '@/lib/utils';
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
const TYPES: (PolicyType | 'all')[] = ['all', 'life', 'health', 'motor', 'general'];
const STATUSES: (PolicyStatus | 'all')[] = ['all', 'active', 'pending', 'expired', 'lapsed', 'cancelled'];

interface PolicyRow extends Policy {
  customers: { id: string; first_name: string; last_name: string; phone: string } | null;
}

export default function PoliciesPage() {
  const [rows, setRows] = useState<PolicyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<PolicyType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<PolicyStatus | 'all'>('all');
  const [sortBy, setSortBy] = useState<'expiry' | 'premium' | 'name'>('expiry');
  const [sortAsc, setSortAsc] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('policies')
      .select('*, customers(id, first_name, last_name, phone)')
      .order('expiry_date', { ascending: true, nullsFirst: false })
      .limit(500);
    if (err) setError('Could not load policies. Please try again.');
    else setRows((data ?? []) as unknown as PolicyRow[]);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    let list = rows.filter((r) => {
      if (typeFilter !== 'all' && r.policy_type !== typeFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (search) {
        const q = search.toLowerCase();
        const name = r.customers ? `${r.customers.first_name} ${r.customers.last_name}`.toLowerCase() : '';
        if (!r.policy_number.toLowerCase().includes(q) && !r.insurer.toLowerCase().includes(q) && !name.includes(q)) return false;
      }
      return true;
    });
    list = [...list].sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'expiry') cmp = (a.expiry_date ?? '9999').localeCompare(b.expiry_date ?? '9999');
      else if (sortBy === 'premium') cmp = (a.premium ?? 0) - (b.premium ?? 0);
      else cmp = (a.customers?.first_name ?? '').localeCompare(b.customers?.first_name ?? '');
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [rows, search, typeFilter, statusFilter, sortBy, sortAsc]);

  const toggleSort = (key: 'expiry' | 'premium' | 'name') => {
    if (sortBy === key) setSortAsc(!sortAsc);
    else { setSortBy(key); setSortAsc(true); }
  };

  const totals = useMemo(() => ({
    premium: filtered.reduce((s, p) => s + (p.premium ?? 0), 0),
    coverage: filtered.reduce((s, p) => s + (p.coverage_amount ?? 0) + (p.sum_assured ?? 0), 0),
  }), [filtered]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Policies</h2>
          <p className="text-sm text-slate-500 mt-0.5">All policies across your customers</p>
        </div>
        <button onClick={load} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Refresh">
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
        <input
          type="text" value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by policy number, insurer or customer..."
          className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400"
        />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {TYPES.map((t) => (
          <button key={t} onClick={() => setTypeFilter(t)}
            className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap capitalize transition-colors ${typeFilter === t ? 'bg-teal-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            {t === 'all' ? 'All Types' : t}
          </button>
        ))}
      </div>
      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {STATUSES.map((s) => (
          <button key={s} onClick={() => setStatusFilter(s)}
            className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap capitalize transition-colors ${statusFilter === s ? 'bg-slate-800 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            {s === 'all' ? 'All Status' : s}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Policies</p>
          <p className="text-lg font-bold text-slate-900">{filtered.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Total Premium</p>
          <p className="text-lg font-bold text-slate-900">{formatINR(totals.premium)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Total Coverage</p>
          <p className="text-lg font-bold text-slate-900">{formatINR(totals.coverage)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Expiring in 30d</p>
          <p className="text-lg font-bold text-amber-600">
            {filtered.filter((p) => p.status === 'active' && p.expiry_date && (daysUntil(p.expiry_date) ?? 999) <= 30).length}
          </p>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading policies...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <Shield className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No policies match your filters.</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs text-slate-500 uppercase tracking-wide">
                  <th className="px-4 py-3 font-semibold cursor-pointer select-none" onClick={() => toggleSort('name')}>
                    <span className="flex items-center gap-1">Customer {sortBy === 'name' && (sortAsc ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}</span>
                  </th>
                  <th className="px-4 py-3 font-semibold">Policy</th>
                  <th className="px-4 py-3 font-semibold cursor-pointer select-none" onClick={() => toggleSort('premium')}>
                    <span className="flex items-center gap-1">Premium {sortBy === 'premium' && (sortAsc ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}</span>
                  </th>
                  <th className="px-4 py-3 font-semibold cursor-pointer select-none" onClick={() => toggleSort('expiry')}>
                    <span className="flex items-center gap-1">Renewal Due {sortBy === 'expiry' && (sortAsc ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}</span>
                  </th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p) => {
                  const days = p.expiry_date ? daysUntil(p.expiry_date) : null;
                  const dueSoon = p.status === 'active' && days != null && days <= 30;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50 transition-colors">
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
                        <span className="flex items-center gap-1 text-slate-900 font-medium"><IndianRupee className="w-3 h-3" />{formatINR(p.premium)}</span>
                        {p.premium_frequency && <span className="text-xs text-slate-400 capitalize">{p.premium_frequency.replace('_', '-')}</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span className="flex items-center gap-1 text-slate-900"><Calendar className="w-3 h-3 text-slate-400" />{p.expiry_date ? formatDate(p.expiry_date) : '—'}</span>
                        {dueSoon && <span className={`text-xs font-semibold ${days! < 0 ? 'text-rose-600' : 'text-amber-600'}`}>{days! < 0 ? `${Math.abs(days!)}d overdue` : `${days}d left`}</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full capitalize ${STATUS_COLORS[p.status]}`}>{p.status}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
