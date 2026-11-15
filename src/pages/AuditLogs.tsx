import { useCallback, useEffect, useState } from 'react';
import {
  History,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Filter,
  Download,
  ShieldCheck,
  FileSpreadsheet,
  Bot,
  MessageCircle,
  ScanLine,
  FileText,
  Upload,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';

interface AuditLogEntry {
  id: string;
  agent_id: string;
  module: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

type ModuleFilter = 'all' | 'excel_migration' | 'security' | 'ai-advisor' | 'ai-business-assistant' | 'whatsapp' | 'document-scanner';

const MODULE_FILTERS: { key: ModuleFilter; label: string; icon: typeof History }[] = [
  { key: 'all', label: 'All Activity', icon: History },
  { key: 'excel_migration', label: 'Bulk Imports', icon: FileSpreadsheet },
  { key: 'security', label: 'Security', icon: ShieldCheck },
  { key: 'ai-advisor', label: 'AI Advisor', icon: Bot },
  { key: 'ai-business-assistant', label: 'AI Business', icon: Bot },
  { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { key: 'document-scanner', label: 'Documents', icon: ScanLine },
];

function moduleIcon(module: string): typeof History {
  switch (module) {
    case 'excel_migration': return FileSpreadsheet;
    case 'security': return ShieldCheck;
    case 'ai-advisor':
    case 'ai-business-assistant': return Bot;
    case 'whatsapp': return MessageCircle;
    case 'document-scanner': return ScanLine;
    case 'communications': return MessageCircle;
    default: return FileText;
  }
}

function moduleColor(module: string): string {
  switch (module) {
    case 'excel_migration': return 'bg-teal-50 text-teal-600';
    case 'security': return 'bg-rose-50 text-rose-600';
    case 'ai-advisor':
    case 'ai-business-assistant': return 'bg-violet-50 text-violet-600';
    case 'whatsapp': return 'bg-emerald-50 text-emerald-600';
    case 'document-scanner': return 'bg-amber-50 text-amber-600';
    default: return 'bg-slate-100 text-slate-500';
  }
}

function actionColor(action: string): string {
  if (action.includes('import') || action.includes('bulk')) return 'bg-teal-50 text-teal-700';
  if (action.includes('security') || action.includes('audit')) return 'bg-rose-50 text-rose-700';
  if (action.includes('approve') || action.includes('reject')) return 'bg-amber-50 text-amber-700';
  if (action.includes('send') || action.includes('generate')) return 'bg-emerald-50 text-emerald-700';
  return 'bg-slate-100 text-slate-600';
}

function formatDetails(details: Record<string, unknown> | null): string {
  if (!details) return '';
  const lines: string[] = [];
  for (const [key, value] of Object.entries(details)) {
    if (value === null || value === undefined) continue;
    if (Array.isArray(value)) {
      lines.push(`${key}: ${value.length} item(s)`);
    } else if (typeof value === 'object') {
      lines.push(`${key}: ${JSON.stringify(value).slice(0, 200)}`);
    } else {
      lines.push(`${key}: ${String(value)}`);
    }
  }
  return lines.join('\n');
}

export default function AuditLogs() {
  const { user } = useAuth();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ModuleFilter>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [isManager, setIsManager] = useState(false);

  useEffect(() => {
    if (!user) return;
    supabase.from('profiles').select('role').eq('id', user.id).maybeSingle().then(({ data }) => {
      setIsManager(data?.role === 'manager');
    });
  }, [user]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    let query = supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);
    if (filter !== 'all') {
      query = query.eq('module', filter);
    }
    const { data, error: err } = await query;
    if (err) {
      setError('Could not load audit logs.');
    } else {
      setLogs((data ?? []) as AuditLogEntry[]);
    }
    setLoading(false);
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  const exportLogs = useCallback(() => {
    const rows = logs.map((l) => ({
      timestamp: new Date(l.created_at).toLocaleString('en-IN'),
      module: l.module,
      action: l.action,
      entity_type: l.entity_type ?? '',
      entity_id: l.entity_id ?? '',
      details: formatDetails(l.details),
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Audit Logs');
    XLSX.writeFile(wb, `audit_logs_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }, [logs]);

  const groupedByDate = new Map<string, AuditLogEntry[]>();
  for (const log of logs) {
    const dateKey = new Date(log.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' });
    if (!groupedByDate.has(dateKey)) groupedByDate.set(dateKey, []);
    groupedByDate.get(dateKey)!.push(log);
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Audit Trail</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Bulk import history, security operations, and approval actions
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isManager && logs.length > 0 && (
            <button
              onClick={exportLogs}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium transition-colors"
            >
              <Download className="w-4 h-4" /> Export
            </button>
          )}
          <button
            onClick={load}
            className="p-2 rounded-lg hover:bg-slate-100 text-slate-500"
            aria-label="Refresh audit logs"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Manager-only notice for export */}
      {!isManager && (
        <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-500">
          <ShieldCheck className="w-4 h-4 flex-shrink-0" />
          <span>You can view activity logs. Exporting logs to Excel is restricted to managers.</span>
        </div>
      )}

      {/* Module filters */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {MODULE_FILTERS.map((f) => {
          const Icon = f.icon;
          return (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${
                filter === f.key
                  ? 'bg-teal-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {f.label}
            </button>
          );
        })}
      </div>

      {/* Error */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">{error}</div>
      )}

      {/* Loading */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <div className="w-10 h-10 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin mx-auto" />
          <p className="text-slate-400 text-sm mt-3">Loading audit logs...</p>
        </div>
      ) : logs.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <History className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-slate-500 text-sm">No activity recorded yet for this filter.</p>
        </div>
      ) : (
        <div className="space-y-5">
          {Array.from(groupedByDate.entries()).map(([dateKey, dateLogs]) => (
            <div key={dateKey}>
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2 px-1">
                {dateKey}
              </p>
              <div className="space-y-2">
                {dateLogs.map((log) => {
                  const Icon = moduleIcon(log.module);
                  const isOpen = expanded === log.id;
                  const detailStr = formatDetails(log.details);
                  return (
                    <div
                      key={log.id}
                      className="bg-white rounded-xl border border-slate-200 overflow-hidden transition-colors hover:border-slate-300"
                    >
                      <button
                        onClick={() => setExpanded(isOpen ? null : log.id)}
                        className="w-full flex items-center gap-3 p-3.5 text-left"
                      >
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${moduleColor(log.module)}`}>
                          <Icon className="w-4.5 h-4.5" strokeWidth={2} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-slate-800 capitalize">
                              {log.action.replace(/_/g, ' ')}
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${actionColor(log.action)}`}>
                              {log.module}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {new Date(log.created_at).toLocaleString('en-IN', { timeStyle: 'short' })}
                            {log.entity_type && ` · ${log.entity_type}`}
                          </p>
                        </div>
                        {detailStr && (
                          isOpen
                            ? <ChevronDown className="w-4 h-4 text-slate-400 flex-shrink-0" />
                            : <ChevronRight className="w-4 h-4 text-slate-400 flex-shrink-0" />
                        )}
                      </button>
                      {isOpen && detailStr && (
                        <div className="px-3.5 pb-3.5 -mt-1">
                          <div className="bg-slate-50 rounded-lg p-3 text-xs text-slate-600 font-mono whitespace-pre-wrap break-words">
                            {detailStr}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Summary footer */}
      {!loading && logs.length > 0 && (
        <div className="text-center text-xs text-slate-400 py-2">
          Showing {logs.length} most recent {filter === 'all' ? '' : `${filter} `}record{logs.length !== 1 ? 's' : ''}
        </div>
      )}
    </div>
  );
}
