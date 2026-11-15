import { useState } from 'react';
import { X, User, Phone, Mail, MapPin, Briefcase, FileText, Tag } from 'lucide-react';
import type { Customer, CustomerInput, CustomerStatus, CustomerType, Gender } from '@/types';

interface CustomerFormProps {
  initial?: Customer | null;
  onSave: (data: CustomerInput) => Promise<{ error: string | null }>;
  onCancel: () => void;
}

const INDIA_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand',
  'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Delhi', 'Jammu and Kashmir',
  'Ladakh', 'Puducherry', 'Chandigarh', 'Andaman and Nicobar Islands',
  'Dadra and Nagar Haveli and Daman and Diu', 'Lakshadweep',
];

export default function CustomerForm({ initial, onSave, onCancel }: CustomerFormProps) {
  const [formData, setFormData] = useState<CustomerInput>({
    first_name: initial?.first_name ?? '',
    last_name: initial?.last_name ?? '',
    email: initial?.email ?? '',
    phone: initial?.phone ?? '',
    alt_phone: initial?.alt_phone ?? '',
    gender: initial?.gender ?? null,
    date_of_birth: initial?.date_of_birth ?? '',
    occupation: initial?.occupation ?? '',
    annual_income: initial?.annual_income ?? null,
    address_line1: initial?.address_line1 ?? '',
    address_line2: initial?.address_line2 ?? '',
    city: initial?.city ?? '',
    state: initial?.state ?? '',
    pincode: initial?.pincode ?? '',
    gst_number: initial?.gst_number ?? '',
    pan_number: initial?.pan_number ?? '',
    aadhaar_last4: initial?.aadhaar_last4 ?? '',
    customer_type: initial?.customer_type ?? 'individual',
    status: initial?.status ?? 'active',
    notes: initial?.notes ?? '',
    tags: initial?.tags ?? [],
    whatsapp_opt_out: initial?.whatsapp_opt_out ?? false,
  });
  const [tagInput, setTagInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (field: keyof CustomerInput, value: string | number | null | string[] | boolean) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const addTag = () => {
    const tag = tagInput.trim();
    if (tag && !formData.tags?.includes(tag)) {
      update('tags', [...(formData.tags ?? []), tag]);
      setTagInput('');
    }
  };

  const removeTag = (tag: string) => {
    update('tags', (formData.tags ?? []).filter((t) => t !== tag));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const data: CustomerInput = {
      ...formData,
      date_of_birth: formData.date_of_birth || null,
      email: formData.email || null,
      alt_phone: formData.alt_phone || null,
      occupation: formData.occupation || null,
      annual_income: formData.annual_income ? Number(formData.annual_income) : null,
      address_line1: formData.address_line1 || null,
      address_line2: formData.address_line2 || null,
      city: formData.city || null,
      state: formData.state || null,
      pincode: formData.pincode || null,
      gst_number: formData.gst_number || null,
      pan_number: formData.pan_number || null,
      aadhaar_last4: formData.aadhaar_last4 || null,
      notes: formData.notes || null,
    };

    const result = await onSave(data);
    if (result.error) {
      setError(result.error);
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-end lg:items-center justify-center overflow-y-auto">
      <div className="bg-white w-full lg:max-w-2xl rounded-t-2xl lg:rounded-2xl max-h-[95vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <h2 className="font-bold text-slate-900 text-lg">
            {initial ? 'Edit Customer' : 'Add New Customer'}
          </h2>
          <button onClick={onCancel} className="text-slate-400 hover:text-slate-600">
            <X className="w-6 h-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-6">
          {/* Customer type & status */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Customer Type</label>
              <select
                value={formData.customer_type}
                onChange={(e) => update('customer_type', e.target.value as CustomerType)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm"
              >
                <option value="individual">Individual</option>
                <option value="business">Business</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Status</label>
              <select
                value={formData.status}
                onChange={(e) => update('status', e.target.value as CustomerStatus)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm"
              >
                <option value="active">Active</option>
                <option value="lead">Lead</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          {/* Personal info */}
          <FormSection icon={User} title="Personal Information">
            <div className="grid grid-cols-2 gap-4">
              <FormField label="First Name" required>
                <input
                  type="text" required value={formData.first_name}
                  onChange={(e) => update('first_name', e.target.value)}
                  className={inputClass}
                />
              </FormField>
              <FormField label="Last Name" required>
                <input
                  type="text" required value={formData.last_name}
                  onChange={(e) => update('last_name', e.target.value)}
                  className={inputClass}
                />
              </FormField>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Gender">
                <select
                  value={formData.gender ?? ''}
                  onChange={(e) => update('gender', e.target.value || null)}
                  className={inputClass}
                >
                  <option value="">Select</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </FormField>
              <FormField label="Date of Birth">
                <input
                  type="date" value={formData.date_of_birth ?? ''}
                  onChange={(e) => update('date_of_birth', e.target.value)}
                  className={inputClass}
                />
              </FormField>
            </div>
          </FormSection>

          {/* Contact info */}
          <FormSection icon={Phone} title="Contact Information">
            <FormField label="Phone" required>
              <input
                type="tel" required value={formData.phone}
                onChange={(e) => update('phone', e.target.value)}
                placeholder="98765 43210"
                className={inputClass}
              />
            </FormField>
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Alt Phone">
                <input
                  type="tel" value={formData.alt_phone ?? ''}
                  onChange={(e) => update('alt_phone', e.target.value)}
                  className={inputClass}
                />
              </FormField>
              <FormField label="Email">
                <input
                  type="email" value={formData.email ?? ''}
                  onChange={(e) => update('email', e.target.value)}
                  className={inputClass}
                />
              </FormField>
            </div>
          </FormSection>

          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3.5 cursor-pointer">
            <input
              type="checkbox"
              checked={formData.whatsapp_opt_out ?? false}
              onChange={(e) => update('whatsapp_opt_out', e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-teal-600"
            />
            <span className="text-sm text-slate-700">
              <span className="font-semibold text-slate-900">Do not send WhatsApp messages</span>
              <span className="block text-xs text-slate-500 mt-0.5">Renewal messages are blocked for this customer. Tick this if they have asked not to be contacted on WhatsApp.</span>
            </span>
          </label>

          {/* Professional info */}
          <FormSection icon={Briefcase} title="Professional Details">
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Occupation">
                <input
                  type="text" value={formData.occupation ?? ''}
                  onChange={(e) => update('occupation', e.target.value)}
                  className={inputClass}
                />
              </FormField>
              <FormField label="Annual Income (INR)">
                <input
                  type="number" value={formData.annual_income ?? ''}
                  onChange={(e) => update('annual_income', e.target.value ? Number(e.target.value) : null)}
                  className={inputClass}
                />
              </FormField>
            </div>
          </FormSection>

          {/* Address */}
          <FormSection icon={MapPin} title="Address">
            <FormField label="Address Line 1">
              <input
                type="text" value={formData.address_line1 ?? ''}
                onChange={(e) => update('address_line1', e.target.value)}
                className={inputClass}
              />
            </FormField>
            <FormField label="Address Line 2">
              <input
                type="text" value={formData.address_line2 ?? ''}
                onChange={(e) => update('address_line2', e.target.value)}
                className={inputClass}
              />
            </FormField>
            <div className="grid grid-cols-2 gap-4">
              <FormField label="City">
                <input
                  type="text" value={formData.city ?? ''}
                  onChange={(e) => update('city', e.target.value)}
                  className={inputClass}
                />
              </FormField>
              <FormField label="Pincode">
                <input
                  type="text" value={formData.pincode ?? ''}
                  onChange={(e) => update('pincode', e.target.value)}
                  className={inputClass}
                />
              </FormField>
            </div>
            <FormField label="State">
              <select
                value={formData.state ?? ''}
                onChange={(e) => update('state', e.target.value)}
                className={inputClass}
              >
                <option value="">Select State</option>
                {INDIA_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </FormField>
          </FormSection>

          {/* KYC info */}
          <FormSection icon={FileText} title="KYC Details">
            <div className="grid grid-cols-2 gap-4">
              <FormField label="PAN Number">
                <input
                  type="text" value={formData.pan_number ?? ''}
                  onChange={(e) => update('pan_number', e.target.value.toUpperCase())}
                  placeholder="ABCDE1234F"
                  maxLength={10}
                  className={inputClass}
                />
              </FormField>
              <FormField label="Aadhaar (Last 4 digits)">
                <input
                  type="text" value={formData.aadhaar_last4 ?? ''}
                  onChange={(e) => update('aadhaar_last4', e.target.value)}
                  placeholder="1234"
                  maxLength={4}
                  className={inputClass}
                />
              </FormField>
            </div>
            <FormField label="GST Number (for business)">
              <input
                type="text" value={formData.gst_number ?? ''}
                onChange={(e) => update('gst_number', e.target.value.toUpperCase())}
                className={inputClass}
              />
            </FormField>
          </FormSection>

          {/* Tags */}
          <FormSection icon={Tag} title="Tags">
            <div className="flex gap-2">
              <input
                type="text" value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
                placeholder="Add tag and press Enter"
                className={inputClass}
              />
              <button
                type="button"
                onClick={addTag}
                className="px-4 py-2.5 bg-slate-100 text-slate-700 rounded-xl text-sm font-semibold hover:bg-slate-200"
              >
                Add
              </button>
            </div>
            {formData.tags && formData.tags.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-3">
                {formData.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 bg-teal-50 text-teal-700 text-xs font-semibold px-3 py-1.5 rounded-full"
                  >
                    {tag}
                    <button type="button" onClick={() => removeTag(tag)}>
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </FormSection>

          {/* Notes */}
          <FormSection icon={FileText} title="Notes">
            <textarea
              value={formData.notes ?? ''}
              onChange={(e) => update('notes', e.target.value)}
              rows={3}
              placeholder="Additional notes about the customer..."
              className={`${inputClass} resize-none`}
            />
          </FormSection>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{error}</div>
          )}

          {/* Actions */}
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 py-3 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-3 rounded-xl bg-teal-600 text-white font-semibold text-sm hover:bg-teal-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : initial ? 'Update Customer' : 'Add Customer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

const inputClass = 'w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400';

function FormSection({ icon: Icon, title, children }: { icon: typeof User; title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Icon className="w-4 h-4 text-teal-600" />
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function FormField({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-700 mb-1.5">
        {label}{required && <span className="text-rose-500 ml-0.5">*</span>}
      </label>
      {children}
    </div>
  );
}

// Use Gender import for type completeness
export type { Gender };
