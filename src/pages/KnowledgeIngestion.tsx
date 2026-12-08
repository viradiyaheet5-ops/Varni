import { useCallback, useEffect, useRef, useState } from 'react';
import {
  UploadCloud, Link2, FileText, Loader2, CheckCircle2, XCircle, Clock,
  RefreshCw, Trash2, Search, X, FileCheck2, Ban, Layers, DatabaseZap, History,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import ModalForm, { inputClass } from '@/components/ModalForm';
import { logAudit } from '@/lib/ai';
import type { KbDocument, KbIngestionLog } from '@/types';

const DOC_TYPE_LABEL: Record<string, string> = {
  pdf: 'PDF', docx: 'DOCX', xlsx: 'XLSX', csv: 'CSV', image: 'Image', url: 'Web page', text: 'Text',
};

const STATUS_STYLE: Record<string, { cls: string; label: string }> = {
  uploaded: { cls: 'bg-slate-100 text-slate-600', label: 'Uploaded' },
  processing: { cls: 'bg-amber-50 text-amber-700', label: 'Processing' },
  extracted: { cls: 'bg-sky-50 text-sky-700', label: 'Extracted' },
  pending_approval: { cls: 'bg-indigo-50 text-indigo-700', label: 'Awaiting approval' },
  approved: { cls: 'bg-emerald-50 text-emerald-700', label: 'Indexed' },
  failed: { cls: 'bg-rose-50 text-rose-700', label: 'Failed' },
  superseded: { cls: 'bg-slate-100 text-slate-400', label: 'Superseded' },
};

const ACCEPT = '.pdf,.docx,.xlsx,.csv,.txt,image/*';

export default function KnowledgeIngestion() {
  const { user } = useAuth();
  const [docs, setDocs] = useState<KbDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [showUrlForm, setShowUrlForm] = useState(false);
  const [url, setUrl] = useState('');
  const [submittingUrl, setSubmittingUrl] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<KbDocument | null>(null);
  const [logs, setLogs] = useState<KbIngestionLog[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase
      .from('kb_documents')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);
    if (err) setError('Could not load the document library.');
    setDocs((data ?? []) as KbDocument[]);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const openLogs = async (doc: KbDocument) => {
    setSelectedDoc(doc);
    const { data } = await supabase
      .from('kb_ingestion_logs')
      .select('*')
      .eq('document_id', doc.id)
      .order('created_at', { ascending: true });
    setLogs((data ?? []) as KbIngestionLog[]);
  };

  const uploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    let ok = 0;
    let dup = 0;
    let failed = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setUploadProgress(`Processing ${i + 1} of ${files.length}: ${file.name}`);
      if (file.size > 20 * 1024 * 1024) {
        setError(`${file.name} is larger than 20 MB and was skipped.`);
        continue;
      }
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.onerror = () => reject(new Error('read error'));
        reader.readAsDataURL(file);
      });
      const { data, error: fnErr } = await supabase.functions.invoke('kb-ingestion', {
        body: { action: 'ingest_file', fileName: file.name, mimeType: file.type, base64 },
      });
      if (fnErr) { failed++; setError(`${file.name}: processing failed. Check your connection and try again.`); continue; }
      if (data?.duplicate) { dup++; continue; }
      if (data?.ok) ok++; else failed++;
    }
    setUploading(false);
    setUploadProgress('');
    if (ok > 0) setNotice(`${ok} document${ok > 1 ? 's' : ''} processed and awaiting approval.${dup > 0 ? ` ${dup} duplicate${dup > 1 ? 's' : ''} skipped.` : ''}${failed > 0 ? ` ${failed} failed — see the document's log for details.` : ''}`);
    else if (dup > 0) setNotice(`${dup} duplicate${dup > 1 ? 's' : ''} skipped — those documents are already in the library.`);
    load();
  };

  const ingestUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || submittingUrl) return;
    setSubmittingUrl(true);
    setError(null);
    const { data, error: fnErr } = await supabase.functions.invoke('kb-ingestion', {
      body: { action: 'ingest_url', url: url.trim() },
    });
    setSubmittingUrl(false);
    if (fnErr || !data?.ok) {
      setError(data?.error ?? 'The website could not be ingested. Check the URL and try again.');
      return;
    }
    if (data.duplicate) {
      setNotice('This content is already in the library (matched by file content), so it was skipped.');
    } else {
      setNotice('Web page processed and awaiting approval.');
    }
    setUrl('');
    setShowUrlForm(false);
    load();
  };

  const approve = async (doc: KbDocument) => {
    setError(null);
    const { data, error: fnErr } = await supabase.functions.invoke('kb-ingestion', {
      body: { action: 'approve', documentId: doc.id },
    });
    if (fnErr || data?.error) { setError(data?.error ?? 'Could not publish the document.'); return; }
    await logAudit('knowledge-ingestion', 'approve_document', 'kb_documents', doc.id, { title: doc.title });
    setNotice(`"${doc.title}" is now indexed and searchable by all AI agents.`);
    load();
  };

  const retry = async (doc: KbDocument) => {
    setError(null);
    setBusy(true);
    const { data, error: fnErr } = await supabase.functions.invoke('kb-ingestion', {
      body: { action: 'retry', documentId: doc.id },
    });
    setBusy(false);
    if (fnErr || data?.error) { setError(data?.error ?? 'Retry failed.'); return; }
    setNotice(`"${doc.title}" was reprocessed and awaits approval.`);
    load();
  };

  const supersede = async (doc: KbDocument) => {
    if (!confirm(`Mark "${doc.title}" as superseded? It will no longer be used by the AI agents.`)) return;
    const { error: fnErr } = await supabase.functions.invoke('kb-ingestion', {
      body: { action: 'supersede', documentId: doc.id },
    });
    if (fnErr) { setError('Could not update the document.'); return; }
    load();
  };

  const deleteDoc = async (doc: KbDocument) => {
    if (!confirm(`Delete "${doc.title}" and all of its indexed chunks? This cannot be undone.`)) return;
    const { error: err } = await supabase.from('kb_documents').delete().eq('id', doc.id);
    if (err) { setError('Could not delete the document.'); return; }
    if (doc.storage_path) {
      await supabase.storage.from('kb-documents').remove([doc.storage_path]);
    }
    await logAudit('knowledge-ingestion', 'delete_document', 'kb_documents', doc.id, { title: doc.title });
    load();
  };

  const filtered = docs.filter((d) => {
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return d.title.toLowerCase().includes(s) || (d.insurer ?? '').toLowerCase().includes(s)
      || (d.product_name ?? '').toLowerCase().includes(s) || d.category.includes(s);
  });

  const counts = {
    total: docs.length,
    processing: docs.filter((d) => ['processing', 'uploaded', 'extracted'].includes(d.status)).length,
    pending: docs.filter((d) => d.status === 'pending_approval').length,
    approved: docs.filter((d) => d.status === 'approved').length,
    failed: docs.filter((d) => d.status === 'failed').length,
  };

  const STATUS_TABS: { key: string; label: string; icon: typeof FileText }[] = [
    { key: 'all', label: 'All', icon: Layers },
    { key: 'pending_approval', label: 'Awaiting approval', icon: Clock },
    { key: 'approved', label: 'Indexed', icon: FileCheck2 },
    { key: 'failed', label: 'Failed', icon: Ban },
  ];
  const [statusFilter, setStatusFilter] = useState('all');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#145d49] flex items-center justify-center flex-shrink-0">
            <DatabaseZap className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-[#20332c]">Knowledge Ingestion</h2>
            <p className="text-sm text-slate-500">Feed official documents and websites to your AI agents</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => fileInput.current?.click()} disabled={uploading}
            className="flex items-center gap-1.5 bg-[#145d49] hover:bg-[#0f4d3c] text-white font-semibold text-sm px-3 py-2 rounded-xl active:scale-[0.98] transition-transform disabled:opacity-50">
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
            <span className="hidden sm:inline">{uploading ? 'Uploading…' : 'Upload files'}</span>
          </button>
          <button onClick={() => setShowUrlForm(true)}
            className="flex items-center gap-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-sm px-3 py-2 rounded-xl active:scale-[0.98] transition-transform">
            <Link2 className="w-4 h-4" /> <span className="hidden sm:inline">Ingest URL</span>
          </button>
        </div>
        <input ref={fileInput} type="file" multiple accept={ACCEPT} className="hidden"
          onChange={(e) => { uploadFiles(e.target.files); e.target.value = ''; }} />
      </div>

      {uploading && (
        <div className="bg-teal-50 border border-teal-200 rounded-xl p-4 text-sm text-teal-800 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin flex-shrink-0" /> {uploadProgress || 'Uploading…'}
        </div>
      )}

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-sm text-emerald-800 flex items-start justify-between gap-3">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button onClick={() => setError(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Pipeline summary */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <SummaryCard label="Total documents" value={counts.total} icon={Layers} />
        <SummaryCard label="In pipeline" value={counts.processing} icon={Clock} />
        <SummaryCard label="Awaiting approval" value={counts.pending} icon={FileCheck2} />
        <SummaryCard label="Indexed (live)" value={counts.approved} icon={CheckCircle2} />
        <SummaryCard label="Failed" value={counts.failed} icon={XCircle} />
      </div>

      {/* Status filter tabs */}
      <div className="flex gap-1.5 overflow-x-auto">
        {STATUS_TABS.map((t) => {
          const count = t.key === 'all' ? docs.length : docs.filter((d) => d.status === t.key).length;
          return (
            <button key={t.key} onClick={() => setStatusFilter(t.key)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-colors ${
                statusFilter === t.key ? 'bg-[#145d49] text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}>
              <t.icon className="w-4 h-4" /> {t.label} ({count})
            </button>
          );
        })}
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by title, insurer, product or category..."
          className={`${inputClass} pl-9`} />
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-100 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-[#145d49] rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading documents...</p>
        </div>
      ) : filtered.filter((d) => statusFilter === 'all' || d.status === statusFilter).length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-100 p-10 text-center text-sm text-slate-500">
          No documents here yet. Upload policy wordings, IRDAI circulars, insurer brochures or product spreadsheets — the AI agents will only answer from approved sources.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.filter((d) => statusFilter === 'all' || d.status === statusFilter).map((doc) => {
            const st = STATUS_STYLE[doc.status] ?? STATUS_STYLE.uploaded;
            return (
              <div key={doc.id} className="bg-white rounded-2xl border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.06)] p-4">
                <div className="flex items-start justify-between gap-3">
                  <button onClick={() => openLogs(doc)} className="text-left min-w-0 flex-1">
                    <p className="font-semibold text-[#20332c] text-sm truncate">{doc.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      <span className="font-medium">{DOC_TYPE_LABEL[doc.doc_type] ?? doc.doc_type}</span>
                      {doc.insurer && ` · ${doc.insurer}`}
                      {doc.product_name && ` · ${doc.product_name}`}
                      {' · '}{doc.category}
                      {doc.page_count ? ` · ${doc.page_count} pages` : ''}
                      {doc.chunk_count > 0 && ` · ${doc.chunk_count} chunks`}
                    </p>
                    {doc.source_url && (
                      <p className="text-xs text-teal-700 truncate mt-0.5">{doc.source_url}</p>
                    )}
                  </button>
                  <span className={`text-[10px] font-bold px-2 py-1 rounded-full flex-shrink-0 ${st.cls}`}>{st.label}</span>
                </div>

                {(doc.effective_date || doc.valid_until || doc.version_label) && (
                  <p className="text-[11px] text-slate-400 mt-1.5">
                    {doc.version_label && `Version: ${doc.version_label}`}
                    {doc.effective_date && `${doc.version_label ? ' · ' : ''}Effective ${doc.effective_date}`}
                    {doc.valid_until && `${doc.version_label || doc.effective_date ? ' · ' : ''}Valid until ${doc.valid_until}`}
                  </p>
                )}

                {doc.status === 'failed' && doc.error_message && (
                  <p className="text-xs text-rose-700 bg-rose-50 rounded-lg p-2 mt-2">{doc.error_message}</p>
                )}

                <div className="flex flex-wrap gap-2 mt-3">
                  {doc.status === 'pending_approval' && (
                    <button onClick={() => approve(doc)} disabled={busy}
                      className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-[#145d49] text-white text-xs font-semibold hover:bg-[#0f4d3c]">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve & publish
                    </button>
                  )}
                  {doc.status === 'pending_approval' && !doc.chunk_count && (
                    <button onClick={() => retry(doc)} disabled={busy}
                      className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-amber-50 text-amber-700 text-xs font-semibold hover:bg-amber-100">
                      <RefreshCw className="w-3.5 h-3.5" /> Re-index
                    </button>
                  )}
                  {doc.status === 'failed' && (
                    <button onClick={() => retry(doc)} disabled={busy}
                      className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-amber-50 text-amber-700 text-xs font-semibold hover:bg-amber-100">
                      <RefreshCw className="w-3.5 h-3.5" /> Retry
                    </button>
                  )}
                  {doc.status === 'approved' && (
                    <button onClick={() => supersede(doc)} disabled={busy}
                      className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200">
                      <Ban className="w-3.5 h-3.5" /> Mark superseded
                    </button>
                  )}
                  <button onClick={() => openLogs(doc)}
                    className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-slate-50 text-slate-600 text-xs font-semibold hover:bg-slate-100">
                    <History className="w-3.5 h-3.5" /> Log
                  </button>
                  <button onClick={() => deleteDoc(doc)}
                    className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-rose-50 text-rose-600 text-xs font-semibold hover:bg-rose-100">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showUrlForm && (
        <ModalForm title="Ingest from website or PDF link" onClose={() => setShowUrlForm(false)}>
          <form onSubmit={ingestUrl} className="p-5 space-y-4">
            <p className="text-sm text-slate-600">
              Paste an official insurer, regulator or product-page URL. Web pages and PDF links are downloaded, read and prepared for the knowledge base.
            </p>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">URL</label>
              <input value={url} onChange={(e) => setUrl(e.target.value)} type="url" required
                placeholder="https://www.irdai.gov.in/circulars/..." className={inputClass} />
            </div>
            <div className="flex gap-3 pt-1">
              <button type="button" onClick={() => setShowUrlForm(false)}
                className="flex-1 py-3 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50">Cancel</button>
              <button type="submit" disabled={submittingUrl}
                className="flex-1 py-3 rounded-xl bg-[#145d49] hover:bg-[#0f4d3c] text-white font-semibold text-sm active:scale-[0.98] transition-transform disabled:opacity-50 flex items-center justify-center gap-2">
                {submittingUrl ? <><Loader2 className="w-4 h-4 animate-spin" /> Fetching…</> : 'Fetch & process'}
              </button>
            </div>
          </form>
        </ModalForm>
      )}

      {selectedDoc && (
        <ModalForm title={`Processing log — ${selectedDoc.title}`} onClose={() => { setSelectedDoc(null); setLogs([]); }}>
          <div className="p-5 space-y-2 max-h-[60vh] overflow-y-auto">
            {logs.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-6">No log entries for this document.</p>
            ) : logs.map((l) => (
              <div key={l.id} className="flex items-start gap-2.5">
                {l.level === 'error' ? <XCircle className="w-4 h-4 text-rose-500 flex-shrink-0 mt-0.5" />
                  : l.level === 'warning' ? <Clock className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                  : <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-700">{l.stage}</p>
                  <p className="text-xs text-slate-500">{l.message}</p>
                  <p className="text-[10px] text-slate-400">{new Date(l.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                </div>
              </div>
            ))}
            {selectedDoc.error_message && selectedDoc.status === 'failed' && (
              <button onClick={() => { retry(selectedDoc); setSelectedDoc(null); }}
                className="w-full mt-3 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-amber-50 text-amber-700 text-sm font-semibold hover:bg-amber-100">
                <RefreshCw className="w-4 h-4" /> Retry processing
              </button>
            )}
          </div>
        </ModalForm>
      )}
    </div>
  );
}

function SummaryCard({ label, value, icon: Icon }: { label: string; value: number; icon: typeof FileText }) {
  return (
    <div className="bg-white rounded-2xl p-3 border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.06)]">
      <div className="flex items-center gap-2 mb-1">
        <Icon className="w-4 h-4 text-[#145d49]" />
        <span className="text-xs text-slate-500">{label}</span>
      </div>
      <p className="text-xl font-bold text-[#20332c]">{value}</p>
    </div>
  );
}
