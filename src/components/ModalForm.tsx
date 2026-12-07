import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalFormProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}

export default function ModalForm({ title, onClose, children, maxWidth = 'lg:max-w-lg' }: ModalFormProps) {
  const [closing, setClosing] = useState(false);

  useEffect(() => () => undefined, []);

  const requestClose = () => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(onClose, 220);
  };

  return (
    <div className={`fixed inset-0 bg-slate-900/60 z-50 flex items-end lg:items-center justify-center overflow-y-auto animate-modal-backdrop ${closing ? 'opacity-0 transition-opacity duration-200' : ''}`}>
      <div className={`bg-white w-full ${maxWidth} rounded-t-2xl lg:rounded-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto animate-modal-panel ${closing ? 'scale-[0.98] opacity-0 transition-all duration-200' : ''}`}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <div className="absolute left-1/2 -translate-x-1/2 top-1.5 w-10 h-1 rounded-full bg-slate-200 lg:hidden" aria-hidden="true" />
          <h2 className="font-bold text-slate-900 text-lg">{title}</h2>
          <button onClick={requestClose} className="text-slate-400 hover:text-slate-600 hover:scale-105 p-1 -m-1" aria-label="Close dialog">
            <X className="w-6 h-6" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const inputClass = 'w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400';

export function FormField({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-700 mb-1.5">
        {label}{required && <span className="text-rose-500 ml-0.5">*</span>}
      </label>
      {children}
    </div>
  );
}

export function FormActions({ onCancel, onSave, saving, saveLabel }: { onCancel: () => void; onSave: () => void; saving: boolean; saveLabel: string }) {
  return (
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
        onClick={onSave}
        className="flex-1 py-3 rounded-xl bg-teal-600 text-white font-semibold text-sm hover:bg-teal-700 disabled:opacity-50"
      >
        {saving ? 'Saving...' : saveLabel}
      </button>
    </div>
  );
}

export function ErrorBanner({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{error}</div>
  );
}
