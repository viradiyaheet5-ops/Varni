import { useState, useRef } from 'react';
import { Plus, Trash2, FolderOpen, Download, Upload, FileText, FileImage, File } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDate } from '@/lib/utils';
import type { CustomerDocument, DocumentCategory } from '@/types';
import { ConfirmDelete } from '@/components/NomineesSection';

interface DocumentsSectionProps {
  customerId: string;
  documents: CustomerDocument[];
  onChanged: () => void;
}

const CATEGORY_META: Record<DocumentCategory, { label: string; color: string }> = {
  policy: { label: 'Policy', color: 'bg-teal-50 text-teal-700' },
  receipt: { label: 'Receipt', color: 'bg-blue-50 text-blue-700' },
  kyc: { label: 'KYC', color: 'bg-amber-50 text-amber-700' },
  claim: { label: 'Claim', color: 'bg-rose-50 text-rose-700' },
  vehicle: { label: 'Vehicle', color: 'bg-slate-100 text-slate-700' },
  medical: { label: 'Medical', color: 'bg-emerald-50 text-emerald-700' },
  other: { label: 'Other', color: 'bg-slate-100 text-slate-600' },
};

function getFileIcon(fileType: string | null) {
  if (fileType?.startsWith('image/')) return FileImage;
  if (fileType === 'application/pdf') return FileText;
  return File;
}

export default function DocumentsSection({ customerId, documents, onChanged }: DocumentsSectionProps) {
  const [uploading, setUploading] = useState(false);
  const [category, setCategory] = useState<DocumentCategory>('policy');
  const [confirmDelete, setConfirmDelete] = useState<CustomerDocument | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(null);

    const MAX_SIZE = 10 * 1024 * 1024;
    const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (file.size > MAX_SIZE) {
      setUploadError('File is too large. Maximum size is 10 MB.');
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (!ALLOWED_TYPES.includes(file.type)) {
      setUploadError('Only PDF, JPEG, PNG, and WebP files are allowed.');
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setUploading(false); setUploadError('You must be signed in to upload.'); return; }

    const fileExt = file.name.split('.').pop();
    const fileName = `${customerId}/${Date.now()}.${fileExt}`;
    const filePath = `${user.id}/${fileName}`;

    const { error: uploadErr } = await supabase.storage
      .from('customer-documents')
      .upload(filePath, file);

    if (uploadErr) {
      setUploading(false);
      setUploadError('Could not upload the file. Please try again.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const { error: dbError } = await supabase.from('documents').insert({
      customer_id: customerId,
      file_name: file.name,
      file_path: filePath,
      file_size: file.size,
      file_type: file.type,
      category,
    });

    if (dbError) {
      setUploading(false);
      setUploadError('File uploaded but could not save the record. Please try again.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setUploading(false);
    setUploadError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    onChanged();
  };

  const handleDownload = async (doc: CustomerDocument) => {
    setDownloadError(null);
    const { data, error } = await supabase.storage
      .from('customer-documents')
      .createSignedUrl(doc.file_path, 3600);
    if (error || !data) {
      setDownloadError('Could not download the file. Please try again.');
      return;
    }
    window.open(data.signedUrl, '_blank');
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleteError(null);
    const { error: storageErr } = await supabase.storage.from('customer-documents').remove([confirmDelete.file_path]);
    if (storageErr) {
      setDeleteError('Could not delete the file from storage. Please try again.');
      return;
    }
    const { error: dbErr } = await supabase.from('documents').delete().eq('id', confirmDelete.id);
    if (dbErr) {
      setDeleteError('File removed from storage, but could not delete the record. Please try again.');
      return;
    }
    setConfirmDelete(null);
    onChanged();
  };

  const grouped = documents.reduce((acc, doc) => {
    if (!acc[doc.category]) acc[doc.category] = [];
    acc[doc.category].push(doc);
    return acc;
  }, {} as Record<string, CustomerDocument[]>);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="flex items-center justify-between p-5 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <FolderOpen className="w-4 h-4 text-teal-600" />
          <h3 className="text-sm font-bold text-slate-900">Documents</h3>
          <span className="bg-slate-100 text-slate-600 text-xs font-bold px-2 py-0.5 rounded-full">{documents.length}</span>
        </div>
      </div>

      {/* Upload area */}
      <div className="p-5 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as DocumentCategory)}
            className="px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm flex-shrink-0"
          >
            {(Object.keys(CATEGORY_META) as DocumentCategory[]).map((cat) => (
              <option key={cat} value={cat}>{CATEGORY_META[cat].label}</option>
            ))}
          </select>
          <label className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border-2 border-dashed border-slate-300 hover:border-teal-500 hover:bg-teal-50/50 cursor-pointer transition-colors text-sm font-semibold text-slate-600 hover:text-teal-700">
            <Upload className="w-4 h-4" />
            {uploading ? 'Uploading...' : 'Choose file to upload'}
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={handleUpload}
              disabled={uploading}
              accept=".pdf,.jpg,.jpeg,.png,.webp"
            />
          </label>
        </div>
        {uploadError && (
          <div className="mt-3 bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{uploadError}</div>
        )}
      </div>

      {documents.length === 0 ? (
        <div className="p-8 text-center">
          <FolderOpen className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No documents uploaded yet</p>
          <p className="text-slate-400 text-xs mt-1">Upload policy PDFs, receipts, or KYC documents</p>
        </div>
      ) : (
        <div className="p-4 space-y-4">
          {(Object.keys(grouped) as DocumentCategory[]).map((cat) => (
            <div key={cat}>
              <div className="flex items-center gap-2 mb-2">
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${CATEGORY_META[cat].color}`}>
                  {CATEGORY_META[cat].label}
                </span>
                <span className="text-xs text-slate-400">{grouped[cat].length}</span>
              </div>
              <div className="space-y-1.5">
                {grouped[cat].map((doc) => {
                  const Icon = getFileIcon(doc.file_type);
                  return (
                    <div key={doc.id} className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-slate-50 transition-colors group">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0">
                        <Icon className="w-4 h-4 text-slate-500" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 truncate">{doc.file_name}</p>
                        <p className="text-xs text-slate-400">{formatDate(doc.created_at)}</p>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button
                          onClick={() => handleDownload(doc)}
                          className="p-2 rounded-lg hover:bg-slate-200 text-slate-500"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setConfirmDelete(doc)}
                          className="p-2 rounded-lg hover:bg-rose-100 text-rose-500 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {confirmDelete && (
        <ConfirmDelete
          name={confirmDelete.file_name}
          onCancel={() => { setConfirmDelete(null); setDeleteError(null); }}
          onConfirm={handleDelete}
        />
      )}
      {deleteError && (
        <div className="mx-5 mb-4 bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{deleteError}</div>
      )}
      {downloadError && (
        <div className="mx-5 mb-4 bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{downloadError}</div>
      )}
    </div>
  );
}
