import { useState } from 'react';
import { Plus, Pencil, Trash2, UserCheck, Phone, Mail, Calendar, Percent } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDate, getAge } from '@/lib/utils';
import type { Nominee, NomineeInput } from '@/types';
import ModalForm, { inputClass, FormField, FormActions, ErrorBanner } from '@/components/ModalForm';

interface NomineesSectionProps {
  customerId: string;
  nominees: Nominee[];
  onChanged: () => void;
}

export default function NomineesSection({ customerId, nominees, onChanged }: NomineesSectionProps) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Nominee | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Nominee | null>(null);

  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleteError(null);
    const { error } = await supabase.from('nominees').delete().eq('id', confirmDelete.id);
    if (error) {
      setDeleteError('Could not delete this nominee. Please try again.');
      return;
    }
    setConfirmDelete(null);
    onChanged();
  };

  const totalPercentage = nominees.reduce((sum, n) => sum + n.percentage, 0);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="flex items-center justify-between p-5 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-teal-600" />
          <h3 className="text-sm font-bold text-slate-900">Nominees</h3>
          <span className="bg-slate-100 text-slate-600 text-xs font-bold px-2 py-0.5 rounded-full">{nominees.length}</span>
          {nominees.length > 0 && (
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${totalPercentage === 100 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {totalPercentage}% allocated
            </span>
          )}
        </div>
        <button
          onClick={() => { setEditing(null); setShowForm(true); }}
          className="flex items-center gap-1 text-sm font-semibold text-teal-600 hover:text-teal-700"
        >
          <Plus className="w-4 h-4" /> Add
        </button>
      </div>

      {nominees.length === 0 ? (
        <div className="p-8 text-center">
          <UserCheck className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No nominees added yet</p>
        </div>
      ) : (
        <div className="divide-y divide-slate-50">
          {nominees.map((nominee) => (
            <div key={nominee.id} className="flex items-center gap-4 p-4 hover:bg-slate-50 transition-colors group">
              <div className="w-10 h-10 rounded-full bg-teal-100 text-teal-700 flex items-center justify-center text-sm font-semibold flex-shrink-0">
                {nominee.name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900 text-sm truncate">{nominee.name}</p>
                <p className="text-slate-500 text-xs flex items-center gap-2 flex-wrap">
                  <span className="capitalize">{nominee.relationship}</span>
                  {nominee.date_of_birth && <span className="flex items-center gap-0.5"><Calendar className="w-3 h-3" />{getAge(nominee.date_of_birth)} yrs</span>}
                  {nominee.phone && <span className="flex items-center gap-0.5"><Phone className="w-3 h-3" />{nominee.phone}</span>}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <span className="text-sm font-bold text-teal-600 flex items-center gap-0.5">
                  <Percent className="w-3.5 h-3.5" />{nominee.percentage}
                </span>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={() => { setEditing(nominee); setShowForm(true); }}
                    className="p-2 rounded-lg hover:bg-slate-200 text-slate-500"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setConfirmDelete(nominee)}
                    className="p-2 rounded-lg hover:bg-rose-100 text-rose-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <NomineeForm
          customerId={customerId}
          initial={editing}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={() => { setShowForm(false); setEditing(null); onChanged(); }}
        />
      )}

      {confirmDelete && (
        <ConfirmDelete
          name={confirmDelete.name}
          onCancel={() => { setConfirmDelete(null); setDeleteError(null); }}
          onConfirm={handleDelete}
        />
      )}
      {deleteError && (
        <div className="mx-5 mb-4 bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{deleteError}</div>
      )}
    </div>
  );
}

function NomineeForm({ customerId, initial, onClose, onSaved }: {
  customerId: string;
  initial: Nominee | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [data, setData] = useState<NomineeInput>({
    customer_id: customerId,
    name: initial?.name ?? '',
    relationship: initial?.relationship ?? '',
    date_of_birth: initial?.date_of_birth ?? '',
    percentage: initial?.percentage ?? 100,
    phone: initial?.phone ?? '',
    email: initial?.email ?? '',
    address: initial?.address ?? '',
    notes: initial?.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (field: keyof NomineeInput, value: string | number | null) => {
    setData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const payload: NomineeInput = {
      ...data,
      date_of_birth: data.date_of_birth || null,
      phone: data.phone || null,
      email: data.email || null,
      address: data.address || null,
      notes: data.notes || null,
      percentage: Number(data.percentage),
    };
    const result = initial
      ? await supabase.from('nominees').update(payload).eq('id', initial.id)
      : await supabase.from('nominees').insert(payload);
    if (result.error) {
      setError('Could not save this nominee. Please try again.');
      setSaving(false);
    } else {
      onSaved();
    }
  };

  return (
    <ModalForm title={initial ? 'Edit Nominee' : 'Add Nominee'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <FormField label="Nominee Name" required>
          <input type="text" required value={data.name} onChange={(e) => update('name', e.target.value)} className={inputClass} />
        </FormField>
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Relationship" required>
            <input type="text" required value={data.relationship} onChange={(e) => update('relationship', e.target.value)} placeholder="e.g. Spouse, Son" className={inputClass} />
          </FormField>
          <FormField label="Percentage" required>
            <input type="number" required min={0} max={100} value={data.percentage} onChange={(e) => update('percentage', Number(e.target.value))} className={inputClass} />
          </FormField>
        </div>
        <FormField label="Date of Birth">
          <input type="date" value={data.date_of_birth ?? ''} onChange={(e) => update('date_of_birth', e.target.value)} className={inputClass} />
        </FormField>
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Phone">
            <input type="tel" value={data.phone ?? ''} onChange={(e) => update('phone', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Email">
            <input type="email" value={data.email ?? ''} onChange={(e) => update('email', e.target.value)} className={inputClass} />
          </FormField>
        </div>
        <FormField label="Address">
          <textarea value={data.address ?? ''} rows={2} onChange={(e) => update('address', e.target.value)} className={`${inputClass} resize-none`} />
        </FormField>
        <FormField label="Notes">
          <textarea value={data.notes ?? ''} rows={2} onChange={(e) => update('notes', e.target.value)} className={`${inputClass} resize-none`} />
        </FormField>
        <ErrorBanner error={error} />
        <FormActions onCancel={onClose} onSave={() => undefined} saving={saving} saveLabel={initial ? 'Update' : 'Add Nominee'} />
      </form>
    </ModalForm>
  );
}

export function ConfirmDelete({ name, onCancel, onConfirm }: { name: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div className="fixed inset-0 bg-slate-900/60 z-[60] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-6 max-w-sm w-full">
        <div className="w-12 h-12 rounded-full bg-rose-100 flex items-center justify-center mx-auto mb-4">
          <Trash2 className="w-6 h-6 text-rose-600" />
        </div>
        <h3 className="text-lg font-bold text-slate-900 text-center">Delete?</h3>
        <p className="text-slate-500 text-sm text-center mt-2">
          Are you sure you want to delete "{name}"? This cannot be undone.
        </p>
        <div className="flex gap-3 mt-6">
          <button onClick={onCancel} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50">Cancel</button>
          <button onClick={onConfirm} className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white font-semibold text-sm hover:bg-rose-700">Delete</button>
        </div>
      </div>
    </div>
  );
}
