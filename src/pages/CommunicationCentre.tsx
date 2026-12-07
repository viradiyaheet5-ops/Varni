import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MessageCircle,
  Smartphone,
  CheckCircle2,
  XCircle,
  Clock,
  Users,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Phone,
  Calendar,
  StickyNote,
  Filter,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { getAgentName } from '@/lib/communications';
import {
  fetchCommunications,
  fetchCommunicationStats,
  updateCommunicationDelivery,
  updateCommunicationNote,
  COMMUNICATION_STATUS_LABELS,
  DELIVERY_STATUS_LABELS,
  CATEGORY_LABELS,
  type CommunicationRow,
  type CommunicationStats,
  type CommunicationFilters,
} from '@/lib/communications';
import { formatDisplayPhone } from '@/lib/whatsapp';
import QuickMessageComposer, { type ComposerPolicy } from '@/components/QuickMessageComposer';
import CustomerPicker from '@/components/CustomerPicker';
import { ActivityForm } from '@/components/ActivitiesSection';
import type { Customer, DeliveryStatus, InsuranceCategory, CommunicationStatus } from '@/types';

const CHANNEL_BADGE: Record<string, string> = {
  whatsapp: 'bg-emerald-50 text-emerald-700',
  sms: 'bg-blue-50 text-blue-700',
};

const DELIVERY_BADGE: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-700',
  sent: 'bg-sky-50 text-sky-700',
  delivered: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-rose-50 text-rose-700',
};

const STATUS_BADGE: Record<string, string> = {
  prepared: 'bg-slate-100 text-slate-700',
  whatsapp_opened: 'bg-sky-50 text-sky-700',
  contacted: 'bg-blue-50 text-blue-700',
  interested: 'bg-emerald-50 text-emerald-700',
  renewal_completed: 'bg-teal-50 text-teal-700',
  follow_up_required: 'bg-amber-50 text-amber-700',
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function normalizePhone(raw: string | null): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = '91' + digits;
  return digits;
}

type QuickAction = 'whatsapp' | 'sms' | 'followup' | 'note' | null;

export default function CommunicationCentre() {
  const { user } = useAuth();
  const agentName = getAgentName(user);

  const [stats, setStats] = useState<CommunicationStats | null>(null);
  const [rows, setRows] = useState<CommunicationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [channel, setChannel] = useState<'all' | 'whatsapp' | 'sms'>('all');
  const [customerId, setCustomerId] = useState<string>('');
  const [category, setCategory] = useState<'all' | InsuranceCategory>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState<'all' | DeliveryStatus>('all');
  const [agentId, setAgentId] = useState<'all' | 'me'>('all');
  const [showFilters, setShowFilters] = useState(false);

  const [pickerAction, setPickerAction] = useState<QuickAction>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [activeAction, setActiveAction] = useState<QuickAction>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [noteEditId, setNoteEditId] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [customerPolicies, setCustomerPolicies] = useState<ComposerPolicy[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const filters: CommunicationFilters = {};
    if (channel !== 'all') filters.channel = channel;
    if (customerId) filters.customerId = customerId;
    if (category !== 'all') filters.category = category;
    if (dateFrom) filters.dateFrom = dateFrom;
    if (dateTo) filters.dateTo = dateTo;
    if (deliveryStatus !== 'all') filters.deliveryStatus = deliveryStatus;
    if (agentId === 'me' && user) filters.agentId = user.id;

    try {
      const [statData, rowData] = await Promise.all([
        fetchCommunicationStats(),
        fetchCommunications(filters),
      ]);
      setStats(statData);
      setRows(rowData);
    } catch {
      setError('Could not load communications. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [channel, customerId, category, dateFrom, dateTo, deliveryStatus, agentId, user]);

  useEffect(() => { load(); }, [load]);

  const handlePickCustomer = async (customer: Customer, action: QuickAction) => {
    setSelectedCustomer(customer);
    setActiveAction(action);
    if (action === 'whatsapp' || action === 'sms') {
      const { data } = await supabase
        .from('policies')
        .select('id, policy_number, insurer, policy_type')
        .eq('customer_id', customer.id)
        .order('created_at', { ascending: false });
      setCustomerPolicies((data ?? []) as ComposerPolicy[]);
    }
  };

  const handleSetDelivery = async (id: string, status: DeliveryStatus) => {
    try {
      await updateCommunicationDelivery(id, status);
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, delivery_status: status } : r)));
    } catch {
      setError('Could not update delivery status.');
    }
  };

  const handleSaveNote = async (id: string) => {
    try {
      await updateCommunicationNote(id, noteText || null);
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, note: noteText || null } : r)));
      setNoteEditId(null);
    } catch {
      setError('Could not save the note.');
    }
  };

  const handleUpdateStatus = async (id: string, status: CommunicationStatus) => {
    try {
      const { error: err } = await supabase.from('communications').update({ status }).eq('id', id);
      if (err) throw new Error(err.message);
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
    } catch {
      setError('Could not update status.');
    }
  };

  const clearFilters = () => {
    setChannel('all'); setCustomerId(''); setCategory('all');
    setDateFrom(''); setDateTo(''); setDeliveryStatus('all'); setAgentId('all');
  };

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (channel !== 'all') n++;
    if (customerId) n++;
    if (category !== 'all') n++;
    if (dateFrom) n++;
    if (dateTo) n++;
    if (deliveryStatus !== 'all') n++;
    if (agentId !== 'all') n++;
    return n;
  }, [channel, customerId, category, dateFrom, dateTo, deliveryStatus, agentId]);

  const statCards = [
    { label: 'WhatsApp messages', value: stats?.totalWhatsApp, icon: MessageCircle, color: 'bg-emerald-50 text-emerald-600' },
    { label: 'SMS messages', value: stats?.totalSms, icon: Smartphone, color: 'bg-blue-50 text-blue-600' },
    { label: 'Delivered', value: stats?.delivered, icon: CheckCircle2, color: 'bg-teal-50 text-teal-600' },
    { label: 'Failed', value: stats?.failed, icon: XCircle, color: 'bg-rose-50 text-rose-600' },
    { label: 'Pending follow-ups', value: stats?.pendingFollowups, icon: Clock, color: 'bg-amber-50 text-amber-600' },
    { label: 'Contacted today', value: stats?.contactedToday, icon: Users, color: 'bg-orange-50 text-orange-600' },
  ];

  const quickActions = [
    { label: 'Send WhatsApp', icon: MessageCircle, action: 'whatsapp' as QuickAction, color: 'bg-emerald-50 text-emerald-600 group-hover:bg-emerald-100' },
    { label: 'Send SMS', icon: Smartphone, action: 'sms' as QuickAction, color: 'bg-blue-50 text-blue-600 group-hover:bg-blue-100' },
    { label: 'Schedule follow-up', icon: Calendar, action: 'followup' as QuickAction, color: 'bg-amber-50 text-amber-600 group-hover:bg-amber-100' },
    { label: 'Add note', icon: StickyNote, action: 'note' as QuickAction, color: 'bg-slate-100 text-slate-600 group-hover:bg-slate-200' },
  ];

  const selectedCustomerLabel = customerId
    ? (() => {
        const r = rows.find((x) => x.customer_id === customerId);
        return r?.customers ? `${r.customers.first_name} ${r.customers.last_name}` : 'Selected customer';
      })()
    : '';

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Communication Centre</h2>
          <p className="text-sm text-slate-500 mt-0.5">All your WhatsApp and SMS messages in one place</p>
        </div>
        <button onClick={load} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Refresh">
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="bg-white rounded-2xl p-4 border border-slate-200">
              <div className="flex items-start justify-between mb-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${card.color}`}>
                  <Icon className="w-5 h-5" />
                </div>
              </div>
              <p className="text-2xl font-bold text-slate-900">{loading ? '...' : (card.value ?? 0)}</p>
              <p className="text-xs text-slate-500 mt-1">{card.label}</p>
            </div>
          );
        })}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <h3 className="font-bold text-slate-900 text-sm mb-3">Quick Actions</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.label}
                onClick={() => setPickerAction(action.action)}
                className="flex items-center gap-2 p-3 rounded-xl border border-slate-200 hover:border-teal-300 hover:bg-teal-50/50 transition-all text-left group"
              >
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors ${action.color}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <span className="text-sm font-semibold text-slate-700">{action.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700 flex-shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <button
          onClick={() => setShowFilters((v) => !v)}
          className="w-full flex items-center justify-between p-4 hover:bg-slate-50 transition-colors"
        >
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-teal-600" />
            <h3 className="text-sm font-bold text-slate-900">Filters</h3>
            {activeFilterCount > 0 && (
              <span className="bg-teal-100 text-teal-700 text-xs font-bold px-2 py-0.5 rounded-full">{activeFilterCount} active</span>
            )}
          </div>
          {showFilters ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </button>

        {showFilters && (
          <div className="p-4 border-t border-slate-100 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <FilterSelect label="Channel" value={channel} onChange={(v) => setChannel(v as 'all' | 'whatsapp' | 'sms')}
                options={[{ value: 'all', label: 'All channels' }, { value: 'whatsapp', label: 'WhatsApp' }, { value: 'sms', label: 'SMS' }]} />
              <FilterSelect label="Insurance category" value={category} onChange={(v) => setCategory(v as 'all' | InsuranceCategory)}
                options={[{ value: 'all', label: 'All categories' }, { value: 'life', label: 'Life Insurance' }, { value: 'health', label: 'Health Insurance' }, { value: 'motor', label: 'Motor Insurance' }, { value: 'general', label: 'General Insurance' }]} />
              <FilterSelect label="Message status" value={deliveryStatus} onChange={(v) => setDeliveryStatus(v as 'all' | DeliveryStatus)}
                options={[{ value: 'all', label: 'All statuses' }, { value: 'pending', label: 'Pending' }, { value: 'sent', label: 'Sent' }, { value: 'delivered', label: 'Delivered' }, { value: 'failed', label: 'Failed' }]} />
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">Date from</label>
                <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className={filterInputClass} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">Date to</label>
                <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className={filterInputClass} />
              </div>
              <FilterSelect label="Agent" value={agentId} onChange={(v) => setAgentId(v as 'all' | 'me')}
                options={[{ value: 'all', label: 'All agents' }, { value: 'me', label: 'My messages only' }]} />
            </div>

            {customerId && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Customer filter:</span>
                <span className="bg-teal-50 text-teal-700 font-medium px-2 py-0.5 rounded-full">{selectedCustomerLabel}</span>
                <button onClick={() => setCustomerId('')} className="text-rose-500 hover:text-rose-700"><X className="w-3.5 h-3.5" /></button>
              </div>
            )}

            {activeFilterCount > 0 && (
              <button onClick={clearFilters} className="text-sm font-semibold text-teal-600 hover:text-teal-700 flex items-center gap-1">
                <X className="w-3.5 h-3.5" /> Clear all filters
              </button>
            )}
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between p-5 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-teal-600" />
            <h3 className="text-sm font-bold text-slate-900">Communication Timeline</h3>
            <span className="bg-slate-100 text-slate-600 text-xs font-bold px-2 py-0.5 rounded-full">{rows.length}</span>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center">
            <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
            <p className="text-slate-400 text-sm mt-3">Loading communications...</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center">
            <MessageCircle className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="text-slate-500 text-sm">No communications match your filters.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-50">
            {rows.map((row) => {
              const expanded = expandedId === row.id;
              const customerName = row.customers ? `${row.customers.first_name} ${row.customers.last_name}` : 'Unknown customer';
              return (
                <div key={row.id} className="p-4">
                  <div className="flex items-start gap-3">
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${CHANNEL_BADGE[row.channel]}`}>
                      {row.channel === 'whatsapp' ? <MessageCircle className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold text-slate-900 text-sm truncate">{customerName}</p>
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${CHANNEL_BADGE[row.channel]}`}>
                          {row.channel === 'whatsapp' ? 'WhatsApp' : 'SMS'}
                        </span>
                        {row.delivery_status && (
                          <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${DELIVERY_BADGE[row.delivery_status]}`}>
                            {DELIVERY_STATUS_LABELS[row.delivery_status]}
                          </span>
                        )}
                        {!row.delivery_status && (
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Not confirmed</span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <Phone className="w-3 h-3" />
                        {formatDisplayPhone(row.recipient_phone ? normalizePhone(row.recipient_phone) : (row.customers?.phone ?? null))}
                        {row.policies && (<><span className="text-slate-300">•</span><span>Policy: {row.policies.policy_number}</span></>)}
                        {row.category && (<><span className="text-slate-300">•</span><span>{CATEGORY_LABELS[row.category]}</span></>)}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">{formatDateTime(row.created_at)}</p>
                      <p className="text-sm text-slate-700 mt-1.5 line-clamp-2">{row.message_text}</p>
                      <div className="flex items-center gap-3 mt-2 text-xs text-slate-500 flex-wrap">
                        <span className={`px-2 py-0.5 rounded-full ${STATUS_BADGE[row.status]}`}>{COMMUNICATION_STATUS_LABELS[row.status]}</span>
                        <span>Agent: <span className="font-medium text-slate-700">{row.agent_name ?? 'Agent'}</span></span>
                        {row.note && <span className="flex items-center gap-1 text-amber-700"><StickyNote className="w-3 h-3" />{row.note}</span>}
                      </div>
                    </div>
                    <button onClick={() => setExpandedId(expanded ? null : row.id)} className="text-xs font-semibold text-teal-700 hover:text-teal-800 flex-shrink-0">
                      {expanded ? 'Hide' : 'View'}
                    </button>
                  </div>

                  {expanded && (
                    <div className="mt-3 ml-12 space-y-3">
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                        <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">{row.message_text}</p>
                      </div>

                      <div>
                        <p className="text-xs font-semibold text-slate-600 mb-1.5">Update delivery status (requires your confirmation)</p>
                        <div className="flex flex-wrap gap-2">
                          {(['pending', 'sent', 'delivered', 'failed'] as DeliveryStatus[]).map((ds) => (
                            <button key={ds} onClick={() => handleSetDelivery(row.id, ds)}
                              className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${row.delivery_status === ds ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                              {DELIVERY_STATUS_LABELS[ds]}
                            </button>
                          ))}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1.5">Only mark as delivered after your provider confirms it. The app never assumes delivery.</p>
                      </div>

                      <div>
                        <p className="text-xs font-semibold text-slate-600 mb-1.5">Outcome</p>
                        <div className="flex flex-wrap gap-2">
                          {(['contacted', 'interested', 'renewal_completed', 'follow_up_required'] as CommunicationStatus[]).map((s) => (
                            <button key={s} onClick={() => handleUpdateStatus(row.id, s)}
                              className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${row.status === s ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                              {COMMUNICATION_STATUS_LABELS[s]}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <p className="text-xs font-semibold text-slate-600 mb-1.5">Communication note</p>
                        {noteEditId === row.id ? (
                          <div className="flex gap-2">
                            <input value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Add a note about this interaction..."
                              className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-sm outline-none focus:border-teal-500" />
                            <button onClick={() => handleSaveNote(row.id)} className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700">Save</button>
                            <button onClick={() => setNoteEditId(null)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50">Cancel</button>
                          </div>
                        ) : (
                          <button onClick={() => { setNoteEditId(row.id); setNoteText(row.note ?? ''); }}
                            className="text-xs font-semibold text-teal-600 hover:text-teal-700 flex items-center gap-1">
                            <StickyNote className="w-3.5 h-3.5" /> {row.note ? 'Edit note' : 'Add note'}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {pickerAction && (
        <CustomerPicker
          title={pickerAction === 'whatsapp' ? 'Send WhatsApp to...' : pickerAction === 'sms' ? 'Send SMS to...' : pickerAction === 'followup' ? 'Schedule follow-up for...' : 'Add note for...'}
          onSelect={(customer) => { handlePickCustomer(customer, pickerAction); setPickerAction(null); }}
          onClose={() => setPickerAction(null)}
        />
      )}

      {activeAction && selectedCustomer && (activeAction === 'whatsapp' || activeAction === 'sms') && (
        <QuickMessageComposer
          customer={selectedCustomer}
          channel={activeAction === 'whatsapp' ? 'whatsapp' : 'sms'}
          agentName={agentName}
          policies={customerPolicies}
          onClose={() => { setActiveAction(null); setSelectedCustomer(null); }}
          onChanged={load}
        />
      )}

      {activeAction === 'followup' && selectedCustomer && (
        <ActivityForm
          customerId={selectedCustomer.id}
          initial={null}
          onClose={() => { setActiveAction(null); setSelectedCustomer(null); }}
          onSaved={() => { setActiveAction(null); setSelectedCustomer(null); }}
        />
      )}

      {activeAction === 'note' && selectedCustomer && (
        <NoteForm customerId={selectedCustomer.id} agentName={agentName}
          onClose={() => { setActiveAction(null); setSelectedCustomer(null); }} onSaved={load} />
      )}
    </div>
  );
}

const filterInputClass = 'w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 outline-none focus:border-teal-500';

function FilterSelect({ label, value, onChange, options }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-slate-600 mb-1.5">{label}</label>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={filterInputClass}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

function NoteForm({ customerId, agentName, onClose, onSaved }: {
  customerId: string;
  agentName: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return;
    setSaving(true);
    setError(null);
    const { error: err } = await supabase.from('communications').insert({
      customer_id: customerId,
      channel: 'whatsapp',
      template_key: 'agent_note',
      language: 'english',
      message_text: note.trim(),
      status: 'prepared',
      agent_name: agentName,
      note: note.trim(),
    });
    if (err) {
      setError('Could not save the note. Please try again.');
      setSaving(false);
      return;
    }
    onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-end lg:items-center justify-center overflow-y-auto">
      <div className="bg-white w-full lg:max-w-lg rounded-t-2xl lg:rounded-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <h2 className="font-bold text-slate-900 text-lg">Add communication note</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X className="w-6 h-6" /></button>
        </div>
        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Note</label>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4}
              placeholder="Record details about your interaction with this customer..." autoFocus
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 outline-none text-slate-900 text-sm placeholder:text-slate-400 resize-y" />
          </div>
          {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{error}</div>}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className="flex-1 py-3 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={saving || !note.trim()} className="flex-1 py-3 rounded-xl bg-teal-600 text-white font-semibold text-sm hover:bg-teal-700 disabled:opacity-50">
              {saving ? 'Saving...' : 'Save note'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
