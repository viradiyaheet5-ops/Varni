import { useState, useCallback, useRef, useEffect } from 'react';
import {
  FileSpreadsheet, Upload, ArrowRight, ArrowLeft, CheckCircle2, XCircle, AlertTriangle,
  Download, Loader2, Table2, RefreshCw, ShieldCheck, Lock, Eye, EyeOff, FileDown,
  Save, Trash2, Pencil, History, Search, Plus,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import Papa from 'papaparse';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { MODULES, MODULE_ORDER, type ModuleKey } from '@/lib/migration/columns';
import {
  scanWorkbook, guessMapping, guessModuleFromHeaders, mapRows, markWarnings,
  type ScannedWorkbook, type RawSheet, type HeaderMapping, type ModulePreview, type MappedRow,
} from '@/lib/migration/engine';
import { parseCsvFile, isCsvFile, isExcelFile } from '@/lib/migration/csv';
import {
  fetchExistingKeys, matchExistingDuplicates, runModuleImport, runRenewalFormatImport,
  startImportJob, completeImportJob, fetchImportHistory, logImportHistory, buildInvalidRowsExport,
  type ImportProgress, type ModuleImportResult, type ImportJobRecord, type RenewalFormatOptions,
} from '@/lib/migration/importer';
import { fetchTemplates, saveTemplate, deleteTemplate, type MappingTemplate } from '@/lib/migration/templates';
import { fetchCustomFields, createCustomField, type CustomFieldDef, type CustomFieldModule, type CustomFieldType } from '@/lib/migration/customFields';
import { exportEntity, downloadImportTemplate, type ExportEntity, type ExportFilters } from '@/lib/migration/export';
import ModalForm, { inputClass, FormField } from '@/components/ModalForm';

type Phase = 'upload' | 'mapping' | 'preview' | 'importing' | 'results';
type Tab = 'import' | 'export' | 'history';

interface SheetAssignment {
  sheetName: string;
  module: ModuleKey | null;
  mapping: HeaderMapping;
  includeLinks: boolean;
}

const ACCEPT = '.csv,.xlsx,.xls,.txt,text/csv,text/plain,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export default function ExcelMigration() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('import');
  const [phase, setPhase] = useState<Phase>('upload');
  const [workbook, setWorkbook] = useState<ScannedWorkbook | null>(null);
  const [fileKind, setFileKind] = useState<'excel' | 'csv' | null>(null);
  const [csvInfo, setCsvInfo] = useState<{ delimiter: string } | null>(null);
  const [assignments, setAssignments] = useState<Record<string, SheetAssignment>>({});
  const [previews, setPreviews] = useState<Partial<Record<ModuleKey, ModulePreview>>>({});
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [testMode, setTestMode] = useState(false);
  const [selectedModules, setSelectedModules] = useState<Set<ModuleKey>>(new Set());
  const [progress, setProgress] = useState<Record<string, ImportProgress>>({});
  const [results, setResults] = useState<ModuleImportResult[]>([]);
  const [importErrors, setImportErrors] = useState<{ module: ModuleKey; rowNumber: number; message: string }[]>([]);
  const [duplicateAction, setDuplicateAction] = useState<RenewalFormatOptions>({ duplicateAction: 'update', policyDuplicateAction: 'update' });
  const [templates, setTemplates] = useState<MappingTemplate[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [customFields, setCustomFields] = useState<CustomFieldDef[]>([]);
  const [customFieldTarget, setCustomFieldTarget] = useState<{ sheet: string; header: string } | null>(null);
  const [hideSensitive, setHideSensitive] = useState(true);
  const [jobId, setJobId] = useState<string | null>(null);
  const [history, setHistory] = useState<ImportJobRecord[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isRenewalFormat = useCallback(() => Object.values(assignments).some((a) => a.module === 'renewal_format'), [assignments]);

  const loadHistory = useCallback(async () => {
    const h = await fetchImportHistory();
    setHistory(h);
  }, []);

  useEffect(() => {
    fetchTemplates().then(setTemplates);
    fetchCustomFields().then(setCustomFields);
    loadHistory();
  }, [loadHistory]);

  // ---------- upload ----------

  const handleFile = useCallback(async (file: File) => {
    setError(null);
    setFileName(file.name);
    setFileSize(file.size);
    setFileKind(null);
    setCsvInfo(null);

    try {
      if (isCsvFile(file)) {
        const { sheet, delimiter } = await parseCsvFile(file);
        if (sheet.rows.length === 0) {
          setError('This CSV file has no readable rows. Check that it contains a header row and data.');
          return;
        }
        setFileKind('csv');
        setCsvInfo({ delimiter });
        setWorkbook({ sheets: [sheet], guessedModule: { [sheet.name]: guessModuleFromHeaders(sheet.headers) } });
        const guess = guessModuleFromHeaders(sheet.headers);
        setAssignments({
          [sheet.name]: {
            sheetName: sheet.name,
            module: guess,
            mapping: guess ? guessMapping(sheet, guess, 'primary') : {},
            includeLinks: false,
          },
        });
        setPhase('mapping');
      } else if (isExcelFile(file)) {
        const buffer = await file.arrayBuffer();
        const wb = scanWorkbook(buffer);
        if (wb.sheets.length === 0 || wb.sheets.every((s) => s.rows.length === 0)) {
          setError('No readable rows found in this workbook.');
          return;
        }
        setFileKind('excel');
        setWorkbook(wb);
        const newAssignments: Record<string, SheetAssignment> = {};
        for (const sheet of wb.sheets) {
          const guess = wb.guessedModule[sheet.name] ?? guessModuleFromHeaders(sheet.headers);
          newAssignments[sheet.name] = {
            sheetName: sheet.name,
            module: guess,
            mapping: guess ? guessMapping(sheet, guess, 'primary') : {},
            includeLinks: guess !== 'customers' && guess !== null,
          };
        }
        setAssignments(newAssignments);
        setPhase('mapping');
      } else {
        setError('Unsupported file type. Please upload a .csv, .xlsx or .xls file.');
      }
    } catch (e) {
      setError(`Could not read this file: ${(e as Error).message}. Make sure it is a valid CSV or Excel file.`);
    }
  }, []);

  // ---------- templates ----------

  const applyTemplate = useCallback((sheetName: string, tpl: MappingTemplate) => {
    setAssignments((prev) => ({ ...prev, [sheetName]: { ...prev[sheetName], module: tpl.module, mapping: { ...tpl.mapping } } }));
  }, []);

  const persistTemplate = useCallback(async (sheetName: string) => {
    const a = assignments[sheetName];
    if (!a?.module) return;
    const name = templateName.trim() || `${MODULES[a.module].label} ${new Date().toLocaleDateString()}`;
    const tpl = await saveTemplate(name, a.module, a.mapping);
    if (tpl) {
      setTemplates((prev) => [tpl, ...prev]);
      setTemplateName('');
    } else {
      setError('Could not save the mapping template.');
    }
  }, [assignments, templateName]);

  const removeTemplate = useCallback(async (id: string) => {
    if (await deleteTemplate(id)) setTemplates((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // ---------- custom fields ----------

  const handleCreateCustomField = useCallback(async (
    sheet: string, header: string, moduleName: CustomFieldModule, fieldType: CustomFieldType, options: string[],
  ) => {
    const { mappingValue, error: err } = await (async () => {
      const existing = customFields.find((f) => f.module === moduleName && f.name.toLowerCase() === header.trim().toLowerCase());
      if (existing) return { mappingValue: `_custom:${existing.name}`, error: null };
      const { field, error } = await createCustomField(moduleName, header.trim(), fieldType, options);
      if (error || !field) return { mappingValue: '', error: error ?? 'Unknown error' };
      setCustomFields((prev) => [...prev, field]);
      return { mappingValue: `_custom:${field.name}`, error: null };
    })();
    if (err) { setError(err); return; }
    setAssignments((prev) => ({ ...prev, [sheet]: { ...prev[sheet], mapping: { ...prev[sheet].mapping, [header]: mappingValue } } }));
    setCustomFieldTarget(null);
  }, [customFields]);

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
      markWarnings(rows, a.mapping, a.module);
      if (testMode && rows.length > 5) rows = rows.slice(0, 5);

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

    try {
      const existing = await fetchExistingKeys();
      for (const mk of Object.keys(newPreviews) as ModuleKey[]) {
        if (mk === 'renewal_format') {
          // dual rows: match customers by phone/name and policies by number+insurer
          const p = newPreviews[mk]!;
          for (const row of p.rows) {
            const phone = typeof row.values['phone'] === 'string' ? (row.values['phone'] as string) : null;
            const name = String(row.values['first_name'] ?? '').trim().toLowerCase();
            const custId = phone ? existing.customerPhones.get(phone) : name ? existing.customerNames.get(name) : undefined;
            const polNum = String(row.values['policy_number'] ?? '').replace(/\s+/g, '').toUpperCase();
            const insurer = String(row.values['insurer'] ?? '').trim().toUpperCase();
            const polId = polNum && insurer ? existing.policyNumbers.get(`${polNum}|${insurer}`) : undefined;
            if (custId || polId) {
              row.duplicateStatus = 'existing_match';
              if (row.action === 'import') row.action = 'update';
            }
          }
          p.counts.duplicates = p.rows.filter((r) => r.duplicateStatus === 'existing_match').length;
          p.counts.updates = p.counts.duplicates;
        } else {
          matchExistingDuplicates(newPreviews[mk]!, existing);
          const p = newPreviews[mk]!;
          p.counts.duplicates = p.rows.filter((r) => r.duplicateStatus !== 'new').length;
          p.counts.updates = p.rows.filter((r) => r.action === 'update').length;
        }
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
    const startedJobId = await startImportJob(fileName, fileSize);
    setJobId(startedJobId);

    const allResults: ModuleImportResult[] = [];
    const allErrors: { module: ModuleKey; rowNumber: number; message: string }[] = [];
    let interrupted = false;

    try {
      const existing = await fetchExistingKeys();
      const resolvedLinks = new Map<number, { customerId?: string; policyId?: string }>();

      // customers first (plain module)
      const customerPreview = previews['customers'];
      if (customerPreview && selectedModules.has('customers')) {
        const custResult = await runModuleImport('customers', customerPreview, resolvedLinks, (p) => setProgress((prev) => ({ ...prev, customers: p })));
        allResults.push(custResult);
        allErrors.push(...custResult.errors);
      }

      // renewal_format dual import (customer + policy per row)
      const renewalPreview = previews['renewal_format'];
      if (renewalPreview && selectedModules.has('renewal_format')) {
        const res = await runRenewalFormatImport(renewalPreview, existing, duplicateAction, (p) => setProgress((prev) => ({ ...prev, renewal_format: p })));
        allResults.push(res);
        allErrors.push(...res.errors);
      }

      // policies after customers so links resolve to real IDs
      const policyPreview = previews['policies'];
      if (policyPreview && selectedModules.has('policies')) {
        const { data } = await supabase.from('customers').select('id, phone');
        const customerPhoneMap = new Map<string, string>();
        for (const c of (data ?? []) as { id: string; phone: string }[]) customerPhoneMap.set(c.phone.replace(/\D/g, ''), c.id);
        const links = new Map<number, { customerId?: string }>();
        for (const row of policyPreview.rows) {
          const phone = row.values['_customer_phone'] as string | undefined;
          const cid = phone ? customerPhoneMap.get(phone.replace(/\D/g, '')) : undefined;
          if (cid) links.set(row.rowNumber, { customerId: cid });
        }
        const polResult = await runModuleImport('policies', policyPreview, links as Map<number, { customerId?: string; policyId?: string }>, (p) => setProgress((prev) => ({ ...prev, policies: p })));
        allResults.push(polResult);
        allErrors.push(...polResult.errors);
      }

      // remaining modules
      for (const mk of MODULE_ORDER) {
        if (mk === 'customers' || mk === 'policies' || mk === 'renewal_format') continue;
        if (!selectedModules.has(mk)) continue;
        const p = previews[mk];
        if (!p) continue;
        const result = await runModuleImport(mk, p, resolvedLinks, (prog) => setProgress((prev) => ({ ...prev, [mk]: prog })));
        allResults.push(result);
        allErrors.push(...result.errors);
      }
    } catch (e) {
      interrupted = true;
      setError(`Import was interrupted: ${(e as Error).message}`);
    }

    setResults(allResults);
    setImportErrors(allErrors);
    await completeImportJob(startedJobId, interrupted ? 'interrupted' : allErrors.length > 0 ? 'completed' : 'completed', allResults);
    await logImportHistory(fileName, allResults, allErrors);
    await loadHistory();
    setPhase('results');
  }, [previews, selectedModules, fileName, fileSize, duplicateAction, loadHistory]);

  // ---------- exports ----------

  const [exportEntitySel, setExportEntitySel] = useState<ExportEntity>('combined');
  const [exportFormat, setExportFormat] = useState<'csv' | 'xlsx'>('xlsx');
  const [exportFilters, setExportFilters] = useState<ExportFilters>({});
  const [exportBusy, setExportBusy] = useState(false);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  const runExport = useCallback(async () => {
    setExportBusy(true);
    setExportMsg(null);
    const res = await exportEntity(exportEntitySel, exportFormat, exportFilters);
    setExportBusy(false);
    if (!res.ok) setExportMsg(res.error);
    else setExportMsg(`Exported ${res.count} records.`);
  }, [exportEntitySel, exportFormat, exportFilters]);

  // ---------- download invalid rows ----------

  const downloadInvalidRows = useCallback(() => {
    const rows = buildInvalidRowsExport(previews);
    if (rows.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Problem Rows');
    XLSX.writeFile(wb, `import_problems_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }, [previews]);

  // ---------- assignment updates ----------

  const updateAssignment = useCallback((sheetName: string, module: ModuleKey | null) => {
    setAssignments((prev) => {
      const sheet = workbook?.sheets.find((s) => s.name === sheetName);
      const next = { ...prev[sheetName], module };
      if (module && sheet) {
        next.mapping = guessMapping(sheet, module, 'primary');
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

  const editRowValue = useCallback((module: ModuleKey, rowNumber: number, field: string, value: string) => {
    setPreviews((prev) => {
      const p = prev[module];
      if (!p) return prev;
      const rows = p.rows.map((r) => {
        if (r.rowNumber !== rowNumber) return r;
        const values = { ...r.values, [field]: value === '' ? null : value };
        const issues = r.issues.filter((i) => i.column !== MODULES[module].columns.find((c) => c.dbColumn === field)?.label);
        return { ...r, values, issues };
      });
      return { ...prev, [module]: { ...p, rows } };
    });
  }, []);

  // ===================================================== render

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5 text-teal-600" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Excel Migration</h2>
              <p className="text-sm text-slate-500">Import from CSV/Excel, export your CRM, and review past imports.</p>
            </div>
          </div>
          <div className="flex gap-1 bg-slate-100 rounded-lg p-1">
            {(['import', 'export', 'history'] as Tab[]).map((t) => (
              <button key={t} onClick={() => setTab(t)}
                className={`px-3 py-1.5 rounded-md text-sm font-medium capitalize transition-colors ${tab === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                {t}
              </button>
            ))}
          </div>
        </div>

        {tab === 'import' && (
          <div className="flex items-center gap-1 mt-4 text-xs flex-wrap">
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
        )}
      </div>

      {error && (
        <div className="flex items-center gap-2.5 bg-rose-50 border border-rose-200 rounded-xl p-3 text-sm text-rose-700">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {tab === 'import' && phase === 'upload' && (
        <UploadStep onFile={handleFile} accept={ACCEPT} fileInputRef={fileInputRef} />
      )}

      {tab === 'import' && phase === 'mapping' && workbook && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
              <div>
                <h3 className="font-bold text-slate-900">Column Mapping</h3>
                <p className="text-sm text-slate-500">
                  {fileName} — {fileKind === 'csv' ? `CSV (${csvInfo?.delimiter === '\t' ? 'tab' : csvInfo?.delimiter === ';' ? 'semicolon' : 'comma'}-separated)` : 'Excel workbook'}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-slate-600">
                  <input type="checkbox" checked={testMode} onChange={(e) => setTestMode(e.target.checked)} className="rounded border-slate-300" />
                  Test mode (first 5 rows)
                </label>
                <button onClick={generatePreviews} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-sm font-medium transition-colors">
                  Generate Preview <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {workbook.sheets.map((sheet) => {
            const a = assignments[sheet.name];
            if (!a) return null;
            return (
              <div key={sheet.name} className="bg-white rounded-2xl border border-slate-200 p-5">
                <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Table2 className="w-5 h-5 text-slate-400" />
                    <h4 className="font-semibold text-slate-800">{sheet.name}</h4>
                    <span className="text-xs text-slate-400">{sheet.rows.length} rows, {sheet.headers.length} columns</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={a.module ?? ''}
                      onChange={(e) => updateAssignment(sheet.name, (e.target.value || null) as ModuleKey | null)}
                      className="text-sm border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
                    >
                      <option value="">Skip this sheet</option>
                      {MODULE_ORDER.map((mk) => <option key={mk} value={mk}>{MODULES[mk].label}</option>)}
                    </select>
                  </div>
                </div>

                {a.module && (
                  <>
                    {templates.length > 0 && (
                      <div className="flex items-center gap-2 mb-3 flex-wrap">
                        <Save className="w-4 h-4 text-slate-400" />
                        <select
                          onChange={(e) => { const tpl = templates.find((t) => t.id === e.target.value); if (tpl) applyTemplate(sheet.name, tpl); }}
                          defaultValue=""
                          className="text-xs border border-slate-200 rounded px-2 py-1 bg-white"
                        >
                          <option value="">Apply saved template…</option>
                          {templates.filter((t) => t.module === a.module).map((t) => (
                            <option key={t.id} value={t.id}>{t.name}</option>
                          ))}
                        </select>
                        <input
                          value={templateName}
                          onChange={(e) => setTemplateName(e.target.value)}
                          placeholder="Template name to save"
                          className="text-xs border border-slate-200 rounded px-2 py-1 w-40"
                        />
                        <button onClick={() => persistTemplate(sheet.name)} className="text-xs px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-600">
                          Save current mapping
                        </button>
                      </div>
                    )}

                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-slate-100">
                            <th className="text-left py-2 px-2 text-xs font-semibold text-slate-400 uppercase">Source Column</th>
                            <th className="text-left py-2 px-2 text-xs font-semibold text-slate-400 uppercase">Maps To</th>
                            <th className="text-left py-2 px-2 text-xs font-semibold text-slate-400 uppercase">Sample</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sheet.headers.map((header) => {
                            const mapped = a.mapping[header];
                            const isCustom = typeof mapped === 'string' && mapped.startsWith('_custom:');
                            const isPreserve = mapped === '_preserve';
                            const sample = sheet.rows[0]?.[header];
                            return (
                              <tr key={header} className="border-b border-slate-50">
                                <td className="py-2 px-2 font-medium text-slate-700">
                                  {header}
                                  {(isPreserve || isCustom) && (
                                    <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full bg-teal-50 text-teal-700 align-middle">
                                      {isPreserve ? 'preserved' : 'custom field'}
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-2">
                                  <select
                                    value={mapped ?? ''}
                                    onChange={(e) => updateMapping(sheet.name, header, e.target.value)}
                                    className="text-xs border border-slate-200 rounded px-2 py-1 bg-white min-w-[160px]"
                                  >
                                    <option value="">— Skip —</option>
                                    <option value="_preserve">Preserve original value</option>
                                    <option value="_custom:">+ Create custom field…</option>
                                    {MODULES[a.module!].columns.map((c) => (
                                      <option key={c.dbColumn} value={c.dbColumn}>{c.label}{c.required ? ' *' : ''}</option>
                                    ))}
                                    {customFields
                                      .filter((f) => (a.module === 'policies' ? f.module === 'policy' : f.module === 'customer'))
                                      .map((f) => <option key={f.id} value={`_custom:${f.name}`}>Custom: {f.name}</option>)}
                                  </select>
                                </td>
                                <td className="py-2 px-2 text-slate-400 text-xs truncate max-w-[140px]">
                                  {sample !== null && sample !== undefined ? String(sample) : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'import' && phase === 'preview' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
              <div>
                <h3 className="font-bold text-slate-900">Preview & Validation</h3>
                <p className="text-sm text-slate-500">Review the parsed records, fix issues, then import.</p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button onClick={() => setPhase('mapping')} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium">
                  <ArrowLeft className="w-4 h-4" /> Back
                </button>
                <button onClick={downloadInvalidRows} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 text-sm font-medium">
                  <Download className="w-4 h-4" /> Problem Rows
                </button>
                <button onClick={() => setHideSensitive(!hideSensitive)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium">
                  {hideSensitive ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  KYC
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 mb-4">
              {MODULE_ORDER.filter((mk) => previews[mk]).map((mk) => {
                const p = previews[mk]!;
                const selected = selectedModules.has(mk);
                return (
                  <button key={mk}
                    onClick={() => setSelectedModules((prev) => { const next = new Set(prev); if (next.has(mk)) next.delete(mk); else next.add(mk); return next; })}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${selected ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                    <span>{mk === 'renewal_format' ? 'Customer + Policy' : MODULES[mk].label}</span>
                    <span className={`text-xs px-1.5 py-0.5 rounded-full ${selected ? 'bg-white/20' : 'bg-slate-200'}`}>{p.counts.valid}/{p.counts.total}</span>
                    {p.counts.invalid > 0 && <span className={`text-xs px-1.5 py-0.5 rounded-full ${selected ? 'bg-rose-500/30' : 'bg-rose-100 text-rose-600'}`}>{p.counts.invalid} invalid</span>}
                    {p.counts.duplicates > 0 && <span className={`text-xs px-1.5 py-0.5 rounded-full ${selected ? 'bg-amber-500/30' : 'bg-amber-100 text-amber-600'}`}>{p.counts.duplicates} existing</span>}
                  </button>
                );
              })}
            </div>

            {isRenewalFormat() && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 p-3 bg-slate-50 rounded-xl">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">When customer already exists</label>
                  <select value={duplicateAction.duplicateAction} onChange={(e) => setDuplicateAction((p) => ({ ...p, duplicateAction: e.target.value as RenewalFormatOptions['duplicateAction'] }))} className={inputClass}>
                    <option value="update">Update the existing customer</option>
                    <option value="skip">Skip (keep existing)</option>
                    <option value="new">Import as a new customer</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">When policy already exists</label>
                  <select value={duplicateAction.policyDuplicateAction} onChange={(e) => setDuplicateAction((p) => ({ ...p, policyDuplicateAction: e.target.value as RenewalFormatOptions['policyDuplicateAction'] }))} className={inputClass}>
                    <option value="update">Update the existing policy</option>
                    <option value="skip">Skip (keep existing)</option>
                    <option value="new">Import as a new policy</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {MODULE_ORDER.filter((mk) => previews[mk] && selectedModules.has(mk)).map((mk) => (
            <PreviewCard
              key={mk}
              preview={previews[mk]!}
              hideSensitive={hideSensitive}
              onToggleAction={(rn, act) => toggleRowAction(mk, rn, act)}
              onEditValue={(rn, f, v) => editRowValue(mk, rn, f, v)}
            />
          ))}

          <div className="bg-white rounded-2xl border border-slate-200 p-5 sticky bottom-4 shadow-lg">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2 text-sm text-slate-600">
                <ShieldCheck className="w-5 h-5 text-teal-600" />
                <span>
                  {(() => {
                    const valid = Array.from(selectedModules).reduce((n, mk) => n + (previews[mk]?.rows.filter((r) => r.action !== 'skip').length ?? 0), 0);
                    return valid > 0 ? `${valid} record(s) ready to import. Records will be assigned to your account.` : 'No records selected — mark rows to include, or go back to mapping.';
                  })()}
                </span>
              </div>
              <button
                onClick={runImport}
                disabled={Array.from(selectedModules).every((mk) => (previews[mk]?.rows.filter((r) => r.action !== 'skip').length ?? 0) === 0)}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 text-white text-sm font-bold transition-colors"
              >
                <Upload className="w-4 h-4" /> Confirm & Import
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'import' && phase === 'importing' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-8">
          <div className="flex items-center gap-3 mb-6">
            <Loader2 className="w-6 h-6 text-teal-600 animate-spin" />
            <h3 className="font-bold text-slate-900">Importing in batches…</h3>
          </div>
          <div className="space-y-4">
            {MODULE_ORDER.filter((mk) => selectedModules.has(mk)).map((mk) => {
              const p = progress[mk];
              return (
                <div key={mk}>
                  <div className="flex items-center justify-between text-sm mb-1">
                    <span className="font-medium text-slate-700">{mk === 'renewal_format' ? 'Customer + Policy' : MODULES[mk].label}</span>
                    <span className="text-slate-400">{p ? `${p.done}/${p.total}` : 'Waiting…'}</span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full transition-all ${p?.phase === 'done' ? 'bg-emerald-500' : p?.phase === 'error' ? 'bg-rose-500' : 'bg-teal-500'}`}
                      style={{ width: p ? `${(p.done / Math.max(p.total, 1)) * 100}%` : '0%' }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'import' && phase === 'results' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center gap-3 mb-4">
              <CheckCircle2 className="w-6 h-6 text-emerald-500" />
              <h3 className="font-bold text-slate-900">Import Complete</h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {results.map((r) => (
                <div key={r.module} className="rounded-xl border border-slate-200 p-3">
                  <p className="text-xs font-medium text-slate-500">{r.module === 'renewal_format' ? 'Customer + Policy' : MODULES[r.module].label}</p>
                  <div className="flex items-baseline gap-2 mt-1 flex-wrap">
                    <span className="text-lg font-bold text-emerald-600">{r.imported}</span>
                    <span className="text-xs text-slate-400">new</span>
                    {r.updated > 0 && <span className="text-sm text-amber-600">{r.updated} updated</span>}
                    {r.skipped > 0 && <span className="text-sm text-slate-400">{r.skipped} skipped</span>}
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
                    <span><strong>Row {e.rowNumber}</strong> ({e.module === 'renewal_format' ? 'Customer + Policy' : MODULES[e.module].label}): {e.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-3 flex-wrap">
            <button onClick={() => { setPhase('upload'); setWorkbook(null); setPreviews({}); setResults([]); setProgress({}); }}
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium">
              <RefreshCw className="w-4 h-4" /> Import Another File
            </button>
          </div>
        </div>
      )}

      {tab === 'export' && (
        <ExportPanel
          entity={exportEntitySel} setEntity={setExportEntitySel}
          format={exportFormat} setFormat={setExportFormat}
          filters={exportFilters} setFilters={setExportFilters}
          busy={exportBusy} msg={exportMsg}
          onExport={runExport}
          onTemplate={(e, f) => downloadImportTemplate(e, f)}
        />
      )}

      {tab === 'history' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h3 className="font-bold text-slate-900 mb-4">Import History</h3>
          {history.length === 0 ? (
            <p className="text-sm text-slate-400">No imports yet. Completed imports appear here with timestamps and results.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-xs font-semibold text-slate-400 uppercase">
                    <th className="py-2 px-2">File</th><th className="py-2 px-2">Status</th>
                    <th className="py-2 px-2">New</th><th className="py-2 px-2">Updated</th>
                    <th className="py-2 px-2">Skipped</th><th className="py-2 px-2">Errors</th>
                    <th className="py-2 px-2">When</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h) => (
                    <tr key={h.id} className="border-b border-slate-50">
                      <td className="py-2 px-2 font-medium text-slate-700 max-w-[180px] truncate">{h.file_name}</td>
                      <td className="py-2 px-2">
                        <span className={`text-xs px-2 py-0.5 rounded-full ${
                          h.status === 'completed' ? 'bg-emerald-50 text-emerald-600' :
                          h.status === 'failed' ? 'bg-rose-50 text-rose-600' :
                          h.status === 'interrupted' ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-500'}`}>
                          {h.status}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-emerald-600 font-medium">{h.imported_count}</td>
                      <td className="py-2 px-2 text-amber-600">{h.updated_count}</td>
                      <td className="py-2 px-2 text-slate-400">{h.skipped_count}</td>
                      <td className="py-2 px-2 text-rose-500">{h.error_count}</td>
                      <td className="py-2 px-2 text-slate-400 text-xs">{new Date(h.started_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {customFieldTarget && (
        <CustomFieldModal
          header={customFieldTarget.header}
          existing={customFields}
          onClose={() => setCustomFieldTarget(null)}
          onCreate={handleCreateCustomField.bind(null, customFieldTarget.sheet, customFieldTarget.header)}
        />
      )}
    </div>
  );
}

// ================= steps =================

function UploadStep({ onFile, accept, fileInputRef }: {
  onFile: (f: File) => void;
  accept: string;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [dragOver, setDragOver] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const tryFile = (file: File | undefined) => {
    if (!file) return;
    const ok = /\.(csv|xlsx|xls|txt)$/i.test(file.name);
    if (!ok) {
      setLocalError(`"${file.name}" is not a supported file type. Upload a .csv, .xlsx or .xls file.`);
      return;
    }
    setLocalError(null);
    onFile(file);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
      <div
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); tryFile(e.dataTransfer.files[0]); }}
        className={`border-2 border-dashed rounded-xl p-10 sm:p-12 text-center cursor-pointer transition-colors ${dragOver ? 'border-teal-500 bg-teal-50/50' : 'border-slate-300 hover:border-teal-400 hover:bg-teal-50/30'}`}
      >
        <Upload className="w-10 h-10 text-slate-400 mx-auto mb-3" />
        <p className="text-slate-700 font-medium">Drop your file here or click to browse</p>
        <p className="text-slate-400 text-sm mt-1">CSV, XLSX and XLS — all sheets are scanned automatically. Gujarati and English text supported.</p>
      </div>
      <input ref={fileInputRef as React.RefObject<HTMLInputElement>} type="file" accept={accept} className="hidden"
        onChange={(e) => tryFile(e.target.files?.[0])} />
      {localError && (
        <div className="mt-4 flex items-center gap-2 bg-rose-50 border border-rose-200 rounded-xl p-3 text-sm text-rose-700">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" /> {localError}
        </div>
      )}

      <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Lock className="w-4 h-4" /> Imports respect your sign-in — records are assigned to your account only.
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400">Download templates:</span>
          {(['renewal_format', 'customers', 'policies'] as const).map((e) => (
            <button key={e} onClick={() => downloadImportTemplate(e, 'csv')}
              className="text-xs px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 capitalize">
              {e.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function PreviewCard({ preview, hideSensitive, onToggleAction, onEditValue }: {
  preview: ModulePreview;
  hideSensitive: boolean;
  onToggleAction: (rowNumber: number, action: MappedRow['action']) => void;
  onEditValue: (rowNumber: number, field: string, value: string) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'valid' | 'invalid' | 'dups'>('all');
  const [editing, setEditing] = useState<number | null>(null);
  const moduleDef = MODULES[preview.module];
  const cols = moduleDef.columns.filter((c) => !c.sensitive || !hideSensitive);

  const filtered = preview.rows.filter((r) => {
    if (filter === 'valid') return r.issues.length === 0;
    if (filter === 'invalid') return r.issues.length > 0;
    if (filter === 'dups') return r.duplicateStatus !== 'new';
    return true;
  });

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="flex items-center justify-between p-4 border-b border-slate-100 flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <h4 className="font-semibold text-slate-800">{preview.module === 'renewal_format' ? 'Customer + Policy' : moduleDef.label}</h4>
          <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600">{preview.counts.valid} valid</span>
          {preview.counts.invalid > 0 && <span className="text-xs px-2 py-0.5 rounded-full bg-rose-50 text-rose-600">{preview.counts.invalid} invalid</span>}
          {preview.counts.updates > 0 && <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-600">{preview.counts.updates} existing</span>}
        </div>
        <div className="flex items-center gap-2">
          <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className="text-xs border border-slate-200 rounded px-2 py-1">
            <option value="all">All rows</option><option value="valid">Valid only</option>
            <option value="invalid">Invalid only</option><option value="dups">Existing records</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-slate-50">
              <th className="text-left py-2 px-2 font-semibold text-slate-400 uppercase">Row</th>
              <th className="text-left py-2 px-2 font-semibold text-slate-400 uppercase">Status</th>
              {cols.map((c) => (
                <th key={c.dbColumn} className="text-left py-2 px-2 font-semibold text-slate-400 uppercase whitespace-nowrap">{c.label}{c.required ? ' *' : ''}</th>
              ))}
              <th className="text-left py-2 px-2 font-semibold text-slate-400 uppercase">Issues</th>
              <th className="text-left py-2 px-2 font-semibold text-slate-400 uppercase">Action</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => (
              <tr key={row.rowNumber} className={`border-b border-slate-50 ${row.issues.length > 0 ? 'bg-rose-50/30' : ''}`}>
                <td className="py-2 px-2 text-slate-400">{row.rowNumber}</td>
                <td className="py-2 px-2">
                  {row.duplicateStatus === 'new' && <span className="text-emerald-600 font-medium">New</span>}
                  {row.duplicateStatus === 'existing_match' && <span className="text-amber-600 font-medium">Exists</span>}
                  {row.duplicateStatus === 'in_file_dup' && <span className="text-slate-400 font-medium">Dup</span>}
                </td>
                {cols.map((c) => {
                  const v = row.values[c.dbColumn];
                  const isEditing = editing === row.rowNumber;
                  return (
                    <td key={c.dbColumn} className="py-2 px-2 text-slate-600 max-w-[110px]">
                      {isEditing ? (
                        <input
                          value={v === null || v === undefined ? '' : String(v)}
                          onChange={(e) => onEditValue(row.rowNumber, c.dbColumn, e.target.value)}
                          className="w-full border border-teal-300 rounded px-1 py-0.5 text-xs"
                        />
                      ) : (
                        <span className="block truncate" title={v === null || v === undefined ? '' : String(v)}>
                          {v === null || v === undefined ? <span className="text-slate-300">—</span> : String(v)}
                        </span>
                      )}
                    </td>
                  );
                })}
                <td className="py-2 px-2">
                  {row.issues.length > 0 ? (
                    <div className="space-y-0.5">
                      {row.issues.map((iss, i) => <div key={i} className="text-rose-500 text-[11px]">{iss.column}: {iss.message}</div>)}
                    </div>
                  ) : row.warnings.length > 0 ? (
                    <div className="space-y-0.5">
                      {row.warnings.map((w, i) => <div key={i} className="text-amber-500 text-[11px]">{w.message}</div>)}
                    </div>
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  )}
                </td>
                <td className="py-2 px-2">
                  <div className="flex items-center gap-1">
                    <select value={row.action} onChange={(e) => onToggleAction(row.rowNumber, e.target.value as MappedRow['action'])}
                      className="text-xs border border-slate-200 rounded px-1 py-1">
                      <option value="import">Import</option>
                      <option value="update">Update</option>
                      <option value="skip">Skip</option>
                    </select>
                    <button onClick={() => setEditing(editing === row.rowNumber ? null : row.rowNumber)}
                      className="p-1 rounded hover:bg-slate-100" title="Edit values inline">
                      <Pencil className={`w-3.5 h-3.5 ${editing === row.rowNumber ? 'text-teal-600' : 'text-slate-400'}`} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ExportPanel({ entity, setEntity, format, setFormat, filters, setFilters, busy, msg, onExport, onTemplate }: {
  entity: ExportEntity; setEntity: (e: ExportEntity) => void;
  format: 'csv' | 'xlsx'; setFormat: (f: 'csv' | 'xlsx') => void;
  filters: ExportFilters; setFilters: (f: ExportFilters) => void;
  busy: boolean; msg: string | null;
  onExport: () => void;
  onTemplate: (e: 'renewal_format' | 'customers' | 'policies' | 'vehicles' | 'claims', f: 'csv' | 'xlsx') => void;
}) {
  const [search, setSearch] = useState('');
  useEffect(() => setFilters({ ...filters, search }), [search]);
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h3 className="font-bold text-slate-900 mb-4">Export CRM Data</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField label="What to export">
            <select value={entity} onChange={(e) => setEntity(e.target.value as ExportEntity)} className={inputClass}>
              <option value="customers">Customers</option>
              <option value="policies">Policies (with HASTAK)</option>
              <option value="vehicles">Vehicles</option>
              <option value="claims">Claims</option>
              <option value="combined">Combined customer-policy report</option>
            </select>
          </FormField>
          <FormField label="Format">
            <div className="flex gap-2">
              {(['csv', 'xlsx'] as const).map((f) => (
                <button key={f} onClick={() => setFormat(f)}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-medium border transition-colors ${format === f ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'}`}>
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
          </FormField>
          <FormField label="Insurer contains">
            <input value={filters.insurer ?? ''} onChange={(e) => setFilters({ ...filters, insurer: e.target.value || undefined })} className={inputClass} placeholder="e.g. LIC" />
          </FormField>
          <FormField label="Policy type">
            <select value={filters.policyType ?? ''} onChange={(e) => setFilters({ ...filters, policyType: (e.target.value || undefined) as ExportFilters['policyType'] })} className={inputClass}>
              <option value="">All types</option>
              <option value="life">Life</option><option value="health">Health</option>
              <option value="motor">Motor</option><option value="general">General</option>
            </select>
          </FormField>
          <FormField label="HASTAK contains">
            <input value={filters.hastak ?? ''} onChange={(e) => setFilters({ ...filters, hastak: e.target.value || undefined })} className={inputClass} placeholder="referring agent" />
          </FormField>
          <FormField label="Search all fields">
            <input value={search} onChange={(e) => setSearch(e.target.value)} className={inputClass} placeholder="any text" />
          </FormField>
          <FormField label="Renewal due from">
            <input type="date" value={filters.renewalFrom ?? ''} onChange={(e) => setFilters({ ...filters, renewalFrom: e.target.value || undefined })} className={inputClass} />
          </FormField>
          <FormField label="Renewal due to">
            <input type="date" value={filters.renewalTo ?? ''} onChange={(e) => setFilters({ ...filters, renewalTo: e.target.value || undefined })} className={inputClass} />
          </FormField>
        </div>
        <div className="flex items-center justify-between mt-5 flex-wrap gap-3">
          <p className="text-xs text-slate-400">Sensitive KYC columns (PAN, Aadhaar) are never exported.</p>
          <button onClick={onExport} disabled={busy}
            className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 text-white text-sm font-bold">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
            {busy ? 'Exporting…' : `Export ${format.toUpperCase()}`}
          </button>
        </div>
        {msg && <p className={`mt-3 text-sm ${msg.startsWith('Exported') ? 'text-emerald-600' : 'text-rose-600'}`}>{msg}</p>}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h4 className="font-semibold text-slate-800 mb-1">Reusable Import Templates</h4>
        <p className="text-sm text-slate-500 mb-3">Blank workbooks with correct column headings for future imports.</p>
        <div className="flex flex-wrap gap-2">
          {(['customers', 'policies', 'vehicles', 'claims', 'renewal_format'] as const).map((e) => (
            <div key={e} className="flex items-center gap-1">
              <button onClick={() => onTemplate(e, 'csv')} className="text-xs px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 capitalize">
                {e.replace('_', ' ')} CSV
              </button>
              <button onClick={() => onTemplate(e, 'xlsx')} className="text-xs px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 capitalize">
                XLSX
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CustomFieldModal({ header, existing, onClose, onCreate }: {
  header: string;
  existing: CustomFieldDef[];
  onClose: () => void;
  onCreate: (module: CustomFieldModule, type: CustomFieldType, options: string[]) => void;
}) {
  const [moduleName, setModuleName] = useState<CustomFieldModule>('policy');
  const [fieldType, setFieldType] = useState<CustomFieldType>('text');
  const [optionsText, setOptionsText] = useState('');
  const [saving, setSaving] = useState(false);
  const dup = existing.some((f) => f.module === moduleName && f.name.toLowerCase() === header.trim().toLowerCase());

  return (
    <ModalForm title={`Create custom field "${header}"`} onClose={onClose}>
      <div className="p-5 space-y-4">
        <FormField label="Belongs to" required>
          <select value={moduleName} onChange={(e) => setModuleName(e.target.value as CustomFieldModule)} className={inputClass}>
            <option value="customer">Customer</option><option value="policy">Policy</option>
            <option value="vehicle">Vehicle</option><option value="claim">Claim</option>
          </select>
        </FormField>
        <FormField label="Field type" required>
          <select value={fieldType} onChange={(e) => setFieldType(e.target.value as CustomFieldType)} className={inputClass}>
            <option value="text">Text</option><option value="number">Number</option>
            <option value="decimal">Decimal</option><option value="date">Date</option>
            <option value="boolean">Yes/No</option><option value="dropdown">Dropdown</option>
          </select>
        </FormField>
        {fieldType === 'dropdown' && (
          <FormField label="Choices (one per line)" required>
            <textarea value={optionsText} onChange={(e) => setOptionsText(e.target.value)} rows={4} className={inputClass} placeholder={'Gold\nSilver\nBronze'} />
          </FormField>
        )}
        {dup && (
          <p className="text-sm text-amber-600 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" /> A field with this name already exists for this module — it will be reused.
          </p>
        )}
        <button
          onClick={async () => { setSaving(true); await onCreate(moduleName, fieldType, optionsText.split('\n').map((s) => s.trim()).filter(Boolean)); setSaving(false); }}
          disabled={saving}
          className="w-full py-3 rounded-xl bg-teal-600 text-white font-semibold text-sm hover:bg-teal-700 disabled:opacity-50">
          {saving ? 'Creating…' : 'Create Field & Map Column'}
        </button>
      </div>
    </ModalForm>
  );
}
