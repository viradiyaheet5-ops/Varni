import Papa from 'papaparse';
import type { RawSheet } from './engine';

export interface CsvParseResult {
  sheet: RawSheet;
  delimiter: string;
  encoding: string;
  hadBom: boolean;
}

// Byte-order-mark strip
function stripBom(text: string): { text: string; hadBom: boolean } {
  if (text.charCodeAt(0) === 0xfeff) {
    return { text: text.slice(1), hadBom: true };
  }
  return { text, hadBom: false };
}

// Detect the delimiter by counting candidate occurrences outside quotes
export function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 5).join('\n');
  const candidates = [',', ';', '\t', '|'];
  let best = ',';
  let bestScore = -1;
  for (const d of candidates) {
    const parsed = Papa.parse<string[]>(sample, { delimiter: d, skipEmptyLines: true });
    const rows = parsed.data;
    if (rows.length === 0) continue;
    // best delimiter = most consistent column count across rows
    const widths = rows.map((r) => r.length);
    const first = widths[0];
    const consistent = widths.every((w) => Math.abs(w - first) <= 1);
    const score = (consistent ? 1000 : 0) + first;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

// Parse CSV text into a RawSheet compatible with the Excel engine
export function parseCsvText(text: string, name = 'CSV'): CsvParseResult {
  const { text: clean, hadBom } = stripBom(text);
  const delimiter = detectDelimiter(clean);
  const parsed = Papa.parse<string[]>(clean, {
    delimiter,
    skipEmptyLines: 'greedy',
  });

  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    throw new Error(parsed.errors[0]?.message || 'Could not parse the CSV file.');
  }

  const matrix = parsed.data;
  if (matrix.length === 0) {
    return {
      sheet: { name, headers: [], rows: [] },
      delimiter,
      encoding: 'UTF-8',
      hadBom,
    };
  }

  // header row = first row with >= 2 non-empty cells
  let headerIdx = 0;
  for (let i = 0; i < Math.min(matrix.length, 10); i++) {
    const filled = (matrix[i] ?? []).filter((c) => c !== null && c !== '' && String(c).trim() !== '').length;
    if (filled >= 2) {
      headerIdx = i;
      break;
    }
  }

  const rawHeaders = matrix[headerIdx] ?? [];
  const headers = rawHeaders.map((h, i) => {
    const s = String(h ?? '').trim();
    return s || `Column ${i + 1}`;
  });

  const rows: Record<string, unknown>[] = [];
  for (let i = headerIdx + 1; i < matrix.length; i++) {
    const arr = matrix[i] ?? [];
    const obj: Record<string, unknown> = {};
    let hasValue = false;
    headers.forEach((h, ci) => {
      let v: unknown = arr[ci] ?? null;
      if (typeof v === 'string') {
        v = v.trim() === '' ? null : v;
      }
      if (v !== null && v !== '') hasValue = true;
      obj[h] = v;
    });
    if (hasValue) rows.push(obj);
  }

  return {
    sheet: { name, headers, rows },
    delimiter,
    encoding: hadBom ? 'UTF-8 (BOM)' : 'UTF-8',
    hadBom,
  };
}

// Parse a CSV File (handles UTF-8 + BOM; Papa handles quotes, all line endings)
export async function parseCsvFile(file: File): Promise<CsvParseResult> {
  const buffer = await file.arrayBuffer();

  // decode UTF-8; fall back to windows-1252 for legacy exports
  let text: string;
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  const replacementRatio = (utf8.match(/\uFFFD/g) ?? []).length / Math.max(utf8.length, 1);
  if (replacementRatio > 0.01) {
    try {
      text = new TextDecoder('windows-1252').decode(buffer);
    } catch {
      text = utf8;
    }
  } else {
    text = utf8;
  }

  return parseCsvText(text, file.name);
}

export function isCsvFile(file: File): boolean {
  const name = file.name.toLowerCase();
  return name.endsWith('.csv') || name.endsWith('.txt') || file.type === 'text/csv' || file.type === 'text/plain';
}

export function isExcelFile(file: File): boolean {
  const name = file.name.toLowerCase();
  return (
    name.endsWith('.xlsx') ||
    name.endsWith('.xls') ||
    file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    file.type === 'application/vnd.ms-excel'
  );
}
