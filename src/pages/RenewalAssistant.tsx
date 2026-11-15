import { useState, useEffect, useCallback } from 'react';
import {
  RefreshCw, Plus, X, AlertCircle, Check, Clock, TrendingUp,
  Calendar, MessageCircle, Loader2, PieChart,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { getAgentName } from '@/lib/communications';
import { logAudit } from '@/lib/ai';
import { normalizeIndianMobile } from '@/lib/whatsapp';
import { buildWhatsAppUrl } from '@/lib/whatsapp';
import { formatDate, formatINR } from '@/lib/utils';
import type { RenewalTask, RenewalBucket, RenewalTaskStatus, Policy, Customer } from '@/types';

const BUCKET_LABELS: Record<RenewalBucket, string> = {
  '30': '30 days', '15': '15 days', '7': '7 days', '3': '3 days', overdue: 'Overdue',
};

const BUCKET_COLORS: Record<RenewalBucket, string> = {
  '30': 'bg-blue-50 text-blue-700', '15': 'bg-amber-50 text-amber-700',
  '7': 'bg-orange-50 text-orange-700', '3': 'bg-rose-50 text-rose-700', overdue: 'bg-red-50 text-red-700',
};

const STATUS_LABELS: Record<RenewalTaskStatus, string> = {
  pending: 'Pending', contacted: 'Contacted', interested: 'Interested',
  quotation_sent: 'Quotation sent', renewed: 'Renewed', lost: 'Lost',
};

const STATUS_COLORS: Record<RenewalTaskStatus, string> = {
  pending: 'bg-slate-100 text-slate-700', contacted: 'bg-blue-50 text-blue-700',
  interested: 'bg-emerald-50 text-emerald-700', quotation_sent: 'bg-amber-50 text-amber-700',
  renewed: 'bg-teal-50 text-teal-700', lost: 'bg-rose-50 text-rose-700',
};

interface RenewalTaskWithRelations extends RenewalTask {
  customers: { first_name: string; last_name: string; phone: string; whatsapp_opt_out: boolean } | null;
  policies: { policy_number: string; insurer: string; policy_type: string; premium: number | null; expiry_date: string | null } | null;
}

function getBucket(expiryDate: string | null): RenewalBucket {
  if (!expiryDate) return '30';
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const [y, m, d] = expiryDate.split('-').map(Number);
  const days = Math.round((Date.UTC(y, m - 1, d) - todayUtc) / 86400000);
  if (days < 0) return 'overdue';
  if (days <= 3) return '3';
  if (days <= 7) return '7';
  if (days <= 15) return '15';
  return '30';
}

export default function RenewalAssistant() {
  const { user } = useAuth();
  const agentName = getAgentName(user);
  const [tasks, setTasks] = useState<RenewalTaskWithRelations[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterBucket, setFilterBucket] = useState<RenewalBucket | 'all'>('all');
  const [filterStatus, setFilterStatus] = useState<RenewalTaskStatus | 'all'>('all');
  const [generating, setGenerating] = useState(false);
  const [stats, setStats] = useState({ total: 0, pending: 0, contacted: 0, renewed: 0, lost: 0, overdue: 0 });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('renewal_tasks')
      .select('*, customers(first_name, last_name, phone, whatsapp_opt_out), policies(policy_number, insurer, policy_type, premium, expiry_date)')
      .eq('agent_id', user!.id)
      .order('due_date', { ascending: true });
    if (err) {
      setError('Could not load renewal tasks.');
    } else {
      const rows = (data ?? []) as RenewalTaskWithRelations[];
      setTasks(rows);
      setStats({
        total: rows.length,
        pending: rows.filter((r) => r.status === 'pending').length,
        contacted: rows.filter((r) => r.status === 'contacted').length,
        renewed: rows.filter((r) => r.status === 'renewed').length,
        lost: rows.filter((r) => r.status === 'lost').length,
        overdue: rows.filter((r) => r.bucket === 'overdue' && r.status !== 'renewed' && r.status !== 'lost').length,
      });
    }
    setLoading(false);
  }, [user]);

  useEffect(() => { load(); }, [load]);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);

    // Find policies expiring in 30 days or overdue
    const in30 = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
    const today = new Date().toISOString().split('T')[0];

    const { data: policies, error: polErr } = await supabase
      .from('policies')
      .select('*, customers(id, first_name, last_name, phone, whatsapp_opt_out)')
      .eq('agent_id', user!.id)
      .eq('status', 'active')
      .lte('expiry_date', in30)
      .order('expiry_date', { ascending: true });

    if (polErr) {
      setError('Could not load policies for task generation.');
      setGenerating(false);
      return;
    }

    // Get existing task policy_ids to avoid duplicates
    const { data: existing } = await supabase
      .from('renewal_tasks')
      .select('policy_id')
      .eq('agent_id', user!.id)
      .not('policy_id', 'is', null);
    const existingPolicyIds = new Set((existing ?? []).map((t) => t.policy_id));

    const newTasks: Record<string, unknown>[] = [];
    for (const p of (policies ?? []) as unknown as (Policy & { customers: { id: string; first_name: string; last_name: string; phone: string; whatsapp_opt_out: boolean } | null })[]) {
      if (existingPolicyIds.has(p.id)) continue;
      if (!p.customers) continue;

      const bucket = getBucket(p.expiry_date);
      const phone = normalizeIndianMobile(p.customers.phone);
      const messageDraft = phone ? `Hello ${p.customers.first_name}, your ${p.policy_type} insurance policy with ${p.insurer} (Policy No. ${p.policy_number})${p.expiry_date ? ` expires on ${formatDate(p.expiry_date)}` : ''}. Please renew before the due date. Regards, ${agentName}` : null;

      newTasks.push({
        agent_id: user!.id,
        policy_id: p.id,
        customer_id: p.customers.id,
        bucket,
        due_date: p.expiry_date ?? today,
        assigned_agent: agentName,
        message_draft: messageDraft,
        status: 'pending',
      });
    }

    if (newTasks.length > 0) {
      const { error: insertErr } = await supabase.from('renewal_tasks').insert(newTasks);
      if (insertErr) {
        setError('Could not create renewal tasks.');
        setGenerating(false);
        return;
      }
      await logAudit('renewal-assistant', 'generate_tasks', null, null, { count: newTasks.length });
    }

    setGenerating(false);
    load();
  };

  const handleUpdateStatus = async (task: RenewalTask, status: RenewalTaskStatus) => {
    const updates: Record<string, unknown> = {
      status,
      last_action_at: new Date().toISOString(),
      ...(status === 'contacted' ? { contacted_at: new Date().toISOString() } : {}),
    };
    const { error: err } = await supabase.from('renewal_tasks').update(updates).eq('id', task.id);
    if (err) { setError('Could not update status.'); return; }
    await logAudit('renewal-assistant', 'update_status', 'renewal_tasks', task.id, { status });
    load();
  };

  const handleWhatsAppDraft = (task: RenewalTaskWithRelations) => {
    if (!task.customers || !task.message_draft) return;
    const phone = normalizeIndianMobile(task.customers.phone);
    if (!phone) return;
    window.open(buildWhatsAppUrl(phone, task.message_draft), '_blank');
  };

  const filtered = tasks.filter((t) => {
    if (filterBucket !== 'all' && t.bucket !== filterBucket) return false;
    if (filterStatus !== 'all' && t.status !== filterStatus) return false;
    return true;
  });

  const conversionRate = stats.total > 0 ? Math.round((stats.renewed / stats.total) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0a1f44] flex items-center justify-center flex-shrink-0">
            <RefreshCw className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">Renewal Assistant</h2>
            <p className="text-sm text-slate-500">Automated renewal follow-ups and tracking</p>
          </div>
        </div>
        <button onClick={handleGenerate} disabled={generating}
          className="flex items-center gap-1.5 bg-[#0a1f44] text-white font-semibold text-sm px-3 py-2 rounded-xl hover:bg-[#0f2956] disabled:opacity-50">
          {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          <span className="hidden sm:inline">Generate Tasks</span>
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700 flex items-start justify-between gap-3">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard label="Total Tasks" value={stats.total} icon={RefreshCw} color="bg-blue-50 text-blue-600" />
        <StatCard label="Pending" value={stats.pending} icon={Clock} color="bg-amber-50 text-amber-600" />
        <StatCard label="Overdue" value={stats.overdue} icon={AlertCircle} color="bg-rose-50 text-rose-600" />
        <StatCard label={`Renewed (${conversionRate}%)`} value={stats.renewed} icon={TrendingUp} color="bg-emerald-50 text-emerald-600" />
      </div>

      {/* Conversion analytics */}
      {stats.total > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="flex items-center gap-2 mb-3">
            <PieChart className="w-4 h-4 text-[#0a1f44]" />
            <h3 className="font-bold text-slate-900 text-sm">Conversion Analytics</h3>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {(['pending', 'contacted', 'interested', 'quotation_sent', 'renewed', 'lost'] as RenewalTaskStatus[]).map((s) => {
              const count = tasks.filter((t) => t.status === s).length;
              if (count === 0) return null;
              return (
                <div key={s} className="flex items-center gap-1.5">
                  <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${STATUS_COLORS[s]}`}>{STATUS_LABELS[s]}</span>
                  <span className="text-sm font-bold text-slate-900">{count}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        <select value={filterBucket} onChange={(e) => setFilterBucket(e.target.value as RenewalBucket | 'all')}
          className="px-3 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 outline-none focus:border-[#0a1f44]">
          <option value="all">All buckets</option>
          <option value="overdue">Overdue</option><option value="3">3 days</option><option value="7">7 days</option>
          <option value="15">15 days</option><option value="30">30 days</option>
        </select>
        <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as RenewalTaskStatus | 'all')}
          className="px-3 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 outline-none focus:border-[#0a1f44]">
          <option value="all">All statuses</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      {/* Task list */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-amber-200 border-t-amber-500 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading tasks...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <RefreshCw className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">
            {tasks.length === 0 ? 'No renewal tasks yet. Click "Generate Tasks" to scan expiring policies.' : 'No tasks match these filters.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((task) => {
            const name = task.customers ? `${task.customers.first_name} ${task.customers.last_name}` : 'Unknown';
            const canWhatsApp = task.customers && !task.customers.whatsapp_opt_out && normalizeIndianMobile(task.customers.phone) != null;
            return (
              <div key={task.id} className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-slate-900 text-sm truncate">{name}</p>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${BUCKET_COLORS[task.bucket]}`}>{BUCKET_LABELS[task.bucket]}</span>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS_COLORS[task.status]}`}>{STATUS_LABELS[task.status]}</span>
                    </div>
                    {task.policies && (
                      <p className="text-xs text-slate-500 mt-0.5">
                        {task.policies.insurer} · {task.policies.policy_number}
                        {task.policies.premium != null && ` · ${formatINR(task.policies.premium)}`}
                      </p>
                    )}
                    <p className="text-xs text-slate-400 mt-1 flex items-center gap-1">
                      <Calendar className="w-3 h-3" /> Due: {formatDate(task.due_date)}
                      {task.assigned_agent && ` · Agent: ${task.assigned_agent}`}
                    </p>
                    {task.message_draft && (
                      <p className="text-xs text-slate-600 mt-2 bg-slate-50 rounded-lg p-2 line-clamp-2">{task.message_draft}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 mt-3 flex-wrap">
                  {canWhatsApp && (
                    <button onClick={() => handleWhatsAppDraft(task)}
                      className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold hover:bg-emerald-100">
                      <MessageCircle className="w-3.5 h-3.5" /> Send draft
                    </button>
                  )}
                  <select value={task.status} onChange={(e) => handleUpdateStatus(task, e.target.value as RenewalTaskStatus)}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 outline-none focus:border-[#0a1f44]">
                    {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, icon: Icon, color }: {
  label: string; value: number; icon: typeof Clock; color: string;
}) {
  return (
    <div className="bg-white rounded-2xl p-4 border border-slate-200">
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${color} mb-2`}>
        <Icon className="w-4 h-4" />
      </div>
      <p className="text-2xl font-bold text-slate-900">{value}</p>
      <p className="text-xs text-slate-500 mt-0.5">{label}</p>
    </div>
  );
}
