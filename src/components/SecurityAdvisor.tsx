import { useState, useCallback, useEffect } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Lock,
  Unlock,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  XCircle,
  Database,
  AlertTriangle,
  ShieldOff,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';

interface PolicyInfo {
  name: string;
  command: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'ALL';
  roles: string[];
  using: string | null;
  with_check: string | null;
}

interface TableInfo {
  name: string;
  rls_enabled: boolean;
  anon_grants: string[];
  authenticated_grants: string[];
  policies: PolicyInfo[];
}

interface AuditResult {
  generated_at: string;
  tables: TableInfo[];
}

type Severity = 'pass' | 'warning' | 'fail';

interface Finding {
  severity: Severity;
  table: string;
  message: string;
}

const EXPECTED_POLICY_COUNT = 4;
const REQUIRED_VERBS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const;

function analyzeTables(tables: TableInfo[]): Finding[] {
  const findings: Finding[] = [];

  for (const table of tables) {
    if (!table.rls_enabled) {
      findings.push({
        severity: 'fail',
        table: table.name,
        message: 'Row Level Security is not enabled — any caller can read all rows.',
      });
    }

    if (table.anon_grants.length > 0) {
      findings.push({
        severity: 'fail',
        table: table.name,
        message: `anon role still has grants: ${table.anon_grants.join(', ')}. Should be fully revoked.`,
      });
    }

    const hasAuthGrants = REQUIRED_VERBS.every((v) =>
      table.authenticated_grants.includes(v)
    );
    if (!hasAuthGrants) {
      findings.push({
        severity: 'warning',
        table: table.name,
        message: `authenticated role is missing one of: ${REQUIRED_VERBS.join(', ')}.`,
      });
    }

    const policyByCmd = new Map(table.policies.map((p) => [p.command, p]));
    for (const verb of REQUIRED_VERBS) {
      const pol = policyByCmd.get(verb);
      if (!pol) {
        findings.push({
          severity: 'fail',
          table: table.name,
          message: `Missing ${verb} policy — ${verb} operations are blocked.`,
        });
        continue;
      }

      if (!pol.roles.includes('authenticated')) {
        findings.push({
          severity: 'warning',
          table: table.name,
          message: `${verb} policy is not scoped to authenticated — currently: ${pol.roles.join(', ') || 'none'}.`,
        });
      }

      const usesUid =
        (pol.using ?? '').includes('auth.uid()') ||
        (pol.with_check ?? '').includes('auth.uid()');
      if (!usesUid) {
        findings.push({
          severity: 'fail',
          table: table.name,
          message: `${verb} policy does not check auth.uid() — no ownership enforcement.`,
        });
      }
    }

    if (table.policies.length > EXPECTED_POLICY_COUNT) {
      findings.push({
        severity: 'warning',
        table: table.name,
        message: `Has ${table.policies.length} policies (expected ${EXPECTED_POLICY_COUNT}). Possible leftover/duplicate policies.`,
      });
    }

    const updatePol = policyByCmd.get('UPDATE');
    if (
      updatePol &&
      table.name !== 'customers' &&
      (updatePol.with_check ?? '').length > 0 &&
      !(updatePol.with_check ?? '').includes('EXISTS')
    ) {
      findings.push({
        severity: 'warning',
        table: table.name,
        message: 'UPDATE WITH CHECK does not verify customer ownership via EXISTS subquery.',
      });
    }
  }

  return findings;
}

function severityRank(s: Severity): number {
  return s === 'fail' ? 0 : s === 'warning' ? 1 : 2;
}

export default function SecurityAdvisor() {
  const [audit, setAudit] = useState<AuditResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [openTable, setOpenTable] = useState<string | null>(null);
  const [isManager, setIsManager] = useState(false);
  const { user } = useAuth();

  useEffect(() => {
    let cancelled = false;
    async function checkRole() {
      if (!user) {
        setIsManager(false);
        return;
      }
      const { data } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .maybeSingle();
      if (!cancelled) {
        setIsManager(data?.role === 'manager');
      }
    }
    checkRole();
    return () => { cancelled = true; };
  }, [user]);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const apiUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/security-audit`;
      const headers = {
        Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
      };
      const response = await fetch(apiUrl, { headers });
      if (response.status === 403) {
        setError('Permission denied: security audit is restricted to managers.');
        setLoading(false);
        return;
      }
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        setError(body.error ?? `Request failed (${response.status}).`);
        setLoading(false);
        return;
      }
      const data = await response.json();
      setAudit(data as AuditResult);
    } catch {
      setError('Could not run the security audit. Please try again.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isManager) {
      loadAudit();
    } else {
      setLoading(false);
    }
  }, [isManager, loadAudit]);

  const findings = audit ? analyzeTables(audit.tables) : [];
  const failCount = findings.filter((f) => f.severity === 'fail').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const allTables = audit?.tables ?? [];
  const rlsEnabledCount = allTables.filter((t) => t.rls_enabled).length;
  const anonCleanCount = allTables.filter((t) => t.anon_grants.length === 0).length;
  const totalPolicies = allTables.reduce((sum, t) => sum + t.policies.length, 0);

  const overallStatus: Severity =
    failCount > 0 ? 'fail' : warningCount > 0 ? 'warning' : 'pass';

  const headerColor =
    overallStatus === 'pass'
      ? 'from-emerald-500 to-teal-600'
      : overallStatus === 'warning'
      ? 'from-amber-500 to-orange-600'
      : 'from-rose-500 to-red-600';

  const StatusIcon = overallStatus === 'pass' ? ShieldCheck : overallStatus === 'warning' ? ShieldAlert : ShieldAlert;

  const findingIcon = (sev: Severity) =>
    sev === 'fail' ? (
      <XCircle className="w-4 h-4 text-rose-500 flex-shrink-0" />
    ) : (
      <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0" />
    );

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      {/* Header */}
      <button
        onClick={() => setExpanded(!expanded)}
        className={`w-full flex items-center justify-between p-5 bg-gradient-to-r ${isManager ? headerColor : 'from-slate-500 to-slate-600'} text-white text-left`}
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center flex-shrink-0">
            {isManager ? (
              <StatusIcon className="w-5 h-5" strokeWidth={2.5} />
            ) : (
              <ShieldOff className="w-5 h-5" strokeWidth={2.5} />
            )}
          </div>
          <div>
            <h3 className="font-bold text-base">Security Advisor</h3>
            <p className="text-white/80 text-xs mt-0.5">
              {!isManager
                ? 'Managers only — restricted access'
                : loading
                ? 'Checking database security...'
                : overallStatus === 'pass'
                ? `All ${allTables.length} tables secured — no issues found`
                : `${failCount} issue${failCount !== 1 ? 's' : ''}, ${warningCount} warning${warningCount !== 1 ? 's' : ''} across ${allTables.length} tables`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          {isManager && !loading && overallStatus === 'pass' && (
            <span className="hidden sm:inline text-xs font-semibold bg-white/20 px-2.5 py-1 rounded-full">
              All Clear
            </span>
          )}
          {expanded ? <ChevronDown className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
        </div>
      </button>

      {expanded && !isManager && (
        <div className="p-5">
          <div className="flex items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-600">
            <ShieldOff className="w-5 h-5 text-slate-400 flex-shrink-0" />
            <span>The Security Advisor is available to managers only. Contact your manager if you need access to the database security audit.</span>
          </div>
        </div>
      )}

      {expanded && isManager && (
        <div className="p-5 space-y-4">
          {/* Error state */}
          {error && (
            <div className="flex items-center justify-between gap-3 bg-rose-50 border border-rose-200 rounded-xl p-3 text-sm text-rose-700">
              <span>{error}</span>
              <button
                onClick={loadAudit}
                className="text-rose-500 hover:text-rose-700 flex-shrink-0"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center py-8">
              <div className="w-8 h-8 border-4 border-teal-200 border-t-teal-600 rounded-full animate-spin" />
              <span className="text-slate-400 text-sm ml-3">Auditing database security...</span>
            </div>
          ) : (
            <>
              {/* Summary metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <SummaryMetric
                  icon={Lock}
                  label="RLS Enabled"
                  value={`${rlsEnabledCount}/${allTables.length}`}
                  ok={rlsEnabledCount === allTables.length}
                />
                <SummaryMetric
                  icon={Unlock}
                  label="Anon Revoked"
                  value={`${anonCleanCount}/${allTables.length}`}
                  ok={anonCleanCount === allTables.length}
                />
                <SummaryMetric
                  icon={Database}
                  label="Total Policies"
                  value={String(totalPolicies)}
                  ok={totalPolicies === allTables.length * EXPECTED_POLICY_COUNT}
                />
                <SummaryMetric
                  icon={overallStatus === 'pass' ? CheckCircle2 : AlertTriangle}
                  label="Active Issues"
                  value={String(failCount + warningCount)}
                  ok={failCount === 0 && warningCount === 0}
                />
              </div>

              {/* Findings */}
              {findings.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Findings
                  </p>
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {findings.sort((a, b) => severityRank(a.severity) - severityRank(b.severity)).map((f, i) => (
                      <div
                        key={i}
                        className={`flex items-start gap-2.5 p-3 rounded-lg text-sm ${
                          f.severity === 'fail'
                            ? 'bg-rose-50 text-rose-800'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {findingIcon(f.severity)}
                        <div className="min-w-0">
                          <span className="font-semibold text-xs uppercase tracking-wide">{f.table}</span>
                          <span className="ml-1.5">{f.message}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2.5 p-3 rounded-lg bg-emerald-50 text-emerald-700 text-sm">
                  <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
                  <span>No security issues detected. RLS, grants, and ownership policies are all correctly configured.</span>
                </div>
              )}

              {/* Per-table detail */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Table Details
                  </p>
                  <button
                    onClick={loadAudit}
                    className="text-xs font-semibold text-teal-600 hover:text-teal-700 flex items-center gap-1"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Re-check
                  </button>
                </div>
                <div className="space-y-1.5">
                  {allTables.map((table) => {
                    const tableFindings = findings.filter((f) => f.table === table.name);
                    const tableOk = tableFindings.length === 0;
                    const hasFails = tableFindings.some((f) => f.severity === 'fail');
                    const isOpen = openTable === table.name;
                    return (
                      <div
                        key={table.name}
                        className={`border rounded-lg overflow-hidden transition-colors ${
                          hasFails
                            ? 'border-rose-200'
                            : tableFindings.length > 0
                            ? 'border-amber-200'
                            : 'border-slate-200'
                        }`}
                      >
                        <button
                          onClick={() => setOpenTable(isOpen ? null : table.name)}
                          className="w-full flex items-center justify-between p-3 hover:bg-slate-50 transition-colors text-left"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {tableOk ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                            ) : hasFails ? (
                              <XCircle className="w-4 h-4 text-rose-500 flex-shrink-0" />
                            ) : (
                              <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0" />
                            )}
                            <span className="font-semibold text-sm text-slate-800 truncate">{table.name}</span>
                            <span className="text-xs text-slate-400 flex-shrink-0">
                              {table.policies.length} policies
                            </span>
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <LockBadge enabled={table.rls_enabled} />
                            <AnonBadge grants={table.anon_grants} />
                            {isOpen ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                          </div>
                        </button>
                        {isOpen && (
                          <div className="p-3 bg-slate-50 border-t border-slate-100 space-y-2">
                            {/* Policy list */}
                            {table.policies.map((pol) => (
                              <div key={pol.name} className="bg-white rounded-lg p-2.5 border border-slate-100">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs font-bold text-slate-600 uppercase tracking-wide bg-slate-100 px-1.5 py-0.5 rounded">
                                    {pol.command}
                                  </span>
                                  <span className="text-sm font-medium text-slate-700">{pol.name}</span>
                                  <span className="text-xs text-slate-400">{pol.roles.join(', ')}</span>
                                </div>
                                {pol.using && (
                                  <div className="mt-1.5 text-xs text-slate-500">
                                    <span className="font-semibold">USING:</span>{' '}
                                    <code className="text-slate-600 break-all">{pol.using}</code>
                                  </div>
                                )}
                                {pol.with_check && (
                                  <div className="mt-1 text-xs text-slate-500">
                                    <span className="font-semibold">CHECK:</span>{' '}
                                    <code className="text-slate-600 break-all">{pol.with_check}</code>
                                  </div>
                                )}
                              </div>
                            ))}
                            {/* Grants */}
                            <div className="text-xs text-slate-500 px-1">
                              <span className="font-semibold">authenticated grants:</span>{' '}
                              {table.authenticated_grants.join(', ') || 'none'}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Last checked */}
              {audit?.generated_at && (
                <p className="text-xs text-slate-400 text-center">
                  Last checked {new Date(audit.generated_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function SummaryMetric({
  icon: Icon,
  label,
  value,
  ok,
}: {
  icon: typeof Lock;
  label: string;
  value: string;
  ok: boolean;
}) {
  return (
    <div
      className={`rounded-xl p-3 border ${
        ok ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'
      }`}
    >
      <div className="flex items-center gap-2 mb-1">
        <Icon className={`w-4 h-4 ${ok ? 'text-emerald-600' : 'text-slate-400'}`} />
        <span className="text-xs font-medium text-slate-500 truncate">{label}</span>
      </div>
      <p className={`text-lg font-bold ${ok ? 'text-emerald-700' : 'text-slate-700'}`}>{value}</p>
    </div>
  );
}

function LockBadge({ enabled }: { enabled: boolean }) {
  return (
    <span
      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full flex items-center gap-1 ${
        enabled ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
      }`}
    >
      <Lock className="w-2.5 h-2.5" />
      {enabled ? 'RLS' : 'NO RLS'}
    </span>
  );
}

function AnonBadge({ grants }: { grants: string[] }) {
  const clean = grants.length === 0;
  return (
    <span
      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
        clean ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
      }`}
    >
      {clean ? 'anon off' : 'anon on'}
    </span>
  );
}
