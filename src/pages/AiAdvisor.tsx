import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Sparkles, Send, Plus, MessageCircle, X, User, Check, Trash2,
  FileText, Download, AlertCircle, Loader2, ChevronDown, Settings,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { callEdgeFunction, logAudit } from '@/lib/ai';
import { useAuth } from '@/context/AuthContext';
import CustomerPicker from '@/components/CustomerPicker';
import { AiThinkingIndicator } from '@/components/Animated';
import type { AiAdvisorSession, AiAdvisorMessage, AiRecommendation, AiProposal, Customer } from '@/types';

interface AiAdvisorProps {
  preselectCustomer?: Customer | null;
  onPreselectConsumed?: () => void;
}

export default function AiAdvisor({ preselectCustomer, onPreselectConsumed }: AiAdvisorProps) {
  const { user } = useAuth();
  const [sessions, setSessions] = useState<AiAdvisorSession[]>([]);
  const [activeSession, setActiveSession] = useState<AiAdvisorSession | null>(null);
  const [messages, setMessages] = useState<AiAdvisorMessage[]>([]);
  const [recommendations, setRecommendations] = useState<AiRecommendation[]>([]);
  const [proposals, setProposals] = useState<AiProposal[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showNewSession, setShowNewSession] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [generatingProposal, setGeneratingProposal] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase
      .from('ai_advisor_sessions')
      .select('*')
      .eq('agent_id', user!.id)
      .order('updated_at', { ascending: false });
    if (err) {
      setError('Could not load sessions.');
    } else {
      setSessions(data as AiAdvisorSession[]);
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    loadSessions();
    checkConfig();
  }, [loadSessions]);

  useEffect(() => {
    if (preselectCustomer) {
      setShowNewSession(true);
      onPreselectConsumed?.();
    }
  }, [preselectCustomer, onPreselectConsumed]);

  const checkConfig = async () => {
    const { data } = await callEdgeFunction<{ configured: Record<string, boolean> }>('ai-advisor', {
      action: 'check_config',
    });
    setGeminiConfigured(data?.configured?.GEMINI_API_KEY ?? false);
  };

  const loadSessionData = useCallback(async (session: AiAdvisorSession) => {
    setActiveSession(session);
    setError(null);
    const [msgRes, recRes, propRes] = await Promise.all([
      supabase.from('ai_advisor_messages').select('*').eq('session_id', session.id).order('created_at', { ascending: true }),
      supabase.from('ai_recommendations').select('*').eq('session_id', session.id).order('created_at', { ascending: false }),
      supabase.from('ai_proposals').select('*').eq('session_id', session.id).order('created_at', { ascending: false }),
    ]);
    setMessages((msgRes.data ?? []) as AiAdvisorMessage[]);
    setRecommendations((recRes.data ?? []) as AiRecommendation[]);
    setProposals((propRes.data ?? []) as AiProposal[]);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async () => {
    if (!input.trim() || !activeSession || sending) return;
    const userMsg = input.trim();
    setInput('');
    setSending(true);
    setError(null);

    // optimistic
    const tempId = `temp-${Date.now()}`;
    setMessages((prev) => [...prev, { id: tempId, session_id: activeSession.id, agent_id: user!.id, role: 'user', content: userMsg, tokens_used: null, created_at: new Date().toISOString() }]);

    const { data, error: err } = await callEdgeFunction<{ reply: string; tokensUsed: number }>('ai-advisor', {
      action: 'chat',
      sessionId: activeSession.id,
      message: userMsg,
    });

    if (err || !data) {
      setError(err ?? 'Could not get a response. Please try again.');
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setInput(userMsg);
    } else {
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempId),
        { id: `user-${Date.now()}`, session_id: activeSession.id, agent_id: user!.id, role: 'user', content: userMsg, tokens_used: null, created_at: new Date().toISOString() },
        { id: `ai-${Date.now()}`, session_id: activeSession.id, agent_id: user!.id, role: 'assistant', content: data.reply, tokens_used: data.tokensUsed, created_at: new Date().toISOString() },
      ]);
    }
    setSending(false);
  };

  const handleCreateSession = async (data: {
    title: string; customerAge?: number; incomeRange?: string; occupation?: string;
    familyComposition?: string; requirements?: string; customerId?: string | null;
  }) => {
    const { data: session, error: err } = await supabase
      .from('ai_advisor_sessions')
      .insert({
        agent_id: user!.id,
        title: data.title,
        customer_id: data.customerId ?? null,
        customer_age: data.customerAge ?? null,
        income_range: data.incomeRange ?? null,
        occupation: data.occupation ?? null,
        family_composition: data.familyComposition ?? null,
        requirements: data.requirements ?? null,
      })
      .select()
      .single();

    if (err) {
      setError('Could not create session.');
      return;
    }

    await logAudit('ai-advisor', 'create_session', 'ai_advisor_sessions', session.id);
    setShowNewSession(false);
    await loadSessions();
    await loadSessionData(session as AiAdvisorSession);
  };

  const handleApproveRecommendation = async (rec: AiRecommendation, approved: boolean) => {
    const { error: err } = await supabase
      .from('ai_recommendations')
      .update({
        approval_status: approved ? 'approved' : 'rejected',
        approved_at: approved ? new Date().toISOString() : null,
      })
      .eq('id', rec.id);

    if (err) {
      setError('Could not update recommendation.');
      return;
    }

    setRecommendations((prev) => prev.map((r) => r.id === rec.id ? { ...r, approval_status: approved ? 'approved' : 'rejected' as const, approved_at: approved ? new Date().toISOString() : null } : r));
    await logAudit('ai-advisor', approved ? 'approve_recommendation' : 'reject_recommendation', 'ai_recommendations', rec.id);
  };

  const handleDeleteSession = async (session: AiAdvisorSession) => {
    if (!confirm('Delete this consultation? All messages and recommendations will be removed.')) return;
    const { error: err } = await supabase.from('ai_advisor_sessions').delete().eq('id', session.id);
    if (err) { setError('Could not delete session.'); return; }
    setActiveSession(null);
    setMessages([]);
    setRecommendations([]);
    setProposals([]);
    loadSessions();
  };

  const handleGenerateProposal = async () => {
    if (!activeSession) return;
    setGeneratingProposal(true);
    setError(null);
    const { data, error: err } = await callEdgeFunction<{ proposal: AiProposal }>('ai-advisor', {
      action: 'generate_proposal',
      sessionId: activeSession.id,
      customerId: activeSession.customer_id,
    });
    if (err || !data) {
      setError(err ?? 'Could not generate proposal.');
    } else {
      setProposals((prev) => [data.proposal, ...prev]);
    }
    setGeneratingProposal(false);
  };

  const handleDownloadProposal = (proposal: AiProposal) => {
    const blob = new Blob([proposal.proposal_html ?? proposal.content], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${proposal.title.replace(/[^a-z0-9]/gi, '_')}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0a1f44] flex items-center justify-center flex-shrink-0">
            <Sparkles className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">AI Insurance Advisor</h2>
            <p className="text-sm text-slate-500">Gemini-powered consultative guidance</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setShowConfig(!showConfig)} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500">
            <Settings className="w-5 h-5" />
          </button>
          <button onClick={() => setShowNewSession(true)} className="flex items-center gap-1.5 bg-[#0a1f44] text-white font-semibold text-sm px-3 py-2 rounded-xl hover:bg-[#0f2956]">
            <Plus className="w-4 h-4" /> <span className="hidden sm:inline">New Consultation</span>
          </button>
        </div>
      </div>

      {/* Config status */}
      {showConfig && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h3 className="font-bold text-slate-900 text-sm">Gemini API Configuration</h3>
          {geminiConfigured === null ? (
            <p className="text-sm text-slate-500">Checking...</p>
          ) : geminiConfigured ? (
            <div className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3">
              <Check className="w-4 h-4" /> Gemini API key is configured. The advisor is ready to use.
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-start gap-2 text-sm text-amber-700 bg-amber-50 rounded-lg p-3">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Gemini API key not configured</p>
                  <p className="mt-1">Add <code className="bg-amber-100 px-1 rounded">GEMINI_API_KEY</code> as an edge function secret in your Supabase project settings to enable AI conversations.</p>
                  <p className="mt-1 text-xs">Get a free key from <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" className="underline">Google AI Studio</a>.</p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700 flex-shrink-0"><X className="w-4 h-4" /></button>
        </div>
      )}

      {!activeSession ? (
        /* Session list */
        loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
            <div className="w-10 h-10 border-4 border-amber-200 border-t-amber-500 rounded-full animate-spin mx-auto" />
            <p className="text-slate-400 text-sm mt-3">Loading consultations...</p>
          </div>
        ) : sessions.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
            <Sparkles className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <h3 className="font-semibold text-slate-900">No consultations yet</h3>
            <p className="text-slate-500 text-sm mt-1">Start a new AI advisory session to get coverage recommendations.</p>
            <button onClick={() => setShowNewSession(true)} className="mt-4 inline-flex items-center gap-1.5 bg-[#0a1f44] text-white font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-[#0f2956]">
              <Plus className="w-4 h-4" /> Start Consultation
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {sessions.map((session) => (
              <button key={session.id} onClick={() => loadSessionData(session)}
                className="w-full bg-white rounded-2xl border border-slate-200 p-4 hover:border-teal-200 transition-all text-left motion-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-900 text-sm truncate">{session.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {session.customer_age && `${session.customer_age} yrs · `}
                      {session.occupation ?? 'Occupation not set'}
                    </p>
                    {session.requirements && <p className="text-xs text-slate-400 mt-1 line-clamp-1">{session.requirements}</p>}
                  </div>
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${session.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                    {session.status}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )
      ) : (
        /* Active session */
        <div className="space-y-4">
          {/* Session header */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-3">
            <button onClick={() => setActiveSession(null)} className="text-sm font-semibold text-[#0a1f44] hover:underline flex items-center gap-1">
              <ChevronDown className="w-4 h-4 rotate-90" /> Back
            </button>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900 text-sm truncate">{activeSession.title}</p>
              <p className="text-xs text-slate-500">
                {activeSession.customer_age && `Age ${activeSession.customer_age} · `}
                {activeSession.income_range && `${activeSession.income_range} · `}
                {activeSession.occupation ?? ''}
              </p>
            </div>
            <button onClick={() => handleDeleteSession(activeSession)} className="p-2 rounded-lg hover:bg-rose-50 text-rose-500">
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          {/* Chat */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="h-[min(60dvh,480px)] overflow-y-auto p-4 space-y-3">
              {messages.length === 0 ? (
                <div className="text-center py-8">
                  <MessageCircle className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm text-slate-500">Ask the AI advisor about insurance coverage, gaps, or recommendations.</p>
                </div>
              ) : (
                messages.map((msg) => (
                  <div key={msg.id} className={`flex animate-page-enter ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-[#0a1f44] text-white'
                        : 'bg-slate-100 text-slate-800'
                    }`}>
                      {msg.content}
                    </div>
                  </div>
                ))
              )}
              {sending && (
                <div className="flex justify-start">
                  <div className="bg-slate-100 rounded-2xl px-4 py-3">
                    <AiThinkingIndicator />
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input */}
            <div className="border-t border-slate-100 p-3 flex gap-2 sticky bottom-0 bg-white pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                placeholder="Ask about coverage gaps, recommendations..."
                className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] focus:ring-2 focus:ring-amber-400/20 outline-none text-sm text-slate-900"
                disabled={sending}
              />
              <button onClick={handleSend} disabled={sending || !input.trim()}
                className="flex items-center justify-center w-10 h-10 rounded-xl bg-[#0a1f44] text-white hover:bg-[#0f2956] disabled:opacity-50 flex-shrink-0">
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Recommendations */}
          {recommendations.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Check className="w-4 h-4 text-amber-500" /> Recommendations
                <span className="text-xs font-normal text-slate-400">(Agent approval required)</span>
              </h3>
              {recommendations.map((rec) => (
                <div key={rec.id} className="border border-slate-200 rounded-xl p-3 space-y-2 animate-page-enter motion-card">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-sm text-slate-900">{rec.category}</p>
                      {rec.product_name && <p className="text-xs text-slate-600 mt-0.5">{rec.product_name}</p>}
                    </div>
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full flex-shrink-0 ${
                      rec.approval_status === 'approved' ? 'bg-emerald-50 text-emerald-700' :
                      rec.approval_status === 'rejected' ? 'bg-rose-50 text-rose-700' :
                      'bg-amber-50 text-amber-700'
                    }`}>
                      {rec.approval_status}
                    </span>
                  </div>
                  {rec.rationale && <p className="text-xs text-slate-600">{rec.rationale}</p>}
                  {rec.approval_status === 'pending' && (
                    <div className="flex gap-2">
                      <button onClick={() => handleApproveRecommendation(rec, true)}
                        className="flex-1 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100">
                        Approve
                      </button>
                      <button onClick={() => handleApproveRecommendation(rec, false)}
                        className="flex-1 py-1.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold hover:bg-rose-100">
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Proposals */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <FileText className="w-4 h-4 text-amber-500" /> Proposals
              </h3>
              <button onClick={handleGenerateProposal} disabled={generatingProposal}
                className="flex items-center gap-1.5 py-2 px-3 rounded-lg bg-[#0a1f44] text-white text-xs font-semibold hover:bg-[#0f2956] disabled:opacity-50">
                {generatingProposal ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Generate
              </button>
            </div>
            {proposals.length === 0 ? (
              <p className="text-xs text-slate-400">No proposals generated yet. Approve recommendations first, then generate.</p>
            ) : (
              proposals.map((p) => (
                <div key={p.id} className="border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm text-slate-900 truncate">{p.title}</p>
                    <p className="text-xs text-slate-500">Status: {p.status}</p>
                  </div>
                  <button onClick={() => handleDownloadProposal(p)}
                    className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-amber-50 text-amber-700 text-xs font-semibold hover:bg-amber-100 flex-shrink-0">
                    <Download className="w-3.5 h-3.5" /> Download
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* New session modal */}
      {showNewSession && (
        <NewSessionForm
          preselectCustomer={preselectCustomer ?? null}
          onCreate={handleCreateSession}
          onCancel={() => setShowNewSession(false)}
        />
      )}
    </div>
  );
}

function NewSessionForm({ preselectCustomer, onCreate, onCancel }: {
  preselectCustomer: Customer | null;
  onCreate: (data: { title: string; customerAge?: number; incomeRange?: string; occupation?: string; familyComposition?: string; requirements?: string; customerId?: string | null }) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState('New consultation');
  const [customerAge, setCustomerAge] = useState('');
  const [incomeRange, setIncomeRange] = useState('');
  const [occupation, setOccupation] = useState('');
  const [familyComposition, setFamilyComposition] = useState('');
  const [requirements, setRequirements] = useState('');
  const [customerId, setCustomerId] = useState<string | null>(preselectCustomer?.id ?? null);
  const [showPicker, setShowPicker] = useState(false);
  const [selectedCustomerName, setSelectedCustomerName] = useState(preselectCustomer ? `${preselectCustomer.first_name} ${preselectCustomer.last_name}` : '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreate({
      title: title || 'New consultation',
      customerAge: customerAge ? parseInt(customerAge) : undefined,
      incomeRange: incomeRange || undefined,
      occupation: occupation || undefined,
      familyComposition: familyComposition || undefined,
      requirements: requirements || undefined,
      customerId,
    });
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-end lg:items-center justify-center overflow-y-auto">
      <div className="bg-white w-full lg:max-w-lg rounded-t-2xl lg:rounded-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <h2 className="font-bold text-slate-900 text-lg">New AI Consultation</h2>
          <button onClick={onCancel} className="text-slate-400 hover:text-slate-600"><X className="w-6 h-6" /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Title</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Link to customer (optional)</label>
            <div className="flex gap-2">
              <input value={selectedCustomerName} readOnly placeholder="No customer selected"
                className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm" />
              <button type="button" onClick={() => setShowPicker(true)}
                className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-[#0a1f44] hover:bg-slate-50">Pick</button>
              {customerId && (
                <button type="button" onClick={() => { setCustomerId(null); setSelectedCustomerName(''); }}
                  className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm text-rose-500 hover:bg-rose-50"><X className="w-4 h-4" /></button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Customer age</label>
              <input type="number" value={customerAge} onChange={(e) => setCustomerAge(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">Income range</label>
              <input value={incomeRange} onChange={(e) => setIncomeRange(e.target.value)} placeholder="e.g. 5-10 LPA"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Occupation</label>
            <input value={occupation} onChange={(e) => setOccupation(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Family composition</label>
            <input value={familyComposition} onChange={(e) => setFamilyComposition(e.target.value)} placeholder="e.g. Spouse + 2 children"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Requirements</label>
            <textarea value={requirements} onChange={(e) => setRequirements(e.target.value)} rows={3}
              placeholder="What kind of insurance coverage is the customer looking for?"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm resize-y" />
          </div>
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onCancel} className="flex-1 py-3 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50">Cancel</button>
            <button type="submit" className="flex-1 py-3 rounded-xl bg-[#0a1f44] text-white font-semibold text-sm hover:bg-[#0f2956]">Start</button>
          </div>
        </form>
        {showPicker && (
          <CustomerPicker
            title="Select customer for consultation"
            onSelect={(c) => { setCustomerId(c.id); setSelectedCustomerName(`${c.first_name} ${c.last_name}`); setShowPicker(false); }}
            onClose={() => setShowPicker(false)}
          />
        )}
      </div>
    </div>
  );
}
