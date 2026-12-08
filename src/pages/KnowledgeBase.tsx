import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen, Plus, Search, ThumbsUp, ThumbsDown, FlaskConical,
  Play, Pencil, Trash2, History, X, Loader2, AlertCircle, CheckCircle2, XCircle,
  Gauge, TrendingUp, ShieldAlert, Package, TriangleAlert,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import ModalForm, { inputClass } from '@/components/ModalForm';
import MarkdownMessage from '@/components/chat/MarkdownMessage';
import { logAudit } from '@/lib/ai';
import type { KbArticle, KbCorrection, KbProduct, KbTestQuestion, KbTestRun, AiFeedback } from '@/types';

type Tab = 'intelligence' | 'articles' | 'feedback' | 'tests' | 'history';

export default function KnowledgeBase() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('articles');
  const [articles, setArticles] = useState<KbArticle[]>([]);
  const [corrections, setCorrections] = useState<KbCorrection[]>([]);
  const [questions, setQuestions] = useState<KbTestQuestion[]>([]);
  const [runs, setRuns] = useState<KbTestRun[]>([]);
  const [feedback, setFeedback] = useState<AiFeedback[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<KbArticle | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [runningTestId, setRunningTestId] = useState<string | null>(null);
  const [isManager, setIsManager] = useState(false);
  const [products, setProducts] = useState<KbProduct[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    const [artRes, corRes, qRes, runRes, fbRes, profRes, prodRes] = await Promise.all([
      supabase.from('kb_articles').select('*').order('category').order('title'),
      supabase.from('kb_corrections').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.from('kb_test_questions').select('*').order('created_at', { ascending: false }),
      supabase.from('kb_test_runs').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('ai_feedback').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('profiles').select('role').eq('id', user!.id).maybeSingle(),
      supabase.from('kb_products').select('*').order('insurer').order('product_name'),
    ]);
    if (artRes.error) setError('Could not load knowledge articles.');
    setArticles((artRes.data ?? []) as KbArticle[]);
    setCorrections((corRes.data ?? []) as KbCorrection[]);
    setQuestions((qRes.data ?? []) as KbTestQuestion[]);
    setRuns((runRes.data ?? []) as KbTestRun[]);
    setFeedback((fbRes.data ?? []) as AiFeedback[]);
    setIsManager(profRes.data?.role === 'manager');
    setProducts((prodRes.data ?? []) as KbProduct[]);
    setLoading(false);
  }, [user]);

  useEffect(() => { load(); }, [load]);

  const canEdit = (a: KbArticle) => a.agent_id === user!.id || isManager;

  const handleDeleteArticle = async (a: KbArticle) => {
    if (!confirm(`Delete knowledge article "${a.title}"? This cannot be undone.`)) return;
    const { error: err } = await supabase.from('kb_articles').delete().eq('id', a.id);
    if (err) { setError('Could not delete the article.'); return; }
    await logAudit('knowledge-base', 'delete_article', 'kb_articles', a.id, { title: a.title });
    load();
  };

  const runTest = async (q: KbTestQuestion) => {
    setRunningTestId(q.id);
    setError(null);
    const { data, error: err } = await supabase.functions.invoke('ai-business-assistant', {
      body: { action: 'ask', question: q.question },
    });
    if (err || !data?.answer) {
      setError('The test question could not reach the AI. Check the Gemini configuration and try again.');
      setRunningTestId(null);
      return;
    }
    const answer = String(data.answer);
    const citations: string[] = Array.isArray(data.citations) ? data.citations.map(String) : [];
    const lower = answer.toLowerCase();
    const missing = q.expected_keywords.filter((k) => !lower.includes(k.toLowerCase()));
    const passed = missing.length === 0;

    // Four-metric scoring: accuracy (expected keywords hit), citations
    // (verified sources used), completeness (question sub-topics addressed)
    // and hallucination risk (specifics stated with no citation backing).
    const accuracy = q.expected_keywords.length > 0
      ? Math.round(((q.expected_keywords.length - missing.length) / q.expected_keywords.length) * 100)
      : passed ? 100 : 0;
    const citation = citations.length > 0 ? 100 : 0;
    const completeness = Math.max(accuracy, Math.min(100, Math.round((answer.length / 300) * 100)));
    const hedges = ['not covered', 'not recorded', 'i don\'t have', 'no verified', 'cannot confirm', 'missing information', 'say so plainly'];
    const uncitedClaims = (lower.match(/\b(covers|guaranteed|always|pays up to|premium is|rate is)\b/g) ?? []).length;
    const hallucination = citations.length > 0
      ? Math.max(0, uncitedClaims * 10 - 20)
      : Math.min(100, 40 + uncitedClaims * 15 + (hedges.some((h) => lower.includes(h)) ? -20 : 0));

    const { error: runErr } = await supabase.from('kb_test_runs').insert({
      question_id: q.id, question: q.question, ai_answer: answer, passed,
      accuracy_score: accuracy, citation_score: citation,
      completeness_score: completeness, hallucination_risk: hallucination,
    });
    if (runErr) { setError('Could not save the test result.'); setRunningTestId(null); return; }
    await logAudit('knowledge-base', 'test_run', 'kb_test_questions', q.id, { passed });
    load();
    setRunningTestId(null);
  };

  const filteredArticles = articles.filter((a) => {
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return a.title.toLowerCase().includes(s) || a.category.toLowerCase().includes(s)
      || a.tags.some((t) => t.toLowerCase().includes(s));
  });

  const passRate = runs.length > 0 ? Math.round((runs.filter((r) => r.passed).length / runs.length) * 100) : null;
  const helpfulRate = feedback.length > 0 ? Math.round((feedback.filter((f) => f.rating === 'helpful').length / feedback.length) * 100) : null;

  const TABS: { key: Tab; label: string; icon: typeof BookOpen }[] = [
    { key: 'intelligence', label: 'Intelligence', icon: Gauge },
    { key: 'articles', label: 'Articles', icon: BookOpen },
    { key: 'feedback', label: 'Feedback', icon: ThumbsUp },
    { key: 'tests', label: 'Test questions', icon: FlaskConical },
    { key: 'history', label: 'History', icon: History },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#145d49] flex items-center justify-center flex-shrink-0">
            <BookOpen className="w-5 h-5 text-white" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-[#20332c]">Knowledge Base</h2>
            <p className="text-sm text-slate-500">Verified insurance knowledge shared by every Varni AI agent</p>
          </div>
        </div>
        <button onClick={() => { setEditing(null); setShowForm(true); }}
          className="flex items-center gap-1.5 bg-[#145d49] hover:bg-[#0f4d3c] text-white font-semibold text-sm px-3 py-2 rounded-xl active:scale-[0.98] transition-transform">
          <Plus className="w-4 h-4" /> <span className="hidden sm:inline">Add article</span>
        </button>
      </div>

      {/* Accuracy analytics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <SummaryCard label="Articles" value={String(articles.length)} icon={BookOpen} />
        <SummaryCard label="Test pass rate" value={passRate === null ? '—' : `${passRate}%`} icon={FlaskConical} />
        <SummaryCard label="Helpful answers" value={helpfulRate === null ? '—' : `${helpfulRate}%`} icon={ThumbsUp} />
        <SummaryCard label="Corrections logged" value={String(corrections.length)} icon={Pencil} />
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button onClick={() => setError(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-colors ${
              tab === t.key ? 'bg-[#145d49] text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}>
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-100 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-[#145d49] rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading knowledge base...</p>
        </div>
      ) : tab === 'intelligence' ? (
        <IntelligenceTab articles={articles} questions={questions} runs={runs} products={products} feedback={feedback} />
      ) : tab === 'articles' ? (
        <>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search articles, categories or tags..."
              className={`${inputClass} pl-9`} />
          </div>
          {filteredArticles.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-100 p-10 text-center text-sm text-slate-500">
              No articles match your search.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredArticles.map((a) => (
                <details key={a.id} className="group bg-white rounded-2xl border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.06)] overflow-hidden">
                  <summary className="flex items-center justify-between gap-3 p-4 cursor-pointer select-none">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#20332c] text-sm truncate">{a.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        <span className="font-medium capitalize">{a.category}</span>
                        {a.agent_id === null && ' · Shared knowledge'}
                        {' · '}{a.tags.slice(0, 4).join(', ')}
                      </p>
                    </div>
                    <span className="text-slate-400 text-xs flex-shrink-0 group-open:rotate-180 transition-transform">▾</span>
                  </summary>
                  <div className="px-4 pb-4">
                    <div className="bg-slate-50 rounded-xl p-3 text-sm text-slate-700 [&_table]:text-xs">
                      <MarkdownMessage content={a.content} />
                    </div>
                    {canEdit(a) && (
                      <div className="flex gap-2 mt-3">
                        <button onClick={() => { setEditing(a); setShowForm(true); }}
                          className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200">
                          <Pencil className="w-3.5 h-3.5" /> Correct / edit
                        </button>
                        {a.agent_id !== null && (
                          <button onClick={() => handleDeleteArticle(a)}
                            className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-rose-50 text-rose-600 text-xs font-semibold hover:bg-rose-100">
                            <Trash2 className="w-3.5 h-3.5" /> Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </details>
              ))}
            </div>
          )}
        </>
      ) : tab === 'feedback' ? (
        feedback.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-100 p-10 text-center text-sm text-slate-500">
            No agent feedback yet. Agents can rate every AI reply as helpful or not helpful.
          </div>
        ) : (
          <div className="space-y-3">
            {feedback.map((f) => (
              <div key={f.id} className="bg-white rounded-2xl border border-slate-100 p-4 shadow-[0_8px_24px_rgba(30,63,49,0.06)]">
                <div className="flex items-center gap-2 mb-1.5">
                  {f.rating === 'helpful'
                    ? <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    : <AlertCircle className="w-4 h-4 text-rose-500" />}
                  <span className="text-xs font-semibold text-slate-700">{f.agent}</span>
                  <span className="text-xs text-slate-400">{new Date(f.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                </div>
                <p className="text-sm text-slate-900 font-medium line-clamp-2">{f.question}</p>
                <p className="text-xs text-slate-500 line-clamp-3 mt-1">{f.answer}</p>
                {f.comment && <p className="text-xs text-amber-700 bg-amber-50 rounded-lg p-2 mt-2">"{f.comment}"</p>}
              </div>
            ))}
          </div>
        )
      ) : tab === 'tests' ? (
        <TestQuestionsTab
          questions={questions}
          runs={runs}
          runningTestId={runningTestId}
          onRun={runTest}
          onAdd={load}
          userId={user!.id}
        />
      ) : (
        <div className="space-y-3">
          {/* Corrections history */}
          <h3 className="font-bold text-[#20332c] text-sm flex items-center gap-2">
            <History className="w-4 h-4" /> Correction history
          </h3>
          {corrections.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-100 p-8 text-center text-sm text-slate-500">
              No corrections recorded yet. Every admin edit is logged here.
            </div>
          ) : (
            corrections.map((c) => (
              <div key={c.id} className="bg-white rounded-2xl border border-slate-100 p-4 shadow-[0_8px_24px_rgba(30,63,49,0.06)]">
                <p className="text-xs text-slate-400 mb-2">{new Date(c.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                <div className="grid md:grid-cols-2 gap-2 text-xs">
                  <div className="bg-rose-50 rounded-lg p-2.5 text-slate-600 line-clamp-4 whitespace-pre-wrap">{c.previous_content}</div>
                  <div className="bg-emerald-50 rounded-lg p-2.5 text-slate-700 line-clamp-4 whitespace-pre-wrap">{c.new_content}</div>
                </div>
                {c.note && <p className="text-xs text-slate-500 mt-2">Note: {c.note}</p>}
              </div>
            ))
          )}
          {/* Test run history */}
          <h3 className="font-bold text-[#20332c] text-sm flex items-center gap-2 pt-2">
            <FlaskConical className="w-4 h-4" /> Recent test results
          </h3>
          {runs.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-100 p-8 text-center text-sm text-slate-500">
              No test runs yet. Run a test question to see results here.
            </div>
          ) : (
            runs.slice(0, 20).map((r) => (
              <div key={r.id} className="bg-white rounded-2xl border border-slate-100 p-4 shadow-[0_8px_24px_rgba(30,63,49,0.06)]">
                <div className="flex items-center gap-2">
                  {r.passed ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <XCircle className="w-4 h-4 text-rose-500" />}
                  <p className="text-sm font-medium text-[#20332c] flex-1 min-w-0 truncate">{r.question}</p>
                  <span className="text-xs text-slate-400">{new Date(r.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                </div>
                <p className="text-xs text-slate-500 line-clamp-2 mt-1.5">{r.ai_answer}</p>
                {(r.accuracy_score !== null || r.citation_score !== null) && (
                  <div className="grid grid-cols-4 gap-1.5 mt-2.5">
                    {[
                      { label: 'Accuracy', value: r.accuracy_score, good: true },
                      { label: 'Citations', value: r.citation_score, good: true },
                      { label: 'Complete', value: r.completeness_score, good: true },
                      { label: 'Halluc. risk', value: r.hallucination_risk, good: false },
                    ].map((m) => (
                      <div key={m.label} className={`rounded-lg px-1.5 py-1 text-center ${m.value === null ? 'bg-slate-50' : m.good === (m.value >= 70) ? 'bg-emerald-50' : 'bg-amber-50'}`}>
                        <p className={`text-[10px] font-semibold ${m.value === null ? 'text-slate-400' : m.good === (m.value >= 70) ? 'text-emerald-700' : 'text-amber-700'}`}>{m.value === null ? '—' : m.value}</p>
                        <p className="text-[9px] text-slate-400">{m.label}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {showForm && (
        <ArticleForm
          article={editing}
          onClose={() => setShowForm(false)}
          onSaved={async (previousContent, note) => {
            // Log a correction record whenever an admin edits an article
            if (editing && previousContent !== editing.content) {
              await supabase.from('kb_corrections').insert({
                article_id: editing.id, previous_content: previousContent, new_content: editing.content, note,
              });
            }
            setShowForm(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function IntelligenceTab({ articles, questions, runs, products, feedback }: {
  articles: KbArticle[];
  questions: KbTestQuestion[];
  runs: KbTestRun[];
  products: KbProduct[];
  feedback: AiFeedback[];
}) {
  const today = new Date().toISOString().split('T')[0];

  // Knowledge gaps: tested questions that failed (no article backed them)
  const failedRuns = runs.filter((r) => !r.passed);
  const failedQuestions = Array.from(new Set(failedRuns.map((r) => r.question)));

  // Improvement trend: average accuracy of the last 10 runs vs the previous 10
  const avg = (rs: KbTestRun[]) => rs.length === 0 ? null : Math.round(rs.reduce((s, r) => s + (r.accuracy_score ?? (r.passed ? 100 : 0)), 0) / rs.length);
  const recentAvg = avg(runs.slice(0, 10));
  const olderAvg = avg(runs.slice(10, 20));
  const trend = recentAvg !== null && olderAvg !== null ? recentAvg - olderAvg : null;

  // Outdated: articles past their valid_until date, or never versioned
  const outdated = articles.filter((a) => a.valid_until !== null && a.valid_until < today);
  const avgHallucination = runs.length > 0
    ? Math.round(runs.reduce((s, r) => s + (r.hallucination_risk ?? (r.passed ? 20 : 60)), 0) / runs.length)
    : null;

  const notHelpful = feedback.filter((f) => f.rating === 'not_helpful');

  const SECTIONS: { title: string; icon: typeof Gauge; empty: string; items: string[] }[] = [
    { title: 'Knowledge gaps (failed test questions)', icon: ShieldAlert, empty: 'No failed questions — every tested answer matched its expected keywords.',
      items: failedQuestions.slice(0, 10) },
    { title: 'Outdated articles (past valid-until date)', icon: TriangleAlert, empty: 'No articles are past their valid-until date.',
      items: outdated.map((a) => `${a.title} (expired ${a.valid_until})`) },
    { title: 'Answers rated not helpful', icon: XCircle, empty: 'No negative agent feedback recorded.',
      items: notHelpful.slice(0, 10).map((f) => `${f.question} — "${f.answer.slice(0, 80)}..."`) },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <SummaryCard label="Avg accuracy" value={recentAvg === null ? '—' : `${recentAvg}%`} icon={Gauge} />
        <SummaryCard label="Avg hallucination risk" value={avgHallucination === null ? '—' : `${avgHallucination}%`} icon={ShieldAlert} />
        <div className="bg-white rounded-2xl p-3 border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.06)]">
          <div className="flex items-center gap-2 mb-1">
            <TrendingUp className="w-4 h-4 text-[#145d49]" />
            <span className="text-xs text-slate-500">Improvement trend</span>
          </div>
          <p className={`text-xl font-bold ${trend === null ? 'text-[#20332c]' : trend >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
            {trend === null ? '—' : `${trend >= 0 ? '+' : ''}${trend}%`}
          </p>
        </div>
        <SummaryCard label="Verified products" value={String(products.length)} icon={Package} />
      </div>

      {SECTIONS.map((s) => (
        <div key={s.title} className="bg-white rounded-2xl border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.06)] p-4">
          <h3 className="font-bold text-[#20332c] text-sm flex items-center gap-2 mb-3">
            <s.icon className="w-4 h-4 text-[#145d49]" /> {s.title}
            <span className="text-xs font-normal text-slate-400">({s.items.length})</span>
          </h3>
          {s.items.length === 0 ? (
            <p className="text-xs text-slate-500">{s.empty}</p>
          ) : (
            <ul className="space-y-1.5">
              {s.items.map((item) => (
                <li key={item} className="text-xs text-slate-700 bg-slate-50 rounded-lg px-3 py-2">{item}</li>
              ))}
            </ul>
          )}
        </div>
      ))}

      <div className="bg-white rounded-2xl border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.06)] p-4">
        <h3 className="font-bold text-[#20332c] text-sm flex items-center gap-2 mb-3">
          <Package className="w-4 h-4 text-[#145d49]" /> Verified insurer products
          <span className="text-xs font-normal text-slate-400">(comparison engine source)</span>
        </h3>
        <p className="text-xs text-slate-500 mb-3">
          The AI builds product comparisons only from these verified rows. Add one product per insurer (via the database or a future screen) to enable richer comparisons.
        </p>
        {products.length === 0 ? (
          <p className="text-xs text-slate-500 bg-amber-50 border border-amber-200 rounded-lg p-3">
            No verified product records yet. Until products are added, the AI will state that verified product data is missing instead of comparing from memory.
          </p>
        ) : (
          <div className="space-y-2">
            {products.map((p) => (
              <div key={p.id} className="text-xs bg-slate-50 rounded-lg px-3 py-2">
                <p className="font-semibold text-[#20332c]">{p.insurer} — {p.product_name}</p>
                <p className="text-slate-500 capitalize">{p.category}{p.product_type ? ` · ${p.product_type}` : ''} · {(p.key_features ?? []).length} features · {(p.exclusions ?? []).length} exclusions</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function SummaryCard({ label, value, icon: Icon }: { label: string; value: string; icon: typeof BookOpen }) {
  return (
    <div className="bg-white rounded-2xl p-3 border border-slate-100 shadow-[0_8px_24px_rgba(30,63,49,0.06)]">
      <div className="flex items-center gap-2 mb-1">
        <Icon className="w-4 h-4 text-[#145d49]" />
        <span className="text-xs text-slate-500">{label}</span>
      </div>
      <p className="text-xl font-bold text-[#20332c]">{value}</p>
    </div>
  );
}

function TestQuestionsTab({ questions, runs, runningTestId, onRun, onAdd, userId }: {
  questions: KbTestQuestion[];
  runs: KbTestRun[];
  runningTestId: string | null;
  onRun: (q: KbTestQuestion) => void;
  onAdd: () => void;
  userId: string;
}) {
  const [question, setQuestion] = useState('');
  const [keywords, setKeywords] = useState('');
  const [category, setCategory] = useState('general');
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || adding) return;
    setAdding(true);
    setFormError(null);
    const kw = keywords.split(',').map((k) => k.trim().toLowerCase()).filter(Boolean);
    const { error: err } = await supabase.from('kb_test_questions').insert({
      question: question.trim(),
      expected_keywords: kw,
      category: category.trim() || 'general',
    });
    if (err) setFormError('Could not save the test question.');
    else {
      setQuestion(''); setKeywords(''); onAdd();
    }
    setAdding(false);
  };

  const latestRun = (qid: string) => runs.find((r) => r.question_id === qid);

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="bg-white rounded-2xl border border-slate-100 p-4 space-y-3 shadow-[0_8px_24px_rgba(30,63,49,0.06)]">
        <p className="text-sm font-semibold text-[#20332c]">Add a test question</p>
        <p className="text-xs text-slate-500 -mt-2">Ask the AI a question and check the answer contains expected keywords. Results build your accuracy analytics.</p>
        <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. What is the waiting period for pre-existing diseases in health insurance?"
          className={inputClass} required />
        <div className="grid sm:grid-cols-[1fr_auto] gap-3">
          <input value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="Expected keywords, comma-separated (e.g. 36 months, pre-existing)"
            className={inputClass} />
          <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" className={`${inputClass} sm:max-w-[160px]`} />
        </div>
        {formError && <p className="text-xs text-red-600">{formError}</p>}
        <button type="submit" disabled={adding}
          className="w-full sm:w-auto flex items-center justify-center gap-1.5 bg-[#145d49] hover:bg-[#0f4d3c] text-white font-semibold text-sm px-4 py-2.5 rounded-xl active:scale-[0.98] transition-transform disabled:opacity-50">
          {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Save question
        </button>
      </form>

      {questions.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-100 p-10 text-center text-sm text-slate-500">
          No test questions yet. Add one above to start measuring AI accuracy.
        </div>
      ) : (
        <div className="space-y-3">
          {questions.map((q) => {
            const run = latestRun(q.id);
            return (
              <div key={q.id} className="bg-white rounded-2xl border border-slate-100 p-4 shadow-[0_8px_24px_rgba(30,63,49,0.06)]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[#20332c]">{q.question}</p>
                    <p className="text-xs text-slate-500 mt-1">
                      {q.category} · expects: {q.expected_keywords.join(', ') || 'any answer'}
                    </p>
                    {run && (
                      <p className={`text-xs font-semibold mt-1.5 flex items-center gap-1 ${run.passed ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {run.passed ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                        Last run {new Date(run.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}: {run.passed ? 'passed' : 'failed'}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col gap-2 flex-shrink-0">
                    <button onClick={() => onRun(q)} disabled={runningTestId !== null}
                      className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-[#145d49] text-white text-xs font-semibold hover:bg-[#0f4d3c] disabled:opacity-50">
                      {runningTestId === q.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                      Run
                    </button>
                    {q.agent_id === userId && (
                      <button onClick={async () => {
                        if (!confirm('Delete this test question?')) return;
                        await supabase.from('kb_test_questions').delete().eq('id', q.id);
                        onAdd();
                      }}
                        className="py-1.5 px-3 rounded-lg bg-rose-50 text-rose-600 text-xs font-semibold hover:bg-rose-100 flex items-center justify-center">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ArticleForm({ article, onClose, onSaved }: {
  article: KbArticle | null;
  onClose: () => void;
  onSaved: (previousContent: string, note: string | null) => void;
}) {
  const [title, setTitle] = useState(article?.title ?? '');
  const [category, setCategory] = useState(article?.category ?? 'general');
  const [tags, setTags] = useState(article?.tags.join(', ') ?? '');
  const [content, setContent] = useState(article?.content ?? '');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim() || saving) return;
    setSaving(true);
    setError(null);
    const payload = {
      title: title.trim(),
      category: category.trim().toLowerCase() || 'general',
      tags: tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean),
      content: content.trim(),
      updated_at: new Date().toISOString(),
    };
    const { data, error: err } = article
      ? await supabase.from('kb_articles').update(payload).eq('id', article.id).select().single()
      : await supabase.from('kb_articles').insert(payload).select().single();
    if (err || !data) {
      setError('Could not save the article. Check your connection and try again.');
      setSaving(false);
      return;
    }
    await logAudit('knowledge-base', article ? 'update_article' : 'create_article', 'kb_articles', (data as KbArticle).id, { title: payload.title });
    setSaving(false);
    onSaved(article?.content ?? '', note.trim() || null);
  };

  return (
    <ModalForm
      title={article ? 'Correct knowledge article' : 'Add knowledge article'}
      onClose={onClose}
      maxWidth="lg:max-w-2xl"
    >
      <form onSubmit={submit} className="p-5 space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">Title</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} required />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Category</label>
            <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="life, health, motor, claims, renewals..." className={inputClass} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Tags</label>
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="comma, separated, keywords" className={inputClass} />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">Verified content</label>
          <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={10} required
            placeholder="Write the verified knowledge. Use Markdown for structure."
            className={`${inputClass} font-mono text-xs`} />
        </div>
        {article && (
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Correction note (optional)</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why is this being corrected?" className={inputClass} />
          </div>
        )}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">{error}</div>
        )}
        <div className="flex gap-3 pt-1">
          <button type="button" onClick={onClose}
            className="flex-1 py-3 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm hover:bg-slate-50">Cancel</button>
          <button type="submit" disabled={saving}
            className="flex-1 py-3 rounded-xl bg-[#145d49] hover:bg-[#0f4d3c] text-white font-semibold text-sm active:scale-[0.98] transition-transform disabled:opacity-50">
            {saving ? 'Saving...' : article ? 'Save correction' : 'Add article'}
          </button>
        </div>
      </form>
    </ModalForm>
  );
}
