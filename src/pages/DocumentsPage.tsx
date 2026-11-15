import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Upload, Download, Trash2, FolderOpen, FileText, FileImage, File, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDate } from '@/lib/utils';
import type { CustomerDocument, DocumentCategory, Customer } from '@/types';
import { ConfirmDelete } from '@/components/NomineesSection';
import CustomerPicker from '@/components/CustomerPicker';

const CATEGORY_META: Record<DocumentCategory, { label: string; color: string }> = {
  policy: { label: 'Policy', color: 'bg-teal-50 text-teal-700' },
  receipt: { label: 'Receipt', color: 'bg-blue-50 text-blue-700' },
  kyc: { label: 'KYC', color: 'bg-amber-50 text-amber-700' },
  claim: { label: 'Claim', color: 'bg-rose-50 text-rose-700' },
  vehicle: { label: 'Vehicle', color: 'bg-slate-100 text-slate-700' },
  medical: { label: 'Medical', color: 'bg-emerald-50 text-emerald-700' },
  other: { label: 'Other', color: 'bg-slate-100 text-slate-600' },
};

interface DocRow extends CustomerDocument {
  customers: { id: string; first_name: string; last_name: string } | null;
}

function getFileIcon(fileType: string | null) {
  if (fileType?.startsWith('image/')) return FileImage;
  if (fileType === 'application/pdf') return FileText;
  return File;
}

export default function DocumentsPage() {
  const [rows, setRows] = useState<DocRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<DocumentCategory | 'all'>('all');
  const [uploading, setUploading] = useState(false);
  const [uploadCategory, setUploadCategory] = useState<DocumentCategory>('policy');
  const [showPicker, setShowPicker] = useState(false);
  const [uploadTarget, setUploadTarget] = useState<Customer | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<DocRow | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('documents')
      .select('*, customers(id, first_name, last_name)')
      .order('created_at', { ascending: false })
      .limit(500);
    if (err) setError('Could not load documents. Please try again.');
    else setRows((data ?? []) as unknown as DocRow[]);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => rows.filter((d) => {
    if (categoryFilter !== 'all' && d.category !== categoryFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      const name = d.customers ? `${d.customers.first_name} ${d.customers.last_name}`.toLowerCase() : '';
      if (!d.file_name.toLowerCase().includes(q) && !name.includes(q)) return false;
    }
    return true;
  }), [rows, search, categoryFilter]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !uploadTarget) return;
    setUploading(true);
    setActionError(null);

    const MAX_SIZE = 10 * 1024 * 1024;
    const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (file.size > MAX_SIZE) {
      setActionError('File is too large. Maximum size is 10 MB.');
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (!ALLOWED_TYPES.includes(file.type)) {
      setActionError('Only PDF, JPEG, PNG, and WebP files are allowed.');
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setUploading(false); setActionError('You must be signed in to upload.'); return; }

    const fileExt = file.name.split('.').pop();
    const filePath = `${user.id}/${uploadTarget.id}/${Date.now()}.${fileExt}`;

    const { error: uploadErr } = await supabase.storage
      .from('customer-documents')
      .upload(filePath, file);
    if (uploadErr) {
      setUploading(false);
      setActionError('Could not upload the file. Please try again.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const { error: dbError } = await supabase.from('documents').insert({
      customer_id: uploadTarget.id,
      file_name: file.name,
      file_path: filePath,
      file_size: file.size,
      file_type: file.type,
      category: uploadCategory,
    });
    if (dbError) {
      setUploading(false);
      setActionError('File uploaded but could not save the record. Please try again.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    load();
  };

  const handleDownload = async (doc: DocRow) => {
    setActionError(null);
    const { data, error: err } = await supabase.storage
      .from('customer-documents')
      .createSignedUrl(doc.file_path, 3600);
    if (err || !data) { setActionError('Could not download the file. Please try again.'); return; }
    window.open(data.signedUrl, '_blank');
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setActionError(null);
    const { error: storageErr } = await supabase.storage.from('customer-documents').remove([confirmDelete.file_path]);
    if (storageErr) { setActionError('Could not delete the file from storage. Please try again.'); return; }
    const { error: dbErr } = await supabase.from('documents').delete().eq('id', confirmDelete.id);
    if (dbErr) { setActionError('File removed from storage, but could not delete the record. Please try again.'); return; }
    setConfirmDelete(null);
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Documents</h2>
          <p className="text-sm text-slate-500 mt-0.5">Securely upload and retrieve customer files</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <div className="flex flex-col sm:flex-row gap-3">
          <select value={uploadCategory} onChange={(e) => setUploadCategory(e.target.value as DocumentCategory)}
            className="px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm flex-shrink-0">
            {(Object.keys(CATEGORY_META) as DocumentCategory[]).map((cat) => (
              <option key={cat} value={cat}>{CATEGORY_META[cat].label}</option>
            ))}
          </select>
          <button type="button" onClick={() => setShowPicker(true)}
            className="sm:w-56 px-3 py-2.5 rounded-xl border border-slate-200 text-sm text-left text-slate-900 hover:border-teal-300 transition-colors flex-shrink-0 truncate">
            {uploadTarget ? `${uploadTarget.first_name} ${uploadTarget.last_name}` : <span className="text-slate-400">Choose customer...</span>}
          </button>
          <label className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border-2 border-dashed transition-colors text-sm font-semibold ${uploadTarget ? 'border-slate-300 hover:border-teal-500 hover:bg-teal-50/50 cursor-pointer text-slate-600 hover:text-teal-700' : 'border-slate-200 text-slate-400 cursor-not-allowed'}`}>
            <Upload className="w-4 h-4" />
            {uploading ? 'Uploading...' : 'Choose file to upload'}
            <input
              ref={fileInputRef} type="file" className="hidden"
              onChange={handleUpload} disabled={uploading || !uploadTarget}
              accept=".pdf,.jpg,.jpeg,.png,.webp"
            />
          </label>
        </div>
        <p className="text-xs text-slate-400 mt-2">PDF, JPEG, PNG or WebP up to 10 MB. Files are stored securely and only visible to you.</p>
      </div>

      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
        <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by file name or customer..."
          className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 bg-white focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400" />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {(['all', ...(Object.keys(CATEGORY_META) as DocumentCategory[])] as (DocumentCategory | 'all')[]).map((c) => (
          <button key={c} onClick={() => setCategoryFilter(c)}
            className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${categoryFilter === c ? 'bg-teal-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
            {c === 'all' ? 'All' : CATEGORY_META[c].label}
          </button>
        ))}
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>}
      {actionError && <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{actionError}</div>}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading documents...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <FolderOpen className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No documents found.</p>
          <p className="text-slate-400 text-xs mt-1">Pick a customer above and upload their first file.</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          {filtered.map((doc) => {
            const Icon = getFileIcon(doc.file_type);
            return (
              <div key={doc.id} className="p-4 flex items-center gap-3 hover:bg-slate-50 transition-colors group">
                <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0">
                  <Icon className="w-4 h-4 text-slate-500" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-900 truncate">{doc.file_name}</p>
                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${CATEGORY_META[doc.category].color}`}>
                      {CATEGORY_META[doc.category].label}
                    </span>
                    <span className="text-xs text-slate-500">
                      {doc.customers ? `${doc.customers.first_name} ${doc.customers.last_name}` : '—'}
                    </span>
                    <span className="text-xs text-slate-400">{formatDate(doc.created_at)}</span>
                    {doc.file_size != null && <span className="text-xs text-slate-400">{Math.round(doc.file_size / 1024)} KB</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button onClick={() => handleDownload(doc)} title="Download"
                    className="p-2 rounded-lg hover:bg-slate-200 text-slate-500">
                    <Download className="w-4 h-4" />
                  </button>
                  <button onClick={() => setConfirmDelete(doc)} title="Delete"
                    className="p-2 rounded-lg hover:bg-rose-100 text-rose-500">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showPicker && (
        <CustomerPicker title="Upload for which customer?"
          onSelect={(c: Customer) => { setUploadTarget(c); setShowPicker(false); }}
          onClose={() => setShowPicker(false)} />
      )}
      {confirmDelete && (
        <ConfirmDelete name={confirmDelete.file_name}
          onCancel={() => { setConfirmDelete(null); setActionError(null); }}
          onConfirm={handleDelete} />
      )}
    </div>
  );
}
