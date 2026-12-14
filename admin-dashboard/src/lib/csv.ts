type Cell = string | number | null | undefined;

function escapeCell(value: Cell): string {
  if (value == null) return '';
  let text = String(value);
  // Excel menjalankan sel yang diawali = + - @ sebagai rumus; beri tanda kutip supaya tetap teks.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv<Row>(rows: Row[], columns: { header: string; value: (row: Row) => Cell }[]): string {
  const lines = [columns.map((c) => escapeCell(c.header)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => escapeCell(c.value(row))).join(','));
  return lines.join('\r\n');
}

export function csvResponse(csv: string, filename: string): Response {
  // BOM supaya Excel membaca UTF-8 dengan benar.
  return new Response(`\uFEFF${csv}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}

/** Batas baris per unduhan, supaya satu klik tidak menarik seluruh tabel. */
export const CSV_MAX_ROWS = 5000;
