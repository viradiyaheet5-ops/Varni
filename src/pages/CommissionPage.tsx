import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, Wallet, Percent, Search, CheckCircle2, Circle, Trash2, Pencil } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatINR } from '@/lib/utils';
import type { Commission, CommissionRate, Customer } from '@/types';
import ModalForm, { inputClass, FormField, FormActions, ErrorBanner } from '@/components/ModalForm';
import CustomerPicker from '@/components/CustomerPicker';
import { ConfirmDelete } from '@/components/NomineesSection';
import { useAuth } from '@/context/AuthContext';

interface CommissionRow extends Commission {
  customers: { first_name: string; last_name: string } | null;
}

interface CommissionFormState {
  insurer: string;
  policy_number: string;
  period: string;
  entry_month: string;
  rate_percent: string;
  expected_amount: string;
  commission_amount: string;
  gst_amount: string;
  tds_amount: string;
  net_amount: string;
  paid: boolean;
  paid_date: string;
  unique_ref: string;
  notes: string;
}

const PRODUCT_TYPES = ['life', 'health', 'motor', 'general', 'other'];
const nowMonth = () => new Date().toISOString().slice(0, 7);

const EMPTY_FORM: CommissionFormState = {
  insurer: '', policy_number: '', period: '', entry_month: '', rate_percent: '',
  expected_amount: '', commission_amount: '', gst_amount: '', tds_amount: '',
  net_amount: '', paid: false, paid_date: '', unique_ref: '', notes: '',
};

export default function CommissionPage() {
  const { user } = useAuth();
  const [rows, setRows] = useState<CommissionRow[]>([]);
  const [rates, setRates] = useState<CommissionRate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'entries' | 'summary' | 'rates'>('entries');
  const [yearFilter, setYearFilter] = useState<string>(String(new Date().getFullYear()));
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<CommissionRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CommissionRow | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [comRes, rateRes] = await Promise.all([
      supabase
        .from('commissions')
        .select('*, customers(first_name, last_name)')
        .order('entry_month', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1000),
      supabase.from('commission_rates').select('*').order('insurer'),
    ]);
    if (comRes.error) setError('Could not load commissions. Please try again.');
    else setRows((comRes.data ?? []) as unknown as CommissionRow[]);
    if (rateRes.error) setError('Could not load commission rates. Please try again.');
    else setRates(rateRes.data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const years = useMemo(() => {
    const set = new Set<string>(rows.map((r) => r.entry_month?.slice(0, 4) ?? String(new Date().getFullYear())));
    set.add(String(new Date().getFullYear()));
    return Array.from(set).sort().reverse();
  }, [rows]);

  const filtered = useMemo(() => rows.filter((r) => {
    if (r.entry_month?.slice(0, 4) !== yearFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      const name = r.customers ? `${r.customers.first_name} ${r.customers.last_name}`.toLowerCase() : '';
      if (!(r.policy_number ?? '').toLowerCase().includes(q) && !(r.insurer ?? '').toLowerCase().includes(q) && !name.includes(q)) return false;
    }
    return true;
  }), [rows, search, yearFilter]);

  const stats = useMemo(() => {
    const expected = filtered.reduce((s, r) => s + (r.expected_amount ?? 0), 0);
    const earned = filtered.reduce((s, r) => s + (r.commission_amount ?? 0), 0);
    const received = filtered.filter((r) => r.paid).reduce((s, r) => s + (r.commission_amount ?? 0), 0);
    const pending = earned - received;
    return { expected, earned, received, pending };
  }, [filtered]);

  const monthly = useMemo(() => {
    const map = new Map<string, { expected: number; earned: number; received: number; pending: number }>();
    for (const r of filtered) {
      const m = r.entry_month?.slice(0, 7) ?? 'unknown';
      const cur = map.get(m) ?? { expected: 0, earned: 0, received: 0, pending: 0 };
      cur.expected += r.expected_amount ?? 0;
      cur.earned += r.commission_amount ?? 0;
      cur.received += r.paid ? r.commission_amount ?? 0 : 0;
      cur.pending = cur.earned - cur.received;
      map.set(m, cur);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [filtered]);

  const byInsurer = useMemo(() => {
    const map = new Map<string, { earned: number; received: number; pending: number; count: number }>();
    for (const r of filtered) {
      const key = r.insurer ?? 'Unknown';
      const cur = map.get(key) ?? { earned: 0, received: 0, pending: 0, count: 0 };
      cur.earned += r.commission_amount ?? 0;
      cur.received += r.paid ? r.commission_amount ?? 0 : 0;
      cur.pending = cur.earned - cur.received;
      cur.count += 1;
      map.set(key, cur);
    }
    return Array.from(map.entries()).sort((a, b) => b[1].earned - a[1].earned);
  }, [filtered]);

  const togglePaid = async (row: CommissionRow) => {
    setActionError(null);
    const { error: err } = await supabase.from('commissions').update({
      paid: !row.paid,
      paid_date: row.paid ? null : new Date().toISOString().split('T')[0],
    }).eq('id', row.id);
    if (err) { setActionError('Could not update payment status. Please try again.'); return; }
    load();
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleteError(null);
    const { error: err } = await supabase.from('commissions').delete().eq('id', confirmDelete.id);
    if (err) { setDeleteError('Could not delete this entry. Please try again.'); return; }
    setConfirmDelete(null);
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Commission</h2>
          <p className="text-sm text-slate-500 mt-0.5">Track expected, earned and received commission per policy</p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button onClick={() => { setEditing(null); setShowForm(true); }}
            className="flex items-center gap-1.5 bg-teal-600 text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-teal-700 transition-colors">
            <Plus className="w-4 h-4" /> Add Entry
          </button>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {([['entries', 'Entries'], ['summary', 'Summary'], ['rates', 'Rates']] as const).map(([k, label]) => (
          <button key={k} onClick={() => setView(k)}
            className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${view === k ? 'bg-teal-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            {label}
          </button>
        ))}
      </div>

      {view === 'summary' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label="Expected" value={stats.expected} color="text-slate-900" />
            <StatCard label="Earned" value={stats.earned} color="text-blue-600" />
            <StatCard label="Received" value={stats.received} color="text-emerald-600" />
            <StatCard label="Pending" value={stats.pending} color="text-amber-600" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 mb-2">Monthly Summary — {yearFilter}</h3>
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {monthly.length === 0 ? (
                <p className="p-6 text-sm text-slate-400 text-center">No commission recorded for {yearFilter}.</p>
              ) : monthly.map(([month, m]) => (
                <div key={month} className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                  <p className="font-semibold text-slate-900">{new Date(month + '-01').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</p>
                  <p className="text-right sm:text-left">Earned <span className="font-medium text-slate-900">{formatINR(m.earned)}</span></p>
                  <p className="text-right sm:text-left">Received <span className="font-medium text-emerald-600">{formatINR(m.received)}</span></p>
                  <p className="text-right sm:text-left">Pending <span className={`font-medium ${m.pending > 0 ? 'text-amber-600' : 'text-slate-400'}`}>{formatINR(m.pending)}</span></p>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 mb-2">By Insurer</h3>
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {byInsurer.length === 0 ? (
                <p className="p-6 text-sm text-slate-400 text-center">No data.</p>
              ) : byInsurer.map(([insurer, s]) => (
                <div key={insurer} className="p-4 flex items-center justify-between gap-3 text-sm flex-wrap">
                  <div>
                    <p className="font-semibold text-slate-900">{insurer}</p>
                    <p className="text-xs text-slate-400">{s.count} {s.count === 1 ? 'entry' : 'entries'}</p>
                  </div>
                  <div className="text-right text-xs flex gap-4">
                    <div><p className="text-slate-400">Earned</p><p className="font-medium text-slate-900">{formatINR(s.earned)}</p></div>
                    <div><p className="text-slate-400">Received</p><p className="font-medium text-emerald-600">{formatINR(s.received)}</p></div>
                    <div><p className="text-slate-400">Pending</p><p className={`font-medium ${s.pending > 0 ? 'text-amber-600' : 'text-slate-400'}`}>{formatINR(s.pending)}</p></div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : view === 'rates' ? (
        <RatesManager rates={rates} onChanged={load} />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label="Expected" value={stats.expected} color="text-slate-900" />
            <StatCard label="Earned" value={stats.earned} color="text-blue-600" />
            <StatCard label="Received" value={stats.received} color="text-emerald-600" />
            <StatCard label="Pending" value={stats.pending} color="text-amber-600" />
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
              <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by policy number, insurer or customer..."
                className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400" />
            </div>
            <select value={yearFilter} onChange={(e) => setYearFilter(e.target.value)}
              className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm">
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>

          {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>}
          {actionError && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{actionError}</div>}

          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
              <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
              <p className="text-slate-400 text-sm mt-3">Loading commissions...</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
              <Wallet className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-slate-500 text-sm">No commission entries for {yearFilter}.</p>
              <p className="text-slate-400 text-xs mt-1">Add an entry manually, or import from Excel.</p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
              {filtered.map((r) => (
                <div key={r.id} className="p-4 flex items-start gap-3 group">
                  <button onClick={() => togglePaid(r)} title={r.paid ? 'Mark as pending' : 'Mark as received'}
                    className="mt-0.5 flex-shrink-0 text-emerald-500 hover:text-emerald-600">
                    {r.paid ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5 text-slate-300" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-slate-900 text-sm">{r.policy_number ?? 'No policy #'}</p>
                      {r.insurer && <span className="text-xs text-slate-500">{r.insurer}</span>}
                      {r.period && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{r.period}</span>}
                    </div>
                    {r.customers && <p className="text-xs text-teal-700 mt-0.5">{r.customers.first_name} {r.customers.last_name}</p>}
                    <p className="text-xs text-slate-400 mt-0.5">
                      {new Date(r.entry_month + '-01').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}
                      {r.rate_percent != null ? ` · ${r.rate_percent}%` : ''}
                      {r.paid && r.paid_date ? ` · paid ${new Date(r.paid_date).toLocaleDateString('en-IN')}` : r.paid ? ' · paid' : ''}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className={`text-sm font-bold ${r.paid ? 'text-emerald-600' : 'text-slate-900'}`}>{formatINR(r.commission_amount)}</p>
                    {r.expected_amount != null && r.commission_amount != null && r.expected_amount !== r.commission_amount && (
                      <p className="text-xs text-amber-600">of {formatINR(r.expected_amount)} expected</p>
                    )}
                    {r.net_amount != null && r.net_amount !== r.commission_amount && (
                      <p className="text-xs text-slate-400">net {formatINR(r.net_amount)}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button onClick={() => { setEditing(r); setShowForm(true); }} title="Edit"
                      className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => setConfirmDelete(r)} title="Delete"
                      className="p-2 rounded-lg hover:bg-rose-50 text-rose-500 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {showForm && (
        <CommissionForm
          initial={editing}
          rates={rates}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={() => { setShowForm(false); setEditing(null); load(); }}
        />
      )}
      {confirmDelete && (
        <ConfirmDelete name={`commission entry for ${confirmDelete.policy_number ?? confirmDelete.insurer ?? 'policy'}`}
          onCancel={() => { setConfirmDelete(null); setDeleteError(null); }}
          onConfirm={handleDelete} />
      )}
    </div>
  );
}

function StatCard({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-lg font-bold ${color}`}>{formatINR(value)}</p>
    </div>
  );
}

function RatesManager({ rates, onChanged }: { rates: CommissionRate[]; onChanged: () => void }) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<CommissionRate | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CommissionRate | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setError(null);
    const { error: err } = await supabase.from('commission_rates').delete().eq('id', confirmDelete.id);
    if (err) { setError('Could not delete this rate. Please try again.'); return; }
    setConfirmDelete(null);
    onChanged();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-500">Default commission rates per insurer and product type. Applied automatically when you add a commission entry.</p>
        <button onClick={() => { setEditing(null); setShowForm(true); }}
          className="flex items-center gap-1.5 bg-teal-600 text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-teal-700 transition-colors flex-shrink-0">
          <Percent className="w-4 h-4" /> Add Rate
        </button>
      </div>
      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>}
      {rates.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <Percent className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No rates configured yet.</p>
          <p className="text-slate-400 text-xs mt-1">Add a rate (e.g. LIC / life / 25%) to pre-fill commission entries.</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          {rates.map((r) => (
            <div key={r.id} className="p-4 flex items-center justify-between gap-3 group">
              <div>
                <p className="font-semibold text-slate-900 text-sm">{r.insurer} <span className="text-slate-400 font-normal">·</span> <span className="capitalize text-slate-600">{r.product_type}</span></p>
                {r.notes && <p className="text-xs text-slate-400 mt-0.5">{r.notes}</p>}
              </div>
              <div className="flex items-center gap-3 flex-shrink-0">
                <p className="text-lg font-bold text-teal-700">{r.rate_percent}%</p>
                <div className="flex items-center gap-1">
                  <button onClick={() => { setEditing(r); setShowForm(true); }} title="Edit"
                    className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => setConfirmDelete(r)} title="Delete"
                    className="p-2 rounded-lg hover:bg-rose-50 text-rose-500 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <RateForm
          initial={editing}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={() => { setShowForm(false); setEditing(null); onChanged(); }}
        />
      )}
      {confirmDelete && (
        <ConfirmDelete name={`${confirmDelete.insurer} ${confirmDelete.product_type} rate`}
          onCancel={() => { setConfirmDelete(null); setError(null); }}
          onConfirm={handleDelete} />
      )}
    </div>
  );
}

function RateForm({ initial, onClose, onSaved }: {
  initial: CommissionRate | null; onClose: () => void; onSaved: () => void;
}) {
  const [insurer, setInsurer] = useState(initial?.insurer ?? '');
  const [productType, setProductType] = useState(initial?.product_type ?? 'life');
  const [ratePercent, setRatePercent] = useState(initial?.rate_percent?.toString() ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!insurer.trim()) { setError('Please enter an insurer name.'); return; }
    const rate = Number(ratePercent);
    if (!ratePercent || Number.isNaN(rate) || rate < 0 || rate > 100) { setError('Rate must be between 0 and 100.'); return; }
    setSaving(true);
    setError(null);
    const payload = { insurer: insurer.trim(), product_type: productType, rate_percent: rate, notes: notes.trim() || null };
    const result = initial
      ? await supabase.from('commission_rates').update(payload).eq('id', initial.id)
      : await supabase.from('commission_rates').insert(payload);
    if (result.error) {
      setError(result.error.code === '23505'
        ? 'A rate for this insurer and product type already exists.'
        : 'Could not save this rate. Please try again.');
      setSaving(false);
      return;
    }
    onSaved();
  };

  return (
    <ModalForm title={initial ? 'Edit Rate' : 'Add Commission Rate'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Insurer" required>
            <input type="text" required value={insurer} onChange={(e) => setInsurer(e.target.value)} placeholder="e.g. LIC" className={inputClass} />
          </FormField>
          <FormField label="Product Type" required>
            <select value={productType} onChange={(e) => setProductType(e.target.value)} className={inputClass}>
              {PRODUCT_TYPES.map((t) => <option key={t} value={t} className="capitalize">{t}</option>)}
            </select>
          </FormField>
        </div>
        <FormField label="Rate (%)" required>
          <input type="number" min="0" max="100" step="0.01" required value={ratePercent} onChange={(e) => setRatePercent(e.target.value)} className={inputClass} />
        </FormField>
        <FormField label="Notes">
          <textarea value={notes} rows={2} onChange={(e) => setNotes(e.target.value)} className={`${inputClass} resize-none`} />
        </FormField>
        <ErrorBanner error={error} />
        <FormActions onCancel={onClose} onSave={() => undefined} saving={saving} saveLabel={initial ? 'Update Rate' : 'Add Rate'} />
      </form>
    </ModalForm>
  );
}

function CommissionForm({ initial, rates, onClose, onSaved }: {
  initial: CommissionRow | null; rates: CommissionRate[]; onClose: () => void; onSaved: () => void;
}) {
  const { user } = useAuth();
  const [customerId, setCustomerId] = useState<string | null>(initial?.customer_id ?? null);
  const [customerLabel, setCustomerLabel] = useState(initial?.customers ? `${initial.customers.first_name} ${initial.customers.last_name}` : '');
  const [data, setData] = useState<CommissionFormState>(initial ? {
    insurer: initial.insurer ?? '',
    policy_number: initial.policy_number ?? '',
    period: initial.period ?? '',
    entry_month: initial.entry_month?.slice(0, 7) ?? nowMonth(),
    rate_percent: initial.rate_percent?.toString() ?? '',
    expected_amount: initial.expected_amount?.toString() ?? '',
    commission_amount: initial.commission_amount?.toString() ?? '',
    gst_amount: initial.gst_amount?.toString() ?? '',
    tds_amount: initial.tds_amount?.toString() ?? '',
    net_amount: initial.net_amount?.toString() ?? '',
    paid: initial.paid,
    paid_date: initial.paid_date ?? '',
    unique_ref: initial.unique_ref ?? '',
    notes: initial.notes ?? '',
  } : EMPTY_FORM);
  const [showPicker, setShowPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (field: keyof CommissionFormState, value: string | boolean) => setData((prev) => ({ ...prev, [field]: value }));

  const applyRate = () => {
    const rate = Number(data.rate_percent);
    if (!rate) return;
    const base = data.commission_amount ? Number(data.commission_amount) : data.expected_amount ? Number(data.expected_amount) : 0;
    if (!base) return;
    const earned = (base * rate) / 100;
    update('commission_amount', earned.toFixed(2));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) { setError('You must be signed in.'); return; }
    if (!data.insurer.trim()) { setError('Please enter the insurance company.'); return; }
    if (!data.entry_month) { setError('Please choose the month for this entry.'); return; }
    const amounts = ['expected_amount', 'commission_amount', 'gst_amount', 'tds_amount', 'net_amount'] as const;
    for (const f of amounts) {
      if (data[f] && (Number.isNaN(Number(data[f])) || Number(data[f]) < 0)) {
        setError('Amounts must be valid positive numbers.');
        return;
      }
    }
    if (!data.commission_amount && !data.expected_amount) {
      setError('Enter at least an expected or an earned amount.');
      return;
    }
    setSaving(true);
    setError(null);
    const payload = {
      customer_id: customerId,
      insurer: data.insurer.trim(),
      policy_number: data.policy_number.trim() || null,
      period: data.period.trim() || null,
      entry_month: `${data.entry_month}-01`,
      rate_percent: data.rate_percent ? Number(data.rate_percent) : null,
      expected_amount: data.expected_amount ? Number(data.expected_amount) : null,
      commission_amount: data.commission_amount ? Number(data.commission_amount) : null,
      gst_amount: data.gst_amount ? Number(data.gst_amount) : null,
      tds_amount: data.tds_amount ? Number(data.tds_amount) : null,
      net_amount: data.net_amount ? Number(data.net_amount) : null,
      paid: data.paid,
      paid_date: data.paid ? (data.paid_date || new Date().toISOString().split('T')[0]) : null,
      unique_ref: data.unique_ref.trim() || null,
      notes: data.notes.trim() || null,
    };
    const result = initial
      ? await supabase.from('commissions').update(payload).eq('id', initial.id)
      : await supabase.from('commissions').insert(payload);
    if (result.error) {
      setError(result.error.code === '23505'
        ? 'A commission entry already exists for this policy, period and month (or the reference is already used). Duplicate entries are blocked.'
        : 'Could not save this entry. Please try again.');
      setSaving(false);
      return;
    }
    onSaved();
  };

  return (
    <ModalForm title={initial ? 'Edit Commission Entry' : 'Add Commission Entry'} onClose={onClose} maxWidth="lg:max-w-2xl">
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <FormField label="Customer (optional)">
          <button type="button" onClick={() => setShowPicker(true)}
            className="w-full text-left px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 outline-none text-sm text-slate-900 bg-white hover:border-teal-300 transition-colors">
            {customerLabel || <span className="text-slate-400">No customer selected</span>}
          </button>
        </FormField>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Insurer" required>
            <input type="text" required value={data.insurer} onChange={(e) => update('insurer', e.target.value)} placeholder="e.g. LIC" className={inputClass} />
          </FormField>
          <FormField label="Policy Number">
            <input type="text" value={data.policy_number} onChange={(e) => update('policy_number', e.target.value)} className={inputClass} />
          </FormField>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Period" required>
            <input type="text" required value={data.period} onChange={(e) => update('period', e.target.value)} placeholder="e.g. FY25-26 or Q1" className={inputClass} />
          </FormField>
          <FormField label="Month" required>
            <input type="month" required value={data.entry_month} onChange={(e) => update('entry_month', e.target.value)} className={inputClass} />
          </FormField>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <FormField label="Rate (%)">
            <div className="flex gap-2">
              <input type="number" min="0" max="100" step="0.01" value={data.rate_percent} onChange={(e) => update('rate_percent', e.target.value)} className={inputClass} />
              <button type="button" onClick={applyRate} title="Apply rate to amount"
                className="px-3 rounded-xl border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50 transition-colors flex-shrink-0">
                Apply
              </button>
            </div>
          </FormField>
          <FormField label="Expected (INR)">
            <input type="number" min="0" value={data.expected_amount} onChange={(e) => update('expected_amount', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Earned (INR)">
            <input type="number" min="0" value={data.commission_amount} onChange={(e) => update('commission_amount', e.target.value)} className={inputClass} />
          </FormField>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <FormField label="GST (INR)">
            <input type="number" min="0" value={data.gst_amount} onChange={(e) => update('gst_amount', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="TDS (INR)">
            <input type="number" min="0" value={data.tds_amount} onChange={(e) => update('tds_amount', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Net Payable (INR)">
            <input type="number" min="0" value={data.net_amount} onChange={(e) => update('net_amount', e.target.value)} className={inputClass} />
          </FormField>
        </div>
        <div className="flex items-center gap-6">
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" checked={data.paid} onChange={(e) => update('paid', e.target.checked)} className="w-4 h-4 accent-teal-600" />
            Commission received
          </label>
          {data.paid && (
            <div className="flex-1 max-w-44">
              <input type="date" value={data.paid_date} onChange={(e) => update('paid_date', e.target.value)} className={inputClass} />
            </div>
          )}
        </div>
        <FormField label="Reference (prevents duplicates)">
          <input type="text" value={data.unique_ref} onChange={(e) => update('unique_ref', e.target.value)} placeholder="e.g. insurer statement ref" className={inputClass} />
        </FormField>
        <FormField label="Notes">
          <textarea value={data.notes} rows={2} onChange={(e) => update('notes', e.target.value)} className={`${inputClass} resize-none`} />
        </FormField>
        <ErrorBanner error={error} />
        <FormActions onCancel={onClose} onSave={() => undefined} saving={saving} saveLabel={initial ? 'Update Entry' : 'Add Entry'} />
      </form>
      {showPicker && <CustomerPicker title="Link Customer" onSelect={(c: Customer) => { setCustomerId(c.id); setCustomerLabel(`${c.first_name} ${c.last_name}`); setShowPicker(false); }} onClose={() => setShowPicker(false)} />}
    </ModalForm>
  );
}
