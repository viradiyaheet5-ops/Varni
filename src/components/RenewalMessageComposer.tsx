import { useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Check, Copy, MessageCircle } from 'lucide-react';
import ModalForm, { ErrorBanner, FormField, inputClass } from '@/components/ModalForm';
import { normalizeIndianMobile, buildWhatsAppUrl } from '@/lib/whatsapp';
import {
  LANGUAGE_OPTIONS,
  TEMPLATE_LABELS,
  renderRenewalMessage,
  templatesForSubject,
  type RenewalSubject,
  type RenewalTemplateKey,
} from '@/lib/renewalMessages';
import {
  COMMUNICATION_STATUS_LABELS,
  COMMUNICATION_STATUS_OPTIONS,
  insertCommunication,
  updateCommunicationStatus,
} from '@/lib/communications';
import { formatDate, formatINR } from '@/lib/utils';
import type { CommunicationLanguage, CommunicationStatus } from '@/types';

export interface ComposerCustomer {
  id: string;
  first_name: string;
  last_name: string;
  phone: string;
  whatsapp_opt_out: boolean;
}

interface RenewalMessageComposerProps {
  customer: ComposerCustomer;
  subject: RenewalSubject;
  agentName: string;
  onClose: () => void;
  onChanged?: () => void;
  stepLabel?: string;
  onNext?: () => void;
}

function formatDisplayPhone(normalized: string): string {
  return `+91 ${normalized.slice(2, 7)} ${normalized.slice(7)}`;
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-900 font-medium truncate">{value}</dd>
    </div>
  );
}

export default function RenewalMessageComposer({
  customer,
  subject,
  agentName,
  onClose,
  onChanged,
  stepLabel,
  onNext,
}: RenewalMessageComposerProps) {
  const customerName = `${customer.first_name} ${customer.last_name}`.trim();
  const normalizedPhone = normalizeIndianMobile(customer.phone);
  const optedOut = customer.whatsapp_opt_out;
  const canContact = !optedOut && normalizedPhone != null;
  const templateKeys = templatesForSubject(subject);

  const [templateKey, setTemplateKey] = useState<RenewalTemplateKey>(subject.defaultTemplate);
  const [language, setLanguage] = useState<CommunicationLanguage>('english');
  const [draft, setDraft] = useState(() => renderRenewalMessage(subject, subject.defaultTemplate, 'english', customerName, agentName));
  const [edited, setEdited] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [status, setStatus] = useState<CommunicationStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const draftRef = useRef<HTMLTextAreaElement>(null);

  const regenerate = (nextTemplate: RenewalTemplateKey, nextLanguage: CommunicationLanguage) => {
    if (edited && !window.confirm('Replace your edited message with the new template?')) return;
    setDraft(renderRenewalMessage(subject, nextTemplate, nextLanguage, customerName, agentName));
    setEdited(false);
    setNotice(null);
  };

  const handleTemplateChange = (next: RenewalTemplateKey) => {
    setTemplateKey(next);
    regenerate(next, language);
  };

  const handleLanguageChange = (next: CommunicationLanguage) => {
    setLanguage(next);
    regenerate(templateKey, next);
  };

  const recordStatus = async (next: CommunicationStatus) => {
    setSaving(true);
    setError(null);
    try {
      if (savedId) {
        await updateCommunicationStatus(savedId, next);
      } else {
        const policyLink = subject.kind === 'policy'
          ? { policy_id: subject.policy.id, vehicle_id: null }
          : { policy_id: null, vehicle_id: subject.vehicle.id };
        const row = await insertCommunication({
          customer_id: customer.id,
          ...policyLink,
          template_key: templateKey,
          language,
          message_text: draft,
          recipient_phone: normalizedPhone,
          status: next,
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

  const handleOpenWhatsApp = async () => {
    if (!normalizedPhone || optedOut) return;
    window.open(buildWhatsAppUrl(normalizedPhone, draft), '_blank', 'noopener');
    await recordStatus('whatsapp_opened');
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draft);
      setNotice('Message copied. Paste it into WhatsApp or your SMS app.');
    } catch {
      draftRef.current?.select();
      const copied = document.execCommand('copy');
      setNotice(copied ? 'Message copied.' : 'Copy is not available here. Select the text and copy it manually.');
    }
    if (!savedId) await recordStatus('prepared');
  };

  const policy = subject.kind === 'policy' ? subject.policy : null;
  const vehicle = subject.kind === 'vehicle' ? subject.vehicle : null;
  const locked = savedId != null;

  return (
    <ModalForm title="Renewal message" onClose={onClose} maxWidth="lg:max-w-2xl">
      <div className="px-5 py-4 space-y-5">
        {stepLabel && <p className="text-xs font-semibold text-teal-700 uppercase tracking-wide">{stepLabel}</p>}

        {optedOut && (
          <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-800">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <p>This customer has opted out of WhatsApp messages. Sending is turned off for them.</p>
          </div>
        )}
        {!optedOut && !normalizedPhone && (
          <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-800">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <p>There is no valid Indian mobile number on file. Update the customer's phone number to enable WhatsApp.</p>
          </div>
        )}

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-slate-50 border border-slate-200 p-4">
          <SummaryItem label="Customer" value={customerName} />
          <SummaryItem label="Mobile" value={normalizedPhone ? formatDisplayPhone(normalizedPhone) : 'Not valid'} />
          {policy && <SummaryItem label="Policy type" value={`${policy.policy_type.charAt(0).toUpperCase()}${policy.policy_type.slice(1)}`} />}
          {policy && <SummaryItem label="Insurer" value={policy.insurer} />}
          {policy && <SummaryItem label="Policy number" value={policy.policy_number} />}
          {policy && <SummaryItem label="Premium" value={policy.premium != null ? formatINR(policy.premium) : 'Not recorded'} />}
          {vehicle && <SummaryItem label="Vehicle" value={[vehicle.make, vehicle.model].filter(Boolean).join(' ') || 'Not recorded'} />}
          {vehicle && <SummaryItem label="Registration" value={vehicle.registration_number} />}
          {vehicle && <SummaryItem label="Document" value={subject.kind === 'vehicle' ? subject.doc.label : ''} />}
          <SummaryItem label="Renewal due date" value={formatDate(subject.expiryDate)} />
          <SummaryItem label="Agent" value={agentName} />
        </dl>

        <div className="space-y-4">
          <FormField label="Language">
            <div className="grid grid-cols-3 gap-2">
              {LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={locked}
                  aria-pressed={language === opt.value}
                  onClick={() => handleLanguageChange(opt.value)}
                  className={`py-2.5 rounded-xl border text-sm font-medium transition-colors disabled:opacity-60 ${
                    language === opt.value
                      ? 'border-teal-600 bg-teal-50 text-teal-800'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </FormField>

          <FormField label="Template">
            <select
              className={inputClass}
              value={templateKey}
              disabled={locked}
              onChange={(e) => handleTemplateChange(e.target.value as RenewalTemplateKey)}
            >
              {templateKeys.map((key) => (
                <option key={key} value={key}>{TEMPLATE_LABELS[key]}</option>
              ))}
            </select>
          </FormField>

          <FormField label="Message">
            <textarea
              ref={draftRef}
              value={draft}
              rows={9}
              onChange={(e) => {
                setDraft(e.target.value);
                setEdited(true);
              }}
              className={`${inputClass} resize-y leading-relaxed`}
            />
            <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
              <span>{edited ? 'You have edited this message.' : 'Edit the text freely before sending.'}</span>
              {edited && (
                <button
                  type="button"
                  onClick={() => regenerate(templateKey, language)}
                  className="font-semibold text-teal-700 hover:text-teal-800"
                >
                  Reset to template
                </button>
              )}
            </div>
          </FormField>
        </div>

        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            WhatsApp opens with this message filled in. Review it and press Send in WhatsApp yourself. The app cannot confirm delivery.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleOpenWhatsApp}
              disabled={!canContact || saving}
              className="flex items-center justify-center gap-2 py-3 rounded-xl bg-emerald-600 text-white font-semibold text-sm hover:bg-emerald-700 active:scale-[0.99] transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <MessageCircle className="w-5 h-5" />
              Open in WhatsApp
            </button>
            <button
              type="button"
              onClick={handleCopy}
              disabled={optedOut || saving || !draft.trim()}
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
              {status ? `Last recorded: ${COMMUNICATION_STATUS_LABELS[status]}` : 'Choose an outcome after you return from WhatsApp.'}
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
          {onNext && (
            <button
              type="button"
              onClick={onNext}
              className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl bg-teal-600 text-white font-semibold text-sm hover:bg-teal-700"
            >
              Next
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </ModalForm>
  );
}
