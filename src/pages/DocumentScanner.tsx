import { useState, useCallback, useEffect } from 'react';
import {
  ScanLine, Upload, X, Check, AlertCircle, Loader2, FileText,
  Settings, ShieldCheck, RefreshCw, Pencil, UserPlus, UserCheck,
  Car, Bike, Truck, PlusCircle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { callEdgeFunction, logAudit } from '@/lib/ai';
import { formatDate } from '@/lib/utils';
import CustomerPicker from '@/components/CustomerPicker';
import { classifyVehicle, classLabel, normalizeRegNumber, toVehicleType } from '@/lib/vehicleReg';
import type { DocumentScan, Customer, PolicyType } from '@/types';

interface ExtractedField {
  value: string | null;
  confidence?: 'high' | 'medium' | 'low';
  original_text?: string | null;
}
interface Correction {
  field: string;
  original: string;
  suggested: string;
  reason?: string;
}
type VehicleClassValue = 'two_wheeler' | 'four_wheeler' | 'other_motor';

type VehicleMatchState = {
  scanId: string;
  regNormalized: string;
  regDisplay: string;
  regValid: boolean;
  regError?: string;
  regInput: string;
  classification: VehicleClassValue;
  makeModel: string;
  existingVehicles: { id: string; registration_number: string; customer_id: string; customers?: { first_name: string; last_name: string; phone: string } | null }[];
  customerMatches: Customer[];
};

interface ExtractionShape {
  fields?: Record<string, ExtractedField>;
  corrections?: Correction[];
  // legacy flat shape (older scans)
  [key: string]: unknown;
}

const FIELDS: { key: string; label: string; type?: 'date' | 'number' }[] = [
  { key: 'customer_name', label: 'Customer name' },
  { key: 'mobile', label: 'Mobile' },
  { key: 'policy_number', label: 'Policy number' },
  { key: 'insurer', label: 'Insurer' },
  { key: 'policy_category', label: 'Policy category' },
  { key: 'product_name', label: 'Product name' },
  { key: 'premium', label: 'Premium', type: 'number' },
  { key: 'sum_insured', label: 'Sum insured', type: 'number' },
  { key: 'vehicle_number', label: 'Vehicle number' },
  { key: 'vehicle_make_model', label: 'Vehicle make & model' },
  { key: 'vehicle_class', label: 'Vehicle class' },
  { key: 'idv', label: 'IDV' },
  { key: 'tp_coverage', label: 'TP coverage' },
  { key: 'chassis_number', label: 'Chassis number' },
  { key: 'engine_number', label: 'Engine number' },
  { key: 'renewal_due_date', label: 'Renewal Due Date', type: 'date' },
  { key: 'policy_start', label: 'Policy start', type: 'date' },
  { key: 'agent', label: 'Agent (Code Details)' },
];

const CONFIDENCE_STYLES: Record<string, string> = {
  high: 'bg-emerald-50 text-emerald-700',
  medium: 'bg-amber-50 text-amber-700',
  low: 'bg-rose-50 text-rose-700',
};

function normalizeFields(ext: ExtractionShape): Record<string, ExtractedField> {
  if (ext.fields) return ext.fields;
  // legacy flat extraction: wrap each scalar
  const out: Record<string, ExtractedField> = {};
  for (const [k, v] of Object.entries(ext)) {
    if (k === 'error' || k === 'raw' || k === 'fields' || k === 'corrections') continue;
    if (v == null || typeof v === 'object') continue;
    out[k] = { value: String(v), confidence: 'medium' };
  }
  return out;
}

export default function DocumentScanner() {
  const { user } = useAuth();
  const [scans, setScans] = useState<(DocumentScan & { customers: { first_name: string; last_name: string } | null })[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [extracting, setExtracting] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [config, setConfig] = useState<Record<string, boolean> | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  // per-scan editable state: scanId -> field values being reviewed
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  // duplicate matching result before save
  const [matching, setMatching] = useState<null | {
    scanId: string;
    customerMatches: Customer[];
    existingPolicy: boolean;
    name: string;
  }>(null);
  // vehicle match result before save (motor documents)
  const [vehicleMatch, setVehicleMatch] = useState<VehicleMatchState | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase
      .from('document_scans')
      .select('*, customers(first_name, last_name)')
      .eq('agent_id', user!.id)
      .order('created_at', { ascending: false });
    if (err) setError('Could not load scans.');
    else setScans((data ?? []) as (DocumentScan & { customers: { first_name: string; last_name: string } | null })[]);
    setLoading(false);
  }, [user]);

  const checkConfig = useCallback(async () => {
    const { data } = await callEdgeFunction<{ configured: Record<string, boolean> }>('document-scanner', { action: 'check_config' });
    setConfig(data?.configured ?? null);
  }, []);

  useEffect(() => { load(); checkConfig(); }, [load, checkConfig]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPendingFile(file);
    setShowPicker(true);
  };

  const handleUpload = async (customer: Customer | null) => {
    if (!pendingFile) return;
    setUploading(true);
    setError(null);

    const fileName = `${user!.id}/${Date.now()}-${pendingFile.name}`;
    if (pendingFile.size > 10 * 1024 * 1024) {
      setError('The file is too large. Maximum upload size is 10 MB.');
      setUploading(false);
      return;
    }
    const { error: uploadErr } = await supabase.storage
      .from('customer-documents')
      .upload(fileName, pendingFile);

    if (uploadErr) {
      const msg = uploadErr.message.toLowerCase();
      setError(
        msg.includes('size') || msg.includes('payload') ? 'The file is too large. Maximum upload size is 10 MB.'
          : msg.includes('mime') || msg.includes('type') ? 'This file type is not allowed. Upload a PDF, image (JPEG/PNG/WebP) or TXT file.'
          : `Could not upload the file: ${uploadErr.message}`
      );
      setUploading(false);
      return;
    }

    const { data: scan, error: scanErr } = await supabase
      .from('document_scans')
      .insert({
        agent_id: user!.id,
        customer_id: customer?.id ?? null,
        file_name: pendingFile.name,
        file_path: fileName,
        file_size: pendingFile.size,
        file_type: pendingFile.type,
      })
      .select()
      .single();

    if (scanErr) {
      setError('Could not create scan record.');
      setUploading(false);
      return;
    }

    await logAudit('document-scanner', 'upload', 'document_scans', scan.id, { file_name: pendingFile.name });

    // Send plain text as text and binary documents as attachments for reliable OCR.
    const isText = pendingFile.type === 'text/plain' || /\.(txt|text)$/i.test(pendingFile.name);
    const fileData = isText ? { fileContent: await readFileAsText(pendingFile) } : { fileBase64: await readFileAsBase64(pendingFile), fileMimeType: pendingFile.type || 'application/octet-stream' };

    setExtracting(scan.id);
    const { data: extData, error: extErr } = await callEdgeFunction<{ extracted: ExtractionShape }>('document-scanner', {
      action: 'extract',
      scanId: scan.id,
      ...fileData,
      fileName: pendingFile.name,
    });

    if (extErr || !extData) {
      setError(extErr ?? 'Could not extract data. You can still verify manually.');
    } else {
      await logAudit('document-scanner', 'extract', 'document_scans', scan.id);
    }

    setExtracting(null);
    setUploading(false);
    setPendingFile(null);
    setShowPicker(false);
    load();
  };

  const readFileAsText = (file: File): Promise<string> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve('');
      reader.readAsText(file);
    });
  };

  const readFileAsBase64 = (file: File): Promise<string> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
  };

  const startEditing = (scan: DocumentScan) => {
    const ext = (scan.extracted ?? {}) as ExtractionShape;
    const fields = normalizeFields(ext);
    const d: Record<string, string> = {};
    for (const f of FIELDS) d[f.key] = fields[f.key]?.value ?? '';
    setDraft(d);
    setEditingId(scan.id);
  };

  const saveEdits = async (scan: DocumentScan) => {
    const ext = (scan.extracted ?? {}) as ExtractionShape;
    const fields = normalizeFields(ext);
    const next: Record<string, ExtractedField> = { ...fields };
    for (const f of FIELDS) {
      const original = fields[f.key]?.value ?? null;
      const edited = draft[f.key] || null;
      if (edited !== original) {
        next[f.key] = { ...(fields[f.key] ?? { confidence: 'high' }), value: edited, original_text: original ?? fields[f.key]?.original_text ?? null };
      }
    }
    const { error: err } = await supabase
      .from('document_scans')
      .update({ extracted: { ...ext, fields: next } as unknown as Record<string, unknown> })
      .eq('id', scan.id);
    if (err) { setError('Could not save your edits.'); return; }
    setEditingId(null);
    load();
  };

  const handleVerify = async (scan: DocumentScan) => {
    setVerifyingId(scan.id);
    const { error: err } = await supabase
      .from('document_scans')
      .update({ verified: true, verified_at: new Date().toISOString() })
      .eq('id', scan.id);
    if (err) { setError('Could not mark as verified.'); setVerifyingId(null); return; }
    await logAudit('document-scanner', 'verify', 'document_scans', scan.id);
    setVerifyingId(null);
    load();
  };

  // Before saving: find matching customers and check for an existing policy
  const findMatches = async (scan: DocumentScan & { customers: { first_name: string; last_name: string } | null }) => {
    const ext = (scan.extracted ?? {}) as ExtractionShape;
    const fields = normalizeFields(ext);
    const name = (fields.customer_name?.value ?? '').trim();
    const mobile = (fields.mobile?.value ?? '').replace(/\D/g, '');
    const policyNumber = (fields.policy_number?.value ?? '').trim();
    const insurer = (fields.insurer?.value ?? '').trim();

    setError(null);

    // MOTOR documents: resolve the vehicle first (normalize, validate, find duplicates)
    const vehicleNumberRaw = (fields.vehicle_number?.value ?? '').trim();
    const catRaw = (fields.policy_category?.value ?? '').toLowerCase();
    const isMotor = catRaw.includes('motor') || catRaw.includes('car') || catRaw.includes('bike') || catRaw.includes('vehicle') || !!vehicleNumberRaw;
    if (isMotor && vehicleNumberRaw) {
      const reg = normalizeRegNumber(vehicleNumberRaw);

      // candidate customers for linking (same search as non-motor path)
      let customerMatches: Customer[] = [];
      if (scan.customer_id) {
        const { data } = await supabase.from('customers').select('*').eq('id', scan.customer_id).maybeSingle();
        if (data) customerMatches = [data as Customer];
      } else if (mobile) {
        const { data } = await supabase.from('customers').select('*').ilike('phone', `%${mobile.slice(-10)}%`).limit(5);
        customerMatches = (data ?? []) as Customer[];
      }
      if (customerMatches.length === 0 && name) {
        const firstName = name.split(/\s+/)[0];
        const { data } = await supabase.from('customers').select('*').ilike('first_name', `%${firstName}%`).limit(5);
        customerMatches = (data ?? []) as Customer[];
      }
      const makeModel = (fields.vehicle_make_model?.value ?? '').trim();
      const clsRaw = (fields.vehicle_class?.value ?? '').toLowerCase();
      const classification: 'two_wheeler' | 'four_wheeler' | 'other_motor' =
        clsRaw.includes('two') ? 'two_wheeler' :
        clsRaw.includes('four') ? 'four_wheeler' :
        clsRaw.includes('other') ? 'other_motor' :
        classifyVehicle(makeModel, fields.vehicle_class?.value ?? null);

      // duplicate vehicle search on the normalized registration
      let existingVehicles: { id: string; registration_number: string; customer_id: string; customers?: { first_name: string; last_name: string; phone: string } | null }[] = [];
      if (reg.normalized) {
        const { data } = await supabase
          .from('vehicles')
          .select('id, registration_number, customer_id, customers(first_name, last_name, phone)')
          .eq('registration_number', reg.normalized)
          .limit(5);
        existingVehicles = (data ?? []) as unknown as typeof existingVehicles;
      }

      setVehicleMatch({
        scanId: scan.id,
        regNormalized: reg.normalized,
        regDisplay: reg.display,
        regValid: reg.valid,
        regError: reg.error,
        regInput: vehicleNumberRaw,
        classification,
        makeModel,
        existingVehicles,
        customerMatches,
      });
      return;
    }

    // prefer the linked customer; otherwise search by mobile, then name
    let customerMatches: Customer[] = [];
    if (scan.customer_id) {
      const { data } = await supabase.from('customers').select('*').eq('id', scan.customer_id).maybeSingle();
      if (data) customerMatches = [data as Customer];
    } else if (mobile) {
      const { data } = await supabase.from('customers').select('*').ilike('phone', `%${mobile.slice(-10)}%`).limit(5);
      customerMatches = (data ?? []) as Customer[];
    }
    if (customerMatches.length === 0 && name) {
      const firstName = name.split(/\s+/)[0];
      const { data } = await supabase.from('customers').select('*').ilike('first_name', `%${firstName}%`).limit(5);
      customerMatches = (data ?? []) as Customer[];
    }

    // existing policy with same number (insurer may be abbreviated in the doc)
    let existingPolicy = false;
    if (policyNumber) {
      let q = supabase.from('policies').select('id').eq('policy_number', policyNumber).limit(1);
      if (insurer) q = q.or(`insurer.ilike.%${insurer}%`);
      const { data } = await q;
      existingPolicy = (data ?? []).length > 0;
    }

    setMatching({
      scanId: scan.id,
      customerMatches,
      existingPolicy,
      name: name || scan.file_name,
    });
  };

  // Save a motor policy: create/reuse the vehicle, link customer, then insert policy
  const saveMotorPolicy = async (
    scan: DocumentScan,
    vm: VehicleMatchState,
    choice: { vehicleId?: string; customer: Customer | { id: string } | 'new' },
  ) => {
    const ext = (scan.extracted ?? {}) as ExtractionShape;
    const fields = normalizeFields(ext);
    const toNum = (v?: string | null) => (v ? parseFloat(v.replace(/[^0-9.]/g, '')) || null : null);

    // resolve customer (never silently create duplicates)
    let customerId: string;
    if (choice.customer === 'new') {
      const name = (fields.customer_name?.value ?? '').trim();
      if (!name) { setError('Cannot create a customer without a name — link one instead.'); return; }
      const parts = name.split(/\s+/);
      const { data, error: insErr } = await supabase
        .from('customers')
        .insert({ first_name: parts[0], last_name: parts.slice(1).join(' ') || '-', phone: (fields.mobile?.value ?? '').replace(/\D/g, '') || '-' })
        .select('id')
        .single();
      if (insErr || !data) { setError('Could not create the customer record.'); return; }
      customerId = data.id;
    } else {
      customerId = choice.customer.id;
    }

    // reuse existing vehicle or create a classified new one
    let vehicleId: string | null = null;
    if (choice.vehicleId) {
      vehicleId = choice.vehicleId;
    } else {
      const vt = toVehicleType(vm.classification);
      const { data, error: vehErr } = await supabase
        .from('vehicles')
        .insert({
          customer_id: customerId,
          registration_number: vm.regNormalized,
          vehicle_type: vt,
          make: vm.makeModel.split(/\s+/)[0] || null,
          model: vm.makeModel.split(/\s+/).slice(1).join(' ') || null,
          insurance_expiry: fields.renewal_due_date?.value || null,
          notes: 'Added from document scan.',
        })
        .select('id')
        .single();
      if (vehErr || !data) { setError('Could not save the vehicle record.'); return; }
      vehicleId = data.id;
    }

    const insurer = (fields.insurer?.value ?? '').trim();
    const policyNumber = (fields.policy_number?.value ?? '').trim();
    if (!insurer || !policyNumber) { setError('Insurer and policy number are required. Fill them in before saving.'); return; }

    const idv = toNum(fields.idv?.value);
    const tp = fields.tp_coverage?.value ?? null;
    const details: Record<string, unknown> = {
      vehicle_registration: vm.regNormalized,
      vehicle_make_model: vm.makeModel || null,
    };
    if (idv) details['idv'] = idv;
    if (tp) details['motor_policy_type'] = 'third_party';

    const { error: err } = await supabase.from('policies').insert({
      agent_id: user!.id,
      customer_id: customerId,
      vehicle_id: vehicleId,
      policy_type: 'motor',
      insurer,
      policy_number: policyNumber,
      product_name: fields.product_name?.value ?? null,
      premium: toNum(fields.premium?.value),
      coverage_amount: idv,
      start_date: fields.policy_start?.value || null,
      expiry_date: fields.renewal_due_date?.value || null,
      status: 'active',
      details,
      notes: `Imported from document scan. TP coverage: ${tp ?? '—'}. Agent: ${fields.agent?.value ?? '—'}.`,
    });
    if (err) { setError('Could not save as policy.'); return; }
    await supabase.from('document_scans').update({ verified: true, verified_at: new Date().toISOString() }).eq('id', scan.id);
    await logAudit('document-scanner', 'save_as_policy', 'document_scans', scan.id);
    setVehicleMatch(null);
    load();
  };

  // Save policy against a chosen (or new) customer from the match dialog
  const savePolicyToCustomer = async (
    scan: DocumentScan,
    customer: Customer | 'new',
  ) => {
    const ext = (scan.extracted ?? {}) as ExtractionShape;
    const fields = normalizeFields(ext);
    const cat = (fields.policy_category?.value ?? '').toLowerCase();
    const policyType: PolicyType = cat.includes('life') ? 'life' : cat.includes('health') ? 'health' : cat.includes('motor') ? 'motor' : 'general';
    const toNum = (v?: string | null) => (v ? parseFloat(v.replace(/[^0-9.]/g, '')) || null : null);

    let customerId = scan.customer_id;
    if (customer === 'new') {
      const name = (fields.customer_name?.value ?? '').trim();
      if (!name) { setError('Cannot create a customer without a name — link one instead.'); return; }
      const parts = name.split(/\s+/);
      const { data, error: insErr } = await supabase
        .from('customers')
        .insert({
          first_name: parts[0],
          last_name: parts.slice(1).join(' ') || '-',
          phone: (fields.mobile?.value ?? '').replace(/\D/g, '') || '-',
        })
        .select('id')
        .single();
      if (insErr || !data) { setError('Could not create the customer record.'); return; }
      customerId = data.id;
    } else {
      customerId = customer.id;
    }
    if (!customerId) { setError('No customer linked — match one first.'); return; }

    const insurer = (fields.insurer?.value ?? '').trim();
    const policyNumber = (fields.policy_number?.value ?? '').trim();
    if (!insurer || !policyNumber) { setError('Insurer and policy number are required. Fill them in before saving.'); return; }

    const { error: err } = await supabase.from('policies').insert({
      agent_id: user!.id,
      customer_id: customerId,
      policy_type: policyType,
      insurer,
      policy_number: policyNumber,
      product_name: fields.product_name?.value ?? null,
      premium: toNum(fields.premium?.value),
      coverage_amount: toNum(fields.sum_insured?.value),
      start_date: fields.policy_start?.value || null,
      expiry_date: fields.renewal_due_date?.value || null,
      status: 'active',
      notes: `Imported from document scan. Vehicle: ${fields.vehicle_number?.value ?? '—'}. Agent: ${fields.agent?.value ?? '—'}.`,
    });
    if (err) { setError('Could not save as policy.'); return; }
    await supabase.from('document_scans').update({ verified: true, verified_at: new Date().toISOString() }).eq('id', scan.id);
    await logAudit('document-scanner', 'save_as_policy', 'document_scans', scan.id);
    setMatching(null);
    load();
  };

  const isConfigured = config?.GEMINI_API_KEY;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0a1f44] flex items-center justify-center flex-shrink-0">
            <ScanLine className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">Document Scanner</h2>
            <p className="text-sm text-slate-500">Upload and extract policy details with AI</p>
          </div>
        </div>
        <button onClick={() => setShowConfig(!showConfig)} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500">
          <Settings className="w-5 h-5" />
        </button>
      </div>

      {showConfig && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h3 className="font-bold text-slate-900 text-sm">Scanner Configuration</h3>
          {config === null ? (
            <p className="text-sm text-slate-500">Checking...</p>
          ) : isConfigured ? (
            <div className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3">
              <Check className="w-4 h-4" /> Gemini API key is configured. Extraction is ready.
            </div>
          ) : (
            <div className="flex items-start gap-2 text-sm text-amber-700 bg-amber-50 rounded-lg p-3">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Gemini API key not configured</p>
                <p className="mt-1">Add <code className="bg-amber-100 px-1 rounded">GEMINI_API_KEY</code> as an edge function secret to enable AI extraction.</p>
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Upload */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <label className="w-full flex flex-col items-center justify-center py-8 border-2 border-dashed border-slate-200 rounded-xl cursor-pointer hover:border-[#0a1f44] transition-colors">
          {uploading ? (
            <Loader2 className="w-8 h-8 text-[#0a1f44] animate-spin mb-2" />
          ) : (
            <Upload className="w-8 h-8 text-slate-400 mb-2" />
          )}
          <p className="text-sm font-semibold text-slate-700">
            {uploading ? 'Uploading...' : 'Upload policy document'}
          </p>
          <p className="text-xs text-slate-400 mt-1">PDF, photo or text file</p>
          <input type="file" accept=".pdf,.txt,.text,image/*" onChange={handleFileSelect} className="hidden" disabled={uploading} />
        </label>
      </div>

      {/* Scans list */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-amber-200 border-t-amber-500 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading scans...</p>
        </div>
      ) : scans.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <ScanLine className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No documents scanned yet. Upload a policy document to extract details.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {scans.map((scan) => {
            const ext = (scan.extracted ?? {}) as ExtractionShape;
            const fields = normalizeFields(ext);
            const corrections = ext.corrections ?? [];
            const isEditing = editingId === scan.id;
            const lowConfidence = FIELDS.filter((f) => fields[f.key]?.confidence === 'low' && fields[f.key]?.value);
            return (
              <div key={scan.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 rounded-lg bg-[#0a1f44]/10 flex items-center justify-center flex-shrink-0">
                      <FileText className="w-4 h-4 text-[#0a1f44]" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900 text-sm truncate">{scan.file_name}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {scan.customers ? `${scan.customers.first_name} ${scan.customers.last_name}` : 'No customer linked'}
                        {' · '}{formatDate(scan.created_at)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {scan.verified ? (
                      <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-full">
                        <ShieldCheck className="w-3.5 h-3.5" /> Verified
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-1 rounded-full">
                        <AlertCircle className="w-3.5 h-3.5" /> Needs verification
                      </span>
                    )}
                  </div>
                </div>

                {extracting === scan.id ? (
                  <div className="flex items-center gap-2 text-sm text-slate-500 bg-slate-50 rounded-lg p-3">
                    <Loader2 className="w-4 h-4 animate-spin" /> Extracting data with AI...
                  </div>
                ) : fields && Object.keys(fields).length > 0 ? (
                  <div className="space-y-2">
                    {lowConfidence.length > 0 && !scan.verified && (
                      <div className="flex items-center gap-2 text-xs font-semibold text-rose-700 bg-rose-50 rounded-lg p-2.5">
                        <AlertCircle className="w-3.5 h-3.5" />
                        {lowConfidence.length} field{lowConfidence.length !== 1 ? 's' : ''} flagged as uncertain: {lowConfidence.map((f) => f.label).join(', ')} — please check before saving.
                      </div>
                    )}
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Extracted information (edit anything before saving):</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {FIELDS.map((f) => {
                        const field = fields[f.key];
                        const val = isEditing ? draft[f.key] : (field?.value ?? '');
                        if (!isEditing && (field?.value == null || field?.value === '')) return null;
                        const conf = field?.confidence;
                        const original = field?.original_text;
                        const changedByAi = original && original !== field?.value;
                        return (
                          <div key={f.key} className={`rounded-lg p-2 ${conf === 'low' ? 'bg-rose-50' : conf === 'medium' ? 'bg-amber-50' : 'bg-slate-50'}`}>
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs text-slate-500">{f.label}</p>
                              {conf && !isEditing && (
                                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full capitalize ${CONFIDENCE_STYLES[conf]}`}>{conf}</span>
                              )}
                            </div>
                            {isEditing ? (
                              <input
                                type={f.type ?? 'text'}
                                value={val}
                                onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                                className="mt-1 w-full px-2 py-1.5 rounded border border-slate-200 text-sm text-slate-900 focus:border-teal-500 outline-none"
                              />
                            ) : (
                              <p className="text-sm text-slate-900 font-medium mt-0.5">{String(field?.value ?? '')}</p>
                            )}
                            {changedByAi && !isEditing && (
                              <p className="text-[11px] text-slate-400 mt-0.5">Original: “{String(original)}” — AI suggested a correction</p>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {corrections.length > 0 && !isEditing && (
                      <details className="bg-slate-50 rounded-lg p-3">
                        <summary className="text-xs font-semibold text-slate-600 cursor-pointer">
                          AI corrections applied ({corrections.length}) — review them
                        </summary>
                        <ul className="mt-2 space-y-1.5">
                          {corrections.map((c, i) => (
                            <li key={i} className="text-xs text-slate-600">
                              <span className="font-semibold capitalize">{c.field.replace(/_/g, ' ')}:</span> “{c.original}” → “{c.suggested}”
                              {c.reason ? <span className="text-slate-400"> ({c.reason})</span> : null}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}

                    {!scan.verified && (
                      <div className="flex gap-2 pt-1">
                        {isEditing ? (
                          <>
                            <button onClick={() => saveEdits(scan)}
                              className="flex-1 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 flex items-center justify-center gap-1.5">
                              <Check className="w-3.5 h-3.5" /> Save edits
                            </button>
                            <button onClick={() => setEditingId(null)}
                              className="flex-1 py-2 rounded-lg border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50">
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button onClick={() => startEditing(scan)}
                              className="flex-1 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200 flex items-center justify-center gap-1.5">
                              <Pencil className="w-3.5 h-3.5" /> Edit
                            </button>
                            <button onClick={() => handleVerify(scan)} disabled={verifyingId === scan.id}
                              className="flex-1 py-2 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100 flex items-center justify-center gap-1.5">
                              {verifyingId === scan.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                              Verify
                            </button>
                            <button onClick={() => findMatches(scan)}
                              className="flex-1 py-2 rounded-lg bg-[#0a1f44] text-white text-xs font-semibold hover:bg-[#0f2956]">
                              Save as policy
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">No data extracted yet. {isConfigured ? 'The extraction may have failed.' : 'Configure Gemini API key to enable extraction.'}</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Customer matching dialog before save */}
      {matching && (
        <CustomerMatchDialog
          matching={matching}
          onClose={() => setMatching(null)}
          onSaveToCustomer={(c) => {
            const scan = scans.find((s) => s.id === matching.scanId);
            if (scan) savePolicyToCustomer(scan, c);
          }}
          onLinkFirst={() => {
            // no confident match: open picker to choose a customer manually
            const scan = scans.find((s) => s.id === matching.scanId);
            setMatching(null);
            if (scan) { setPendingFile(null); startLinkAndSave(scan); }
          }}
        />
      )}

      {showPicker && pendingFile && (
        <>
          <CustomerPicker
            title={`Link "${pendingFile.name}" to customer (optional)`}
            onSelect={(c) => handleUpload(c)}
            onClose={() => { setShowPicker(false); setPendingFile(null); }}
          />
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50">
            <button onClick={() => handleUpload(null)}
              className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-semibold text-slate-600 shadow-lg hover:bg-slate-50">
              Upload without customer
            </button>
          </div>
        </>
      )}

      {/* Vehicle match dialog for motor documents */}
      {vehicleMatch && (
        <VehicleMatchDialog
          vm={vehicleMatch}
          onClose={() => setVehicleMatch(null)}
          onProceed={(choice) => {
            const scan = scans.find((s) => s.id === vehicleMatch.scanId);
            if (!scan) return;
            saveMotorPolicy(scan, {
              ...vehicleMatch,
              classification: choice.classification ?? vehicleMatch.classification,
              makeModel: choice.makeModel ?? vehicleMatch.makeModel,
              regNormalized: choice.regNormalized || vehicleMatch.regNormalized,
            }, choice);
          }}
        />
      )}
    </div>
  );

  // sets picker flow to attach a customer then save — reuses pendingFile picker UI
  function startLinkAndSave(_scan: DocumentScan) {
    // The picker flow above is upload-driven; for re-linking an existing scan the
    // agent can Edit the scan and use Save as policy after linking in Customer page.
    setError('No confident match found. Link the scan to a customer from the customer page, then save it as a policy there.');
  }
}

function CustomerMatchDialog({ matching, onClose, onSaveToCustomer, onLinkFirst }: {
  matching: { customerMatches: Customer[]; existingPolicy: boolean; name: string };
  onClose: () => void;
  onSaveToCustomer: (c: Customer | 'new') => void;
  onLinkFirst: () => void;
}) {
  const certain = matching.customerMatches.length === 1;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl p-5 w-full max-w-md space-y-4 max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-sm font-bold text-slate-900">Match to customer before saving</h3>

        {matching.existingPolicy && (
          <div className="flex items-start gap-2 text-sm text-amber-700 bg-amber-50 rounded-lg p-3">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>A policy with this number already exists in your CRM. Saving again would create a duplicate — check the Policies page first.</span>
          </div>
        )}

        {matching.customerMatches.length === 0 ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">No existing customer matches this document. You can create a new customer from the extracted name and mobile, or cancel and link it to an existing customer.</p>
            <button
              onClick={() => onSaveToCustomer('new')}
              disabled={!matching.name}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-teal-600 text-white font-semibold text-sm disabled:opacity-50"
            >
              <UserPlus className="w-4 h-4" /> Create new customer & save policy
            </button>
            <button onClick={onLinkFirst} className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm">
              <UserCheck className="w-4 h-4" /> I'll link a customer myself
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-slate-600">
              {certain ? 'One possible match found:' : `${matching.customerMatches.length} possible matches found — confirm the right one:`}
            </p>
            {matching.customerMatches.map((c) => (
              <button
                key={c.id}
                onClick={() => onSaveToCustomer(c)}
                className="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-teal-400 hover:bg-teal-50/50 transition-colors"
              >
                <p className="font-semibold text-slate-900 text-sm">{c.first_name} {c.last_name}</p>
                <p className="text-xs text-slate-500">{c.phone}{c.city ? ` · ${c.city}` : ''}</p>
              </button>
            ))}
            <button onClick={() => onSaveToCustomer('new')} className="w-full py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm">
              None of these — create new customer
            </button>
          </div>
        )}

        <button onClick={onClose} className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-600 font-semibold text-sm">Cancel</button>
      </div>
    </div>
  );
}

type VehicleChoice = {
  vehicleId?: string;
  customer: Customer | { id: string } | 'new';
  classification?: VehicleClassValue;
  makeModel?: string;
  regNormalized?: string;
};

function VehicleMatchDialog({ vm, onClose, onProceed }: {
  vm: VehicleMatchState;
  onClose: () => void;
  onProceed: (choice: VehicleChoice) => void;
}) {
  const [regInput, setRegInput] = useState(vm.regInput);
  const [classification, setClassification] = useState<VehicleClassValue>(vm.classification);
  const [makeModel, setMakeModel] = useState(vm.makeModel);
  // step 1: confirm vehicle; step 2: confirm which existing vehicle / customer
  const [step, setStep] = useState<'vehicle' | 'existing-owner' | 'customer'>('vehicle');
  const [chosenVehicle, setChosenVehicle] = useState<NonNullable<VehicleMatchState['existingVehicles'][number]> | null>(null);

  const reg = normalizeRegNumber(regInput);
  const ownerOf = (v: typeof vm.existingVehicles[number]) => {
    const c = v.customers as unknown;
    return Array.isArray(c) ? (c[0] ?? null) : (c ?? null);
  };
  const existingOwner = chosenVehicle ? ownerOf({ ...chosenVehicle } as typeof vm.existingVehicles[number]) : null;

  const classOptions: { value: VehicleClassValue; label: string; icon: typeof Car }[] = [
    { value: 'four_wheeler', label: 'Four-Wheeler', icon: Car },
    { value: 'two_wheeler', label: 'Two-Wheeler', icon: Bike },
    { value: 'other_motor', label: 'Other Motor', icon: Truck },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl p-5 w-full max-w-md space-y-4 max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        {step === 'vehicle' && (
          <>
            <h3 className="text-sm font-bold text-slate-900">Confirm vehicle details</h3>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-500">Vehicle registration number</label>
              <input
                value={regInput}
                onChange={(e) => setRegInput(e.target.value.toUpperCase())}
                placeholder="MH 01 AB 1234"
                className={`w-full px-3 py-2 rounded-xl border text-sm font-semibold tracking-wide outline-none ${reg.valid ? 'border-emerald-300 focus:border-emerald-500' : regInput ? 'border-amber-300 focus:border-amber-500' : 'border-slate-200'}`}
              />
              {regInput.trim() && (
                reg.valid ? (
                  <p className="text-xs text-emerald-700 bg-emerald-50 rounded-lg p-2">
                    Recognised: <span className="font-bold">{reg.display}</span>
                  </p>
                ) : (
                  <p className="text-xs text-amber-700 bg-amber-50 rounded-lg p-2 flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                    {reg.error ?? 'This does not look like a valid Indian registration number — check it before saving.'}
                  </p>
                )
              )}
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-500">Vehicle class</label>
              <div className="grid grid-cols-3 gap-2">
                {classOptions.map(({ value, label, icon: Icon }) => (
                  <button key={value} onClick={() => setClassification(value)}
                    className={`flex flex-col items-center gap-1 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${classification === value ? 'border-teal-500 bg-teal-50 text-teal-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                    <Icon className="w-4 h-4" /> {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-500">Make & model (from document)</label>
              <input
                value={makeModel}
                onChange={(e) => setMakeModel(e.target.value)}
                placeholder="e.g. Maruti Swift VXi"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:border-teal-500"
              />
              <p className="text-[11px] text-slate-400">
                Classification is based on the document, not a live RTO lookup — please confirm it is correct.
              </p>
            </div>

            {vm.existingVehicles.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-600">
                  {vm.existingVehicles.length} existing vehicle{vm.existingVehicles.length !== 1 ? 's' : ''} with this registration:
                </p>
                {vm.existingVehicles.map((v) => {
                  const owner = ownerOf(v);
                  return (
                    <button key={v.id} onClick={() => { setChosenVehicle(v); setStep('existing-owner'); }}
                      className="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-teal-400 hover:bg-teal-50/50 transition-colors">
                      <p className="font-semibold text-slate-900 text-sm">{v.registration_number}</p>
                      <p className="text-xs text-slate-500">
                        {owner ? `Linked to ${owner.first_name} ${owner.last_name}` : 'Linked customer unknown'}
                        {owner?.phone ? ` · ${owner.phone}` : ''}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            <button
              onClick={() => { setStep('customer'); }}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-teal-600 text-white font-semibold text-sm disabled:opacity-50"
              disabled={!regInput.trim()}
            >
              <PlusCircle className="w-4 h-4" />
              {vm.existingVehicles.length > 0 ? 'None of these — create new vehicle' : 'Continue — choose customer'}
            </button>

            <button onClick={onClose} className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-600 font-semibold text-sm">Cancel</button>
          </>
        )}

        {step === 'existing-owner' && chosenVehicle && (
          <>
            <h3 className="text-sm font-bold text-slate-900">Confirm ownership before saving</h3>
            <div className="text-sm text-slate-600 bg-slate-50 rounded-xl p-3 space-y-1">
              <p>Vehicle <span className="font-semibold">{chosenVehicle.registration_number}</span> is already linked to{' '}
                <span className="font-semibold">{existingOwner ? `${existingOwner.first_name} ${existingOwner.last_name}` : 'a customer'}</span>.</p>
              {vm.customerMatches.some((c) => c.id === chosenVehicle.customer_id) ? (
                <p>This matches the customer on the document — saving will link the new policy to this vehicle.</p>
              ) : (
                <p className="text-amber-700">This looks like an ownership change or a shared vehicle. Confirm who this new policy belongs to.</p>
              )}
            </div>
            {existingOwner && (
              <button
                onClick={() => onProceed({
                  vehicleId: chosenVehicle.id,
                  customer: { id: chosenVehicle.customer_id },
                  classification,
                  makeModel,
                  regNormalized: reg.normalized || vm.regNormalized,
                })}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-teal-600 text-white font-semibold text-sm"
              >
                <Check className="w-4 h-4" /> Save policy for {existingOwner.first_name} {existingOwner.last_name}
              </button>
            )}
            <button onClick={() => setStep('customer')} className="w-full py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm">
              Different customer
            </button>
            <button onClick={() => setStep('vehicle')} className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-600 font-semibold text-sm">Back</button>
          </>
        )}

        {step === 'customer' && (
          <>
            <h3 className="text-sm font-bold text-slate-900">Which customer owns this vehicle?</h3>
            {vm.customerMatches.length > 0 ? (
              <div className="space-y-2">
                <p className="text-sm text-slate-600">Possible matches from your CRM — confirm the right one:</p>
                {vm.customerMatches.map((c) => (
                  <button key={c.id}
                    onClick={() => onProceed({
                      customer: c,
                      classification,
                      makeModel,
                      regNormalized: reg.normalized || vm.regNormalized,
                    })}
                    className="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-teal-400 hover:bg-teal-50/50 transition-colors">
                    <p className="font-semibold text-slate-900 text-sm">{c.first_name} {c.last_name}</p>
                    <p className="text-xs text-slate-500">{c.phone}{c.city ? ` · ${c.city}` : ''}</p>
                  </button>
                ))}
                <button
                  onClick={() => onProceed({
                    customer: 'new',
                    classification,
                    makeModel,
                    regNormalized: reg.normalized || vm.regNormalized,
                  })}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-teal-600 text-white font-semibold text-sm"
                >
                  <UserPlus className="w-4 h-4" /> Create new customer
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-slate-600">No existing customer matches this document. A new customer will be created from the extracted name and mobile.</p>
                <button
                  onClick={() => onProceed({
                    customer: 'new',
                    classification,
                    makeModel,
                    regNormalized: reg.normalized || vm.regNormalized,
                  })}
                  disabled={!(vm.makeModel !== undefined)}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-teal-600 text-white font-semibold text-sm disabled:opacity-50"
                >
                  <UserPlus className="w-4 h-4" /> Continue with new customer
                </button>
              </div>
            )}
            <button onClick={() => setStep('vehicle')} className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-600 font-semibold text-sm">Back</button>
          </>
        )}
      </div>
    </div>
  );
}
