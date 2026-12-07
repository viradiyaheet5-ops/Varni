import * as XLSX from 'xlsx';

// Client-side CSV/XLSX export for any flat record set (bulk/filtered exports).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FlatRow = Record<string, any>;

function applyCsvCells(cells: (string | number | null)[]): string {
  return cells
    .map((c) => {
      const s = c === null || c === undefined ? '' : String(c);
      if (/[",\n\r;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    })
    .join(',');
}

function downloadBlob(content: string, fileName: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// rows -> csv (with Excel-safe BOM) or xlsx, downloaded directly
export function exportRows(rows: FlatRow[], headers: string[], baseName: string, format: 'csv' | 'xlsx'): void {
  if (rows.length === 0) return;
  if (format === 'csv') {
    const lines = [applyCsvCells(headers)];
    for (const r of rows) {
      lines.push(applyCsvCells(headers.map((h) => (r[h] === null || r[h] === undefined ? '' : r[h]))));
    }
    downloadBlob('\uFEFF' + lines.join('\r\n'), `${baseName}.csv`, 'text/csv;charset=utf-8');
  } else {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows, { header: headers });
    XLSX.utils.book_append_sheet(wb, ws, baseName.slice(0, 31));
    XLSX.writeFile(wb, `${baseName}.xlsx`);
  }
}
