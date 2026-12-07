import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Download, FolderInput, RotateCcw, Save, Trash2, UserCog, X, Archive, ArchiveRestore } from 'lucide-react';
import {
  bulkAssignAgent, bulkArchive, bulkPermanentDelete, bulkSoftDeleteCustomers, bulkSoftDeletePolicies,
  customersWithLinkedPolicies, restoreCustomers, restorePolicies,
  type BulkResult,
} from '@/lib/bulk';
import { ConfirmDelete } from '@/components/NomineesSection';

export interface CustomerRowLike {
  id: string;
  first_name: string;
  last_name: string;
  agent_id: string;
  deleted_at: string | null;
  archived?: boolean;
}

export interface AgentOption {
  id: string;
  label: string;
}

interface BulkActionBarProps {
  selectedCount: number;
  agents: AgentOption[];
  trashedRecords?: CustomerRowLike[];
  table: 'customers' | 'policies';
  onDone: (result: BulkResult) => void;
  onClearSelection: () => void;
  onExport: () => void;
}

// Renders count, action buttons and all confirm/dependency dialogs for a bulk
// selection on customers or policies.
export default function BulkActionBar({ selectedCount, agents, table, onDone, onClearSelection, onExport, trashedRecords }: BulkActionBarProps) {
  const [confirm, setConfirm] = useState<null | 'trash' | 'archive' | 'unarchive' | 'assign' | 'restore' | 'purge' | 'purgeBlocked'>(null);
  const [linkedInfo, setLinkedInfo] = useState<{ name: string; count: number }[]>([]);
  const [assignTo, setAssignTo] = useState('');
  const [busy, setBusy] = useState(false);

  const label = table === 'customers' ? 'customer' : 'polic';

  const run = async (fn: () => Promise<BulkResult>) => {
    setBusy(true);
    const res = await fn();
    setBusy(false);
    setConfirm(null);
    onDone(res);
  };

  // Permanent delete: check dependencies first, then either purge or explain.
  const handlePurge = async (ids: string[]) => {
    if (table !== 'customers') {
      await run(() => bulkPermanentDelete('policies', ids));
      return;
    }
    setBusy(true);
    const linked = await customersWithLinkedPolicies(ids);
    setBusy(false);
    if (linked.size > 0) {
      // block and explain which customers still own policies
      const names = (trashedRecords ?? [])
        .filter((r) => linked.has(r.id))
        .map((r) => ({ name: `${r.first_name} ${r.last_name}`.trim(), count: linked.get(r.id) ?? 0 }));
      setLinkedInfo(names);
      setConfirm('purgeBlocked');
      return;
    }
    setConfirm('purge');
  };

  const ids = trashedRecords?.map((r) => r.id) ?? [];

  return (
    <>
      <div className="sticky top-2 z-20 bg-teal-700 text-white rounded-xl px-4 py-3 flex flex-wrap items-center gap-3 shadow-lg">
        <span className="text-sm font-bold">{selectedCount} selected</span>
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <button onClick={onExport} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold transition-colors">
            <Download className="w-3.5 h-3.5" /> Export
          </button>
          <button onClick={() => setConfirm('archive')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold transition-colors">
            <Archive className="w-3.5 h-3.5" /> Archive
          </button>
          <button onClick={() => setConfirm('unarchive')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold transition-colors">
            <ArchiveRestore className="w-3.5 h-3.5" /> Unarchive
          </button>
          {agents.length > 0 && (
            <button onClick={() => { setAssignTo(agents[0].id); setConfirm('assign'); }} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold transition-colors">
              <UserCog className="w-3.5 h-3.5" /> Assign agent
            </button>
          )}
          {trashedRecords && trashedRecords.length > 0 && (
            <button onClick={() => setConfirm('restore')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold transition-colors">
              <RotateCcw className="w-3.5 h-3.5" /> Restore
            </button>
          )}
          {trashedRecords && trashedRecords.length > 0 && (
            <button onClick={() => handlePurge(ids)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold transition-colors">
              <Trash2 className="w-3.5 h-3.5" /> Delete forever
            </button>
          )}
          {(!trashedRecords || trashedRecords.length === 0) && (
            <button onClick={() => setConfirm('trash')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold transition-colors">
              <Trash2 className="w-3.5 h-3.5" /> Move to trash
            </button>
          )}
          <button onClick={onClearSelection} className="p-1.5 rounded-lg hover:bg-teal-600 transition-colors" aria-label="Clear selection">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* confirm move to trash */}
      {confirm === 'trash' && (
        <ConfirmDelete
          name={`${selectedCount} selected ${label}${selectedCount !== 1 ? 'y' : 'ies'}${table === 'customers' ? 's' : ''}`}
          onCancel={() => setConfirm(null)}
          onConfirm={() => run(table === 'customers' ? () => bulkSoftDeleteCustomers(ids) : () => bulkSoftDeletePolicies(ids))}
        />
      )}

      {/* confirm archive / unarchive */}
      {(confirm === 'archive' || confirm === 'unarchive') && (
        <ConfirmDelete
          name={`${selectedCount} selected record${selectedCount !== 1 ? 's' : ''}`}
          onCancel={() => setConfirm(null)}
          onConfirm={() => run(() => bulkArchive(ids, table, confirm === 'archive'))}
        />
      )}

      {/* assign agent */}
      {confirm === 'assign' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setConfirm(null)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-sm space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-slate-900">Assign agent to {selectedCount} record{selectedCount !== 1 ? 's' : ''}</h3>
            <select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-900">
              {agents.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
            <div className="flex gap-3">
              <button onClick={() => setConfirm(null)} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm">Cancel</button>
              <button
                disabled={busy || !assignTo}
                onClick={() => run(() => bulkAssignAgent(ids, table, assignTo))}
                className="flex-1 py-2.5 rounded-xl bg-teal-600 text-white font-semibold text-sm disabled:opacity-50"
              >
                Assign
              </button>
            </div>
          </div>
        </div>
      )}

      {/* restore */}
      {confirm === 'restore' && (
        <ConfirmDelete
          name={`${selectedCount} trashed record${selectedCount !== 1 ? 's' : ''}`}
          onCancel={() => setConfirm(null)}
          onConfirm={() => run(() => (table === 'customers' ? restoreCustomers(ids) : restorePolicies(ids)))}
        />
      )}

      {/* permanent delete — safe (nothing linked) */}
      {confirm === 'purge' && (
        <ConfirmDelete
          name={`${selectedCount} trashed record${selectedCount !== 1 ? 's' : ''}`}
          onCancel={() => setConfirm(null)}
          onConfirm={() => run(() => bulkPermanentDelete(table, ids))}
        />
      )}

      {/* permanent delete blocked — dependency explanation */}
      {confirm === 'purgeBlocked' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setConfirm(null)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-md space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 text-amber-600">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="text-sm font-bold text-slate-900">These customers still have policies</h3>
            </div>
            <p className="text-sm text-slate-600">
              Customers with linked policies cannot be permanently deleted, because their policy history would be lost. Options:
            </p>
            <ul className="text-sm text-slate-600 list-disc pl-5 space-y-1">
              <li>Restore the customer and delete or reassign their policies first.</li>
              <li>Or keep them in trash — trashed customers stay hidden but recoverable.</li>
            </ul>
            {linkedInfo.length > 0 && (
              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 max-h-40 overflow-y-auto">
                {linkedInfo.map((c) => (
                  <p key={c.name} className="px-3 py-2 text-xs text-slate-600 flex justify-between">
                    <span className="font-medium text-slate-800">{c.name}</span>
                    <span>{c.count} linked polic{c.count !== 1 ? 'ies' : 'y'}</span>
                  </p>
                ))}
              </div>
            )}
            <button onClick={() => setConfirm(null)} className="w-full py-2.5 rounded-xl bg-slate-800 text-white font-semibold text-sm">
              Understood
            </button>
          </div>
        </div>
      )}
    </>
  );
}

// ---------- small reusable bits ----------

export function SelectAllCheckbox({ checked, indeterminate, onChange }: { checked: boolean; indeterminate?: boolean; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate && !checked;
  }, [indeterminate, checked]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      className="w-4 h-4 accent-teal-600 cursor-pointer"
      aria-label="Select all"
    />
  );
}

export function RowCheckbox({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      className="w-4 h-4 accent-teal-600 cursor-pointer"
      aria-label="Select row"
    />
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className="flex items-center justify-between gap-3 px-1">
      <p className="text-xs text-slate-500">
        Showing {from}–{to} of {total} record{total !== 1 ? 's' : ''}
      </p>
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          className="p-2 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-40 hover:bg-slate-50"
          aria-label="Previous page"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <span className="text-xs font-semibold text-slate-700 px-2">{page} / {pages}</span>
        <button
          onClick={() => onPage(page + 1)}
          disabled={page >= pages}
          className="p-2 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-40 hover:bg-slate-50"
          aria-label="Next page"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

// Save-current-filter prompt
export function SaveFilterButton({ onSave }: { onSave: (name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1 text-xs font-semibold text-teal-600 hover:text-teal-700"
      >
        <Save className="w-3.5 h-3.5" /> Save filter
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setOpen(false)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-sm space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-slate-900">Save this filter</h3>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Health renewals in March"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-900"
              autoFocus
            />
            <div className="flex gap-3">
              <button onClick={() => setOpen(false)} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm">Cancel</button>
              <button
                disabled={!name.trim()}
                onClick={() => { onSave(name.trim()); setName(''); setOpen(false); }}
                className="flex-1 py-2.5 rounded-xl bg-teal-600 text-white font-semibold text-sm disabled:opacity-50"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// Saved-filter chips row with delete buttons
export function SavedFilterChips({ names, onApply, onDelete }: { names: { id: string; name: string }[]; onApply: (id: string) => void; onDelete: (id: string) => void }) {
  if (names.length === 0) return null;
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-xs font-medium text-slate-400 flex items-center gap-1"><FolderInput className="w-3.5 h-3.5" /> Saved:</span>
      {names.map((f) => (
        <span key={f.id} className="inline-flex items-center gap-1 bg-teal-50 text-teal-700 border border-teal-200 rounded-full pl-3 pr-1.5 py-1 text-xs font-semibold">
          <button onClick={() => onApply(f.id)} className="hover:underline">{f.name}</button>
          <button onClick={() => onDelete(f.id)} className="p-0.5 rounded-full hover:bg-teal-200" aria-label={`Delete filter ${f.name}`}>
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
    </div>
  );
}
