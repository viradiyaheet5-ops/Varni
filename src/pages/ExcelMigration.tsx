import { useState, useCallback, useRef } from 'react';
import {
  FileSpreadsheet,
  Upload,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Download,
  Loader2,
  Table2,
  RefreshCw,
  ShieldCheck,
  Lock,
  Eye,
  EyeOff,
  FileDown,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { MODULES, MODULE_ORDER, type ModuleKey } from '@/lib/migration/columns';
import {
  scanWorkbook,
  guessMapping,
  mapRows,
  type ScannedWorkbook,
  type RawSheet,
  type HeaderMapping,
  type ModulePreview,
  type MappedRow,
} from '@/lib/migration/engine';
import {
  fetchExistingKeys,
  matchExistingDuplicates,
  runModuleImport,
  logImportHistory,
  buildInvalidRowsExport,
  type ImportProgress,
  type ModuleImportResult,
} from '@/lib/migration/importer';

type Phase = 'upload' | 'mapping' | 'preview' | 'importing' | 'results';

interface SheetAssignment {
  sheetName: string;
  module: ModuleKey | null;
  mapping: HeaderMapping;
  includeLinks: boolean;
}

export default function ExcelMigration() {
  const { user } = useAuth();
  const [phase, setPhase] = useState<Phase>('upload');
  const [workbook, setWorkbook] = useState<ScannedWorkbook | null>(null);
  const [assignments, setAssignments] = useState<Record<string, SheetAssignment>>({});
  const [previews, setPreviews] = useState<Partial<Record<ModuleKey, ModulePreview>>>({});
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [testMode, setTestMode] = useState(true);
  const [selectedModules, setSelectedModules] = useState<Set<ModuleKey>>(new Set());
  const [progress, setProgress] = useState<Record<string, ImportProgress>>({});
  const [results, setResults] = useState<ModuleImportResult[]>([]);
  const [importErrors, setImportErrors] = useState<{ module: ModuleKey; rowNumber: number; message: string }[]>([]);
  const [isManager, setIsManager] = useState(false);
  const [hideSensitive, setHideSensitive] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // check role
  useCallback(() => {
    if (!user) return;
    supabase.from('profiles').select('role').eq('id', user.id).maybeSingle().then(({ data }) => {
      setIsManager(data?.role === 'manager');
    });
  }, [user]);

  // ---------- upload ----------

  const handleFile = useCallback(async (file: File) => {
    setError(null);
    setFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const wb = scanWorkbook(buffer);
      if (wb.sheets.length === 0) {
        setError('No sheets found in this workbook.');
        return;
      }
      setWorkbook(wb);
      const newAssignments: Record<string, SheetAssignment> = {};
      for (const sheet of wb.sheets) {
        const guess = wb.guessedModule[sheet.name] ?? null;
        newAssignments[sheet.name] = {
          sheetName: sheet.name,
          module: guess,
          mapping: guess ? guessMapping(sheet, guess, 'primary') : {},
          includeLinks: guess !== 'customers',
        };
      }
      setAssignments(newAssignments);
      setPhase('mapping');
    } catch {
      setError('Could not read this file. Please ensure it is a valid .xlsx or .xls file.');
    }
  }, []);

  // ---------- generate previews ----------

  const generatePreviews = useCallback(async () => {
    if (!workbook) return;
    setError(null);
    const newPreviews: Partial<Record<ModuleKey, ModulePreview>> = {};
    const selected = new Set<ModuleKey>();

    for (const sheetName of Object.keys(assignments)) {
      const a = assignments[sheetName];
      if (!a.module) continue;
      const sheet = workbook.sheets.find((s) => s.name === sheetName)!;
      let rows = mapRows(sheet, a.module, a.mapping, a.includeLinks);

      // 5-row test mode
      if (testMode && rows.length > 5) {
        rows = rows.slice(0, 5);
      }

      const counts = {
        total: rows.length,
        valid: rows.filter((r) => r.issues.length === 0).length,
        invalid: rows.filter((r) => r.issues.length > 0).length,
        duplicates: 0,
        updates: 0,
      };
      newPreviews[a.module] = { module: a.module, rows, counts };
      selected.add(a.module);
    }

    // fetch existing keys for duplicate detection
    try {
      const existing = await fetchExistingKeys();
      for (const mk of Object.keys(newPreviews) as ModuleKey[]) {
        matchExistingDuplicates(newPreviews[mk]!, existing);
        const p = newPreviews[mk]!;
        p.counts.duplicates = p.rows.filter((r) => r.duplicateStatus !== 'new').length;
        p.counts.updates = p.rows.filter((r) => r.action === 'update').length;
      }
    } catch (e) {
      setError(`Could not check for existing records: ${(e as Error).message}`);
    }

    setPreviews(newPreviews);
    setSelectedModules(selected);
    setPhase('preview');
  }, [workbook, assignments, testMode]);

  // ---------- run import ----------

  const runImport = useCallback(async () => {
    setPhase('importing');
    setError(null);
    setResults([]);
    setImportErrors([]);
    const allResults: ModuleImportResult[] = [];
    const allErrors: { module: ModuleKey; rowNumber: number; message: string }[] = [];

    // resolve links: for non-customer modules, match customer_id by phone/policy
    const resolvedLinks = new Map<number, { customerId?: string; policyId?: string }>();

    // build phone -> customer_id map from imported customers (if in same batch)
    const customerPhoneMap = new Map<string, string>();
    const customerPreview = previews['customers'];
    if (customerPreview && selectedModules.has('customers')) {
      // import customers first
      const custResult = await runModuleImport('customers', customerPreview, resolvedLinks, (p) =>
        setProgress((prev) => ({ ...prev, customers: p })),
      );
      allResults.push(custResult);
      allErrors.push(...custResult.errors);
      // after import, re-fetch to get IDs
      const { data } = await supabase.from('customers').select('id, phone');
      for (const c of (data ?? []) as { id: string; phone: string }[]) {
        customerPhoneMap.set(c.phone.replace(/\D/g, ''), c.id);
      }
    }

    // build policy_number -> policy_id map
    const policyNumberMap = new Map<string, string>();
    const policyPreview = previews['policies'];
    if (policyPreview && selectedModules.has('policies')) {
      const polResult = await runModuleImport('policies', policyPreview, resolvedLinks, (p) =>
        setProgress((prev) => ({ ...prev, policies: p })),
      );
      allResults.push(polResult);
      allErrors.push(...polResult.errors);
      const { data } = await supabase.from('policies').select('id, policy_number');
      for (const p of (data ?? []) as { id: string; policy_number: string }[]) {
        policyNumberMap.set(p.policy_number.replace(/\s+/g, '').toUpperCase(), p.id);
      }
    }

    // import remaining modules with link resolution
    for (const mk of MODULE_ORDER) {
      if (mk === 'customers' || mk === 'policies') continue;
      if (!selectedModules.has(mk)) continue;
      const p = previews[mk];
      if (!p) continue;

      // resolve links for this module's rows
      const links = new Map<number, { customerId?: string; policyId?: string }>();
      for (const row of p.rows) {
        if (row.action === 'skip') continue;
        const phone = row.values['_customer_phone'] as string | undefined;
        const policyNum = row.values['_policy_number'] as string | undefined;
        const link: { customerId?: string; policyId?: string } = {};
        if (phone) {
          const cid = customerPhoneMap.get(phone.replace(/\D/g, ''));
          if (cid) link.customerId = cid;
        }
        if (policyNum) {
          const pid = policyNumberMap.get(policyNum.replace(/\s+/g, '').toUpperCase());
          if (pid) link.policyId = pid;
        }
        links.set(row.rowNumber, link);
      }

      const result = await runModuleImport(mk, p, links, (prog) =>
        setProgress((prev) => ({ ...prev, [mk]: prog })),
      );
      allResults.push(result);
      allErrors.push(...result.errors);
    }

    setResults(allResults);
    setImportErrors(allErrors);
    await logImportHistory(fileName, allResults, allErrors);
    setPhase('results');
  }, [previews, selectedModules, fileName]);

  // ---------- export CRM to Excel ----------

  const exportCRM = useCallback(async () => {
    setError(null);
    const wb = XLSX.utils.book_new();
    const exportCols: Record<string, { table: string; cols: string[]; sensitiveCols?: string[] }> = {
      Customers: { table: 'customers', cols: ['first_name', 'last_name', 'phone', 'email', 'city', 'state', 'customer_type', 'status'], sensitiveCols: ['pan_number', 'aadhaar_last4'] },
      Policies: { table: 'policies', cols: ['policy_number', 'policy_type', 'insurer', 'product_name', 'premium', 'coverage_amount', 'status', 'start_date', 'expiry_date', 'renewal_due'] },
      Vehicles: { table: 'vehicles', cols: ['registration_number', 'make', 'model', 'manufacturing_year', 'fuel_type', 'insurance_expiry'] },
      Renewals: { table: 'renewal_tasks', cols: ['bucket', 'due_date', 'status', 'assigned_agent', 'notes'] },
      Commissions: { table: 'commissions', cols: ['policy_number', 'insurer', 'period', 'commission_amount', 'gst_amount', 'tds_amount', 'net_amount', 'paid', 'paid_date'] },
    };

    for (const [sheetName, def] of Object.entries(exportCols)) {
      // managers get sensitive columns, agents don't
      const cols = isManager && def.sensitiveCols ? [...def.cols, ...def.sensitiveCols] : def.cols;
      const { data, error: err } = await supabase.from(def.table).select(cols.join(','));
      if (err) {
        setError(`Export failed for ${sheetName}: ${err.message}`);
        return;
      }
      const ws = XLSX.utils.json_to_sheet(data ?? []);
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
    }

    XLSX.writeFile(wb, `varni_crm_export_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }, [isManager]);

  // ---------- download invalid rows ----------

  const downloadInvalidRows = useCallback(() => {
    const rows = buildInvalidRowsExport(previews);
    if (rows.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Invalid Rows');
    XLSX.writeFile(wb, `invalid_rows_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }, [previews]);

  // ---------- update assignment ----------

  const updateAssignment = useCallback((sheetName: string, module: ModuleKey | null) => {
    setAssignments((prev) => {
      const sheet = workbook?.sheets.find((s) => s.name === sheetName);
      const next = { ...prev[sheetName], module };
      if (module && sheet) {
        next.mapping = guessMapping(sheet, module, module !== 'customers' ? 'primary' : 'primary');
        next.includeLinks = module !== 'customers';
      } else {
        next.mapping = {};
      }
      return { ...prev, [sheetName]: next };
    });
  }, [workbook]);

  const updateMapping = useCallback((sheetName: string, excelHeader: string, dbCol: string | '') => {
    setAssignments((prev) => {
      const mapping = { ...prev[sheetName].mapping };
      if (dbCol === '') delete mapping[excelHeader];
      else mapping[excelHeader] = dbCol;
      return { ...prev, [sheetName]: { ...prev[sheetName], mapping } };
    });
  }, []);

  const toggleRowAction = useCallback((module: ModuleKey, rowNumber: number, action: MappedRow['action']) => {
    setPreviews((prev) => {
      const p = prev[module];
      if (!p) return prev;
      const rows = p.rows.map((r) => (r.rowNumber === rowNumber ? { ...r, action } : r));
      return { ...prev, [module]: { ...p, rows } };
    });
  }, []);

  // ---------- render ----------

  if (!isManager && phase !== 'upload') {
    // still allow upload, but restrict export
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-10 h-10 rounded-xl bg-teal-50 flex items-center justify-center">
            <FileSpreadsheet className="w-5 h-5 text-teal-600" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Excel Migration Engine</h2>
            <p className="text-sm text-slate-500">Import your existing workbook into the CRM — safely, with preview and validation.</p>
          </div>
        </div>

        {/* Phase stepper */}
        <div className="flex items-center gap-1 mt-4 text-xs">
          {(['upload', 'mapping', 'preview', 'importing', 'results'] as Phase[]).map((p, i) => {
            const active = phase === p;
            const done = (['upload', 'mapping', 'preview', 'importing', 'results'] as Phase[]).indexOf(phase) > i;
            return (
              <div key={p} className="flex items-center">
                <span className={`px-2.5 py-1 rounded-full font-medium capitalize ${active ? 'bg-teal-600 text-white' : done ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-400'}`}>
                  {p === 'importing' ? 'Import' : p}
                </span>
                {i < 4 && <ArrowRight className="w-3 h-3 mx-0.5 text-slate-300" />}
              </div>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2.5 bg-rose-50 border border-rose-200 rounded-xl p-3 text-sm text-rose-700">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Phase: Upload */}
      {phase === 'upload' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-8">
          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files[0];
              if (file) handleFile(file);
            }}
            className="border-2 border-dashed border-slate-300 rounded-xl p-12 text-center cursor-pointer hover:border-teal-400 hover:bg-teal-50/30 transition-colors"
          >
            <Upload className="w-10 h-10 text-slate-400 mx-auto mb-3" />
            <p className="text-slate-700 font-medium">Drop your Excel file here or click to browse</p>
            <p className="text-slate-400 text-sm mt-1">Supports .xlsx and .xls — all sheets will be scanned automatically</p>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile(file);
            }}
          />

          {/* Export CRM button */}
          <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4">
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <Lock className="w-4 h-4" />
              <span>Sensitive KYC fields (PAN, Aadhaar) are exported to managers only.</span>
            </div>
            <button
              onClick={exportCRM}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium transition-colors"
            >
              <FileDown className="w-4 h-4" />
              Export CRM to Excel
            </button>
          </div>
        </div>
      )}

      {/* Phase: Mapping */}
      {phase === 'mapping' && workbook && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-slate-900">Sheet Mapping</h3>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-slate-600">
                  <input
                    type="checkbox"
                    checked={testMode}
                    onChange={(e) => setTestMode(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Test mode (first 5 rows only)
                </label>
                <button
                  onClick={generatePreviews}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-sm font-medium transition-colors"
                >
                  Generate Preview <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
            <p className="text-sm text-slate-500 mb-4">
              Each sheet is auto-assigned to a CRM module. You can change the assignment and adjust column mappings below.
            </p>
          </div>

          {workbook.sheets.map((sheet) => (
            <SheetMappingCard
              key={sheet.name}
              sheet={sheet}
              assignment={assignments[sheet.name]}
              onModuleChange={(m) => updateAssignment(sheet.name, m)}
              onMappingChange={(h, c) => updateMapping(sheet.name, h, c)}
            />
          ))}
        </div>
      )}

      {/* Phase: Preview */}
      {phase === 'preview' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-slate-900">Preview & Validation</h3>
                <p className="text-sm text-slate-500 mt-0.5">
                  {testMode ? 'Test mode: showing first 5 rows per module. ' : ''}Review issues before importing.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPhase('mapping')}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" /> Back
                </button>
                {Object.values(previews).some((p) => p!.counts.invalid > 0) && (
                  <button
                    onClick={downloadInvalidRows}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 text-sm font-medium transition-colors"
                  >
                    <Download className="w-4 h-4" /> Invalid Rows
                  </button>
                )}
                <button
                  onClick={() => setHideSensitive(!hideSensitive)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium transition-colors"
                >
                  {hideSensitive ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  {hideSensitive ? 'Show' : 'Hide'} KYC
                </button>
              </div>
            </div>

            {/* Module selection */}
            <div className="flex flex-wrap gap-2 mb-4">
              {MODULE_ORDER.filter((mk) => previews[mk]).map((mk) => {
                const p = previews[mk]!;
                const selected = selectedModules.has(mk);
                return (
                  <button
                    key={mk}
                    onClick={() =>
                      setSelectedModules((prev) => {
                        const next = new Set(prev);
                        if (next.has(mk)) next.delete(mk);
                        else next.add(mk);
                        return next;
                      })
                    }
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                      selected ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <span>{MODULES[mk].label}</span>
                    <span className={`text-xs px-1.5 py-0.5 rounded-full ${selected ? 'bg-white/20' : 'bg-slate-200'}`}>
                      {p.counts.valid}/{p.counts.total}
                    </span>
                    {p.counts.invalid > 0 && (
                      <span className={`text-xs px-1.5 py-0.5 rounded-full ${selected ? 'bg-rose-500/30' : 'bg-rose-100 text-rose-600'}`}>
                        {p.counts.invalid} issues
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Per-module previews */}
          {MODULE_ORDER.filter((mk) => previews[mk] && selectedModules.has(mk)).map((mk) => (
            <ModulePreviewCard
              key={mk}
              preview={previews[mk]!}
              hideSensitive={hideSensitive}
              onToggleAction={(rowNum, action) => toggleRowAction(mk, rowNum, action)}
            />
          ))}

          {/* Import approval */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sticky bottom-4 shadow-lg">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm text-slate-600">
                <ShieldCheck className="w-5 h-5 text-teal-600" />
                <span>
                  Ready to import {Array.from(selectedModules).length} module(s).
                  {testMode && ' Test mode: only first 5 rows will be imported.'}
                  {' '}Records will be assigned to your account.
                </span>
              </div>
              <button
                onClick={runImport}
                disabled={selectedModules.size === 0}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 text-white text-sm font-bold transition-colors"
              >
                <Upload className="w-4 h-4" /> Confirm & Import
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Phase: Importing */}
      {phase === 'importing' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-8">
          <div className="flex items-center gap-3 mb-6">
            <Loader2 className="w-6 h-6 text-teal-600 animate-spin" />
            <h3 className="font-bold text-slate-900">Importing in batches...</h3>
          </div>
          <div className="space-y-4">
            {MODULE_ORDER.filter((mk) => selectedModules.has(mk)).map((mk) => {
              const p = progress[mk];
              return (
                <div key={mk}>
                  <div className="flex items-center justify-between text-sm mb-1">
                    <span className="font-medium text-slate-700">{MODULES[mk].label}</span>
                    <span className="text-slate-400">{p ? `${p.done}/${p.total}` : 'Waiting...'}</span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        p?.phase === 'done' ? 'bg-emerald-500' : p?.phase === 'error' ? 'bg-rose-500' : 'bg-teal-500'
                      }`}
                      style={{ width: p ? `${(p.done / Math.max(p.total, 1)) * 100}%` : '0%' }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Phase: Results */}
      {phase === 'results' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center gap-3 mb-4">
              <CheckCircle2 className="w-6 h-6 text-emerald-500" />
              <h3 className="font-bold text-slate-900">Import Complete</h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {results.map((r) => (
                <div key={r.module} className="rounded-xl border border-slate-200 p-3">
                  <p className="text-xs font-medium text-slate-500">{MODULES[r.module].label}</p>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-lg font-bold text-emerald-600">{r.imported}</span>
                    <span className="text-xs text-slate-400">new</span>
                    {r.updated > 0 && <span className="text-sm text-amber-600">+{r.updated} upd</span>}
                    {r.skipped > 0 && <span className="text-sm text-slate-400">{r.skipped} skip</span>}
                  </div>
                  {r.errors.length > 0 && <span className="text-xs text-rose-500">{r.errors.length} errors</span>}
                </div>
              ))}
            </div>
          </div>

          {importErrors.length > 0 && (
            <div className="bg-white rounded-2xl border border-rose-200 p-5">
              <h4 className="font-semibold text-rose-700 mb-2">Import Errors ({importErrors.length})</h4>
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {importErrors.slice(0, 50).map((e, i) => (
                  <div key={i} className="flex items-start gap-2 text-sm text-rose-700 bg-rose-50 rounded-lg p-2">
                    <XCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    <span><strong>{MODULES[e.module].label}</strong> row {e.rowNumber}: {e.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-3">
            <button
              onClick={() => {
                setPhase('upload');
                setWorkbook(null);
                setPreviews({});
                setResults([]);
                setProgress({});
              }}
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium transition-colors"
            >
              <RefreshCw className="w-4 h-4" /> Import Another File
            </button>
            <button
              onClick={exportCRM}
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium transition-colors"
            >
              <FileDown className="w-4 h-4" /> Export CRM
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Sheet mapping card ----------

function SheetMappingCard({
  sheet,
  assignment,
  onModuleChange,
  onMappingChange,
}: {
  sheet: RawSheet;
  assignment: SheetAssignment;
  onModuleChange: (m: ModuleKey | null) => void;
  onMappingChange: (header: string, dbCol: string | '') => void;
}) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Table2 className="w-5 h-5 text-slate-400" />
          <h4 className="font-semibold text-slate-800">{sheet.name}</h4>
          <span className="text-xs text-slate-400">{sheet.rows.length} rows, {sheet.headers.length} cols</span>
        </div>
        <select
          value={assignment.module ?? ''}
          onChange={(e) => onModuleChange((e.target.value || null) as ModuleKey | null)}
          className="text-sm border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
        >
          <option value="">Skip this sheet</option>
          {MODULE_ORDER.map((mk) => (
            <option key={mk} value={mk}>{MODULES[mk].label}</option>
          ))}
        </select>
      </div>

      {assignment.module && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100">
                <th className="text-left py-2 px-2 text-xs font-semibold text-slate-400 uppercase">Excel Column</th>
                <th className="text-left py-2 px-2 text-xs font-semibold text-slate-400 uppercase">Maps To</th>
                <th className="text-left py-2 px-2 text-xs font-semibold text-slate-400 uppercase">Sample</th>
              </tr>
            </thead>
            <tbody>
              {sheet.headers.map((header) => {
                const mapped = assignment.mapping[header];
                const sample = sheet.rows[0]?.[header];
                return (
                  <tr key={header} className="border-b border-slate-50">
                    <td className="py-2 px-2 font-medium text-slate-700">{header}</td>
                    <td className="py-2 px-2">
                      <select
                        value={mapped ?? ''}
                        onChange={(e) => onMappingChange(header, e.target.value)}
                        className="text-xs border border-slate-200 rounded px-2 py-1 bg-white min-w-[140px]"
                      >
                        <option value="">— Skip —</option>
                        {MODULES[assignment.module!].columns.map((c) => (
                          <option key={c.dbColumn} value={c.dbColumn}>{c.label}{c.required ? ' *' : ''}</option>
                        ))}
                        {assignment.includeLinks &&
                          Object.values(MODULES[assignment.module!].customerLinkColumns ?? []).length > 0 && (
                            <>
                              <option value="_customer_phone">Link: Customer Mobile</option>
                              <option value="_customer_id">Link: Customer ID</option>
                              <option value="_policy_number">Link: Policy Number</option>
                            </>
                          )}
                      </select>
                    </td>
                    <td className="py-2 px-2 text-slate-400 text-xs truncate max-w-[120px]">
                      {sample !== null && sample !== undefined ? String(sample) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------- Module preview card ----------

function ModulePreviewCard({
  preview,
  hideSensitive,
  onToggleAction,
}: {
  preview: ModulePreview;
  hideSensitive: boolean;
  onToggleAction: (rowNumber: number, action: MappedRow['action']) => void;
}) {
  const moduleDef = MODULES[preview.module];
  const allCols = moduleDef.columns;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="flex items-center justify-between p-4 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <h4 className="font-semibold text-slate-800">{moduleDef.label}</h4>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600">{preview.counts.valid} valid</span>
            {preview.counts.invalid > 0 && <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-600">{preview.counts.invalid} issues</span>}
            {preview.counts.updates > 0 && <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-600">{preview.counts.updates} updates</span>}
            {preview.counts.duplicates > 0 && <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">{preview.counts.duplicates} dups</span>}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-slate-50">
              <th className="text-left py-2 px-2 font-semibold text-slate-400 uppercase">Row</th>
              <th className="text-left py-2 px-2 font-semibold text-slate-400 uppercase">Status</th>
              {allCols.filter(c => !c.sensitive || !hideSensitive).map((c) => (
                <th key={c.dbColumn} className="text-left py-2 px-2 font-semibold text-slate-400 uppercase whitespace-nowrap">
                  {c.label}{c.required ? ' *' : ''}
                </th>
              ))}
              <th className="text-left py-2 px-2 font-semibold text-slate-400 uppercase">Issues</th>
              <th className="text-left py-2 px-2 font-semibold text-slate-400 uppercase">Action</th>
            </tr>
          </thead>
          <tbody>
            {preview.rows.map((row) => (
              <tr key={row.rowNumber} className={`border-b border-slate-50 ${row.issues.length > 0 ? 'bg-rose-50/30' : ''}`}>
                <td className="py-2 px-2 text-slate-400">{row.rowNumber}</td>
                <td className="py-2 px-2">
                  {row.duplicateStatus === 'new' && <span className="text-emerald-600 font-medium">New</span>}
                  {row.duplicateStatus === 'existing_match' && <span className="text-amber-600 font-medium">Exists</span>}
                  {row.duplicateStatus === 'in_file_dup' && <span className="text-slate-400 font-medium">Dup in file</span>}
                </td>
                {allCols.filter(c => !c.sensitive || !hideSensitive).map((c) => {
                  const v = row.values[c.dbColumn];
                  return (
                    <td key={c.dbColumn} className="py-2 px-2 text-slate-600 truncate max-w-[100px]">
                      {v === null || v === undefined ? <span className="text-slate-300">—</span> : String(v)}
                    </td>
                  );
                })}
                <td className="py-2 px-2">
                  {row.issues.length > 0 ? (
                    <div className="space-y-0.5">
                      {row.issues.map((iss, i) => (
                        <div key={i} className="text-rose-500 text-[11px]">{iss.column}: {iss.message}</div>
                      ))}
                    </div>
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  )}
                </td>
                <td className="py-2 px-2">
                  <select
                    value={row.action}
                    onChange={(e) => onToggleAction(row.rowNumber, e.target.value as MappedRow['action'])}
                    className="text-xs border border-slate-200 rounded px-1.5 py-1 bg-white"
                  >
                    <option value="import">Import</option>
                    <option value="update">Update</option>
                    <option value="skip">Skip</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
