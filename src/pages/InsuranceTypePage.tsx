import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, HeartPulse, ShieldCheck, Car, FileText, Search, IndianRupee, Calendar } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatINR, formatDate } from '@/lib/utils';
import { daysUntil } from '@/lib/renewalMessages';
import type { Policy, PolicyType, PremiumFrequency, Customer } from '@/types';
import ModalForm, { inputClass, FormField, FormActions, ErrorBanner } from '@/components/ModalForm';
import CustomerPicker from '@/components/CustomerPicker';
import { useAuth } from '@/context/AuthContext';

const TYPE_ICONS = { life: HeartPulse, health: ShieldCheck, motor: Car, general: FileText } as const;
const TYPE_TITLES: Record<PolicyType, string> = {
  life: 'Life Insurance', health: 'Health Insurance', motor: 'Motor Insurance', general: 'General Insurance',
};
const TYPE_EMPTY: Record<PolicyType, string> = {
  life: 'term plans, endowment and ULIP policies',
  health: 'mediclaim and family floater policies',
  motor: 'car, bike and commercial vehicle policies',
  general: 'travel, fire, marine and other policies',
};

interface TypePolicyRow extends Policy {
  customers: { id: string; first_name: string; last_name: string; phone: string } | null;
}

interface FormState {
  customer_id: string;
  insurer: string;
  policy_number: string;
  product_name: string;
  premium: string;
  coverage_amount: string;
  premium_frequency: string;
  start_date: string;
  expiry_date: string;
  status: string;
  notes: string;
}

const EMPTY: FormState = {
  customer_id: '', insurer: '', policy_number: '', product_name: '', premium: '',
  coverage_amount: '', premium_frequency: 'yearly', start_date: '', expiry_date: '',
  status: 'active', notes: '',
};

export default function InsuranceTypePage({ policyType }: { policyType: PolicyType }) {
  const Icon = TYPE_ICONS[policyType];
  const [rows, setRows] = useState<TypePolicyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<TypePolicyRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('policies')
      .select('*, customers(id, first_name, last_name, phone)')
      .eq('policy_type', policyType)
      .order('expiry_date', { ascending: true, nullsFirst: false })
      .limit(500);
    if (err) setError('Could not load policies. Please try again.');
    else setRows((data ?? []) as unknown as TypePolicyRow[]);
    setLoading(false);
  }, [policyType]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    if (!search) return rows;
    const q = search.toLowerCase();
    return rows.filter((r) => {
      const name = r.customers ? `${r.customers.first_name} ${r.customers.last_name}`.toLowerCase() : '';
      return r.policy_number.toLowerCase().includes(q) || r.insurer.toLowerCase().includes(q) || name.includes(q);
    });
  }, [rows, search]);

  const stats = useMemo(() => ({
    count: filtered.length,
    premium: filtered.reduce((s, p) => s + (p.premium ?? 0), 0),
    expiring: filtered.filter((p) => p.status === 'active' && p.expiry_date && (daysUntil(p.expiry_date) ?? 999) <= 30).length,
  }), [filtered]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
            <Icon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">{TYPE_TITLES[policyType]}</h2>
            <p className="text-sm text-slate-500 mt-0.5">{TYPE_EMPTY[policyType]}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button onClick={() => { setEditing(null); setShowForm(true); }}
            className="flex items-center gap-1.5 bg-teal-600 text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-teal-700 transition-colors">
            <Plus className="w-4 h-4" /> Add Policy
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Policies</p>
          <p className="text-lg font-bold text-slate-900">{stats.count}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Total Premium</p>
          <p className="text-lg font-bold text-slate-900">{formatINR(stats.premium)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Expiring in 30d</p>
          <p className="text-lg font-bold text-amber-600">{stats.expiring}</p>
        </div>
      </div>

      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
        <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by policy number, insurer or customer..."
          className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400" />
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading policies...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <Icon className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No {TYPE_TITLES[policyType].toLowerCase()} policies yet.</p>
          <p className="text-slate-400 text-xs mt-1">Click Add Policy to record the first one.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((p) => {
            const days = p.expiry_date ? daysUntil(p.expiry_date) : null;
            const dueSoon = p.status === 'active' && days != null && days <= 30;
            return (
              <button key={p.id} onClick={() => { setEditing(p); setShowForm(true); }}
                className="w-full bg-white rounded-xl border border-slate-200 p-4 hover:shadow-md hover:border-slate-300 transition-all text-left">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 text-sm">
                      {p.customers ? `${p.customers.first_name} ${p.customers.last_name}` : 'Unknown customer'}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{p.insurer}{p.product_name ? ` · ${p.product_name}` : ''} · {p.policy_number}</p>
                  </div>
                  <div className="text-right text-xs flex-shrink-0">
                    <p className="flex items-center gap-1 justify-end text-slate-900 font-medium"><IndianRupee className="w-3 h-3" />{formatINR(p.premium)}{p.premium_frequency ? <span className="text-slate-400 font-normal"> / {p.premium_frequency.replace('_', '-')}</span> : null}</p>
                    {p.expiry_date && (
                      <p className="flex items-center gap-1 justify-end mt-0.5 text-slate-600">
                        <Calendar className="w-3 h-3" />{formatDate(p.expiry_date)}
                        {dueSoon && <span className={`font-semibold ${days! < 0 ? 'text-rose-600' : 'text-amber-600'}`}>{days! < 0 ? `(${Math.abs(days!)}d overdue)` : `(${days}d left)`}</span>}
                      </p>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {showForm && (
        <TypePolicyForm
          policyType={policyType}
          initial={editing}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={() => { setShowForm(false); setEditing(null); load(); }}
        />
      )}
    </div>
  );
}

function TypePolicyForm({ policyType, initial, onClose, onSaved }: {
  policyType: PolicyType; initial: TypePolicyRow | null; onClose: () => void; onSaved: () => void;
}) {
  const { user } = useAuth();
  const [customerId, setCustomerId] = useState<string | null>(initial?.customer_id ?? null);
  const [customerLabel, setCustomerLabel] = useState(initial?.customers ? `${initial.customers.first_name} ${initial.customers.last_name}` : '');
  const [data, setData] = useState<FormState>(initial ? {
    customer_id: initial.customer_id,
    insurer: initial.insurer,
    policy_number: initial.policy_number,
    product_name: initial.product_name ?? '',
    premium: initial.premium?.toString() ?? '',
    coverage_amount: initial.coverage_amount?.toString() ?? initial.sum_assured?.toString() ?? '',
    premium_frequency: initial.premium_frequency ?? 'yearly',
    start_date: initial.start_date ?? '',
    expiry_date: initial.expiry_date ?? '',
    status: initial.status,
    notes: initial.notes ?? '',
  } : EMPTY);
  const [showPicker, setShowPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (field: keyof FormState, value: string) => setData((prev) => ({ ...prev, [field]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) { setError('Please select a customer.'); return; }
    if (!user) { setError('You must be signed in.'); return; }
    setSaving(true);
    setError(null);
    const payload = {
      customer_id: customerId,
      policy_type: policyType,
      insurer: data.insurer.trim(),
      policy_number: data.policy_number.trim(),
      product_name: data.product_name.trim() || null,
      premium: data.premium ? Number(data.premium) : null,
      coverage_amount: data.coverage_amount ? Number(data.coverage_amount) : null,
      premium_frequency: (data.premium_frequency || null) as PremiumFrequency | null,
      start_date: data.start_date || null,
      expiry_date: data.expiry_date || null,
      status: data.status as 'active' | 'expired' | 'pending' | 'lapsed' | 'cancelled',
      notes: data.notes.trim() || null,
    };
    const result = initial
      ? await supabase.from('policies').update(payload).eq('id', initial.id)
      : await supabase.from('policies').insert(payload);
    if (result.error) { setError('Could not save this policy. Please try again.'); setSaving(false); return; }
    onSaved();
  };

  return (
    <ModalForm title={`${initial ? 'Edit' : 'Add'} ${TYPE_TITLES[policyType]} Policy`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <FormField label="Customer" required>
          <button type="button" onClick={() => setShowPicker(true)}
            className="w-full text-left px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 outline-none text-sm text-slate-900 bg-white hover:border-teal-300 transition-colors">
            {customerLabel || <span className="text-slate-400">Select a customer...</span>}
          </button>
        </FormField>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Insurer" required>
            <input type="text" required value={data.insurer} onChange={(e) => update('insurer', e.target.value)} placeholder="e.g. LIC" className={inputClass} />
          </FormField>
          <FormField label="Policy Number" required>
            <input type="text" required value={data.policy_number} onChange={(e) => update('policy_number', e.target.value)} className={inputClass} />
          </FormField>
        </div>
        <FormField label="Product Name">
          <input type="text" value={data.product_name} onChange={(e) => update('product_name', e.target.value)} placeholder="e.g. Jeevan Anand" className={inputClass} />
        </FormField>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Premium (INR)">
            <input type="number" min="0" value={data.premium} onChange={(e) => update('premium', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Coverage / Sum Assured (INR)">
            <input type="number" min="0" value={data.coverage_amount} onChange={(e) => update('coverage_amount', e.target.value)} className={inputClass} />
          </FormField>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Premium Frequency">
            <select value={data.premium_frequency} onChange={(e) => update('premium_frequency', e.target.value)} className={inputClass}>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="half_yearly">Half-yearly</option>
              <option value="yearly">Yearly</option>
              <option value="single">Single</option>
            </select>
          </FormField>
          <FormField label="Status">
            <select value={data.status} onChange={(e) => update('status', e.target.value)} className={inputClass}>
              <option value="active">Active</option>
              <option value="pending">Pending</option>
              <option value="expired">Expired</option>
              <option value="lapsed">Lapsed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </FormField>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Start Date">
            <input type="date" value={data.start_date} onChange={(e) => update('start_date', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Renewal Due Date">
            <input type="date" value={data.expiry_date} onChange={(e) => update('expiry_date', e.target.value)} className={inputClass} />
          </FormField>
        </div>
        <FormField label="Notes">
          <textarea value={data.notes} rows={2} onChange={(e) => update('notes', e.target.value)} className={`${inputClass} resize-none`} />
        </FormField>
        <ErrorBanner error={error} />
        <FormActions onCancel={onClose} onSave={() => undefined} saving={saving} saveLabel={initial ? 'Update Policy' : 'Add Policy'} />
      </form>
      {showPicker && (
        <CustomerPicker title="Select Customer"
          onSelect={(c: Customer) => { setCustomerId(c.id); setCustomerLabel(`${c.first_name} ${c.last_name}`); setShowPicker(false); }}
          onClose={() => setShowPicker(false)} />
      )}
    </ModalForm>
  );
}
