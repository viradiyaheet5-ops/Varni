import { useState, useEffect, useCallback } from 'react';
import {
  MessageCircle, Plus, X, Settings, Check, AlertCircle, Loader2,
  Send, Smartphone, Users, FileText, Phone,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { callEdgeFunction, logAudit } from '@/lib/ai';
import { normalizeIndianMobile, formatDisplayPhone } from '@/lib/whatsapp';
import { formatDate } from '@/lib/utils';
import CustomerPicker from '@/components/CustomerPicker';
import type { WhatsappTemplate, WhatsappOptIn, Customer, Communication } from '@/types';

export default function WhatsappCenter() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'compose' | 'templates' | 'optin' | 'history'>('compose');
  const [config, setConfig] = useState<Record<string, boolean> | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [templates, setTemplates] = useState<WhatsappTemplate[]>([]);
  const [optIns, setOptIns] = useState<(WhatsappOptIn & { customers: { first_name: string; last_name: string; phone: string } | null })[]>([]);
  const [history, setHistory] = useState<(Communication & { customers: { first_name: string; last_name: string } | null })[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

  const checkConfig = useCallback(async () => {
    const { data } = await callEdgeFunction<{ configured: Record<string, boolean> }>('whatsapp-send', { action: 'check_config' });
    setConfig(data?.configured ?? null);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [tmplRes, optRes, histRes] = await Promise.all([
      supabase.from('whatsapp_templates').select('*').eq('agent_id', user!.id).order('created_at', { ascending: false }),
      supabase.from('whatsapp_opt_ins').select('*, customers(first_name, last_name, phone)').eq('agent_id', user!.id).order('created_at', { ascending: false }),
      supabase.from('communications').select('*, customers(first_name, last_name)').eq('agent_id', user!.id).eq('channel', 'whatsapp').order('created_at', { ascending: false }).limit(50),
    ]);
    setTemplates((tmplRes.data ?? []) as WhatsappTemplate[]);
    setOptIns((optRes.data ?? []) as (WhatsappOptIn & { customers: { first_name: string; last_name: string; phone: string } | null })[]);
    setHistory((histRes.data ?? []) as (Communication & { customers: { first_name: string; last_name: string } | null })[]);
    setLoading(false);
  }, [user]);

  useEffect(() => { checkConfig(); loadData(); }, [checkConfig, loadData]);

  const handleSend = async (to: string, template: WhatsappTemplate, customer: Customer) => {
    setError(null);
    const phone = normalizeIndianMobile(to);
    if (!phone) { setError('Invalid phone number.'); return; }

    // Create communication record first
    const { data: comm, error: commErr } = await supabase.from('communications').insert({
      customer_id: customer.id,
      channel: 'whatsapp',
      template_key: template.template_key,
      language: 'english',
      message_text: template.body,
      recipient_phone: phone,
      status: 'prepared',
      agent_name: user?.email ?? 'Agent',
    }).select().single();

    if (commErr) { setError('Could not create message record.'); return; }

    // Call edge function to send via Meta API
    const { data, error: sendErr } = await callEdgeFunction<{ success: boolean; messageId: string }>('whatsapp-send', {
      action: 'send',
      to: phone,
      templateName: template.template_key,
      languageCode: template.language,
      communicationId: comm.id,
    });

    if (sendErr || !data) {
      setError(sendErr ?? 'Could not send message.');
      return;
    }

    await logAudit('whatsapp', 'send', 'communications', comm.id, { to: phone, template: template.template_key });
    loadData();
    setSelectedCustomer(null);
  };

  const handleToggleOptIn = async (optIn: WhatsappOptIn, value: boolean) => {
    const { error: err } = await supabase.from('whatsapp_opt_ins').update({ opted_in: value }).eq('id', optIn.id);
    if (err) { setError('Could not update opt-in.'); return; }
    // Also update customer's whatsapp_opt_out
    await supabase.from('customers').update({ whatsapp_opt_out: !value }).eq('id', optIn.customer_id);
    await logAudit('whatsapp', value ? 'opt_in' : 'opt_out', 'whatsapp_opt_ins', optIn.id, { customer_id: optIn.customer_id });
    loadData();
  };

  const handleAddOptIn = async (customer: Customer, optedIn: boolean, method: string) => {
    const { error: err } = await supabase.from('whatsapp_opt_ins').insert({
      agent_id: user!.id, customer_id: customer.id, opted_in: optedIn, method: method || null,
    });
    if (err) { setError('Could not record opt-in.'); return; }
    await supabase.from('customers').update({ whatsapp_opt_out: !optedIn }).eq('id', customer.id);
    await logAudit('whatsapp', 'record_opt_in', 'whatsapp_opt_ins', null, { customer_id: customer.id, opted_in: optedIn });
    loadData();
  };

  const isConfigured = config?.WHATSAPP_ACCESS_TOKEN && config?.WHATSAPP_PHONE_NUMBER_ID;

  const TABS = [
    { key: 'compose' as const, label: 'Send', icon: Send },
    { key: 'history' as const, label: 'History', icon: MessageCircle },
    { key: 'templates' as const, label: 'Templates', icon: FileText },
    { key: 'optin' as const, label: 'Opt-ins', icon: Users },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0a1f44] flex items-center justify-center flex-shrink-0">
            <MessageCircle className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">WhatsApp Center</h2>
            <p className="text-sm text-slate-500">Business Cloud API messaging</p>
          </div>
        </div>
        <button onClick={() => setShowConfig(!showConfig)} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500">
          <Settings className="w-5 h-5" />
        </button>
      </div>

      {/* Config */}
      {showConfig && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h3 className="font-bold text-slate-900 text-sm">WhatsApp Business API Configuration</h3>
          {config === null ? (
            <p className="text-sm text-slate-500">Checking...</p>
          ) : isConfigured ? (
            <div className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3">
              <Check className="w-4 h-4" /> WhatsApp Business API is configured and ready.
            </div>
          ) : (
            <div className="flex items-start gap-2 text-sm text-amber-700 bg-amber-50 rounded-lg p-3">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">WhatsApp Business API not configured</p>
                <p className="mt-1">Add these edge function secrets in Supabase project settings:</p>
                <ul className="mt-2 space-y-1 text-xs">
                  <li><code className="bg-amber-100 px-1 rounded">WHATSAPP_ACCESS_TOKEN</code> — Meta access token</li>
                  <li><code className="bg-amber-100 px-1 rounded">WHATSAPP_PHONE_NUMBER_ID</code> — Phone number ID</li>
                  <li><code className="bg-amber-100 px-1 rounded">WHATSAPP_VERIFY_TOKEN</code> — Webhook verification token</li>
                </ul>
                <p className="mt-2 text-xs">Set up a WhatsApp Business account at <a href="https://business.facebook.com" target="_blank" rel="noopener" className="underline">Meta for Business</a>.</p>
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700"><X className="w-4 h-4" /></button>
        </div>
      )}

      {!isConfigured && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <p>WhatsApp API is not configured. You can still manage templates and opt-ins. Messages will fail until credentials are added.</p>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap ${tab === t.key ? 'bg-[#0a1f44] text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-amber-200 border-t-amber-500 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading...</p>
        </div>
      ) : (
        <>
          {tab === 'compose' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <h3 className="font-bold text-slate-900 text-sm mb-3">Send a WhatsApp Message</h3>
                {!selectedCustomer ? (
                  <button onClick={() => setShowPicker(true)}
                    className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-dashed border-slate-200 text-slate-500 hover:border-[#0a1f44] hover:text-[#0a1f44]">
                    <Plus className="w-4 h-4" /> Select customer
                  </button>
                ) : (
                  <SendForm customer={selectedCustomer} templates={templates} onSend={handleSend} onCancel={() => setSelectedCustomer(null)} />
                )}
              </div>
            </div>
          )}

          {tab === 'templates' && (
            <TemplateManager templates={templates} agentId={user!.id} onChanged={loadData} />
          )}

          {tab === 'optin' && (
            <OptInManager optIns={optIns} onToggle={handleToggleOptIn} onAdd={handleAddOptIn} showPicker={showPicker} setShowPicker={setShowPicker} />
          )}

          {tab === 'history' && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="p-4 border-b border-slate-100">
                <h3 className="font-bold text-slate-900 text-sm">WhatsApp Message History</h3>
              </div>
              {history.length === 0 ? (
                <div className="p-8 text-center">
                  <MessageCircle className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                  <p className="text-slate-500 text-sm">No WhatsApp messages sent yet.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-50">
                  {history.map((c) => (
                    <div key={c.id} className="p-4">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0">
                          <MessageCircle className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-slate-900 text-sm truncate">
                            {c.customers ? `${c.customers.first_name} ${c.customers.last_name}` : 'Unknown'}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                            <Phone className="w-3 h-3" /> {formatDisplayPhone(c.recipient_phone)}
                          </p>
                          <p className="text-sm text-slate-700 mt-1.5 line-clamp-2">{c.message_text}</p>
                          <div className="flex items-center gap-2 mt-1.5">
                            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                              c.delivery_status === 'delivered' ? 'bg-emerald-50 text-emerald-700' :
                              c.delivery_status === 'sent' ? 'bg-sky-50 text-sky-700' :
                              c.delivery_status === 'failed' ? 'bg-rose-50 text-rose-700' :
                              'bg-amber-50 text-amber-700'
                            }`}>{c.delivery_status ?? 'pending'}</span>
                            <span className="text-xs text-slate-400">{formatDate(c.created_at)}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {showPicker && (
        <CustomerPicker
          title="Select customer"
          onSelect={(c) => { setSelectedCustomer(c); setShowPicker(false); }}
          onClose={() => setShowPicker(false)}
        />
      )}
    </div>
  );
}

function SendForm({ customer, templates, onSend, onCancel }: {
  customer: Customer;
  templates: WhatsappTemplate[];
  onSend: (to: string, template: WhatsappTemplate, customer: Customer) => void;
  onCancel: () => void;
}) {
  const [selectedTmpl, setSelectedTmpl] = useState<WhatsappTemplate | null>(templates[0] ?? null);
  const [sending, setSending] = useState(false);
  const phone = normalizeIndianMobile(customer.phone);

  const handleSend = async () => {
    if (!selectedTmpl || !phone) return;
    setSending(true);
    await onSend(customer.phone, selectedTmpl, customer);
    setSending(false);
  };

  if (!phone) {
    return (
      <div className="text-sm text-amber-700 bg-amber-50 rounded-lg p-3">
        This customer does not have a valid WhatsApp number.
      </div>
    );
  }

  if (customer.whatsapp_opt_out) {
    return (
      <div className="text-sm text-rose-700 bg-rose-50 rounded-lg p-3">
        This customer has opted out of WhatsApp messages.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="font-semibold text-slate-900 text-sm">{customer.first_name} {customer.last_name}</p>
          <p className="text-xs text-slate-500">{formatDisplayPhone(phone)}</p>
        </div>
        <button onClick={onCancel} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
      </div>
      {templates.length === 0 ? (
        <p className="text-sm text-slate-500">No approved templates available. Add templates in the Templates tab.</p>
      ) : (
        <>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">Template</label>
            <select value={selectedTmpl?.id ?? ''} onChange={(e) => setSelectedTmpl(templates.find((t) => t.id === e.target.value) ?? null)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm">
              {templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.category})</option>)}
            </select>
          </div>
          {selectedTmpl && (
            <div className="bg-slate-50 rounded-xl p-3">
              <p className="text-xs font-semibold text-slate-500 mb-1">Message preview:</p>
              <p className="text-sm text-slate-700 whitespace-pre-wrap">{selectedTmpl.body}</p>
            </div>
          )}
          <button onClick={handleSend} disabled={sending || !selectedTmpl}
            className="w-full py-3 rounded-xl bg-[#0a1f44] text-white font-semibold text-sm hover:bg-[#0f2956] disabled:opacity-50 flex items-center justify-center gap-2">
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {sending ? 'Sending...' : 'Send via WhatsApp API'}
          </button>
        </>
      )}
    </div>
  );
}

function TemplateManager({ templates, agentId, onChanged }: {
  templates: WhatsappTemplate[]; agentId: string; onChanged: () => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ template_key: '', name: '', category: 'renewal', body: '' });
  const [saving, setSaving] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const { error } = await supabase.from('whatsapp_templates').insert({
      agent_id: agentId, template_key: form.template_key, name: form.name,
      category: form.category, language: 'en', body: form.body, status: 'approved',
    });
    if (!error) {
      setForm({ template_key: '', name: '', category: 'renewal', body: '' });
      setShowForm(false);
      onChanged();
    }
    setSaving(false);
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={() => setShowForm(!showForm)} className="flex items-center gap-1.5 bg-[#0a1f44] text-white font-semibold text-sm px-3 py-2 rounded-xl hover:bg-[#0f2956]">
          <Plus className="w-4 h-4" /> Add Template
        </button>
      </div>
      {showForm && (
        <form onSubmit={handleAdd} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input value={form.template_key} onChange={(e) => setForm({ ...form, template_key: e.target.value })} placeholder="Template key (e.g. renewal_reminder)" required
              className="px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm" />
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm">
              <option value="renewal">Renewal</option><option value="payment">Payment</option><option value="birthday">Birthday</option>
              <option value="quotation">Quotation</option><option value="document">Document</option><option value="claim">Claim</option><option value="followup">Follow-up</option>
            </select>
          </div>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Display name" required
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm" />
          <textarea value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="Template body (use {{1}} {{2}} for variables)" required rows={4}
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm resize-y" />
          <div className="flex gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl bg-[#0a1f44] text-white text-sm font-semibold hover:bg-[#0f2956] disabled:opacity-50">
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      )}
      {templates.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
          <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm text-slate-500">No templates yet. Add approved Meta templates to start sending.</p>
        </div>
      ) : (
        templates.map((t) => (
          <div key={t.id} className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900 text-sm">{t.name}</p>
                <p className="text-xs text-slate-500 mt-0.5">{t.category} · {t.template_key}</p>
              </div>
              <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${t.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{t.status}</span>
            </div>
            <p className="text-sm text-slate-600 mt-2 line-clamp-2">{t.body}</p>
          </div>
        ))
      )}
    </div>
  );
}

function OptInManager({ optIns, onToggle, onAdd, showPicker, setShowPicker }: {
  optIns: (WhatsappOptIn & { customers: { first_name: string; last_name: string; phone: string } | null })[];
  onToggle: (optIn: WhatsappOptIn, value: boolean) => void;
  onAdd: (customer: Customer, optedIn: boolean, method: string) => void;
  showPicker: boolean;
  setShowPicker: (v: boolean) => void;
}) {
  const [addMode, setAddMode] = useState(false);
  const [method, setMethod] = useState('WhatsApp');

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={() => { setAddMode(true); setShowPicker(true); }}
          className="flex items-center gap-1.5 bg-[#0a1f44] text-white font-semibold text-sm px-3 py-2 rounded-xl hover:bg-[#0f2956]">
          <Plus className="w-4 h-4" /> Record Opt-in
        </button>
      </div>
      {optIns.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
          <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm text-slate-500">No opt-in records yet. Record customer consent before sending WhatsApp messages.</p>
        </div>
      ) : (
        optIns.map((o) => (
          <div key={o.id} className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900 text-sm">
                {o.customers ? `${o.customers.first_name} ${o.customers.last_name}` : 'Unknown'}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {o.customers?.phone ?? '-'} · {o.method ?? 'No method'} · {formatDate(o.opted_at)}
              </p>
            </div>
            <button onClick={() => onToggle(o, !o.opted_in)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${o.opted_in ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
              {o.opted_in ? 'Opted in' : 'Opted out'}
            </button>
          </div>
        ))
      )}
      {addMode && showPicker && (
        <CustomerPicker
          title="Record opt-in for customer"
          onSelect={(c) => { onAdd(c, true, method); setAddMode(false); }}
          onClose={() => { setAddMode(false); setShowPicker(false); }}
        />
      )}
      {addMode && (
        <div className="bg-white rounded-2xl border border-slate-200 p-3 flex items-center gap-2">
          <span className="text-xs text-slate-600">Method:</span>
          <select value={method} onChange={(e) => setMethod(e.target.value)} className="px-2 py-1.5 rounded-lg border border-slate-200 text-sm">
            <option>WhatsApp</option><option>SMS</option><option>Phone call</option><option>In person</option><option>Email</option>
          </select>
        </div>
      )}
    </div>
  );
}
