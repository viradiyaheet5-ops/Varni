import { useState } from 'react';
import { Plus, Pencil, Trash2, Car, Calendar, Fuel, FileText, AlertTriangle, MessageCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDate } from '@/lib/utils';
import type { Vehicle, VehicleInput, FuelType } from '@/types';
import ModalForm, { inputClass, FormField, FormActions, ErrorBanner } from '@/components/ModalForm';
import { ConfirmDelete } from '@/components/NomineesSection';
import RenewalMessageComposer, { type ComposerCustomer } from '@/components/RenewalMessageComposer';
import { buildVehicleSubjects, type RenewalSubject } from '@/lib/renewalMessages';
import { normalizeRegNumber } from '@/lib/vehicleReg';
import { getAgentName } from '@/lib/communications';
import { useAuth } from '@/context/AuthContext';

interface VehiclesSectionProps {
  customer: ComposerCustomer;
  vehicles: Vehicle[];
  onChanged: () => void;
}

export default function VehiclesSection({ customer, vehicles, onChanged }: VehiclesSectionProps) {
  const { user } = useAuth();
  const [messaging, setMessaging] = useState<RenewalSubject | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Vehicle | null>(null);

  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleteError(null);
    const { error } = await supabase.from('vehicles').delete().eq('id', confirmDelete.id);
    if (error) {
      setDeleteError('Could not delete this vehicle. Please try again.');
      return;
    }
    setConfirmDelete(null);
    onChanged();
  };

  const today = new Date().toISOString().split('T')[0];
  const isExpiringSoon = (date: string | null) => {
    if (!date) return false;
    const diff = (new Date(date).getTime() - new Date(today).getTime()) / (1000 * 60 * 60 * 24);
    return diff <= 30 && diff >= 0;
  };
  const isExpired = (date: string | null) => date ? new Date(date) < new Date(today) : false;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="flex items-center justify-between p-5 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Car className="w-4 h-4 text-teal-600" />
          <h3 className="text-sm font-bold text-slate-900">Vehicles</h3>
          <span className="bg-slate-100 text-slate-600 text-xs font-bold px-2 py-0.5 rounded-full">{vehicles.length}</span>
        </div>
        <button
          onClick={() => { setEditing(null); setShowForm(true); }}
          className="flex items-center gap-1 text-sm font-semibold text-teal-600 hover:text-teal-700"
        >
          <Plus className="w-4 h-4" /> Add
        </button>
      </div>

      {vehicles.length === 0 ? (
        <div className="p-8 text-center">
          <Car className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No vehicles added yet</p>
        </div>
      ) : (
        <div className="divide-y divide-slate-50">
          {vehicles.map((vehicle) => (
            <div key={vehicle.id} className="p-4 hover:bg-slate-50 transition-colors group">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-slate-900 text-sm">{vehicle.registration_number}</p>
                    {vehicle.fuel_type && (
                      <span className="flex items-center gap-0.5 text-xs text-slate-500 capitalize">
                        <Fuel className="w-3 h-3" />{vehicle.fuel_type}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-600 text-xs mt-0.5">
                    {[vehicle.make, vehicle.model, vehicle.variant].filter(Boolean).join(' ')}
                    {vehicle.manufacturing_year && ` (${vehicle.manufacturing_year})`}
                  </p>
                </div>
                <div className="flex items-center gap-1 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity flex-shrink-0">
                  <button onClick={() => { setEditing(vehicle); setShowForm(true); }} className="p-2 rounded-lg hover:bg-slate-200 text-slate-500">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={() => setConfirmDelete(vehicle)} className="p-2 rounded-lg hover:bg-rose-100 text-rose-500">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Expiry dates */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-3">
                <ExpiryPill label="Insurance" date={vehicle.insurance_expiry} isExpiringSoon={isExpiringSoon} isExpired={isExpired} />
                <ExpiryPill label="PUC" date={vehicle.puc_expiry} isExpiringSoon={isExpiringSoon} isExpired={isExpired} />
                <ExpiryPill label="Fitness" date={vehicle.fitness_expiry} isExpiringSoon={isExpiringSoon} isExpired={isExpired} />
                <ExpiryPill label="RC" date={vehicle.rc_expiry} isExpiringSoon={isExpiringSoon} isExpired={isExpired} />
                <ExpiryPill label="Permit" date={vehicle.permit_expiry} isExpiringSoon={isExpiringSoon} isExpired={isExpired} />
                <ExpiryPill label="Road Tax" date={vehicle.road_tax_expiry} isExpiringSoon={isExpiringSoon} isExpired={isExpired} />
              </div>

              {buildVehicleSubjects(vehicle).length > 0 && (
                <div className="flex flex-wrap gap-2 mt-3">
                  {buildVehicleSubjects(vehicle).map((subject) => (
                    <button
                      key={subject.id}
                      onClick={() => setMessaging(subject)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100 transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Send {subject.kind === 'vehicle' ? subject.doc.label : ''} reminder
                    </button>
                  ))}
                </div>
              )}

              {(vehicle.chassis_number || vehicle.engine_number || vehicle.rc_number) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 mt-2.5 text-xs">
                  {vehicle.chassis_number && <div className="flex items-center gap-1 text-slate-500"><FileText className="w-3 h-3" />Chassis: <span className="font-medium text-slate-700">{vehicle.chassis_number}</span></div>}
                  {vehicle.engine_number && <div className="flex items-center gap-1 text-slate-500"><FileText className="w-3 h-3" />Engine: <span className="font-medium text-slate-700">{vehicle.engine_number}</span></div>}
                  {vehicle.rc_number && <div className="flex items-center gap-1 text-slate-500"><FileText className="w-3 h-3" />RC: <span className="font-medium text-slate-700">{vehicle.rc_number}</span></div>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {messaging && (
        <RenewalMessageComposer
          customer={customer}
          subject={messaging}
          agentName={getAgentName(user)}
          onClose={() => setMessaging(null)}
        />
      )}
      {showForm && (
        <VehicleForm customerId={customer.id} initial={editing} onClose={() => { setShowForm(false); setEditing(null); }} onSaved={() => { setShowForm(false); setEditing(null); onChanged(); }} />
      )}
      {confirmDelete && <ConfirmDelete name={confirmDelete.registration_number} onCancel={() => { setConfirmDelete(null); setDeleteError(null); }} onConfirm={handleDelete} />}
      {deleteError && (
        <div className="mx-5 mb-4 bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{deleteError}</div>
      )}
    </div>
  );
}

function ExpiryPill({ label, date, isExpiringSoon, isExpired }: { label: string; date: string | null; isExpiringSoon: (d: string | null) => boolean; isExpired: (d: string | null) => boolean }) {
  if (!date) return null;
  const expired = isExpired(date);
  const soon = isExpiringSoon(date);
  return (
    <div className={`rounded-lg px-2.5 py-1.5 text-xs border ${expired ? 'bg-rose-50 border-rose-200 text-rose-700' : soon ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
      <div className="flex items-center gap-1 font-medium">
        {(expired || soon) && <AlertTriangle className="w-3 h-3" />}
        {label}
      </div>
      <div className="text-xs mt-0.5">{formatDate(date)}</div>
    </div>
  );
}

export function VehicleForm({ customerId, initial, onClose, onSaved }: {
  customerId: string; initial: Vehicle | null; onClose: () => void; onSaved: () => void;
}) {
  const [data, setData] = useState<VehicleInput>({
    customer_id: customerId,
    registration_number: initial?.registration_number ?? '',
    make: initial?.make ?? '',
    model: initial?.model ?? '',
    variant: initial?.variant ?? '',
    manufacturing_year: initial?.manufacturing_year ?? null,
    fuel_type: initial?.fuel_type ?? null,
    chassis_number: initial?.chassis_number ?? '',
    engine_number: initial?.engine_number ?? '',
    rc_number: initial?.rc_number ?? '',
    rc_expiry: initial?.rc_expiry ?? '',
    insurance_expiry: initial?.insurance_expiry ?? '',
    puc_expiry: initial?.puc_expiry ?? '',
    fitness_expiry: initial?.fitness_expiry ?? '',
    permit_expiry: initial?.permit_expiry ?? '',
    road_tax_expiry: initial?.road_tax_expiry ?? '',
    notes: initial?.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (field: keyof VehicleInput, value: string | number | null) => {
    setData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const payload: VehicleInput = {
      ...data,
      registration_number: normalizeRegNumber(data.registration_number).normalized || data.registration_number,
      make: data.make || null,
      model: data.model || null,
      variant: data.variant || null,
      manufacturing_year: data.manufacturing_year ? Number(data.manufacturing_year) : null,
      chassis_number: data.chassis_number || null,
      engine_number: data.engine_number || null,
      rc_number: data.rc_number || null,
      rc_expiry: data.rc_expiry || null,
      insurance_expiry: data.insurance_expiry || null,
      puc_expiry: data.puc_expiry || null,
      fitness_expiry: data.fitness_expiry || null,
      permit_expiry: data.permit_expiry || null,
      road_tax_expiry: data.road_tax_expiry || null,
      notes: data.notes || null,
    };
    const result = initial
      ? await supabase.from('vehicles').update(payload).eq('id', initial.id)
      : await supabase.from('vehicles').insert(payload);
    if (result.error) { setError('Could not save this vehicle. Please try again.'); setSaving(false); }
    else onSaved();
  };

  const reg = data.registration_number
    ? normalizeRegNumber(data.registration_number)
    : null;

  return (
    <ModalForm title={initial ? 'Edit Vehicle' : 'Add Vehicle'} onClose={onClose} maxWidth="lg:max-w-2xl">
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Registration Number" required>
            <input type="text" required value={data.registration_number} onChange={(e) => update('registration_number', e.target.value.toUpperCase())} placeholder="MH 01 AB 1234" className={inputClass} />
            {reg && data.registration_number.length > 2 && (
              reg.valid ? (
                <p className="mt-1 text-xs text-emerald-600 font-medium">Will be saved as {reg.display}</p>
              ) : (
                <p className="mt-1 text-xs text-amber-600">{reg.error ?? 'Check the format — e.g. MH 01 AB 1234'}</p>
              )
            )}
          </FormField>
          <FormField label="Fuel Type">
            <select value={data.fuel_type ?? ''} onChange={(e) => update('fuel_type', e.target.value as FuelType || null)} className={inputClass}>
              <option value="">Select</option>
              <option value="petrol">Petrol</option><option value="diesel">Diesel</option>
              <option value="cng">CNG</option><option value="electric">Electric</option>
              <option value="lpg">LPG</option><option value="hybrid">Hybrid</option>
            </select>
          </FormField>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <FormField label="Make">
            <input type="text" value={data.make ?? ''} onChange={(e) => update('make', e.target.value)} placeholder="e.g. Maruti" className={inputClass} />
          </FormField>
          <FormField label="Model">
            <input type="text" value={data.model ?? ''} onChange={(e) => update('model', e.target.value)} placeholder="e.g. Swift" className={inputClass} />
          </FormField>
          <FormField label="Variant">
            <input type="text" value={data.variant ?? ''} onChange={(e) => update('variant', e.target.value)} className={inputClass} />
          </FormField>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Manufacturing Year">
            <input type="number" value={data.manufacturing_year ?? ''} onChange={(e) => update('manufacturing_year', e.target.value ? Number(e.target.value) : null)} className={inputClass} />
          </FormField>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Chassis Number">
            <input type="text" value={data.chassis_number ?? ''} onChange={(e) => update('chassis_number', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Engine Number">
            <input type="text" value={data.engine_number ?? ''} onChange={(e) => update('engine_number', e.target.value)} className={inputClass} />
          </FormField>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <FormField label="RC Number">
            <input type="text" value={data.rc_number ?? ''} onChange={(e) => update('rc_number', e.target.value)} className={inputClass} />
          </FormField>
        </div>

        <p className="text-sm font-bold text-slate-900 pt-2">Expiry Dates</p>
        <div className="grid grid-cols-2 gap-4">
          <FormField label="Insurance Expiry">
            <input type="date" value={data.insurance_expiry ?? ''} onChange={(e) => update('insurance_expiry', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="PUC Expiry">
            <input type="date" value={data.puc_expiry ?? ''} onChange={(e) => update('puc_expiry', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Fitness Expiry">
            <input type="date" value={data.fitness_expiry ?? ''} onChange={(e) => update('fitness_expiry', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="RC Expiry">
            <input type="date" value={data.rc_expiry ?? ''} onChange={(e) => update('rc_expiry', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Permit Expiry">
            <input type="date" value={data.permit_expiry ?? ''} onChange={(e) => update('permit_expiry', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Road Tax Expiry">
            <input type="date" value={data.road_tax_expiry ?? ''} onChange={(e) => update('road_tax_expiry', e.target.value)} className={inputClass} />
          </FormField>
        </div>

        <FormField label="Notes">
          <textarea value={data.notes ?? ''} rows={2} onChange={(e) => update('notes', e.target.value)} className={`${inputClass} resize-none`} />
        </FormField>
        <ErrorBanner error={error} />
        <FormActions onCancel={onClose} onSave={() => undefined} saving={saving} saveLabel={initial ? 'Update Vehicle' : 'Add Vehicle'} />
      </form>
    </ModalForm>
  );
}
