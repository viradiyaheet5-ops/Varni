import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Bot, Send, X, Loader2, Settings, Check, AlertCircle,
  Sparkles, TrendingUp, Users, ShieldCheck, Clock,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { callEdgeFunction } from '@/lib/ai';
import type { AiBusinessQuery } from '@/types';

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
  const queriesEndRef = useRef<HTMLDivElement>(null);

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
  useEffect(() => { queriesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [queries]);

  const handleAsk = async (question?: string) => {
    const q = (question ?? input).trim();
    if (!q || asking) return;
    setInput('');
    setAsking(true);
    setError(null);

    const { data, error: err } = await callEdgeFunction<{ answer: string; stats: Record<string, unknown> }>('ai-business-assistant', {
      action: 'ask',
      question: q,
    });

    if (err || !data) {
      setError(err ?? 'Could not get an answer.');
    } else {
      // Prepend new query
      const newQuery: AiBusinessQuery = {
        id: `new-${Date.now()}`,
        agent_id: user!.id,
        question: q,
        answer: data.answer,
        data: null,
        created_at: new Date().toISOString(),
      };
      setQueries((prev) => [newQuery, ...prev]);
    }
    setAsking(false);
  };

  const isConfigured = config?.GEMINI_API_KEY;
  const recentQueries = [...queries].reverse();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0a1f44] flex items-center justify-center flex-shrink-0">
            <Bot className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">AI Business Assistant</h2>
            <p className="text-sm text-slate-500">Ask questions about your CRM data</p>
          </div>
        </div>
        <button onClick={() => setShowConfig(!showConfig)} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500">
          <Settings className="w-5 h-5" />
        </button>
      </div>

      {showConfig && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h3 className="font-bold text-slate-900 text-sm">Configuration</h3>
          {config === null ? (
            <p className="text-sm text-slate-500">Checking...</p>
          ) : isConfigured ? (
            <div className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3">
              <Check className="w-4 h-4" /> Gemini API key is configured. The assistant is ready.
            </div>
          ) : (
            <div className="flex items-start gap-2 text-sm text-amber-700 bg-amber-50 rounded-lg p-3">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Gemini API key not configured</p>
                <p className="mt-1">Add <code className="bg-amber-100 px-1 rounded">GEMINI_API_KEY</code> as an edge function secret.</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Privacy notice */}
      <div className="bg-[#0a1f44]/5 border border-[#0a1f44]/10 rounded-xl p-3 text-xs text-slate-600 flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 text-[#0a1f44] flex-shrink-0 mt-0.5" />
        <p>Answers are generated from your CRM records only. The assistant cannot access other agents' data. All queries are logged for audit.</p>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Quick stats */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <MiniStat label="Customers" value={stats.customers} icon={Users} />
          <MiniStat label="Active policies" value={stats.policies} icon={ShieldCheck} />
          <MiniStat label="Overdue renewals" value={stats.renewals} icon={TrendingUp} />
          <MiniStat label="Pending follow-ups" value={stats.followups} icon={Clock} />
        </div>
      )}

      {/* Suggested questions */}
      {queries.length === 0 && !loading && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <p className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-500" /> Try asking:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button key={q} onClick={() => handleAsk(q)} disabled={asking || !isConfigured}
                className="text-left px-3 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-700 hover:border-[#0a1f44] hover:bg-slate-50 disabled:opacity-50 transition-colors">
                {q}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Query history */}
      {!loading && recentQueries.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-100">
            <h3 className="font-bold text-slate-900 text-sm">Recent Questions</h3>
          </div>
          <div className="max-h-[min(50dvh,400px)] overflow-y-auto divide-y divide-slate-50">
            {recentQueries.map((q) => (
              <div key={q.id} className="p-4 space-y-2">
                <div className="flex items-start gap-2">
                  <div className="w-7 h-7 rounded-lg bg-[#0a1f44] flex items-center justify-center flex-shrink-0">
                    <Bot className="w-3.5 h-3.5 text-amber-400" />
                  </div>
                  <p className="text-sm font-semibold text-slate-900">{q.question}</p>
                </div>
                <div className="ml-9 bg-slate-50 rounded-xl p-3">
                  <p className="text-sm text-slate-700 whitespace-pre-wrap">{q.answer}</p>
                </div>
              </div>
            ))}
            <div ref={queriesEndRef} />
          </div>
        </div>
      )}

      {/* Input */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 flex gap-2 sticky bottom-20 lg:bottom-3 z-20">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleAsk()}
          placeholder="Ask about your CRM data..."
          className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 focus:border-[#0a1f44] outline-none text-sm text-slate-900"
          disabled={asking}
        />
        <button onClick={() => handleAsk()} disabled={asking || !input.trim()}
          className="flex items-center justify-center w-10 h-10 rounded-xl bg-[#0a1f44] text-white hover:bg-[#0f2956] disabled:opacity-50 flex-shrink-0">
          {asking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </button>
      </div>
    </div>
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
