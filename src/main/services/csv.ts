/**
 * Lettura/scrittura CSV (RFC 4180) scritte a mano: nessuna dipendenza esterna.
 * Gestisce campi tra virgolette, virgolette raddoppiate, virgole e a-capo
 * dentro i campi, fine riga CRLF/LF e il BOM UTF-8 iniziale.
 */

export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (inQuotes) throw new Error('CSV non valido: virgolette non chiuse');
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Scarta le righe completamente vuote (es. riga finale).
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

function escapeField(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function stringifyCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(escapeField).join(',')).join('\r\n') + '\r\n';
}
