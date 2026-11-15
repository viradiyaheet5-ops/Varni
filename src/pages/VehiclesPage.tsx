import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, Car, Search, Archive, ArchiveRestore, Pencil, ChevronRight, IndianRupee, Calendar, AlertTriangle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDate } from '@/lib/utils';
import type { Customer, CustomerDocument, FuelType, Policy, Vehicle, VehicleType } from '@/types';
import { VehicleForm } from '@/components/VehiclesSection';
import ModalForm, { FormActions, ErrorBanner } from '@/components/ModalForm';
import DocumentsSection from '@/components/DocumentsSection';
import CustomerPicker from '@/components/CustomerPicker';

interface VehicleRow extends Vehicle {
  customers: { id: string; first_name: string; last_name: string; phone: string } | null;
  policies: Policy[];
}

const TYPE_LABELS: Record<VehicleType, string> = {
  car: 'Car', bike: 'Bike', scooter: 'Scooter', commercial: 'Commercial', other: 'Other',
};
const FUELS: FuelType[] = ['petrol', 'diesel', 'cng', 'electric', 'lpg', 'hybrid'];
const TYPES: (VehicleType | 'all')[] = ['all', 'car', 'bike', 'scooter', 'commercial', 'other'];

const today = () => new Date().toISOString().split('T')[0];
const isExpired = (d: string | null) => (d ? d < today() : false);
const isSoon = (d: string | null) => {
  if (!d) return false;
  const days = (new Date(d).getTime() - new Date(today()).getTime()) / 86400000;
  return days <= 30 && days >= 0;
};

function ExpiryPill({ label, date }: { label: string; date: string | null }) {
  if (!date) return null;
  const expired = isExpired(date);
  const soon = !expired && isSoon(date);
  return (
    <div className={`rounded-lg px-2.5 py-1.5 text-xs border ${expired ? 'bg-rose-50 border-rose-200 text-rose-700' : soon ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
      <div className="flex items-center gap-1 font-medium">{(expired || soon) && <AlertTriangle className="w-3 h-3" />}{label}</div>
      <div className="mt-0.5">{formatDate(date)}</div>
    </div>
  );
}

export default function VehiclesPage() {
  const [rows, setRows] = useState<VehicleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<VehicleType | 'all'>('all');
  const [expiryFilter, setExpiryFilter] = useState<'all' | 'insurance' | 'puc'>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<VehicleRow | null>(null);
  const [detail, setDetail] = useState<VehicleRow | null>(null);
  const [detailDocs, setDetailDocs] = useState<CustomerDocument[]>([]);
  const [confirmArchive, setConfirmArchive] = useState<VehicleRow | null>(null);
  const [pickerFor, setPickerFor] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('vehicles')
      .select('*, customers(id, first_name, last_name, phone), policies(id, policy_type, insurer, policy_number, premium, status, expiry_date, vehicle_id)')
      .order('created_at', { ascending: false })
      .limit(500);
    if (err) setError('Could not load vehicles. Please try again.');
    else {
      const list = (data ?? []) as unknown as VehicleRow[];
      setRows(list.map((v) => ({ ...v, policies: (v.policies ?? []) as Policy[] })));
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const openDetail = async (v: VehicleRow) => {
    setDetail(v);
    setDetailDocs([]);
    const { data: docs } = await supabase.from('documents').select('*').eq('customer_id', v.customer_id).order('created_at', { ascending: false });
    setDetailDocs((docs ?? []) as CustomerDocument[]);
  };

  const filtered = useMemo(() => rows.filter((v) => {
    if (v.archived !== showArchived) return false;
    if (typeFilter !== 'all' && v.vehicle_type !== typeFilter) return false;
    if (expiryFilter === 'insurance' && !isExpired(v.insurance_expiry) && !isSoon(v.insurance_expiry)) return false;
    if (expiryFilter === 'puc' && !isExpired(v.puc_expiry) && !isSoon(v.puc_expiry)) return false;
    if (search) {
      const q = search.toLowerCase();
      const name = v.customers ? `${v.customers.first_name} ${v.customers.last_name}`.toLowerCase() : '';
      const model = [v.make, v.model, v.variant].filter(Boolean).join(' ').toLowerCase();
      if (!v.registration_number.toLowerCase().replace(/\s/g, '').includes(q.replace(/\s/g, '')) && !name.includes(q) && !model.includes(q)) return false;
    }
    return true;
  }), [rows, search, typeFilter, expiryFilter, showArchived]);

  const toggleArchive = async () => {
    if (!confirmArchive) return;
    setError(null);
    const { error: err } = await supabase.from('vehicles').update({ archived: !confirmArchive.archived }).eq('id', confirmArchive.id);
    if (err) { setError('Could not update this vehicle. Please try again.'); return; }
    setConfirmArchive(null);
    if (detail?.id === confirmArchive.id) setDetail(null);
    load();
  };

  const vehicleName = (v: VehicleRow) => [v.make, v.model, v.variant].filter(Boolean).join(' ') || v.registration_number;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Vehicles</h2>
          <p className="text-sm text-slate-500 mt-0.5">All vehicles across your customers, with insurance and PUC tracking</p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button onClick={() => { setEditing(null); setPickerFor(true); }}
            className="flex items-center gap-1.5 bg-teal-600 text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-teal-700 transition-colors">
            <Plus className="w-4 h-4" /> Add Vehicle
          </button>
        </div>
      </div>

      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
        <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by registration, customer or model..."
          className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400" />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {TYPES.map((t) => (
          <button key={t} onClick={() => setTypeFilter(t)}
            className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${typeFilter === t ? 'bg-teal-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            {t === 'all' ? 'All Types' : TYPE_LABELS[t]}
          </button>
        ))}
      </div>
      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {([['all', 'All Expiry'], ['insurance', 'Insurance Due'], ['puc', 'PUC Due']] as const).map(([k, label]) => (
          <button key={k} onClick={() => setExpiryFilter(k)}
            className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${expiryFilter === k ? 'bg-slate-800 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            {label}
          </button>
        ))}
        <button onClick={() => setShowArchived(!showArchived)}
          className={`ml-auto flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${showArchived ? 'bg-slate-800 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
          <Archive className="w-3.5 h-3.5" /> {showArchived ? 'Viewing Archived' : 'Archived'}
        </button>
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading vehicles...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <Car className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">{showArchived ? 'No archived vehicles.' : 'No vehicles yet.'}</p>
          {!showArchived && <p className="text-slate-400 text-xs mt-1">Add a vehicle to start tracking insurance and PUC expiry.</p>}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((v) => {
            const insBad = isExpired(v.insurance_expiry) || isSoon(v.insurance_expiry);
            const pucBad = isExpired(v.puc_expiry) || isSoon(v.puc_expiry);
            return (
              <div key={v.id} className="bg-white rounded-xl border border-slate-200 p-4 hover:shadow-md transition-all">
                <div className="flex items-start justify-between gap-3">
                  <button onClick={() => openDetail(v)} className="min-w-0 flex-1 text-left">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-slate-900 text-sm">{v.registration_number}</p>
                      {v.vehicle_type && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 uppercase">{TYPE_LABELS[v.vehicle_type]}</span>}
                      {v.fuel_type && <span className="text-xs text-slate-500 capitalize">{v.fuel_type}</span>}
                    </div>
                    <p className="text-slate-600 text-xs mt-0.5">
                      {vehicleName(v)}{v.manufacturing_year ? ` · ${v.manufacturing_year}` : ''}
                    </p>
                    <p className="text-xs text-teal-700 font-medium mt-1">
                      {v.customers ? `${v.customers.first_name} ${v.customers.last_name}` : 'Unknown customer'}
                    </p>
                    <div className="flex gap-1.5 mt-2 flex-wrap">
                      {insBad && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">Insurance due</span>}
                      {pucBad && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">PUC due</span>}
                      {v.policies.length > 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">{v.policies.length} linked {v.policies.length === 1 ? 'policy' : 'policies'}</span>}
                    </div>
                  </button>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button onClick={() => { setEditing(v); setPickerFor(true); }} title="Edit" className="p-2 rounded-lg hover:bg-slate-100 text-slate-500">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => setConfirmArchive(v)} title={v.archived ? 'Restore' : 'Archive'} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500">
                      {v.archived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                    </button>
                    <ChevronRight className="w-4 h-4 text-slate-300 hidden sm:block" />
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-3">
                  <ExpiryPill label="Insurance" date={v.insurance_expiry} />
                  <ExpiryPill label="PUC" date={v.puc_expiry} />
                  <ExpiryPill label="Fitness" date={v.fitness_expiry} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / edit: pick customer first for new vehicles */}
      {pickerFor && !editing && (
        <CustomerPicker title="Add vehicle for which customer?"
          onSelect={(c: Customer) => { setPickerFor(false); setEditing({ id: '', customer_id: c.id, agent_id: '', registration_number: '', archived: false, vehicle_type: null, make: null, model: null, variant: null, manufacturing_year: null, fuel_type: null, chassis_number: null, engine_number: null, rc_number: null, rc_expiry: null, insurance_expiry: null, puc_expiry: null, fitness_expiry: null, permit_expiry: null, road_tax_expiry: null, notes: null, created_at: '', updated_at: '', customers: null, policies: [] } as unknown as VehicleRow); setShowForm(true); }}
          onClose={() => setPickerFor(false)} />
      )}
      {showForm && editing && (
        <VehicleForm
          customerId={editing.customer_id}
          initial={editing}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={() => { setShowForm(false); setEditing(null); load(); }}
        />
      )}

      {/* Vehicle detail drawer */}
      {detail && (
        <ModalForm title={`${detail.registration_number} — Details`} onClose={() => setDetail(null)} maxWidth="lg:max-w-3xl">
          <div className="p-5 space-y-5 max-h-[70vh] overflow-y-auto">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <DetailItem label="Make" value={detail.make} />
              <DetailItem label="Model" value={detail.model} />
              <DetailItem label="Variant" value={detail.variant} />
              <DetailItem label="Year" value={detail.manufacturing_year?.toString()} />
              <DetailItem label="Type" value={detail.vehicle_type ? TYPE_LABELS[detail.vehicle_type] : null} />
              <DetailItem label="Fuel" value={detail.fuel_type} />
              <DetailItem label="Chassis" value={detail.chassis_number} />
              <DetailItem label="Engine" value={detail.engine_number} />
              <DetailItem label="RC Number" value={detail.rc_number} />
              <DetailItem label="Insurance Expiry" value={detail.insurance_expiry ? formatDate(detail.insurance_expiry) : null} />
              <DetailItem label="PUC Expiry" value={detail.puc_expiry ? formatDate(detail.puc_expiry) : null} />
              <DetailItem label="Customer" value={detail.customers ? `${detail.customers.first_name} ${detail.customers.last_name}` : null} />
            </div>

            <div>
              <h4 className="text-sm font-bold text-slate-900 mb-2">Linked Insurance Policies</h4>
                  {(detail.policies as Policy[]).length === 0 ? (
                    <p className="text-xs text-slate-400">No policies linked to this vehicle yet. Link one from the customer's profile under Policies.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {(detail.policies as Policy[]).map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 text-sm">
                      <div>
                        <p className="font-medium text-slate-900">{p.policy_number}</p>
                        <p className="text-xs text-slate-500 capitalize">{p.policy_type} · {p.insurer}</p>
                      </div>
                      <div className="text-right text-xs">
                        {p.premium != null && <p className="flex items-center gap-1 text-slate-900"><IndianRupee className="w-3 h-3" />{p.premium.toLocaleString('en-IN')}</p>}
                        {p.expiry_date && <p className="text-slate-400 flex items-center gap-1 justify-end"><Calendar className="w-3 h-3" />{formatDate(p.expiry_date)}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-sm font-bold text-slate-900 mb-2">RC, Insurance & Vehicle Documents</h4>
              <DocumentsSection customerId={detail.customer_id} documents={detailDocs} onChanged={() => openDetail(detail)} />
            </div>
          </div>
        </ModalForm>
      )}

      {confirmArchive && (
        <ModalForm title={confirmArchive.archived ? 'Restore Vehicle' : 'Archive Vehicle'} onClose={() => { setConfirmArchive(null); setError(null); }}>
          <div className="p-5 space-y-4">
            <p className="text-sm text-slate-600">
              {confirmArchive.archived
                ? `Restore ${confirmArchive.registration_number} to the active vehicle list?`
                : `Archive ${confirmArchive.registration_number}? It will be hidden from the main list but its history is kept, and you can restore it anytime.`}
            </p>
            {error && <ErrorBanner error={error} />}
            <FormActions
              onCancel={() => { setConfirmArchive(null); setError(null); }}
              onSave={() => undefined}
              saving={false}
              saveLabel={confirmArchive.archived ? 'Restore' : 'Archive'}
            />
          </div>
        </ModalForm>
      )}
    </div>
  );
}

function DetailItem({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="bg-slate-50 rounded-lg p-2.5">
      <p className="text-[10px] uppercase tracking-wide text-slate-400 font-bold">{label}</p>
      <p className="text-sm text-slate-900 truncate">{value || '—'}</p>
    </div>
  );
}
