import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckSquare, MessageCircle, RefreshCw, Square } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDate, formatINR } from '@/lib/utils';
import { normalizeIndianMobile } from '@/lib/whatsapp';
import { buildPolicySubject, daysUntil } from '@/lib/renewalMessages';
import { getAgentName } from '@/lib/communications';
import { useAuth } from '@/context/AuthContext';
import RenewalMessageComposer, { type ComposerCustomer } from '@/components/RenewalMessageComposer';
import type { Policy } from '@/types';

interface CustomerContact {
  id: string;
  first_name: string;
  last_name: string;
  phone: string;
  whatsapp_opt_out: boolean;
}

interface RenewalRow extends Policy {
  customers: CustomerContact | null;
}

type Filter = 'all' | 'overdue' | 'upcoming';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'upcoming', label: 'Next 30 days' },
];

function contactIssue(customer: CustomerContact | null): string | null {
  if (!customer) return 'Customer record not found';
  if (customer.whatsapp_opt_out) return 'Opted out of WhatsApp';
  if (!normalizeIndianMobile(customer.phone)) return 'No valid mobile number';
  return null;
}

function toComposerCustomer(row: RenewalRow): ComposerCustomer | null {
  return row.customers;
}

function daysLabel(days: number | null): string {
  if (days == null) return '';
  if (days < 0) return `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`;
  if (days === 0) return 'Due today';
  return `${days} day${days === 1 ? '' : 's'} left`;
}

export default function Renewals() {
  const { user } = useAuth();
  const agentName = getAgentName(user);
  const [rows, setRows] = useState<RenewalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [composing, setComposing] = useState<RenewalRow | null>(null);
  const [bulkQueue, setBulkQueue] = useState<RenewalRow[]>([]);
  const [bulkIndex, setBulkIndex] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const in30 = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
    const { data, error: err } = await supabase
      .from('policies')
      .select('*, customers(id, first_name, last_name, phone, whatsapp_opt_out)')
      .eq('status', 'active')
      .lte('expiry_date', in30)
      .order('expiry_date', { ascending: true })
      .limit(200);
    if (err) {
      setError('Could not load renewals. Please try again.');
    } else {
      setRows((data ?? []) as unknown as RenewalRow[]);
      setSelected(new Set());
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visibleRows = rows.filter((row) => {
    const days = daysUntil(row.expiry_date);
    if (filter === 'overdue') return days != null && days < 0;
    if (filter === 'upcoming') return days != null && days >= 0;
    return true;
  });

  const toggleSelected = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedRows = rows.filter((row) => selected.has(row.id));
  const reviewable = selectedRows.filter((row) => !contactIssue(row.customers));
  const skippedCount = selectedRows.length - reviewable.length;

  const startBulk = () => {
    if (reviewable.length === 0) return;
    setBulkQueue(reviewable);
    setBulkIndex(0);
  };

  const advanceBulk = () => {
    if (bulkIndex + 1 < bulkQueue.length) {
      setBulkIndex(bulkIndex + 1);
    } else {
      setBulkQueue([]);
      setBulkIndex(0);
    }
  };

  const activeBulkRow = bulkQueue[bulkIndex] ?? null;
  const activeBulkCustomer = activeBulkRow ? toComposerCustomer(activeBulkRow) : null;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Renewals</h2>
          <p className="text-sm text-slate-500 mt-0.5">Policies that are overdue or expire within 30 days</p>
        </div>
        <button onClick={load} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Refresh renewals">
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${
              filter === f.key ? 'bg-teal-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {selectedRows.length > 0 && (
        <div className="sticky top-0 z-20 bg-white border border-teal-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="text-sm">
            <p className="font-semibold text-slate-900">{selectedRows.length} selected</p>
            <p className="text-xs text-slate-500">
              {skippedCount > 0 ? `${skippedCount} will be skipped (opted out or no valid number). ` : ''}
              You review each message and press Send in WhatsApp yourself.
            </p>
          </div>
          <button
            onClick={startBulk}
            disabled={reviewable.length === 0}
            className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 text-white font-semibold text-sm hover:bg-emerald-700 disabled:opacity-50"
          >
            <MessageCircle className="w-4 h-4" />
            Review {reviewable.length} message{reviewable.length === 1 ? '' : 's'}
          </button>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">{error}</div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading renewals...</p>
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <MessageCircle className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No renewals match this filter.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleRows.map((row) => {
            const days = daysUntil(row.expiry_date);
            const overdue = days != null && days < 0;
            const issue = contactIssue(row.customers);
            const isSelected = selected.has(row.id);
            const composerCustomer = toComposerCustomer(row);
            const name = row.customers ? `${row.customers.first_name} ${row.customers.last_name}` : 'Unknown customer';
            return (
              <div key={row.id} className={`bg-white rounded-2xl border p-4 transition-colors ${isSelected ? 'border-teal-400' : 'border-slate-200'}`}>
                <div className="flex items-start gap-3">
                  <button
                    onClick={() => toggleSelected(row.id)}
                    aria-label={isSelected ? 'Deselect' : 'Select'}
                    className="mt-0.5 text-teal-600 flex-shrink-0"
                  >
                    {isSelected ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5 text-slate-300" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-slate-900 text-sm truncate">{name}</p>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${overdue ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'}`}>
                        {daysLabel(days)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 capitalize">
                      {row.policy_type} · {row.insurer} · {row.policy_number}
                    </p>
                    <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-600 flex-wrap">
                      <span>Renewal Due: <span className="font-semibold text-slate-900">{formatDate(row.expiry_date)}</span></span>
                      {row.premium != null && <span>Premium: <span className="font-semibold text-slate-900">{formatINR(row.premium)}</span></span>}
                    </div>
                    {issue && (
                      <p className="flex items-center gap-1.5 text-xs text-amber-700 mt-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" /> {issue}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => setComposing(row)}
                  disabled={!composerCustomer}
                  className="mt-3 w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-50 text-emerald-700 text-sm font-semibold hover:bg-emerald-100 transition-colors disabled:opacity-50"
                >
                  <MessageCircle className="w-4 h-4" /> Send Renewal Message
                </button>
              </div>
            );
          })}
        </div>
      )}

      {composing && toComposerCustomer(composing) && (
        <RenewalMessageComposer
          key={composing.id}
          customer={toComposerCustomer(composing)!}
          subject={buildPolicySubject(composing)}
          agentName={agentName}
          onClose={() => setComposing(null)}
        />
      )}

      {activeBulkRow && activeBulkCustomer && (
        <RenewalMessageComposer
          key={activeBulkRow.id}
          customer={activeBulkCustomer}
          subject={buildPolicySubject(activeBulkRow)}
          agentName={agentName}
          stepLabel={`Message ${bulkIndex + 1} of ${bulkQueue.length}`}
          onClose={() => { setBulkQueue([]); setBulkIndex(0); }}
          onNext={advanceBulk}
        />
      )}
    </div>
  );
}
