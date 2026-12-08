import { useState, useEffect, useCallback } from 'react';
import {
  Bot, X, Loader2, Settings, Check, AlertCircle,
  Sparkles, TrendingUp, Users, ShieldCheck, Clock,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { callEdgeFunction } from '@/lib/ai';
import { AiThinkingIndicator } from '@/components/Animated';
import ChatShell from '@/components/chat/ChatShell';
import ChatComposer from '@/components/chat/ChatComposer';
import MessageBubble from '@/components/chat/MessageBubble';
import type { AiBusinessQuery, AiFeedback } from '@/types';

const SUGGESTED_QUESTIONS = [
  'How many policies expire this month?',
  'Which customers need follow-up?',
  'What is my monthly premium collection?',
  'Which customers have multiple policies?',
  'Which renewals are overdue?',
  'What is the breakdown of policies by type?',
];

export default function BusinessAssistant() {
  const { user } = useAuth();
  const [queries, setQueries] = useState<AiBusinessQuery[]>([]);
  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [config, setConfig] = useState<Record<string, boolean> | null>(null);
  const [stats, setStats] = useState<{ customers: number; policies: number; renewals: number; followups: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [qRes, custRes, polRes, renRes, folRes] = await Promise.all([
      supabase.from('ai_business_queries').select('*').eq('agent_id', user!.id).order('created_at', { ascending: false }).limit(20),
      supabase.from('customers').select('id', { count: 'exact', head: true }).eq('agent_id', user!.id),
      supabase.from('policies').select('id', { count: 'exact', head: true }).eq('agent_id', user!.id).eq('status', 'active'),
      supabase.from('policies').select('id', { count: 'exact', head: true }).eq('agent_id', user!.id).lt('expiry_date', new Date().toISOString().split('T')[0]),
      supabase.from('activities').select('id', { count: 'exact', head: true }).eq('agent_id', user!.id).not('next_follow_up', 'is', null).lte('next_follow_up', new Date().toISOString().split('T')[0]),
    ]);
    setQueries((qRes.data ?? []) as AiBusinessQuery[]);
    setStats({
      customers: custRes.count ?? 0,
      policies: polRes.count ?? 0,
      renewals: renRes.count ?? 0,
      followups: folRes.count ?? 0,
    });
    setLoading(false);
  }, [user]);

  const checkConfig = useCallback(async () => {
    const { data } = await callEdgeFunction<{ configured: Record<string, boolean> }>('ai-business-assistant', { action: 'check_config' });
    setConfig(data?.configured ?? null);
  }, []);

  useEffect(() => { load(); checkConfig(); }, [load, checkConfig]);

  const handleAsk = async (question?: string) => {
    const q = (question ?? input).trim();
    if (!q || asking) return;
    setInput('');
    setAsking(true);
    setError(null);

    const { data, error: err } = await callEdgeFunction<{ answer: string; stats: Record<string, unknown>; citations?: string[] }>('ai-business-assistant', {
      action: 'ask',
      question: q,
    });

    if (err || !data) {
      setError(err ?? 'Could not get an answer.');
    } else {
      // Prepend new query
      const newQuery: AiBusinessQuery & { citations?: string[] } = {
        id: `new-${Date.now()}`,
        agent_id: user!.id,
        question: q,
        answer: data.answer,
        data: null,
        created_at: new Date().toISOString(),
        citations: data.citations ?? [],
      };
      setQueries((prev) => [newQuery, ...prev]);
    }
    setAsking(false);
  };

  const sendFeedback = async (
    question: string,
    answer: string,
    rating: AiFeedback['rating'],
  ) => {
    await supabase.from('ai_feedback').insert({ agent: 'biz-ai', question, answer, rating });
  };

  const isConfigured = config?.GEMINI_API_KEY;
  // Oldest first so the chat reads top-to-bottom
  const chatQueries = [...queries].reverse();

  return (
    <ChatShell
      scrollDeps={[queries, asking]}
      header={
        <div className="flex-shrink-0 bg-white border-b border-slate-200">
          <div className="max-w-2xl mx-auto w-full px-3 sm:px-4 py-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#0a1f44] flex items-center justify-center flex-shrink-0">
                  <Bot className="w-5 h-5 text-amber-400" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 text-sm truncate">AI Business Assistant</p>
                  <p className="text-xs text-slate-500 truncate">Ask questions about your CRM data</p>
                </div>
              </div>
              <button onClick={() => setShowConfig(!showConfig)} aria-label="Configuration" className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 flex-shrink-0">
                <Settings className="w-5 h-5" />
              </button>
            </div>

            {showConfig && (
              <div className="bg-slate-50 rounded-xl p-3 space-y-2">
                <h3 className="font-bold text-slate-900 text-xs">Configuration</h3>
                {config === null ? (
                  <p className="text-xs text-slate-500">Checking...</p>
                ) : isConfigured ? (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 rounded-lg p-2.5">
                    <Check className="w-3.5 h-3.5" /> Gemini API key is configured. The assistant is ready.
                  </div>
                ) : (
                  <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 rounded-lg p-2.5">
                    <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Gemini API key not configured</p>
                      <p className="mt-0.5">Add <code className="bg-amber-100 px-1 rounded">GEMINI_API_KEY</code> as an edge function secret.</p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-2.5 text-xs text-red-700 flex items-start justify-between gap-2">
                <span>{error}</span>
                <button onClick={() => setError(null)} aria-label="Dismiss error"><X className="w-4 h-4" /></button>
              </div>
            )}
          </div>
        </div>
      }
      composer={
        <ChatComposer
          value={input}
          onChange={setInput}
          onSend={() => handleAsk()}
          sending={asking}
          disabled={!isConfigured}
          placeholder="Ask about your CRM data..."
        />
      }
    >
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <MiniStat label="Customers" value={stats.customers} icon={Users} />
          <MiniStat label="Active policies" value={stats.policies} icon={ShieldCheck} />
          <MiniStat label="Overdue renewals" value={stats.renewals} icon={TrendingUp} />
          <MiniStat label="Pending follow-ups" value={stats.followups} icon={Clock} />
        </div>
      )}

      <p className="text-[11px] text-slate-500 flex items-start gap-1.5 px-1">
        <ShieldCheck className="w-3.5 h-3.5 text-[#0a1f44] flex-shrink-0 mt-0.5" />
        Answers are generated from your CRM records only. The assistant cannot access other agents' data. All queries are logged for audit.
      </p>

      {loading ? (
        <div className="py-10 text-center">
          <div className="w-10 h-10 border-4 border-amber-200 border-t-amber-500 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading...</p>
        </div>
      ) : chatQueries.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <p className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-500" /> Try asking:
          </p>
          <div className="grid grid-cols-1 gap-2">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button key={q} onClick={() => handleAsk(q)} disabled={asking || !isConfigured}
                className="text-left px-3 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-700 hover:border-[#0a1f44] hover:bg-slate-50 disabled:opacity-50 transition-colors">
                {q}
              </button>
            ))}
          </div>
        </div>
      ) : (
        chatQueries.map((q) => (
          <div key={q.id} className="space-y-1">
            <MessageBubble role="user" content={q.question} />
            {q.answer ? (
              <MessageBubble
                role="assistant"
                content={q.answer}
                citations={(q as AiBusinessQuery & { citations?: string[] }).citations}
                onFeedback={(rating) => sendFeedback(q.question, q.answer, rating)}
              />
            ) : (
              <div className="flex justify-start">
                <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-md px-4 py-3 shadow-[0_2px_8px_rgba(30,63,49,0.06)]">
                  <AiThinkingIndicator />
                </div>
              </div>
            )}
          </div>
        ))
      )}

      {asking && (
        <div className="space-y-1">
          {input ? <MessageBubble role="user" content={input} /> : null}
          <div className="flex justify-start">
            <div className="bg-white border border-slate-200 rounded-2xl rounded-bl-md px-4 py-3 shadow-[0_2px_8px_rgba(30,63,49,0.06)]">
              <AiThinkingIndicator />
            </div>
          </div>
        </div>
      )}
    </ChatShell>
  );
}

function MiniStat({ label, value, icon: Icon }: { label: string; value: number; icon: typeof Users }) {
  return (
    <div className="bg-white rounded-2xl p-3 border border-slate-200">
      <div className="flex items-center gap-2 mb-1">
        <Icon className="w-4 h-4 text-[#0a1f44]" />
        <span className="text-xs text-slate-500">{label}</span>
      </div>
      <p className="text-xl font-bold text-slate-900">{value}</p>
    </div>
  );
}
