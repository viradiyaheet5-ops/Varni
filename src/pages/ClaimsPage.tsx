import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, ShieldCheck, FileText, IndianRupee, Calendar, History, Upload, Download, Trash2, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatINR, formatDate } from '@/lib/utils';
import type { ClaimEvent, ClaimStatus, Customer, CustomerDocument, DocumentCategory } from '@/types';
import ModalForm, { inputClass, FormField, FormActions, ErrorBanner } from '@/components/ModalForm';
import CustomerPicker from '@/components/CustomerPicker';
import { useAuth } from '@/context/AuthContext';

const STATUS_META: Record<ClaimStatus, { label: string; color: string }> = {
  initiated: { label: 'Initiated', color: 'bg-slate-100 text-slate-700' },
  submitted: { label: 'Submitted', color: 'bg-blue-50 text-blue-700' },
  under_review: { label: 'Under Review', color: 'bg-amber-50 text-amber-700' },
  additional_info_required: { label: 'Info Required', color: 'bg-orange-50 text-orange-700' },
  approved: { label: 'Approved', color: 'bg-emerald-50 text-emerald-700' },
  rejected: { label: 'Rejected', color: 'bg-rose-50 text-rose-700' },
  settled: { label: 'Settled', color: 'bg-teal-50 text-teal-700' },
};
const CLAIM_TYPES = ['accident', 'theft', 'third_party', 'fire', 'hospitalization', 'other'] as const;
const TYPE_LABELS: Record<string, string> = {
  accident: 'Accident', theft: 'Theft', third_party: 'Third Party', fire: 'Fire', hospitalization: 'Hospitalization', other: 'Other',
};

interface CustomerRef { id: string; first_name: string; last_name: string; phone: string }
interface PolicyOption { id: string; policy_number: string; insurer: string }

interface ClaimRow {
  id: string;
  customer_id: string;
  policy_id: string | null;
  claim_number: string;
  claim_type: string | null;
  insurer: string | null;
  incident_date: string | null;
  reported_date: string | null;
  description: string | null;
  amount_claimed: number | null;
  amount_approved: number | null;
  settlement_amount: number | null;
  settlement_date: string | null;
  status: ClaimStatus;
  notes: string | null;
  customers: CustomerRef | null;
}

interface ClaimFormState {
  claim_number: string;
  claim_type: string;
  insurer: string;
  incident_date: string;
  reported_date: string;
  description: string;
  amount_claimed: string;
  amount_approved: string;
  settlement_amount: string;
  settlement_date: string;
  status: ClaimStatus;
  notes: string;
}

const EMPTY_FORM: ClaimFormState = {
  claim_number: '', claim_type: 'accident', insurer: '', incident_date: '', reported_date: '',
  description: '', amount_claimed: '', amount_approved: '', settlement_amount: '', settlement_date: '',
  status: 'initiated', notes: '',
};

const STATUS_ORDER = Object.keys(STATUS_META) as (ClaimStatus | 'all')[];

export default function ClaimsPage() {
  const [rows, setRows] = useState<ClaimRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ClaimStatus | 'all'>('all');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ClaimRow | null>(null);
  const [detail, setDetail] = useState<ClaimRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('claims')
      .select('*, customers(id, first_name, last_name, phone)')
      .order('reported_date', { ascending: false, nullsFirst: false })
      .limit(500);
    if (err) setError('Could not load claims. Please try again.');
    else setRows((data ?? []) as unknown as ClaimRow[]);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => rows.filter((c) => {
    if (statusFilter !== 'all' && c.status !== statusFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      const name = c.customers ? `${c.customers.first_name} ${c.customers.last_name}`.toLowerCase() : '';
      if (!c.claim_number.toLowerCase().includes(q) && !(c.insurer ?? '').toLowerCase().includes(q) && !name.includes(q)) return false;
    }
    return true;
  }), [rows, search, statusFilter]);

  const stats = useMemo(() => ({
    open: rows.filter((r) => !['approved', 'rejected', 'settled'].includes(r.status)).length,
    settledAmount: rows.filter((r) => r.status === 'settled').reduce((s, r) => s + (r.settlement_amount ?? 0), 0),
    claimed: rows.reduce((s, r) => s + (r.amount_claimed ?? 0), 0),
  }), [rows]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Claims</h2>
          <p className="text-sm text-slate-500 mt-0.5">Register claims, track their status and record settlements</p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button onClick={() => { setEditing(null); setShowForm(true); }}
            className="flex items-center gap-1.5 bg-teal-600 text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-teal-700 transition-colors">
            <Plus className="w-4 h-4" /> Register Claim
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Open Claims</p>
          <p className="text-lg font-bold text-amber-600">{stats.open}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Total Claimed</p>
          <p className="text-lg font-bold text-slate-900">{formatINR(stats.claimed)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 text-center">
          <p className="text-xs text-slate-500">Settled Amount</p>
          <p className="text-lg font-bold text-emerald-600">{formatINR(stats.settledAmount)}</p>
        </div>
      </div>

      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
        <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by claim number, insurer or customer..."
          className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400" />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {(['all', ...STATUS_ORDER] as string[]).map((s) => (
          <button key={s} onClick={() => setStatusFilter(s as ClaimStatus | 'all')}
            className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${statusFilter === s ? 'bg-teal-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            {s === 'all' ? 'All' : STATUS_META[s as ClaimStatus].label}
          </button>
        ))}
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading claims...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <ShieldCheck className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No claims recorded.</p>
          <p className="text-slate-400 text-xs mt-1">Register a claim to start tracking it here.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((c) => (
            <button key={c.id} onClick={() => setDetail(c)}
              className="w-full bg-white rounded-xl border border-slate-200 p-4 hover:shadow-md hover:border-slate-300 transition-all text-left">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-semibold text-slate-900 text-sm">{c.customers ? `${c.customers.first_name} ${c.customers.last_name}` : 'Unknown customer'}</p>
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS_META[c.status].color}`}>{STATUS_META[c.status].label}</span>
                    {c.claim_type && <span className="text-xs text-slate-500">{TYPE_LABELS[c.claim_type] ?? c.claim_type}</span>}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                    <FileText className="w-3 h-3" /> {c.claim_number}{c.insurer ? ` · ${c.insurer}` : ''}
                  </p>
                </div>
                <div className="text-right text-xs text-slate-600 flex-shrink-0">
                  {c.amount_claimed != null && <p className="flex items-center gap-1 justify-end"><IndianRupee className="w-3 h-3" />Claimed {formatINR(c.amount_claimed)}</p>}
                  {c.settlement_amount != null && <p className="text-emerald-600 font-semibold">Settled {formatINR(c.settlement_amount)}</p>}
                  {c.incident_date && <p className="flex items-center gap-1 justify-end mt-0.5"><Calendar className="w-3 h-3" />{formatDate(c.incident_date)}</p>}
                </div>
              </div>
              {c.description && <p className="text-xs text-slate-500 mt-2 line-clamp-2">{c.description}</p>}
            </button>
          ))}
        </div>
      )}

      {showForm && (
        <ClaimForm
          initial={editing}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={() => { setShowForm(false); setEditing(null); load(); }}
        />
      )}

      {detail && (
        <ClaimDetail claim={detail} onClose={() => setDetail(null)} onChanged={() => { setDetail(null); load(); }} onEdit={() => { setEditing(detail); setShowForm(true); setDetail(null); }} />
      )}
    </div>
  );
}

function ClaimDetail({ claim, onClose, onChanged, onEdit }: {
  claim: ClaimRow; onClose: () => void; onChanged: () => void; onEdit: () => void;
}) {
  const [events, setEvents] = useState<ClaimEvent[]>([]);
  const [docs, setDocs] = useState<CustomerDocument[]>([]);
  const [newStatus, setNewStatus] = useState<ClaimStatus>(claim.status);
  const [newNote, setNewNote] = useState('');
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    const { data } = await supabase.from('claim_events').select('*').eq('claim_id', claim.id).order('created_at', { ascending: false });
    setEvents((data ?? []) as ClaimEvent[]);
  }, [claim.id]);

  const loadDocs = useCallback(async () => {
    const { data } = await supabase.from('documents').select('*').eq('customer_id', claim.customer_id).order('created_at', { ascending: false });
    setDocs(((data ?? []) as CustomerDocument[]).filter((d) => d.category === 'claim'));
  }, [claim.customer_id]);

  useEffect(() => { loadEvents(); loadDocs(); }, [loadEvents, loadDocs]);

  const addUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpdating(true);
    setError(null);
    const { error: evErr } = await supabase.from('claim_events').insert({
      claim_id: claim.id, status: newStatus, note: newNote.trim() || null,
    });
    if (evErr) { setError('Could not record this update. Please try again.'); setUpdating(false); return; }
    if (newStatus !== claim.status) {
      const patch: Record<string, unknown> = { status: newStatus };
      if (newStatus === 'settled' && !claim.settlement_date) patch.settlement_date = new Date().toISOString().split('T')[0];
      const { error: clErr } = await supabase.from('claims').update(patch).eq('id', claim.id);
      if (clErr) { setError('Update recorded but the claim status could not be changed.'); setUpdating(false); return; }
    }
    setNewNote('');
    setUpdating(false);
    loadEvents();
  };

  const uploadDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocError(null);
    const MAX_SIZE = 10 * 1024 * 1024;
    const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (file.size > MAX_SIZE) { setDocError('File is too large. Maximum size is 10 MB.'); return; }
    if (!ALLOWED_TYPES.includes(file.type)) { setDocError('Only PDF, JPEG, PNG, and WebP files are allowed.'); return; }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setDocError('You must be signed in to upload.'); return; }
    const fileExt = file.name.split('.').pop();
    const filePath = `${user.id}/${claim.customer_id}/${Date.now()}.${fileExt}`;
    const { error: upErr } = await supabase.storage.from('customer-documents').upload(filePath, file);
    if (upErr) { setDocError('Could not upload the file. Please try again.'); return; }
    const { error: dbErr } = await supabase.from('documents').insert({
      customer_id: claim.customer_id, file_name: file.name, file_path: filePath,
      file_size: file.size, file_type: file.type, category: 'claim' as DocumentCategory,
      description: `Claim ${claim.claim_number}`,
    });
    if (dbErr) { setDocError('File uploaded but could not save the record. Please try again.'); return; }
    loadDocs();
  };

  const downloadDoc = async (doc: CustomerDocument) => {
    setDocError(null);
    const { data, error: err } = await supabase.storage.from('customer-documents').createSignedUrl(doc.file_path, 3600);
    if (err || !data) { setDocError('Could not download the file. Please try again.'); return; }
    window.open(data.signedUrl, '_blank');
  };

  const deleteDoc = async (doc: CustomerDocument) => {
    setDocError(null);
    await supabase.storage.from('customer-documents').remove([doc.file_path]);
    const { error: err } = await supabase.from('documents').delete().eq('id', doc.id);
    if (err) { setDocError('Could not delete the document. Please try again.'); return; }
    loadDocs();
  };

  return (
    <ModalForm title={`Claim ${claim.claim_number}`} onClose={onClose} maxWidth="lg:max-w-3xl">
      <div className="p-5 space-y-5 max-h-[70vh] overflow-y-auto">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          <DetailItem label="Customer" value={claim.customers ? `${claim.customers.first_name} ${claim.customers.last_name}` : null} />
          <DetailItem label="Insurer" value={claim.insurer} />
          <DetailItem label="Type" value={claim.claim_type ? TYPE_LABELS[claim.claim_type] ?? claim.claim_type : null} />
          <DetailItem label="Status" value={STATUS_META[claim.status].label} />
          <DetailItem label="Incident Date" value={claim.incident_date ? formatDate(claim.incident_date) : null} />
          <DetailItem label="Reported" value={claim.reported_date ? formatDate(claim.reported_date) : null} />
          <DetailItem label="Amount Claimed" value={claim.amount_claimed != null ? formatINR(claim.amount_claimed) : null} />
          <DetailItem label="Amount Approved" value={claim.amount_approved != null ? formatINR(claim.amount_approved) : null} />
          <DetailItem label="Settlement Amount" value={claim.settlement_amount != null ? formatINR(claim.settlement_amount) : null} />
          <DetailItem label="Settlement Date" value={claim.settlement_date ? formatDate(claim.settlement_date) : null} />
          <div className="col-span-2"><DetailItem label="Notes" value={claim.notes} /></div>
        </div>

        <div>
          <h4 className="text-sm font-bold text-slate-900 mb-2 flex items-center gap-1.5"><History className="w-4 h-4 text-teal-600" />Status History</h4>
          <form onSubmit={addUpdate} className="flex flex-col sm:flex-row gap-2 mb-3">
            <select value={newStatus} onChange={(e) => setNewStatus(e.target.value as ClaimStatus)} className={`${inputClass} sm:w-44`}>
              {(Object.keys(STATUS_META) as ClaimStatus[]).map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
            </select>
            <input type="text" value={newNote} onChange={(e) => setNewNote(e.target.value)} placeholder="Note (optional) — e.g. surveyor visit done" className={`${inputClass} flex-1`} />
            <button type="submit" disabled={updating}
              className="bg-teal-600 text-white text-sm font-semibold px-4 py-2.5 rounded-xl hover:bg-teal-700 disabled:opacity-50 transition-colors whitespace-nowrap">
              {updating ? 'Saving...' : 'Add Update'}
            </button>
          </form>
          {error && <ErrorBanner error={error} />}
          {events.length === 0 ? (
            <p className="text-xs text-slate-400">No history yet — add the first update above.</p>
          ) : (
            <div className="space-y-0">
              {events.map((ev, i) => (
                <div key={ev.id} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <div className="w-2.5 h-2.5 rounded-full bg-teal-500 mt-1.5 flex-shrink-0" />
                    {i < events.length - 1 && <div className="w-px flex-1 bg-slate-200 my-0.5" />}
                  </div>
                  <div className={`pb-4 ${i === events.length - 1 ? 'pb-0' : ''}`}>
                    <p className="text-sm font-semibold text-slate-900">{STATUS_META[ev.status]?.label ?? ev.status}</p>
                    {ev.note && <p className="text-xs text-slate-600 mt-0.5">{ev.note}</p>}
                    <p className="text-xs text-slate-400 mt-0.5">{formatDate(ev.created_at)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <h4 className="text-sm font-bold text-slate-900 mb-2 flex items-center justify-between">
            Supporting Documents
            <label className="flex items-center gap-1.5 text-xs font-semibold text-teal-600 hover:text-teal-700 cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Upload
              <input type="file" className="hidden" onChange={uploadDoc} accept=".pdf,.jpg,.jpeg,.png,.webp" />
            </label>
          </h4>
          {docError && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700 mb-2">{docError}</div>}
          {docs.length === 0 ? (
            <p className="text-xs text-slate-400">No claim documents yet. Upload FIR, survey reports, bills or discharge summaries.</p>
          ) : (
            <div className="space-y-1.5">
              {docs.map((doc) => (
                <div key={doc.id} className="flex items-center gap-3 p-2.5 rounded-lg border border-slate-200 group">
                  <FileText className="w-4 h-4 text-slate-400 flex-shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-900 truncate">{doc.file_name}</p>
                    <p className="text-xs text-slate-400">{formatDate(doc.created_at)}{doc.file_size != null ? ` · ${Math.round(doc.file_size / 1024)} KB` : ''}</p>
                  </div>
                  <button onClick={() => downloadDoc(doc)} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500"><Download className="w-4 h-4" /></button>
                  <button onClick={() => deleteDoc(doc)} className="p-2 rounded-lg hover:bg-rose-50 text-rose-500"><Trash2 className="w-4 h-4" /></button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex gap-2 pt-2">
          <button type="button" onClick={onEdit}
            className="flex-1 py-3 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50 transition-colors">
            Edit Claim
          </button>
          <button type="button" onClick={onClose}
            className="flex-1 py-3 rounded-xl bg-teal-600 text-white font-semibold text-sm hover:bg-teal-700 transition-colors">
            Close
          </button>
        </div>
      </div>
    </ModalForm>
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

function ClaimForm({ initial, onClose, onSaved }: {
  initial: ClaimRow | null; onClose: () => void; onSaved: () => void;
}) {
  const { user } = useAuth();
  const [customerId, setCustomerId] = useState<string | null>(initial?.customer_id ?? null);
  const [customerLabel, setCustomerLabel] = useState<string>(
    initial?.customers ? `${initial.customers.first_name} ${initial.customers.last_name}` : ''
  );
  const [policies, setPolicies] = useState<PolicyOption[]>([]);
  const [policyId, setPolicyId] = useState<string>(initial?.policy_id ?? '');
  const [data, setData] = useState<ClaimFormState>(initial ? {
    claim_number: initial.claim_number,
    claim_type: initial.claim_type ?? 'accident',
    insurer: initial.insurer ?? '',
    incident_date: initial.incident_date ?? '',
    reported_date: initial.reported_date ?? '',
    description: initial.description ?? '',
    amount_claimed: initial.amount_claimed?.toString() ?? '',
    amount_approved: initial.amount_approved?.toString() ?? '',
    settlement_amount: initial.settlement_amount?.toString() ?? '',
    settlement_date: initial.settlement_date ?? '',
    status: initial.status,
    notes: initial.notes ?? '',
  } : EMPTY_FORM);
  const [showPicker, setShowPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPolicies = useCallback(async (cid: string) => {
    const { data: p } = await supabase.from('policies').select('id, policy_number, insurer').eq('customer_id', cid).order('policy_number');
    setPolicies((p as PolicyOption[]) ?? []);
  }, []);

  useEffect(() => {
    if (customerId) loadPolicies(customerId);
    else setPolicies([]);
  }, [customerId, loadPolicies]);

  const update = (field: keyof ClaimFormState, value: string) => setData((prev) => ({ ...prev, [field]: value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) { setError('Please select a customer.'); return; }
    if (!data.claim_number.trim()) { setError('Please enter a claim number.'); return; }
    if (!user) { setError('You must be signed in.'); return; }
    setSaving(true);
    setError(null);
    const payload = {
      customer_id: customerId,
      policy_id: policyId || null,
      claim_number: data.claim_number.trim(),
      claim_type: data.claim_type || null,
      insurer: data.insurer.trim() || null,
      incident_date: data.incident_date || null,
      reported_date: data.reported_date || null,
      description: data.description.trim() || null,
      amount_claimed: data.amount_claimed ? Number(data.amount_claimed) : null,
      amount_approved: data.amount_approved ? Number(data.amount_approved) : null,
      settlement_amount: data.settlement_amount ? Number(data.settlement_amount) : null,
      settlement_date: data.settlement_date || null,
      status: data.status,
      notes: data.notes.trim() || null,
    };
    const result = initial
      ? await supabase.from('claims').update(payload).eq('id', initial.id)
      : await supabase.from('claims').insert(payload);
    if (result.error) { setError('Could not save this claim. Please try again.'); setSaving(false); return; }
    onSaved();
  };

  return (
    <ModalForm title={initial ? 'Edit Claim' : 'Register Claim'} onClose={onClose} maxWidth="lg:max-w-2xl">
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <FormField label="Customer" required>
          <button type="button" onClick={() => setShowPicker(true)}
            className="w-full text-left px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 outline-none text-sm text-slate-900 bg-white hover:border-teal-300 transition-colors">
            {customerLabel || <span className="text-slate-400">Select a customer...</span>}
          </button>
        </FormField>

        <FormField label="Related Policy">
          <select value={policyId} onChange={(e) => setPolicyId(e.target.value)} className={inputClass} disabled={!customerId}>
            <option value="">No specific policy</option>
            {policies.map((p) => <option key={p.id} value={p.id}>{p.policy_number} — {p.insurer}</option>)}
          </select>
        </FormField>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Claim Number" required>
            <input type="text" required value={data.claim_number} onChange={(e) => update('claim_number', e.target.value)} placeholder="e.g. CLM-2026-001" className={inputClass} />
          </FormField>
          <FormField label="Claim Type">
            <select value={data.claim_type} onChange={(e) => update('claim_type', e.target.value)} className={inputClass}>
              {CLAIM_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
            </select>
          </FormField>
        </div>

        <FormField label="Insurance Company">
          <input type="text" value={data.insurer} onChange={(e) => update('insurer', e.target.value)} placeholder="e.g. HDFC Ergo" className={inputClass} />
        </FormField>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Incident Date">
            <input type="date" value={data.incident_date} onChange={(e) => update('incident_date', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Reported Date">
            <input type="date" value={data.reported_date} onChange={(e) => update('reported_date', e.target.value)} className={inputClass} />
          </FormField>
        </div>

        <FormField label="Status">
          <select value={data.status} onChange={(e) => update('status', e.target.value)} className={inputClass}>
            {(Object.keys(STATUS_META) as ClaimStatus[]).map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
          </select>
        </FormField>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Amount Claimed (INR)">
            <input type="number" min="0" value={data.amount_claimed} onChange={(e) => update('amount_claimed', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Amount Approved (INR)">
            <input type="number" min="0" value={data.amount_approved} onChange={(e) => update('amount_approved', e.target.value)} className={inputClass} />
          </FormField>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="Settlement Amount (INR)">
            <input type="number" min="0" value={data.settlement_amount} onChange={(e) => update('settlement_amount', e.target.value)} className={inputClass} />
          </FormField>
          <FormField label="Settlement Date">
            <input type="date" value={data.settlement_date} onChange={(e) => update('settlement_date', e.target.value)} className={inputClass} />
          </FormField>
        </div>

        <FormField label="Description">
          <textarea value={data.description} rows={2} onChange={(e) => update('description', e.target.value)} placeholder="What happened?" className={`${inputClass} resize-none`} />
        </FormField>
        <FormField label="Notes">
          <textarea value={data.notes} rows={2} onChange={(e) => update('notes', e.target.value)} placeholder="Internal notes..." className={`${inputClass} resize-none`} />
        </FormField>

        <ErrorBanner error={error} />
        <FormActions onCancel={onClose} onSave={() => undefined} saving={saving} saveLabel={initial ? 'Update Claim' : 'Register Claim'} />
      </form>

      {showPicker && <CustomerPicker title="Select Customer" onSelect={(c: Customer) => { setCustomerId(c.id); setCustomerLabel(`${c.first_name} ${c.last_name}`); setShowPicker(false); }} onClose={() => setShowPicker(false)} />}
    </ModalForm>
  );
}
