import { useState, useEffect } from 'react';
import { Plus, Pencil, Trash2, FileText, IndianRupee, Calendar, Shield, Car, MessageCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatINR, formatDate } from '@/lib/utils';
import type { Policy, PolicyInput, PolicyType, PolicyStatus, PremiumFrequency, Vehicle, PolicyDetails, MotorPolicyType, HealthCoverageType } from '@/types';
import ModalForm, { inputClass, FormField, FormActions, ErrorBanner } from '@/components/ModalForm';
import { ConfirmDelete } from '@/components/NomineesSection';
import RenewalMessageComposer, { type ComposerCustomer } from '@/components/RenewalMessageComposer';
import { buildPolicySubject } from '@/lib/renewalMessages';
import { getAgentName } from '@/lib/communications';
import { useAuth } from '@/context/AuthContext';
import { logAudit } from '@/lib/ai';

interface PoliciesSectionProps {
  customer: ComposerCustomer;
  policies: Policy[];
  onChanged: () => void;
}

const POLICY_TYPE_LABELS: Record<PolicyType, string> = {
  life: 'Life', health: 'Health', motor: 'Motor', general: 'General',
};
const POLICY_TYPE_COLORS: Record<PolicyType, string> = {
  life: 'bg-teal-50 text-teal-700', health: 'bg-rose-50 text-rose-700',
  motor: 'bg-blue-50 text-blue-700', general: 'bg-amber-50 text-amber-700',
};
const POLICY_STATUS_COLORS: Record<PolicyStatus, string> = {
  active: 'bg-emerald-50 text-emerald-700', expired: 'bg-rose-50 text-rose-700',
  pending: 'bg-amber-50 text-amber-700', lapsed: 'bg-slate-100 text-slate-600',
  cancelled: 'bg-slate-100 text-slate-600',
};

export default function PoliciesSection({ customer, policies, onChanged }: PoliciesSectionProps) {
  const { user } = useAuth();
  const [messagingPolicy, setMessagingPolicy] = useState<Policy | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Policy | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Policy | null>(null);

  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleteError(null);
    // soft delete (recoverable) rather than a hard row delete
    const { error } = await supabase
      .from('policies')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', confirmDelete.id);
    if (error) {
      setDeleteError(`Could not delete policy ${confirmDelete.policy_number}: ${error.message}. Please try again.`);
      return;
    }
    await logAudit('data-management', 'soft_delete', 'policies', confirmDelete.id, { policy_number: confirmDelete.policy_number });
    setConfirmDelete(null);
    onChanged();
  };

  const totalPremium = policies.reduce((sum, p) => sum + (p.premium ?? 0), 0);
  const totalCoverage = policies.reduce((sum, p) => sum + (p.coverage_amount ?? 0), 0);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="flex items-center justify-between p-5 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-teal-600" />
          <h3 className="text-sm font-bold text-slate-900">Insurance Portfolio</h3>
          <span className="bg-slate-100 text-slate-600 text-xs font-bold px-2 py-0.5 rounded-full">{policies.length}</span>
        </div>
        <button
          onClick={() => { setEditing(null); setShowForm(true); }}
          className="flex items-center gap-1 text-sm font-semibold text-teal-600 hover:text-teal-700"
        >
          <Plus className="w-4 h-4" /> Add Policy
        </button>
      </div>

      {policies.length > 0 && (
        <div className="grid grid-cols-2 gap-px bg-slate-100">
          <div className="bg-white p-4 text-center">
            <p className="text-xs text-slate-500">Total Premium</p>
            <p className="text-lg font-bold text-slate-900 mt-0.5">{formatINR(totalPremium)}</p>
          </div>
          <div className="bg-white p-4 text-center">
            <p className="text-xs text-slate-500">Total Coverage</p>
            <p className="text-lg font-bold text-slate-900 mt-0.5">{formatINR(totalCoverage)}</p>
          </div>
        </div>
      )}

      {policies.length === 0 ? (
        <div className="p-8 text-center">
          <Shield className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No policies added yet</p>
        </div>
      ) : (
        <div className="divide-y divide-slate-50">
          {policies.map((policy) => (
            <div key={policy.id} className="p-4 hover:bg-slate-50 transition-colors group">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${POLICY_TYPE_COLORS[policy.policy_type]}`}>
                      {POLICY_TYPE_LABELS[policy.policy_type]}
                    </span>
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${POLICY_STATUS_COLORS[policy.status]}`}>
                      {policy.status}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-900 text-sm mt-1.5">{policy.insurer}</p>
                  <p className="text-slate-500 text-xs mt-0.5 flex items-center gap-1">
                    <FileText className="w-3 h-3" />{policy.policy_number}
                  </p>
                  {policy.product_name && <p className="text-slate-400 text-xs mt-0.5">{policy.product_name}</p>}
                  {policy.policy_type === 'motor' && policy.details?.vehicle_registration && (
                    <p className="text-slate-400 text-xs mt-0.5 flex items-center gap-1">
                      <Car className="w-3 h-3" />{policy.details.vehicle_registration}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity flex-shrink-0">
                  <button onClick={() => { setEditing(policy); setShowForm(true); }} className="p-2 rounded-lg hover:bg-slate-200 text-slate-500">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={() => setConfirmDelete(policy)} className="p-2 rounded-lg hover:bg-rose-100 text-rose-500">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-3 text-xs">
                {policy.premium != null && (
                  <div className="flex items-center gap-1 text-slate-600">
                    <IndianRupee className="w-3 h-3" /> Premium: <span className="font-semibold text-slate-900">{formatINR(policy.premium)}</span>
                  </div>
                )}
                {policy.coverage_amount != null && (
                  <div className="flex items-center gap-1 text-slate-600">
                    Coverage: <span className="font-semibold text-slate-900">{formatINR(policy.coverage_amount)}</span>
                  </div>
                )}
                {policy.start_date && (
                  <div className="flex items-center gap-1 text-slate-600">
                    <Calendar className="w-3 h-3" /> Start: <span className="font-medium text-slate-900">{formatDate(policy.start_date)}</span>
                  </div>
                )}
                {policy.expiry_date && (
                  <div className="flex items-center gap-1 text-slate-600">
                    Renewal Due: <span className="font-medium text-slate-900">{formatDate(policy.expiry_date)}</span>
                  </div>
                )}
              </div>
              <button
                onClick={() => setMessagingPolicy(policy)}
                className="mt-3 w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100 transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" /> Send Renewal Message
              </button>
            </div>
          ))}
        </div>
      )}

      {messagingPolicy && (
        <RenewalMessageComposer
          customer={customer}
          subject={buildPolicySubject(messagingPolicy)}
          agentName={getAgentName(user)}
          onClose={() => setMessagingPolicy(null)}
        />
      )}
      {showForm && (
        <PolicyForm customerId={customer.id} initial={editing} onClose={() => { setShowForm(false); setEditing(null); }} onSaved={() => { setShowForm(false); setEditing(null); onChanged(); }} />
      )}
      {confirmDelete && <ConfirmDelete name={confirmDelete.policy_number} onCancel={() => { setConfirmDelete(null); setDeleteError(null); }} onConfirm={handleDelete} />}
      {deleteError && (
        <div className="mx-5 mb-4 bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{deleteError}</div>
      )}
    </div>
  );
}

export function PolicyForm({ customerId, initial, onClose, onSaved }: {
  customerId: string; initial: Policy | null; onClose: () => void; onSaved: () => void;
}) {
  const [data, setData] = useState<PolicyInput>({
    customer_id: customerId,
    policy_type: initial?.policy_type ?? 'life',
    insurer: initial?.insurer ?? '',
    policy_number: initial?.policy_number ?? '',
    product_name: initial?.product_name ?? '',
    premium: initial?.premium ?? null,
    coverage_amount: initial?.coverage_amount ?? null,
    sum_assured: initial?.sum_assured ?? null,
    premium_frequency: initial?.premium_frequency ?? 'yearly',
    start_date: initial?.start_date ?? '',
    expiry_date: initial?.expiry_date ?? '',
    status: initial?.status ?? 'active',
    renewal_due: initial?.renewal_due ?? '',
    notes: initial?.notes ?? '',
    details: initial?.details ?? null,
    vehicle_id: initial?.vehicle_id ?? null,
  });
  const [details, setDetails] = useState<PolicyDetails>(initial?.details ?? {});
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const policyType = data.policy_type;

  useEffect(() => {
    if (policyType !== 'motor') return;
    const loadVehicles = async () => {
      const { data: vData } = await supabase
        .from('vehicles')
        .select('*')
        .eq('customer_id', customerId)
        .order('registration_number', { ascending: true });
      if (vData) setVehicles(vData as Vehicle[]);
    };
    loadVehicles();
  }, [policyType, customerId]);

  const update = (field: keyof PolicyInput, value: string | number | null) => {
    setData((prev) => ({ ...prev, [field]: value }));
  };

  const updateDetail = (field: keyof PolicyDetails, value: string | number | null) => {
    setDetails((prev) => ({ ...prev, [field]: value }));
  };

  const handleVehicleSelect = (vehicleId: string) => {
    if (vehicleId) {
      update('vehicle_id', vehicleId);
      const vehicle = vehicles.find((v) => v.id === vehicleId);
      if (vehicle) {
        const makeModel = [vehicle.make, vehicle.model].filter(Boolean).join(' ');
        updateDetail('vehicle_registration', vehicle.registration_number);
        updateDetail('vehicle_make_model', makeModel || null);
      }
    } else {
      update('vehicle_id', null);
      updateDetail('vehicle_registration', details.vehicle_registration ?? null);
      updateDetail('vehicle_make_model', details.vehicle_make_model ?? null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const payload: PolicyInput = {
      ...data,
      product_name: data.product_name || null,
      premium: data.premium ? Number(data.premium) : null,
      coverage_amount: data.coverage_amount ? Number(data.coverage_amount) : null,
      sum_assured: data.sum_assured ? Number(data.sum_assured) : null,
      start_date: data.start_date || null,
      expiry_date: data.expiry_date || null,
      renewal_due: data.renewal_due || null,
      notes: data.notes || null,
      details: details as Record<string, unknown>,
      vehicle_id: data.vehicle_id || null,
    };
    const result = initial
      ? await supabase.from('policies').update(payload).eq('id', initial.id)
      : await supabase.from('policies').insert(payload);
    if (result.error) { setError('Could not save this policy. Please try again.'); setSaving(false); }
    else onSaved();
  };

  return (
    <ModalForm title={initial ? 'Edit Policy' : 'Add Policy'} onClose={onClose} maxWidth="lg:max-w-2xl">
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        {/* Common: Policy Type & Status */}
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Policy Type" required>
            <select value={data.policy_type} onChange={(e) => update('policy_type', e.target.value as PolicyType)} className={inputClass}>
              <option value="life">Life</option><option value="health">Health</option>
              <option value="motor">Motor</option><option value="general">General</option>
            </select>
          </FormField>
          <FormField label="Status" required>
            <select value={data.status} onChange={(e) => update('status', e.target.value as PolicyStatus)} className={inputClass}>
              <option value="active">Active</option><option value="pending">Pending</option>
              <option value="expired">Expired</option><option value="lapsed">Lapsed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </FormField>
        </div>

        {/* Common: Insurer & Policy Number */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Insurer" required>
            <input type="text" required value={data.insurer} onChange={(e) => update('insurer', e.target.value)} placeholder="e.g. LIC, HDFC Life" className={inputClass} />
          </FormField>
          <FormField label="Policy Number" required>
            <input type="text" required value={data.policy_number} onChange={(e) => update('policy_number', e.target.value)} className={inputClass} />
          </FormField>
        </div>

        {/* Common: Product Name */}
        <FormField label="Product Name">
          <input type="text" value={data.product_name ?? ''} onChange={(e) => update('product_name', e.target.value)} className={inputClass} />
        </FormField>

        {/* Common: Premium (all types) */}
        <FormField label="Premium (INR)" required>
          <input type="number" required value={data.premium ?? ''} onChange={(e) => update('premium', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
        </FormField>

        {/* Type-specific fields */}
        <div className="border-t border-slate-100 pt-4">
          <p className="text-sm font-bold text-slate-900 mb-3">
            {policyType === 'life' && 'Life Insurance Details'}
            {policyType === 'health' && 'Health Insurance Details'}
            {policyType === 'motor' && 'Motor Insurance Details'}
            {policyType === 'general' && 'General Insurance Details'}
          </p>

          {/* LIFE */}
          {policyType === 'life' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Sum Assured (INR)">
                  <input type="number" value={data.sum_assured ?? ''} onChange={(e) => update('sum_assured', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
                </FormField>
                <FormField label="Death Benefit (INR)">
                  <input type="number" value={details.death_benefit ?? ''} onChange={(e) => updateDetail('death_benefit', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
                </FormField>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Policy Term (years)">
                  <input type="number" value={details.policy_term ?? ''} onChange={(e) => updateDetail('policy_term', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
                </FormField>
                <FormField label="Premium Payment Term (years)">
                  <input type="number" value={details.premium_payment_term ?? ''} onChange={(e) => updateDetail('premium_payment_term', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
                </FormField>
              </div>
            </div>
          )}

          {/* HEALTH */}
          {policyType === 'health' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Sum Insured (INR)">
                  <input type="number" value={data.sum_assured ?? ''} onChange={(e) => update('sum_assured', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
                </FormField>
                <FormField label="Coverage Type">
                  <select value={details.coverage_type ?? ''} onChange={(e) => updateDetail('coverage_type', (e.target.value as HealthCoverageType) || null)} className={inputClass}>
                    <option value="">Select</option>
                    <option value="individual">Individual</option>
                    <option value="family_floater">Family Floater</option>
                  </select>
                </FormField>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Members Covered">
                  <input type="number" value={details.members_covered ?? ''} onChange={(e) => updateDetail('members_covered', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
                </FormField>
                <FormField label="Room Rent Limit">
                  <input type="text" value={details.room_rent_limit ?? ''} onChange={(e) => updateDetail('room_rent_limit', e.target.value || null)} placeholder="e.g. Single private room" className={inputClass} />
                </FormField>
              </div>
              <FormField label="Waiting Period">
                <input type="text" value={details.waiting_period ?? ''} onChange={(e) => updateDetail('waiting_period', e.target.value || null)} placeholder="e.g. 2 years for pre-existing" className={inputClass} />
              </FormField>
            </div>
          )}

          {/* MOTOR */}
          {policyType === 'motor' && (
            <div className="space-y-4">
              <FormField label="Link to Vehicle">
                <select value={data.vehicle_id ?? ''} onChange={(e) => handleVehicleSelect(e.target.value)} className={inputClass}>
                  <option value="">No linked vehicle</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.registration_number}{v.make ? ` — ${v.make} ${v.model ?? ''}` : ''}
                    </option>
                  ))}
                </select>
                {vehicles.length === 0 && (
                  <p className="text-xs text-slate-400 mt-1">No vehicles added for this customer yet.</p>
                )}
              </FormField>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="IDV — Insured Declared Value (INR)">
                  <input type="number" value={details.idv ?? ''} onChange={(e) => updateDetail('idv', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
                </FormField>
                <FormField label="Motor Policy Type">
                  <select value={details.motor_policy_type ?? ''} onChange={(e) => updateDetail('motor_policy_type', (e.target.value as MotorPolicyType) || null)} className={inputClass}>
                    <option value="">Select</option>
                    <option value="comprehensive">Comprehensive</option>
                    <option value="third_party">Third Party</option>
                    <option value="own_damage">Own Damage</option>
                  </select>
                </FormField>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Vehicle Registration Number">
                  <input type="text" value={details.vehicle_registration ?? ''} onChange={(e) => updateDetail('vehicle_registration', e.target.value || null)} placeholder="e.g. MH 01 AB 1234" className={inputClass} />
                </FormField>
                <FormField label="Vehicle Make & Model">
                  <input type="text" value={details.vehicle_make_model ?? ''} onChange={(e) => updateDetail('vehicle_make_model', e.target.value || null)} placeholder="e.g. Maruti Swift" className={inputClass} />
                </FormField>
              </div>
              <FormField label="No Claim Bonus (NCB)">
                <input type="text" value={details.ncb ?? ''} onChange={(e) => updateDetail('ncb', e.target.value || null)} placeholder="e.g. 20%, 0%" className={inputClass} />
              </FormField>
            </div>
          )}

          {/* GENERAL */}
          {policyType === 'general' && (
            <div className="space-y-4">
              <FormField label="Coverage Amount (INR)">
                <input type="number" value={data.coverage_amount ?? ''} onChange={(e) => update('coverage_amount', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
              </FormField>
              <FormField label="Risk Details">
                <textarea value={details.risk_details ?? ''} rows={2} onChange={(e) => updateDetail('risk_details', e.target.value || null)} placeholder="Describe the risk being covered..." className={`${inputClass} resize-none`} />
              </FormField>
              <FormField label="Policy Specific Information">
                <textarea value={details.policy_specific_info ?? ''} rows={2} onChange={(e) => updateDetail('policy_specific_info', e.target.value || null)} placeholder="Any additional policy details..." className={`${inputClass} resize-none`} />
              </FormField>
            </div>
          )}
        </div>

        {/* Common: Premium Frequency */}
        <FormField label="Premium Frequency">
          <select value={data.premium_frequency ?? ''} onChange={(e) => update('premium_frequency', e.target.value as PremiumFrequency || null)} className={inputClass}>
            <option value="">Select</option>
            <option value="monthly">Monthly</option><option value="quarterly">Quarterly</option>
            <option value="half_yearly">Half-Yearly</option><option value="yearly">Yearly</option>
            <option value="single">Single</option>
          </select>
        </FormField>

        {/* Common: Dates */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <FormField label="Start Date">
            <input type="date" value={data.start_date ?? ''} onChange={(e) => update('start_date', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Renewal Due Date">
            <input type="date" value={data.expiry_date ?? ''} onChange={(e) => update('expiry_date', e.target.value)} className={inputClass} />
          </FormField>
        </div>

        {/* Common: Notes */}
        <FormField label="Notes">
          <textarea value={data.notes ?? ''} rows={2} onChange={(e) => update('notes', e.target.value)} className={`${inputClass} resize-none`} />
        </FormField>

        <ErrorBanner error={error} />
        <FormActions onCancel={onClose} onSave={() => undefined} saving={saving} saveLabel={initial ? 'Update Policy' : 'Add Policy'} />
      </form>
    </ModalForm>
  );
}
