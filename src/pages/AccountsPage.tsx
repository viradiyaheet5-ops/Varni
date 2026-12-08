import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, Trash2, Pencil, ArrowDownCircle, ArrowUpCircle, TrendingUp, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatINR, formatDate } from '@/lib/utils';
import type { Customer, PaymentMethod, Transaction, TransactionType } from '@/types';
import ModalForm, { inputClass, FormField, FormActions, ErrorBanner } from '@/components/ModalForm';
import CustomerPicker from '@/components/CustomerPicker';
import { ConfirmDelete } from '@/components/NomineesSection';
import { useAuth } from '@/context/AuthContext';

const INCOME_CATEGORIES = ['Commission', 'New Business', 'Renewal Payout', 'Consulting', 'Referral', 'Other Income'];
const EXPENSE_CATEGORIES = ['Office', 'Travel', 'Marketing', 'Telephone & Internet', 'Licence & Training', 'Rent', 'Professional Fees', 'Other Expense'];
const PAYMENT_METHODS: { key: PaymentMethod; label: string }[] = [
  { key: 'cash', label: 'Cash' },
  { key: 'bank_transfer', label: 'Bank Transfer' },
  { key: 'upi', label: 'UPI' },
  { key: 'cheque', label: 'Cheque' },
  { key: 'card', label: 'Card' },
  { key: 'other', label: 'Other' },
];
const METHOD_LABELS: Record<string, string> = Object.fromEntries(PAYMENT_METHODS.map((m) => [m.key, m.label]));

interface TransactionRow extends Transaction {
  customers: { first_name: string; last_name: string } | null;
}

interface TxnFormState {
  type: TransactionType;
  category: string;
  amount: string;
  transaction_date: string;
  payment_method: string;
  reference: string;
  description: string;
}

const today = () => new Date().toISOString().split('T')[0];

const EMPTY_FORM: TxnFormState = {
  type: 'income', category: 'Commission', amount: '', transaction_date: '',
  payment_method: 'cash', reference: '', description: '',
};

export default function AccountsPage() {
  const { user } = useAuth();
  const [rows, setRows] = useState<TransactionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TransactionType | 'all'>('all');
  const [monthFilter, setMonthFilter] = useState<string>(nowMonth());
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<TransactionRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<TransactionRow | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function nowMonth() {
    return new Date().toISOString().slice(0, 7);
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('transactions')
      .select('*, customers(first_name, last_name)')
      .order('transaction_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1000);
    if (err) setError('Could not load transactions. Please try again.');
    else setRows((data ?? []) as unknown as TransactionRow[]);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const months = useMemo(() => {
    const set = new Set<string>(rows.map((r) => r.transaction_date?.slice(0, 7)).filter(Boolean) as string[]);
    set.add(nowMonth());
    return Array.from(set).sort().reverse();
  }, [rows]);

  const monthRows = useMemo(() => rows.filter((r) => r.transaction_date?.slice(0, 7) === monthFilter), [rows, monthFilter]);

  const filtered = useMemo(() => monthRows.filter((r) => {
    if (typeFilter !== 'all' && r.type !== typeFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      const name = r.customers ? `${r.customers.first_name} ${r.customers.last_name}`.toLowerCase() : '';
      if (!r.category.toLowerCase().includes(q) && !(r.reference ?? '').toLowerCase().includes(q) && !(r.description ?? '').toLowerCase().includes(q) && !name.includes(q)) return false;
    }
    return true;
  }), [monthRows, typeFilter, search]);

  const summary = useMemo(() => {
    const income = monthRows.reduce((s, r) => s + (r.type === 'income' ? r.amount : 0), 0);
    const expense = monthRows.reduce((s, r) => s + (r.type === 'expense' ? r.amount : 0), 0);
    return { income, expense, profit: income - expense };
  }, [monthRows]);

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of filtered) {
      const key = `${r.type}:${r.category}`;
      map.set(key, (map.get(key) ?? 0) + r.amount);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [filtered]);

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleteError(null);
    const { error: err } = await supabase.from('transactions').delete().eq('id', confirmDelete.id);
    if (err) { setDeleteError('Could not delete this transaction. Please try again.'); return; }
    setConfirmDelete(null);
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Accounts</h2>
          <p className="text-sm text-slate-500 mt-0.5">Business income, expenses and monthly profit</p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button onClick={() => { setEditing(null); setShowForm(true); }}
            className="flex items-center gap-1.5 bg-teal-600 text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-teal-700 transition-colors">
            <Plus className="w-4 h-4" /> Add Transaction
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Income</p>
          <p className="text-lg font-bold text-emerald-600">{formatINR(summary.income)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Expenses</p>
          <p className="text-lg font-bold text-rose-600">{formatINR(summary.expense)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500 flex items-center justify-center gap-1"><TrendingUp className="w-3 h-3" />Profit / Loss</p>
          <p className={`text-lg font-bold ${summary.profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{formatINR(summary.profit)}</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by category, reference, description or customer..."
            className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400" />
        </div>
        <select value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}
          className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm">
          {months.map((m) => (
            <option key={m} value={m}>{new Date(m + '-01').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</option>
          ))}
        </select>
        <div className="flex gap-2">
          {(['all', 'income', 'expense'] as const).map((t) => (
            <button key={t} onClick={() => setTypeFilter(t)}
              className={`px-4 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap transition-colors ${typeFilter === t ? 'bg-teal-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
              {t === 'all' ? 'All' : t === 'income' ? 'Income' : 'Expense'}
            </button>
          ))}
        </div>
      </div>

      {byCategory.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <h3 className="text-sm font-bold text-slate-900 mb-2">By Category</h3>
          <div className="flex flex-wrap gap-2">
            {byCategory.map(([key, amt]) => {
              const [type, cat] = key.split(':');
              return (
                <span key={key} className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full ${type === 'income' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                  {cat}: {formatINR(amt)}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>}
      {deleteError && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{deleteError}</div>}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading transactions...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <ArrowDownCircle className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No transactions for this month.</p>
          <p className="text-slate-400 text-xs mt-1">Record your first income or expense above.</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          {filtered.map((r) => (
            <div key={r.id} className="p-4 flex items-start gap-3 group">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${r.type === 'income' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                {r.type === 'income' ? <ArrowDownCircle className="w-4 h-4" /> : <ArrowUpCircle className="w-4 h-4" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-slate-900 text-sm">{r.category}</p>
                  {r.payment_method && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{METHOD_LABELS[r.payment_method] ?? r.payment_method}</span>}
                </div>
                {r.description && <p className="text-xs text-slate-600 mt-0.5">{r.description}</p>}
                <p className="text-xs text-slate-400 mt-0.5">
                  {formatDate(r.transaction_date)}
                  {r.reference ? ` · Ref: ${r.reference}` : ''}
                  {r.customers ? ` · ${r.customers.first_name} ${r.customers.last_name}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <p className={`text-sm font-bold ${r.type === 'income' ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {r.type === 'income' ? '+' : '-'}{formatINR(r.amount)}
                </p>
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
        <TransactionForm
          initial={editing}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={() => { setShowForm(false); setEditing(null); load(); }}
        />
      )}
      {confirmDelete && (
        <ConfirmDelete name={`${confirmDelete.type} of ${formatINR(confirmDelete.amount)} (${confirmDelete.category})`}
          onCancel={() => { setConfirmDelete(null); setDeleteError(null); }}
          onConfirm={handleDelete} />
      )}
    </div>
  );
}

function TransactionForm({ initial, onClose, onSaved }: {
  initial: TransactionRow | null; onClose: () => void; onSaved: () => void;
}) {
  const { user } = useAuth();
  const [customerId, setCustomerId] = useState<string | null>(initial?.customer_id ?? null);
  const [customerLabel, setCustomerLabel] = useState(initial?.customers ? `${initial.customers.first_name} ${initial.customers.last_name}` : '');
  const [data, setData] = useState<TxnFormState>(initial ? {
    type: initial.type,
    category: initial.category,
    amount: initial.amount?.toString() ?? '',
    transaction_date: initial.transaction_date ?? '',
    payment_method: initial.payment_method ?? '',
    reference: initial.reference ?? '',
    description: initial.description ?? '',
  } : EMPTY_FORM);
  const [showPicker, setShowPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (field: keyof TxnFormState, value: string) => {
    setData((prev) => {
      if (field === 'type') {
        const nextType = value as TransactionType;
        const keepCat = nextType === 'income' ? INCOME_CATEGORIES.includes(prev.category) : EXPENSE_CATEGORIES.includes(prev.category);
        return { ...prev, type: nextType, category: keepCat ? prev.category : nextType === 'income' ? 'Commission' : 'Office' };
      }
      return { ...prev, [field]: value };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) { setError('You must be signed in.'); return; }
    const amt = Number(data.amount);
    if (!data.amount || Number.isNaN(amt) || amt <= 0) { setError('Please enter a valid amount greater than zero.'); return; }
    if (!data.category) { setError('Please choose a category.'); return; }
    if (!data.transaction_date) { setError('Please choose a date.'); return; }
    setSaving(true);
    setError(null);
    const payload = {
      type: data.type,
      category: data.category,
      amount: amt,
      transaction_date: data.transaction_date,
      payment_method: data.payment_method || null,
      reference: data.reference.trim() || null,
      description: data.description.trim() || null,
      customer_id: customerId,
    };
    const result = initial
      ? await supabase.from('transactions').update(payload).eq('id', initial.id)
      : await supabase.from('transactions').insert(payload);
    if (result.error) { setError('Could not save this transaction. Please try again.'); setSaving(false); return; }
    onSaved();
  };

  const categories = data.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  return (
    <ModalForm title={initial ? 'Edit Transaction' : 'Add Transaction'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {(['income', 'expense'] as const).map((t) => (
            <button key={t} type="button" onClick={() => update('type', t)}
              className={`py-3 rounded-xl text-sm font-semibold border transition-colors ${data.type === t
                ? t === 'income' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-rose-600 text-white border-rose-600'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
              {t === 'income' ? 'Income' : 'Expense'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Category" required>
            <select value={data.category} onChange={(e) => update('category', e.target.value)} className={inputClass}>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </FormField>
          <FormField label="Amount (INR)" required>
            <input type="number" min="0.01" step="0.01" required value={data.amount} onChange={(e) => update('amount', e.target.value)} className={inputClass} />
          </FormField>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Date" required>
            <input type="date" required value={data.transaction_date} onChange={(e) => update('transaction_date', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Payment Method">
            <select value={data.payment_method} onChange={(e) => update('payment_method', e.target.value)} className={inputClass}>
              <option value="">Select</option>
              {PAYMENT_METHODS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </FormField>
        </div>
        <FormField label="Reference">
          <input type="text" value={data.reference} onChange={(e) => update('reference', e.target.value)} placeholder="Cheque no / UTR / invoice ref" className={inputClass} />
        </FormField>
        <FormField label="Customer (optional)">
          <button type="button" onClick={() => setShowPicker(true)}
            className="w-full text-left px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 outline-none text-sm text-slate-900 bg-white hover:border-teal-300 transition-colors">
            {customerLabel || <span className="text-slate-400">No customer linked</span>}
          </button>
        </FormField>
        <FormField label="Description">
          <textarea value={data.description} rows={2} onChange={(e) => update('description', e.target.value)} className={`${inputClass} resize-none`} />
        </FormField>
        <ErrorBanner error={error} />
        <FormActions onCancel={onClose} onSave={() => undefined} saving={saving} saveLabel={initial ? 'Update Transaction' : 'Add Transaction'} />
      </form>
      {showPicker && <CustomerPicker title="Link Customer" onSelect={(c: Customer) => { setCustomerId(c.id); setCustomerLabel(`${c.first_name} ${c.last_name}`); setShowPicker(false); }} onClose={() => setShowPicker(false)} />}
    </ModalForm>
  );
}
