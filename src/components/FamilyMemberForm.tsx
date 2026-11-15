import { useState } from 'react';
import { X, User, Phone, Mail, Calendar } from 'lucide-react';
import type { FamilyMember, FamilyMemberInput, Relationship, Gender } from '@/types';

interface FamilyMemberFormProps {
  customerId: string;
  initial?: FamilyMember | null;
  onSave: (data: FamilyMemberInput) => Promise<{ error: string | null }>;
  onCancel: () => void;
}

export default function FamilyMemberForm({ customerId, initial, onSave, onCancel }: FamilyMemberFormProps) {
  const [formData, setFormData] = useState<FamilyMemberInput>({
    customer_id: customerId,
    first_name: initial?.first_name ?? '',
    last_name: initial?.last_name ?? '',
    relationship: initial?.relationship ?? 'spouse',
    gender: initial?.gender ?? null,
    date_of_birth: initial?.date_of_birth ?? '',
    occupation: initial?.occupation ?? '',
    annual_income: initial?.annual_income ?? null,
    phone: initial?.phone ?? '',
    email: initial?.email ?? '',
    notes: initial?.notes ?? '',
    dependent_status: initial?.dependent_status ?? false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (field: keyof FamilyMemberInput, value: string | number | boolean | null) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const data: FamilyMemberInput = {
      ...formData,
      date_of_birth: formData.date_of_birth || null,
      gender: (formData.gender as Gender) || null,
      occupation: formData.occupation || null,
      annual_income: formData.annual_income ? Number(formData.annual_income) : null,
      phone: formData.phone || null,
      email: formData.email || null,
      notes: formData.notes || null,
      dependent_status: formData.dependent_status ?? false,
    };

    const result = await onSave(data);
    if (result.error) {
      setError(result.error);
      setSaving(false);
    }
  };

  const inputClass = 'w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400';

  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-end lg:items-center justify-center overflow-y-auto">
      <div className="bg-white w-full lg:max-w-lg rounded-t-2xl lg:rounded-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <h2 className="font-bold text-slate-900 text-lg">
            {initial ? 'Edit Family Member' : 'Add Family Member'}
          </h2>
          <button onClick={onCancel} className="text-slate-400 hover:text-slate-600">
            <X className="w-6 h-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">First Name *</label>
              <input type="text" required value={formData.first_name}
                onChange={(e) => update('first_name', e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Last Name *</label>
              <input type="text" required value={formData.last_name}
                onChange={(e) => update('last_name', e.target.value)} className={inputClass} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Relationship *</label>
              <select value={formData.relationship}
                onChange={(e) => update('relationship', e.target.value as Relationship)} className={inputClass}>
                <option value="spouse">Spouse</option>
                <option value="son">Son</option>
                <option value="daughter">Daughter</option>
                <option value="father">Father</option>
                <option value="mother">Mother</option>
                <option value="brother">Brother</option>
                <option value="sister">Sister</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Gender</label>
              <select value={formData.gender ?? ''}
                onChange={(e) => update('gender', e.target.value || null)} className={inputClass}>
                <option value="">Select</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Date of Birth</label>
            <input type="date" value={formData.date_of_birth ?? ''}
              onChange={(e) => update('date_of_birth', e.target.value)} className={inputClass} />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Occupation</label>
              <input type="text" value={formData.occupation ?? ''}
                onChange={(e) => update('occupation', e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Annual Income</label>
              <input type="number" value={formData.annual_income ?? ''}
                onChange={(e) => update('annual_income', e.target.value ? Number(e.target.value) : null)}
                className={inputClass} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Phone</label>
              <input type="tel" value={formData.phone ?? ''}
                onChange={(e) => update('phone', e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Email</label>
              <input type="email" value={formData.email ?? ''}
                onChange={(e) => update('email', e.target.value)} className={inputClass} />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.dependent_status ?? false}
                onChange={(e) => update('dependent_status', e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <span className="text-sm font-medium text-slate-700">Dependent</span>
            </label>
            <span className="text-xs text-slate-400">Check if this family member is financially dependent on the customer</span>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Notes</label>
            <textarea value={formData.notes ?? ''} rows={2}
              onChange={(e) => update('notes', e.target.value)} className={`${inputClass} resize-none`} />
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{error}</div>
          )}

          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onCancel}
              className="flex-1 py-3 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50">
              Cancel
            </button>
            <button type="submit" disabled={saving}
              className="flex-1 py-3 rounded-xl bg-teal-600 text-white font-semibold text-sm hover:bg-teal-700 disabled:opacity-50">
              {saving ? 'Saving...' : initial ? 'Update' : 'Add Member'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
