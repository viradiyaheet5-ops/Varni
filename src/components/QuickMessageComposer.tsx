import { useState } from 'react';
import { AlertTriangle, Check, Copy, MessageCircle, Smartphone } from 'lucide-react';
import ModalForm, { ErrorBanner, FormField, inputClass } from '@/components/ModalForm';
import { normalizeIndianMobile, buildWhatsAppUrl, buildSmsUrl, formatDisplayPhone } from '@/lib/whatsapp';
import {
  insertCommunication,
  updateCommunicationStatus,
  COMMUNICATION_STATUS_OPTIONS,
  COMMUNICATION_STATUS_LABELS,
} from '@/lib/communications';
import type { CommunicationChannel, CommunicationStatus, InsuranceCategory } from '@/types';

export interface ComposerCustomer {
  id: string;
  first_name: string;
  last_name: string;
  phone: string;
  whatsapp_opt_out: boolean;
}

export interface ComposerPolicy {
  id: string;
  policy_number: string;
  insurer: string;
  policy_type: InsuranceCategory;
}

interface QuickMessageComposerProps {
  customer: ComposerCustomer;
  channel: CommunicationChannel;
  agentName: string;
  policies?: ComposerPolicy[];
  onClose: () => void;
  onChanged?: () => void;
}

const CATEGORY_FROM_POLICY: Record<InsuranceCategory, InsuranceCategory> = {
  life: 'life',
  health: 'health',
  motor: 'motor',
  general: 'general',
};

export default function QuickMessageComposer({
  customer,
  channel,
  agentName,
  policies = [],
  onClose,
  onChanged,
}: QuickMessageComposerProps) {
  const customerName = `${customer.first_name} ${customer.last_name}`.trim();
  const normalizedPhone = normalizeIndianMobile(customer.phone);
  const optedOut = customer.whatsapp_opt_out;
  const canContact = !optedOut && normalizedPhone != null;

  const [draft, setDraft] = useState('');
  const [policyId, setPolicyId] = useState<string>('');
  const [savedId, setSavedId] = useState<string | null>(null);
  const [status, setStatus] = useState<CommunicationStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedPolicy = policies.find((p) => p.id === policyId) ?? null;
  const category = selectedPolicy ? CATEGORY_FROM_POLICY[selectedPolicy.policy_type] : null;
  const locked = savedId != null;

  const buildDefault = (): string => {
    const greeting = `Hello ${customerName},`;
    if (channel === 'whatsapp') {
      return `${greeting}\n\nThis is ${agentName}, your insurance agent. How can I help you today?`;
    }
    return `${greeting} This is ${agentName}, your insurance agent. Reply if you need help with your policy.`;
  };

  const recordStatus = async (next: CommunicationStatus, messageText?: string) => {
    setSaving(true);
    setError(null);
    try {
      if (savedId) {
        await updateCommunicationStatus(savedId, next);
      } else {
        const row = await insertCommunication({
          customer_id: customer.id,
          policy_id: selectedPolicy?.id ?? null,
          channel,
          template_key: channel === 'whatsapp' ? 'whatsapp_manual' : 'sms_manual',
          language: 'english',
          message_text: messageText ?? draft,
          recipient_phone: normalizedPhone,
          status: next,
          agent_name: agentName,
          category,
        });
        setSavedId(row.id);
      }
      setStatus(next);
      onChanged?.();
    } catch {
      setError('We could not save this record. Please check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenApp = async () => {
    if (!normalizedPhone || optedOut) return;
    const text = draft || buildDefault();
    setDraft(text);
    const url = channel === 'whatsapp'
      ? buildWhatsAppUrl(normalizedPhone, text)
      : buildSmsUrl(normalizedPhone, text);
    window.open(url, '_blank', 'noopener');
    await recordStatus(channel === 'whatsapp' ? 'whatsapp_opened' : 'contacted', text);
  };

  const handleCopy = async () => {
    const text = draft || buildDefault();
    setDraft(text);
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Message copied. Paste it into WhatsApp or your SMS app.');
    } catch {
      setNotice('Copy is not available here. Select the text and copy it manually.');
    }
    if (!savedId) await recordStatus('prepared', text);
  };

  const channelLabel = channel === 'whatsapp' ? 'WhatsApp' : 'SMS';
  const ChannelIcon = channel === 'whatsapp' ? MessageCircle : Smartphone;
  const channelColor = channel === 'whatsapp' ? 'emerald' : 'blue';

  return (
    <ModalForm title={`Send ${channelLabel} message`} onClose={onClose} maxWidth="lg:max-w-2xl">
      <div className="px-5 py-4 space-y-5">
        {optedOut && (
          <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-800">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <p>This customer has opted out of WhatsApp messages. Sending is turned off for them.</p>
          </div>
        )}
        {!optedOut && !normalizedPhone && (
          <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-800">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <p>There is no valid Indian mobile number on file. Update the customer's phone number to enable {channelLabel}.</p>
          </div>
        )}

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-slate-50 border border-slate-200 p-4">
          <div className="min-w-0">
            <dt className="text-xs font-medium text-slate-500">Customer</dt>
            <dd className="text-sm text-slate-900 font-medium truncate">{customerName}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-medium text-slate-500">Mobile</dt>
            <dd className="text-sm text-slate-900 font-medium truncate">{formatDisplayPhone(normalizedPhone)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-medium text-slate-500">Channel</dt>
            <dd className="text-sm text-slate-900 font-medium truncate">{channelLabel}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-medium text-slate-500">Agent</dt>
            <dd className="text-sm text-slate-900 font-medium truncate">{agentName}</dd>
          </div>
        </dl>

        {policies.length > 0 && (
          <FormField label="Link to policy (optional)">
            <select
              className={inputClass}
              value={policyId}
              disabled={locked}
              onChange={(e) => setPolicyId(e.target.value)}
            >
              <option value="">No specific policy</option>
              {policies.map((p) => (
                <option key={p.id} value={p.id}>{p.insurer} - {p.policy_number} ({p.policy_type})</option>
              ))}
            </select>
          </FormField>
        )}

        <FormField label="Message">
          <textarea
            value={draft}
            rows={6}
            placeholder="Type your message, or leave blank to use a default greeting."
            onChange={(e) => { setDraft(e.target.value); setNotice(null); }}
            className={`${inputClass} resize-y leading-relaxed`}
          />
          {draft === '' && (
            <button
              type="button"
              onClick={() => setDraft(buildDefault())}
              className="mt-2 text-xs font-semibold text-teal-700 hover:text-teal-800"
            >
              Use default greeting
            </button>
          )}
        </FormField>

        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            {channelLabel} opens with this message filled in. Review it and press Send yourself.
            The app cannot confirm delivery — only record what happened after.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleOpenApp}
              disabled={!canContact || saving}
              className={`flex items-center justify-center gap-2 py-3 rounded-xl text-white font-semibold text-sm hover:opacity-90 active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed ${
                channelColor === 'emerald' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              <ChannelIcon className="w-5 h-5" />
              Open in {channelLabel}
            </button>
            <button
              type="button"
              onClick={handleCopy}
              disabled={optedOut || saving}
              className="flex items-center justify-center gap-2 py-3 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50 active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Copy className="w-4 h-4" />
              Copy message
            </button>
          </div>
          {notice && (
            <p className="flex items-center gap-2 text-sm text-emerald-700">
              <Check className="w-4 h-4" />
              {notice}
            </p>
          )}
        </div>

        <div className="space-y-3 border-t border-slate-100 pt-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Record what happened</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {status ? `Last recorded: ${COMMUNICATION_STATUS_LABELS[status]}` : 'Choose an outcome after you return from sending.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {COMMUNICATION_STATUS_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                disabled={saving || optedOut}
                onClick={() => recordStatus(opt)}
                aria-pressed={status === opt}
                className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors disabled:opacity-50 ${
                  status === opt
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {COMMUNICATION_STATUS_LABELS[opt]}
              </button>
            ))}
          </div>
          <ErrorBanner error={error} />
        </div>

        <div className="flex gap-3 pt-1 pb-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </ModalForm>
  );
}
