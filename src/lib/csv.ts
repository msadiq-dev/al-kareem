/**
 * Neutralizes spreadsheet formula injection (CSV / Excel CWE-1236).
 * Prefixes values whose trimmed or raw first character is =, +, -, @, tab, or CR with a single quote.
 */
export function escapeCsvCell(val: string | number | null | undefined): string {
  const raw = val === null || val === undefined ? '' : String(val);
  const formulaTrigger = /^[\s]*[=+\-@\t\r]/;
  const safe = formulaTrigger.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildUtf8Csv(
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): string {
  const lines = [
    headers.map((h) => escapeCsvCell(h)).join(','),
    ...rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(',')),
  ];
  return `\uFEFF${lines.join('\n')}`;
}
