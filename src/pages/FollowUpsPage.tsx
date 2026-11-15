import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, PhoneCall, Calendar, CheckCircle2, Trash2, Pencil } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDate } from '@/lib/utils';
import { daysUntil } from '@/lib/renewalMessages';
import type { Activity, ActivityInput, ActivityType, Customer } from '@/types';
import ModalForm, { inputClass, FormField, FormActions, ErrorBanner } from '@/components/ModalForm';
import CustomerPicker from '@/components/CustomerPicker';
import { ConfirmDelete } from '@/components/NomineesSection';
import { useAuth } from '@/context/AuthContext';

const TYPE_META: Record<ActivityType, { label: string; color: string }> = {
  call: { label: 'Call', color: 'bg-teal-50 text-teal-600' },
  meeting: { label: 'Meeting', color: 'bg-blue-50 text-blue-600' },
  whatsapp: { label: 'WhatsApp', color: 'bg-emerald-50 text-emerald-600' },
  email: { label: 'Email', color: 'bg-amber-50 text-amber-600' },
  note: { label: 'Note', color: 'bg-slate-100 text-slate-600' },
  visit: { label: 'Visit', color: 'bg-rose-50 text-rose-600' },
};

type Tab = 'upcoming' | 'today' | 'overdue' | 'done' | 'all';

interface FollowUpRow extends Activity {
  customers: { id: string; first_name: string; last_name: string; phone: string } | null;
}

const TABS: { key: Tab; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'done', label: 'Completed' },
  { key: 'all', label: 'All' },
];

function classify(row: FollowUpRow): Tab | 'none' {
  if (!row.next_follow_up) return 'none';
  const days = daysUntil(row.next_follow_up) ?? 999;
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  return 'upcoming';
}

export default function FollowUpsPage() {
  const [rows, setRows] = useState<FollowUpRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('today');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<FollowUpRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<FollowUpRow | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('activities')
      .select('*, customers(id, first_name, last_name, phone)')
      .not('next_follow_up', 'is', null)
      .order('next_follow_up', { ascending: true })
      .limit(500);
    if (err) setError('Could not load follow-ups. Please try again.');
    else setRows((data ?? []) as unknown as FollowUpRow[]);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const counts = useMemo(() => {
    const c: Record<'today' | 'upcoming' | 'overdue', number> = { today: 0, upcoming: 0, overdue: 0 };
    rows.forEach((r) => { const k = classify(r); if (k === 'today' || k === 'upcoming' || k === 'overdue') c[k as 'today' | 'upcoming' | 'overdue']++; });
    return c;
  }, [rows]);

  const filtered = useMemo(() => {
    if (tab === 'all') return rows;
    return rows.filter((r) => classify(r) === tab);
  }, [rows, tab]);

  const markDone = async (row: FollowUpRow) => {
    setCompleting(row.id);
    const { error: err } = await supabase.from('activities').update({ next_follow_up: null }).eq('id', row.id);
    if (err) setDeleteError('Could not mark this follow-up as done. Please try again.');
    setCompleting(null);
    load();
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleteError(null);
    const { error: err } = await supabase.from('activities').delete().eq('id', confirmDelete.id);
    if (err) { setDeleteError('Could not delete this follow-up. Please try again.'); return; }
    setConfirmDelete(null);
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Follow-ups</h2>
          <p className="text-sm text-slate-500 mt-0.5">Scheduled tasks and reminders from your activity log</p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button onClick={() => { setEditing(null); setShowForm(true); }}
            className="flex items-center gap-1.5 bg-teal-600 text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-teal-700 transition-colors">
            <Plus className="w-4 h-4" /> New Follow-up
          </button>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {TABS.map(({ key, label }) => (
          <button key={key} onClick={() => setTab(key)}
            className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${tab === key ? 'bg-teal-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            {label}{key !== 'all' && counts[key as 'today' | 'upcoming' | 'overdue'] > 0 ? ` (${counts[key as 'today' | 'upcoming' | 'overdue']})` : ''}
          </button>
        ))}
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>}
      {deleteError && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{deleteError}</div>}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading follow-ups...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <PhoneCall className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">Nothing scheduled here.</p>
          <p className="text-slate-400 text-xs mt-1">Log an activity with a follow-up date, or create one directly.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((r) => {
            const meta = TYPE_META[r.activity_type];
            const days = daysUntil(r.next_follow_up) ?? 0;
            const overdue = days < 0;
            const isToday = days === 0;
            return (
              <div key={r.id} className="bg-white rounded-xl border border-slate-200 p-4 hover:shadow-md transition-all group">
                <div className="flex items-start gap-3">
                  <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${meta.color}`}>
                    <Calendar className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-slate-900 text-sm">
                        {r.customers ? `${r.customers.first_name} ${r.customers.last_name}` : 'Unknown customer'}
                      </p>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{meta.label}</span>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${overdue ? 'bg-rose-50 text-rose-700' : isToday ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700'}`}>
                        {overdue ? `${Math.abs(days)}d overdue` : isToday ? 'Today' : formatDate(r.next_follow_up)}
                      </span>
                    </div>
                    {r.title && <p className="text-sm text-slate-900 mt-1 font-medium">{r.title}</p>}
                    {r.description && <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{r.description}</p>}
                    {r.customers?.phone && <p className="text-xs text-slate-400 mt-1">{r.customers.phone}</p>}
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button onClick={() => markDone(r)} disabled={completing === r.id}
                      title="Mark as done"
                      className="p-2 rounded-lg hover:bg-emerald-50 text-emerald-600 disabled:opacity-50">
                      <CheckCircle2 className="w-4 h-4" />
                    </button>
                    <button onClick={() => { setEditing(r); setShowForm(true); }} title="Edit"
                      className="p-2 rounded-lg hover:bg-slate-100 text-slate-500">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => setConfirmDelete(r)} title="Delete"
                      className="p-2 rounded-lg hover:bg-rose-50 text-rose-500">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showForm && (
        <FollowUpForm
          initial={editing}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={() => { setShowForm(false); setEditing(null); load(); }}
        />
      )}
      {confirmDelete && (
        <ConfirmDelete
          name={confirmDelete.title ?? 'this follow-up'}
          onCancel={() => { setConfirmDelete(null); setDeleteError(null); }}
          onConfirm={handleDelete}
        />
      )}
    </div>
  );
}

function FollowUpForm({ initial, onClose, onSaved }: {
  initial: FollowUpRow | null; onClose: () => void; onSaved: () => void;
}) {
  const { user } = useAuth();
  const [customerId, setCustomerId] = useState<string | null>(initial?.customer_id ?? null);
  const [customerLabel, setCustomerLabel] = useState(initial?.customers ? `${initial.customers.first_name} ${initial.customers.last_name}` : '');
  const [data, setData] = useState<ActivityInput>({
    customer_id: initial?.customer_id ?? '',
    activity_type: initial?.activity_type ?? 'call',
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    next_follow_up: initial?.next_follow_up ?? '',
    outcome: initial?.outcome ?? '',
  });
  const [showPicker, setShowPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (field: keyof ActivityInput, value: string | null) => setData((prev) => ({ ...prev, [field]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) { setError('Please select a customer.'); return; }
    if (!data.next_follow_up) { setError('Please choose a follow-up date.'); return; }
    if (!user) { setError('You must be signed in.'); return; }
    setSaving(true);
    setError(null);
    const payload: ActivityInput = {
      ...data,
      customer_id: customerId,
      title: data.title || null,
      description: data.description || null,
      outcome: data.outcome || null,
    };
    const result = initial
      ? await supabase.from('activities').update(payload).eq('id', initial.id)
      : await supabase.from('activities').insert(payload);
    if (result.error) { setError('Could not save this follow-up. Please try again.'); setSaving(false); return; }
    onSaved();
  };

  return (
    <ModalForm title={initial ? 'Edit Follow-up' : 'New Follow-up'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <FormField label="Customer" required>
          <button type="button" onClick={() => setShowPicker(true)}
            className="w-full text-left px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 outline-none text-sm text-slate-900 bg-white hover:border-teal-300 transition-colors">
            {customerLabel || <span className="text-slate-400">Select a customer...</span>}
          </button>
        </FormField>
        <FormField label="Type" required>
          <select value={data.activity_type} onChange={(e) => update('activity_type', e.target.value as ActivityType)} className={inputClass}>
            {(Object.keys(TYPE_META) as ActivityType[]).map((t) => (
              <option key={t} value={t}>{TYPE_META[t].label}</option>
            ))}
          </select>
        </FormField>
        <FormField label="Title">
          <input type="text" value={data.title ?? ''} onChange={(e) => update('title', e.target.value)} placeholder="e.g. Discuss renewal" className={inputClass} />
        </FormField>
        <FormField label="Description">
          <textarea value={data.description ?? ''} rows={2} onChange={(e) => update('description', e.target.value)} className={`${inputClass} resize-none`} />
        </FormField>
        <FormField label="Follow-up Date" required>
          <input type="date" required value={data.next_follow_up ?? ''} onChange={(e) => update('next_follow_up', e.target.value)} className={inputClass} />
        </FormField>
        <ErrorBanner error={error} />
        <FormActions onCancel={onClose} onSave={() => undefined} saving={saving} saveLabel={initial ? 'Update' : 'Schedule'} />
      </form>
      {showPicker && <CustomerPicker title="Select Customer" onSelect={(c: Customer) => { setCustomerId(c.id); setCustomerLabel(`${c.first_name} ${c.last_name}`); setShowPicker(false); }} onClose={() => setShowPicker(false)} />}
    </ModalForm>
  );
}
