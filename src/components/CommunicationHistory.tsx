import { useEffect, useState } from 'react';
import { Check, Copy, MessageCircle, RefreshCw, Smartphone, StickyNote, User } from 'lucide-react';
import {
  fetchCustomerCommunications,
  updateCommunicationStatus,
  updateCommunicationDelivery,
  updateCommunicationNote,
  COMMUNICATION_STATUS_LABELS,
  DELIVERY_STATUS_LABELS,
} from '@/lib/communications';
import { TEMPLATE_LABELS, type RenewalTemplateKey } from '@/lib/renewalMessages';
import { normalizeIndianMobile, formatDisplayPhone } from '@/lib/whatsapp';
import { useAuth } from '@/context/AuthContext';
import { getAgentName } from '@/lib/communications';
import type { Communication, DeliveryStatus, CommunicationStatus, Policy, Vehicle } from '@/types';

interface CommunicationHistoryProps {
  customerId: string;
  policies: Policy[];
  vehicles: Vehicle[];
}

const STATUS_STYLES: Record<Communication['status'], string> = {
  prepared: 'bg-slate-100 text-slate-700',
  whatsapp_opened: 'bg-sky-50 text-sky-700',
  contacted: 'bg-blue-50 text-blue-700',
  interested: 'bg-emerald-50 text-emerald-700',
  renewal_completed: 'bg-teal-50 text-teal-700',
  follow_up_required: 'bg-amber-50 text-amber-700',
};

const DELIVERY_STYLES: Record<DeliveryStatus, string> = {
  pending: 'bg-amber-50 text-amber-700',
  sent: 'bg-sky-50 text-sky-700',
  delivered: 'bg-emerald-50 text-emerald-700',
  failed: 'bg-rose-50 text-rose-700',
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function CommunicationHistory({ customerId, policies, vehicles }: CommunicationHistoryProps) {
  const { user } = useAuth();
  const agentName = getAgentName(user);
  const [items, setItems] = useState<Communication[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [noteEditId, setNoteEditId] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await fetchCustomerCommunications(customerId));
    } catch {
      setError('We could not load message history. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId]);

  const describeLink = (item: Communication): string => {
    if (item.policy_id) {
      const policy = policies.find((p) => p.id === item.policy_id);
      return policy ? `${policy.insurer} - ${policy.policy_number}` : 'Policy (removed)';
    }
    if (item.vehicle_id) {
      const vehicle = vehicles.find((v) => v.id === item.vehicle_id);
      return vehicle ? vehicle.registration_number : 'Vehicle (removed)';
    }
    return 'General';
  };

  const handleSetDelivery = async (id: string, status: DeliveryStatus) => {
    try {
      await updateCommunicationDelivery(id, status);
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, delivery_status: status } : it)));
    } catch {
      setError('Could not update delivery status.');
    }
  };

  const handleSetStatus = async (id: string, status: CommunicationStatus) => {
    try {
      await updateCommunicationStatus(id, status);
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, status } : it)));
    } catch {
      setError('Could not update status.');
    }
  };

  const handleSaveNote = async (id: string) => {
    try {
      await updateCommunicationNote(id, noteText || null);
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, note: noteText || null } : it)));
      setNoteEditId(null);
    } catch {
      setError('Could not save the note.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between p-5 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-teal-600" />
            <h3 className="text-sm font-bold text-slate-900">Communication History</h3>
            <span className="bg-slate-100 text-slate-600 text-xs font-bold px-2 py-0.5 rounded-full">{items.length}</span>
          </div>
          <button onClick={load} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" aria-label="Refresh history">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="m-5 bg-red-50 border border-red-200 rounded-xl p-3.5 text-sm text-red-700">{error}</div>
        )}

        {loading ? (
          <div className="p-8 text-center">
            <div className="w-8 h-8 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
          </div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center">
            <MessageCircle className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="text-slate-500 text-sm">No communications recorded yet</p>
            <p className="text-slate-400 text-xs mt-1">Use the quick actions above to send a message or add a note.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-50">
            {items.map((item) => {
              const expanded = expandedId === item.id;
              const isWhatsApp = item.channel === 'whatsapp';
              const phone = item.recipient_phone ?? null;
              return (
                <div key={item.id} className="p-4">
                  <div className="flex items-start gap-3">
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${isWhatsApp ? 'bg-emerald-50 text-emerald-600' : 'bg-blue-50 text-blue-600'}`}>
                      {isWhatsApp ? <MessageCircle className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${isWhatsApp ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>
                          {isWhatsApp ? 'WhatsApp' : 'SMS'}
                        </span>
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS_STYLES[item.status]}`}>
                          {COMMUNICATION_STATUS_LABELS[item.status]}
                        </span>
                        {item.delivery_status ? (
                          <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${DELIVERY_STYLES[item.delivery_status]}`}>
                            {DELIVERY_STATUS_LABELS[item.delivery_status]}
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Not confirmed</span>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-slate-900 mt-1.5">
                        {TEMPLATE_LABELS[item.template_key as RenewalTemplateKey] ?? item.template_key}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <span>{describeLink(item)}</span>
                        {phone && <><span className="text-slate-300">•</span><span>{formatDisplayPhone(normalizeIndianMobile(phone))}</span></>}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">{formatDateTime(item.created_at)}</p>
                      <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-500 flex-wrap">
                        <span className="flex items-center gap-1"><User className="w-3 h-3" /> {item.agent_name ?? agentName}</span>
                        {item.note && <span className="flex items-center gap-1 text-amber-700"><StickyNote className="w-3 h-3" />{item.note}</span>}
                      </div>
                    </div>
                    <button
                      onClick={() => setExpandedId(expanded ? null : item.id)}
                      className="text-xs font-semibold text-teal-700 hover:text-teal-800 flex-shrink-0"
                    >
                      {expanded ? 'Hide' : 'View'}
                    </button>
                  </div>

                  {expanded && (
                    <div className="mt-3 ml-12 space-y-3">
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                        <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">{item.message_text}</p>
                        <button
                          onClick={() => navigator.clipboard.writeText(item.message_text).catch(() => undefined)}
                          className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
                        >
                          <Copy className="w-3.5 h-3.5" /> Copy text
                        </button>
                      </div>

                      <div>
                        <p className="text-xs font-semibold text-slate-600 mb-1.5">Delivery status</p>
                        <div className="flex flex-wrap gap-2">
                          {(['pending', 'sent', 'delivered', 'failed'] as DeliveryStatus[]).map((ds) => (
                            <button key={ds} onClick={() => handleSetDelivery(item.id, ds)}
                              className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${item.delivery_status === ds ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                              {DELIVERY_STATUS_LABELS[ds]}
                            </button>
                          ))}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1.5">Only mark as delivered after your provider confirms it.</p>
                      </div>

                      <div>
                        <p className="text-xs font-semibold text-slate-600 mb-1.5">Outcome</p>
                        <div className="flex flex-wrap gap-2">
                          {(['contacted', 'interested', 'renewal_completed', 'follow_up_required'] as CommunicationStatus[]).map((s) => (
                            <button key={s} onClick={() => handleSetStatus(item.id, s)}
                              className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${item.status === s ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                              {COMMUNICATION_STATUS_LABELS[s]}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <p className="text-xs font-semibold text-slate-600 mb-1.5">Note</p>
                        {noteEditId === item.id ? (
                          <div className="flex gap-2">
                            <input value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Add a note..."
                              className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-sm outline-none focus:border-teal-500" />
                            <button onClick={() => handleSaveNote(item.id)} className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700">Save</button>
                            <button onClick={() => setNoteEditId(null)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-50">Cancel</button>
                          </div>
                        ) : (
                          <button onClick={() => { setNoteEditId(item.id); setNoteText(item.note ?? ''); }}
                            className="text-xs font-semibold text-teal-600 hover:text-teal-700 flex items-center gap-1">
                            <StickyNote className="w-3.5 h-3.5" /> {item.note ? 'Edit note' : 'Add note'}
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
        {!loading && !error && items.length > 0 && (
          <p className="px-5 py-3 border-t border-slate-100 text-xs text-slate-400 flex items-center gap-1.5">
            <Check className="w-3 h-3" /> Statuses show what you recorded. Delivery is only confirmed by your provider.
          </p>
        )}
      </div>
    </div>
  );
}
