import { SheetRecord } from '../types';

/**
 * Escapes a single CSV field per RFC 4180 and guards against spreadsheet formula injection.
 */
function escapeCsvCell(value: string): string {
  let safe = (value ?? '').toString();
  // Guard against spreadsheet formula injection when exported CSV is opened in Excel
  if (/^[=+\-@\t\r]/.test(safe)) {
    safe = `'${safe}`;
  }
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Converts headers + records to UTF-8 BOM CSV string (preserves Myanmar Unicode cleanly in Excel).
 */
export function buildCsvContent(headers: string[], records: SheetRecord[]): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = records.map((rec) =>
    headers.map((h) => escapeCsvCell(rec.values[h] ?? '')).join(',')
  );
  // Prepend UTF-8 BOM so Microsoft Excel detects UTF-8 Myanmar characters automatically
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
}

export function downloadCsvFile(
  headers: string[],
  records: SheetRecord[],
  spreadsheetTitle: string,
  sheetTitle: string
): void {
  const csv = buildCsvContent(headers, records);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const dateStamp = new Date().toISOString().slice(0, 10);
  const safeBase = `${spreadsheetTitle}_${sheetTitle}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);

  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeBase || 'spreadsheet'}_${dateStamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
