import { useState, useCallback, useEffect } from 'react';
import {
  ScanLine, Upload, X, Check, AlertCircle, Loader2, FileText,
  Settings, ShieldCheck, RefreshCw,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { callEdgeFunction, logAudit } from '@/lib/ai';
import { formatDate } from '@/lib/utils';
import CustomerPicker from '@/components/CustomerPicker';
import type { DocumentScan, Customer, PolicyType } from '@/types';

const EXTRACTED_FIELDS: { key: string; label: string }[] = [
  { key: 'policy_number', label: 'Policy number' },
  { key: 'insurer', label: 'Insurer' },
  { key: 'product_name', label: 'Product name' },
  { key: 'premium', label: 'Premium' },
  { key: 'sum_insured', label: 'Sum insured' },
  { key: 'policy_start', label: 'Policy start' },
  { key: 'policy_expiry', label: 'Policy expiry' },
  { key: 'nominee_name', label: 'Nominee name' },
  { key: 'nominee_relationship', label: 'Nominee relationship' },
  { key: 'important_exclusions', label: 'Important exclusions' },
  { key: 'conditions', label: 'Conditions' },
];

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
    const { error: uploadErr } = await supabase.storage
      .from('documents')
      .upload(fileName, pendingFile);

    if (uploadErr) {
      setError('Could not upload file. Make sure the documents storage bucket exists.');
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

    // Read file content for extraction
    const textContent = await readFileAsText(pendingFile);

    setExtracting(scan.id);
    const { data: extData, error: extErr } = await callEdgeFunction<{ extracted: Record<string, unknown> }>('document-scanner', {
      action: 'extract',
      scanId: scan.id,
      fileContent: textContent,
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

  const handleSaveAsPolicy = async (scan: DocumentScan & { customers: { first_name: string; last_name: string } | null }) => {
    if (!scan.customer_id || !scan.extracted) return;
    const ext = scan.extracted as Record<string, unknown>;
    const { error: err } = await supabase.from('policies').insert({
      agent_id: user!.id,
      customer_id: scan.customer_id,
      policy_type: 'general',
      insurer: (ext.insurer as string) ?? 'Unknown',
      policy_number: (ext.policy_number as string) ?? 'N/A',
      product_name: (ext.product_name as string) ?? null,
      premium: ext.premium ? parseFloat(String(ext.premium).replace(/[^0-9.]/g, '')) || null : null,
      coverage_amount: ext.sum_insured ? parseFloat(String(ext.sum_insured).replace(/[^0-9.]/g, '')) || null : null,
      start_date: (ext.policy_start as string) ?? null,
      expiry_date: (ext.policy_expiry as string) ?? null,
      status: 'active',
      notes: `Imported from document scan. Exclusions: ${ext.important_exclusions ?? 'N/A'}`,
    });
    if (err) { setError('Could not save as policy.'); return; }
    await supabase.from('document_scans').update({ verified: true, verified_at: new Date().toISOString() }).eq('id', scan.id);
    await logAudit('document-scanner', 'save_as_policy', 'document_scans', scan.id);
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
          <p className="text-xs text-slate-400 mt-1">PDF or text file</p>
          <input type="file" accept=".pdf,.txt,.text" onChange={handleFileSelect} className="hidden" disabled={uploading} />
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
            const ext = scan.extracted as Record<string, unknown> | null;
            const isExtracting = extracting === scan.id;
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

                {isExtracting ? (
                  <div className="flex items-center gap-2 text-sm text-slate-500 bg-slate-50 rounded-lg p-3">
                    <Loader2 className="w-4 h-4 animate-spin" /> Extracting data with AI...
                  </div>
                ) : ext && Object.keys(ext).length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Extracted information (verify before saving):</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {EXTRACTED_FIELDS.map((f) => {
                        const val = ext[f.key];
                        if (val == null || val === '') return null;
                        return (
                          <div key={f.key} className="bg-slate-50 rounded-lg p-2">
                            <p className="text-xs text-slate-500">{f.label}</p>
                            <p className="text-sm text-slate-900 font-medium mt-0.5">{String(val)}</p>
                          </div>
                        );
                      })}
                    </div>
                    {!scan.verified && (
                      <div className="flex gap-2 pt-1">
                        <button onClick={() => handleVerify(scan)} disabled={verifyingId === scan.id}
                          className="flex-1 py-2 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100 flex items-center justify-center gap-1.5">
                          {verifyingId === scan.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                          Verify
                        </button>
                        {scan.customer_id && (
                          <button onClick={() => handleSaveAsPolicy(scan)}
                            className="flex-1 py-2 rounded-lg bg-[#0a1f44] text-white text-xs font-semibold hover:bg-[#0f2956]">
                            Save as policy
                          </button>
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
    </div>
  );
}
