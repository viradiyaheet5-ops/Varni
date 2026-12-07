import { useEffect, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';

// Primary-Manager-only "Delete All" confirmation. Requires typing DELETE ALL,
// shows the exact number of records that will be removed, and cannot be
// triggered by a single click.
export default function DeleteAllDialog({ scope, count, busy, error, onCancel, onConfirm }: {
  scope: 'customers' | 'policies';
  count: number;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [text, setText] = useState('');
  useEffect(() => { setText(''); }, [scope]);

  const ready = text.trim().toUpperCase() === 'DELETE ALL' && !busy && count > 0;

  const label = scope === 'customers'
    ? 'ALL customers and everything linked to them (policies, vehicles, documents, claims, family members, nominees, activities, communications)'
    : 'ALL policies (customer profiles will be kept)';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" onClick={busy ? undefined : onCancel}>
      <div className="bg-white rounded-2xl p-5 w-full max-w-md space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 text-rose-600">
          <AlertTriangle className="w-5 h-5" />
          <h3 className="text-base font-bold text-slate-900">Delete {scope === 'customers' ? 'all customers' : 'all policies'}?</h3>
        </div>

        <p className="text-sm text-slate-600">
          This will permanently delete <span className="font-bold text-slate-900">{count}</span> record{count !== 1 ? 's' : ''}:
          {' '}{label}. This cannot be undone.
        </p>
        <p className="text-xs text-slate-500">
          Only the Primary Manager can run this. Records are removed from the database immediately.
        </p>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1.5">
            Type <span className="font-bold text-rose-600">DELETE ALL</span> to confirm
          </label>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="DELETE ALL"
            autoFocus
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:border-rose-500 outline-none"
          />
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">{error}</div>
        )}

        <div className="flex gap-3">
          <button
            onClick={onCancel}
            disabled={busy}
            className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={!ready}
            className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white font-semibold text-sm hover:bg-rose-700 disabled:opacity-40 flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-4 h-4" /> {busy ? 'Deleting...' : `Delete ${count} record${count !== 1 ? 's' : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
}
