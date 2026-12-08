import { useState, useEffect, useCallback } from 'react';
import {
  Scale, Plus, X, Trash2, Pencil, Check, AlertCircle, Loader2,
  ShieldCheck, HeartPulse, Car, FileText, ChevronDown,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { logAudit } from '@/lib/ai';
import { formatINR } from '@/lib/utils';
import type { InsuranceProduct, InsuranceProductInput, PolicyType } from '@/types';

const TYPE_ICONS: Record<PolicyType, typeof ShieldCheck> = {
  life: HeartPulse, health: ShieldCheck, motor: Car, general: FileText,
};

const TYPE_LABELS: Record<PolicyType, string> = {
  life: 'Life', health: 'Health', motor: 'Motor', general: 'General',
};

const COMPARISON_FIELDS: { key: keyof InsuranceProduct; label: string }[] = [
  { key: 'premium_min', label: 'Premium (min)' },
  { key: 'premium_max', label: 'Premium (max)' },
  { key: 'payment_frequency', label: 'Payment frequency' },
  { key: 'sum_insured_min', label: 'Sum insured (min)' },
  { key: 'sum_insured_max', label: 'Sum insured (max)' },
  { key: 'waiting_period', label: 'Waiting period' },
  { key: 'room_rent_limit', label: 'Room rent limit' },
  { key: 'copayment', label: 'Co-payment' },
  { key: 'deductibles', label: 'Deductibles' },
  { key: 'exclusions', label: 'Exclusions' },
  { key: 'riders_addons', label: 'Riders & add-ons' },
  { key: 'claim_settlement_ratio', label: 'Claim settlement ratio' },
  { key: 'claim_source', label: 'Claim source' },
  { key: 'claim_reporting_period', label: 'Claim reporting period' },
  { key: 'policy_conditions', label: 'Policy conditions' },
  { key: 'coverage_details', label: 'Coverage details' },
];

function fieldValue(p: InsuranceProduct, key: keyof InsuranceProduct): string {
  const val = p[key];
  if (val == null || val === '') return '-';
  if (key === 'premium_min' || key === 'premium_max' || key === 'sum_insured_min' || key === 'sum_insured_max') {
    return formatINR(val as number);
  }
  return String(val);
}

export default function ComparePolicies() {
  const { user } = useAuth();
  const [products, setProducts] = useState<InsuranceProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<InsuranceProduct | null>(null);
  const [typeFilter, setTypeFilter] = useState<PolicyType | 'all'>('all');
  const [compareIds, setCompareIds] = useState<Set<string>>(new Set());
  const [showCompare, setShowCompare] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    let q = supabase.from('insurance_products').select('*').eq('agent_id', user!.id).order('created_at', { ascending: false });
    if (typeFilter !== 'all') q = q.eq('product_type', typeFilter);
    const { data, error: err } = await q;
    if (err) setError('Could not load products.');
    else setProducts(data as InsuranceProduct[]);
    setLoading(false);
  }, [user, typeFilter]);

  useEffect(() => { load(); }, [load]);

  const handleSave = async (input: InsuranceProductInput, id?: string) => {
    if (id) {
      const { error: err } = await supabase.from('insurance_products').update(input).eq('id', id);
      if (err) return { error: 'Could not save changes.' };
      await logAudit('compare', 'update_product', 'insurance_products', id);
    } else {
      const { error: err } = await supabase.from('insurance_products').insert({ ...input, agent_id: user!.id });
      if (err) return { error: 'Could not add product.' };
      await logAudit('compare', 'add_product', 'insurance_products');
    }
    setShowForm(false);
    setEditing(null);
    load();
    return { error: null };
  };

  const handleDelete = async (p: InsuranceProduct) => {
    if (!confirm(`Delete ${p.product_name}?`)) return;
    const { error: err } = await supabase.from('insurance_products').delete().eq('id', p.id);
    if (err) { setError('Could not delete.'); return; }
    await logAudit('compare', 'delete_product', 'insurance_products', p.id);
    load();
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < 4) next.add(id);
      return next;
    });
  };

  const compareProducts = products.filter((p) => compareIds.has(p.id));
  const maxCompare = 4;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0a1f44] flex items-center justify-center flex-shrink-0">
            <Scale className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">Compare Policies</h2>
            <p className="text-sm text-slate-500">Side-by-side insurer product comparison</p>
          </div>
        </div>
        <button onClick={() => { setEditing(null); setShowForm(true); }}
          className="flex items-center gap-1.5 bg-[#0a1f44] text-white font-semibold text-sm px-3 py-2 rounded-xl hover:bg-[#0f2956]">
          <Plus className="w-4 h-4" /> <span className="hidden sm:inline">Add Product</span>
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Filter */}
      <div className="flex gap-2 overflow-x-auto">
        {(['all', 'life', 'health', 'motor', 'general'] as const).map((t) => (
          <button key={t} onClick={() => setTypeFilter(t)}
            className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap ${typeFilter === t ? 'bg-[#0a1f44] text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            {t === 'all' ? 'All types' : TYPE_LABELS[t]}
          </button>
        ))}
      </div>

      {/* Compare bar */}
      {compareIds.size > 0 && (
        <div className="sticky top-0 z-20 bg-white border border-amber-200 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-sm">
          <p className="text-sm font-semibold text-slate-900">{compareIds.size} selected for comparison (max {maxCompare})</p>
          <div className="flex gap-2">
            <button onClick={() => setShowCompare(true)} disabled={compareIds.size < 2}
              className="py-2 px-4 rounded-xl bg-[#0a1f44] text-white text-sm font-semibold hover:bg-[#0f2956] disabled:opacity-50">
              Compare
            </button>
            <button onClick={() => setCompareIds(new Set())}
              className="py-2 px-3 rounded-xl border border-slate-200 text-sm text-slate-600 hover:bg-slate-50">Clear</button>
          </div>
        </div>
      )}

      {/* Product list */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-amber-200 border-t-amber-500 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading products...</p>
        </div>
      ) : products.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <Scale className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="font-semibold text-slate-900">No products added yet</h3>
          <p className="text-slate-500 text-sm mt-1">Add insurer products to start comparing policies.</p>
          <button onClick={() => { setEditing(null); setShowForm(true); }}
            className="mt-4 inline-flex items-center gap-1.5 bg-[#0a1f44] text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-[#0f2956]">
            <Plus className="w-4 h-4" /> Add Product
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {products.map((p) => {
            const Icon = TYPE_ICONS[p.product_type];
            const isSelected = compareIds.has(p.id);
            return (
              <div key={p.id} className={`bg-white rounded-2xl border p-4 transition-colors ${isSelected ? 'border-amber-400' : 'border-slate-200'}`}>
                <div className="flex items-start gap-3">
                  <button onClick={() => toggleCompare(p.id)} disabled={!isSelected && compareIds.size >= maxCompare}
                    className={`mt-0.5 w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 ${isSelected ? 'bg-amber-400 border-amber-400' : 'border-slate-300 hover:border-amber-400'} disabled:opacity-40`}>
                    {isSelected && <Check className="w-3.5 h-3.5 text-slate-900" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-slate-900 text-sm truncate">{p.product_name}</p>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#0a1f44]/10 text-[#0a1f44] flex items-center gap-1">
                        <Icon className="w-3 h-3" /> {TYPE_LABELS[p.product_type]}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{p.insurer}</p>
                    <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-600 flex-wrap">
                      {p.premium_min != null && <span>Premium from {formatINR(p.premium_min)}</span>}
                      {p.claim_settlement_ratio && <span>Claim: {p.claim_settlement_ratio}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button onClick={() => { setEditing(p); setShowForm(true); }} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500"><Pencil className="w-4 h-4" /></button>
                    <button onClick={() => handleDelete(p)} className="p-2 rounded-lg hover:bg-rose-50 text-rose-500"><Trash2 className="w-4 h-4" /></button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Comparison modal */}
      {showCompare && compareProducts.length >= 2 && (
        <ComparisonModal products={compareProducts} onClose={() => setShowCompare(false)} />
      )}

      {/* Product form */}
      {showForm && (
        <ProductForm initial={editing} onSave={handleSave} onCancel={() => { setShowForm(false); setEditing(null); }} />
      )}
    </div>
  );
}

function ComparisonModal({ products, onClose }: { products: InsuranceProduct[]; onClose: () => void }) {
  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-end lg:items-center justify-center overflow-y-auto">
      <div className="bg-white w-full lg:max-w-5xl rounded-t-2xl lg:rounded-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <h2 className="font-bold text-slate-900 text-lg">Policy Comparison</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X className="w-6 h-6" /></button>
        </div>
        <div className="p-5">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="text-left py-3 pr-4 font-semibold text-slate-500 text-xs uppercase tracking-wider sticky left-0 bg-white">Attribute</th>
                  {products.map((p) => (
                    <th key={p.id} className="text-left py-3 px-4 font-bold text-slate-900 min-w-[180px]">
                      <p className="text-xs text-[#0a1f44] font-semibold uppercase">{TYPE_LABELS[p.product_type]}</p>
                      <p className="truncate">{p.product_name}</p>
                      <p className="text-xs font-normal text-slate-500">{p.insurer}</p>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {COMPARISON_FIELDS.map((field) => (
                  <tr key={String(field.key)} className="border-b border-slate-50">
                    <td className="py-3 pr-4 font-medium text-slate-600 text-xs uppercase tracking-wide sticky left-0 bg-white">{field.label}</td>
                    {products.map((p) => (
                      <td key={p.id} className="py-3 px-4 text-slate-700">{fieldValue(p, field.key)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 p-4 bg-amber-50 rounded-xl text-sm text-amber-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <p>This comparison presents factual product attributes side by side. It does not recommend any plan as "best." Verify all details with the insurer's official policy document before advising customers.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProductForm({ initial, onSave, onCancel }: {
  initial: InsuranceProduct | null;
  onSave: (input: InsuranceProductInput, id?: string) => Promise<{ error: string | null }>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<InsuranceProductInput>({
    product_type: initial?.product_type ?? 'health',
    insurer: initial?.insurer ?? '',
    product_name: initial?.product_name ?? '',
    premium_min: initial?.premium_min ?? null,
    premium_max: initial?.premium_max ?? null,
    payment_frequency: initial?.payment_frequency ?? null,
    sum_insured_min: initial?.sum_insured_min ?? null,
    sum_insured_max: initial?.sum_insured_max ?? null,
    coverage_details: initial?.coverage_details ?? null,
    waiting_period: initial?.waiting_period ?? null,
    room_rent_limit: initial?.room_rent_limit ?? null,
    copayment: initial?.copayment ?? null,
    deductibles: initial?.deductibles ?? null,
    exclusions: initial?.exclusions ?? null,
    riders_addons: initial?.riders_addons ?? null,
    claim_settlement_ratio: initial?.claim_settlement_ratio ?? null,
    claim_source: initial?.claim_source ?? null,
    claim_reporting_period: initial?.claim_reporting_period ?? null,
    policy_conditions: initial?.policy_conditions ?? null,
    notes: initial?.notes ?? null,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof InsuranceProductInput>(key: K, value: InsuranceProductInput[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const result = await onSave(form, initial?.id);
    if (result.error) {
      setError(result.error);
      setSaving(false);
    }
  };

  const inputClass = 'w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm text-slate-900';
  const labelClass = 'block text-xs font-medium text-slate-600 mb-1.5';

  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-end lg:items-center justify-center overflow-y-auto">
      <div className="bg-white w-full lg:max-w-2xl rounded-t-2xl lg:rounded-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <h2 className="font-bold text-slate-900 text-lg">{initial ? 'Edit Product' : 'Add Product'}</h2>
          <button onClick={onCancel} className="text-slate-400 hover:text-slate-600"><X className="w-6 h-6" /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Product type</label>
              <select value={form.product_type} onChange={(e) => set('product_type', e.target.value as PolicyType)} className={inputClass}>
                <option value="life">Life</option><option value="health">Health</option><option value="motor">Motor</option><option value="general">General</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Insurer</label>
              <input value={form.insurer} onChange={(e) => set('insurer', e.target.value)} required className={inputClass} />
            </div>
          </div>
          <div>
            <label className={labelClass}>Product name</label>
            <input value={form.product_name} onChange={(e) => set('product_name', e.target.value)} required className={inputClass} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Premium min (Rs)</label>
              <input type="number" value={form.premium_min ?? ''} onChange={(e) => set('premium_min', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Premium max (Rs)</label>
              <input type="number" value={form.premium_max ?? ''} onChange={(e) => set('premium_max', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Sum insured min (Rs)</label>
              <input type="number" value={form.sum_insured_min ?? ''} onChange={(e) => set('sum_insured_min', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Sum insured max (Rs)</label>
              <input type="number" value={form.sum_insured_max ?? ''} onChange={(e) => set('sum_insured_max', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
            </div>
          </div>
          <div>
            <label className={labelClass}>Payment frequency</label>
            <input value={form.payment_frequency ?? ''} onChange={(e) => set('payment_frequency', e.target.value || null)} placeholder="e.g. Yearly, Monthly" className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Coverage details</label>
            <textarea value={form.coverage_details ?? ''} onChange={(e) => set('coverage_details', e.target.value || null)} rows={2} className={inputClass} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Waiting period</label>
              <input value={form.waiting_period ?? ''} onChange={(e) => set('waiting_period', e.target.value || null)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Room rent limit</label>
              <input value={form.room_rent_limit ?? ''} onChange={(e) => set('room_rent_limit', e.target.value || null)} className={inputClass} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Co-payment</label>
              <input value={form.copayment ?? ''} onChange={(e) => set('copayment', e.target.value || null)} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Deductibles</label>
              <input value={form.deductibles ?? ''} onChange={(e) => set('deductibles', e.target.value || null)} className={inputClass} />
            </div>
          </div>
          <div>
            <label className={labelClass}>Exclusions</label>
            <textarea value={form.exclusions ?? ''} onChange={(e) => set('exclusions', e.target.value || null)} rows={2} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Riders & add-ons</label>
            <textarea value={form.riders_addons ?? ''} onChange={(e) => set('riders_addons', e.target.value || null)} rows={2} className={inputClass} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelClass}>Claim settlement ratio</label>
              <input value={form.claim_settlement_ratio ?? ''} onChange={(e) => set('claim_settlement_ratio', e.target.value || null)} placeholder="e.g. 92.4%" className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Claim source</label>
              <input value={form.claim_source ?? ''} onChange={(e) => set('claim_source', e.target.value || null)} placeholder="e.g. IRDAI report" className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Reporting period</label>
              <input value={form.claim_reporting_period ?? ''} onChange={(e) => set('claim_reporting_period', e.target.value || null)} placeholder="e.g. 2023-24" className={inputClass} />
            </div>
          </div>
          <div>
            <label className={labelClass}>Policy conditions</label>
            <textarea value={form.policy_conditions ?? ''} onChange={(e) => set('policy_conditions', e.target.value || null)} rows={2} className={inputClass} />
          </div>
          {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">{error}</div>}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onCancel} className="flex-1 py-3 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={saving} className="flex-1 py-3 rounded-xl bg-[#0a1f44] text-white font-semibold text-sm hover:bg-[#0f2956] disabled:opacity-50">
              {saving ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
