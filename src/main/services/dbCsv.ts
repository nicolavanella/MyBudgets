import type {
  CsvFile, DatabaseCsvExport, DatabaseCsvInspection, DatabaseImportResult, DatabaseTableInfo,
} from '../../shared/types';
import type { Database } from '../db/database';
import { IMPORT_TABLES, type ColumnKind, type ImportTable } from '../db/schema';
import { DomainError, validationError } from '../errors';
import { isValidIsoDate } from '../repositories/crudRepository';
import { parseCsv, stringifyCsv } from './csv';
import { replaceTables, type ReplaceOptions, type RowData } from './tableReplace';

const MAX_ERRORS = 20;

const tableByName = (name: string): ImportTable | undefined => IMPORT_TABLES.find((t) => t.table === name);

/** Tabelle del database con il numero di righe. */
export async function listDatabaseTables(db: Database): Promise<DatabaseTableInfo[]> {
  const out: DatabaseTableInfo[] = [];
  for (const { table } of IMPORT_TABLES) {
    const row = await db.queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM \`${table}\``);
    out.push({ table, rows: Number(row?.n ?? 0) });
  }
  return out;
}

/**
 * Esporta le tabelle indicate: un CSV per tabella, con le colonne grezze
 * (id compresi), in modo da poterle reimportare tali e quali.
 * Un valore assente (NULL) diventa un campo vuoto.
 */
export async function exportDatabaseCsv(db: Database, tables: string[]): Promise<DatabaseCsvExport> {
  if (!Array.isArray(tables) || tables.length === 0) throw validationError('Seleziona almeno una tabella da esportare');
  const unknown = tables.filter((t) => !tableByName(t));
  if (unknown.length > 0) throw validationError(`Tabelle sconosciute: ${unknown.join(', ')}`);

  const files: DatabaseCsvExport['files'] = [];
  // Si esporta nell'ordine di dipendenza, indipendentemente dall'ordine di selezione.
  for (const spec of IMPORT_TABLES.filter((t) => tables.includes(t.table))) {
    const names = spec.columns.map((c) => c.name);
    const rows = await db.query(
      `SELECT ${names.map((n) => `\`${n}\``).join(', ')} FROM \`${spec.table}\` ORDER BY 1, 2`,
    );
    const body = rows.map((r) => names.map((n) => r[n]));
    files.push({ name: `${spec.table}.csv`, content: stringifyCsv([names, ...body]), rows: rows.length });
  }
  return { files };
}

function checkValue(kind: ColumnKind, value: string): string | null {
  switch (kind) {
    case 'int': return /^[+-]?\d+$/.test(value) ? null : 'serve un numero intero';
    case 'real': return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(value) ? null : 'serve un numero (separatore decimale: punto)';
    case 'date': return isValidIsoDate(value) ? null : 'data non valida (AAAA-MM-GG)';
    case 'datetime': {
      const m = /^(\d{4}-\d{2}-\d{2})( \d{2}:\d{2}:\d{2})?$/.exec(value);
      return m && isValidIsoDate(m[1]) ? null : 'data/ora non valida (AAAA-MM-GG HH:MM:SS)';
    }
    default: return null;
  }
}

/**
 * Legge e valida il CSV di una tabella.
 *  - le colonne si riconoscono per nome (senza distinguere maiuscole/minuscole);
 *  - colonne sconosciute o mancanti (tranne le facoltative) sono errori;
 *  - un campo vuoto vale NULL (il CSV non distingue vuoto da assente);
 *  - interi e decimali vengono verificati e convertiti in numeri.
 * Le righe di errore indicano il numero del record (l'intestazione è la riga 1).
 */
export function parseTableCsv(spec: ImportTable, content: string): { rows: RowData[]; errors: string[] } {
  let table: string[][];
  try {
    table = parseCsv(content);
  } catch (err) {
    return { rows: [], errors: [(err as Error).message] };
  }
  if (table.length === 0) return { rows: [], errors: ['il file è vuoto'] };

  const header = table[0].map((h) => h.trim());
  const byName = new Map(spec.columns.map((c) => [c.name.toLowerCase(), c]));
  const mapped = header.map((h) => byName.get(h.toLowerCase()));

  const errors: string[] = [];
  const unknown = header.filter((_, i) => !mapped[i]);
  if (unknown.length > 0) errors.push(`colonne non riconosciute: ${unknown.join(', ')}`);
  const present = mapped.filter((c): c is NonNullable<typeof c> => Boolean(c));
  if (new Set(present).size !== present.length) errors.push('colonne ripetute nell\'intestazione');
  const missing = spec.columns.filter((c) => !c.optional && !present.includes(c)).map((c) => c.name);
  if (missing.length > 0) errors.push(`colonne mancanti: ${missing.join(', ')}`);
  if (errors.length > 0) return { rows: [], errors };

  const rows: RowData[] = [];
  const note = (message: string) => {
    if (errors.length < MAX_ERRORS) errors.push(message);
    else if (errors.length === MAX_ERRORS) errors.push('… altri errori omessi');
  };

  for (let r = 1; r < table.length; r++) {
    const cells = table[r];
    if (cells.length !== header.length) {
      note(`riga ${r + 1}: attese ${header.length} colonne, trovate ${cells.length}`);
      continue;
    }
    const row: RowData = {};
    cells.forEach((raw, i) => {
      const col = mapped[i]!;
      const value = raw.trim() === '' && col.kind !== 'text' ? '' : raw;
      if (value === '' || (col.kind === 'text' && raw === '')) {
        row[col.name] = null;
        return;
      }
      const problem = checkValue(col.kind, col.kind === 'text' ? value : value.trim());
      if (problem) {
        note(`riga ${r + 1}, colonna ${col.name}: ${problem} (valore «${value.slice(0, 30)}»)`);
        return;
      }
      row[col.name] = col.kind === 'int' || col.kind === 'real' ? Number(value) : col.kind === 'text' ? value : value.trim();
    });
    rows.push(row);
  }
  return { rows, errors };
}

/** Nome della tabella a cui corrisponde un file («expense.csv» -> «expense»), se esiste. */
function tableOfFile(name: string): ImportTable | undefined {
  const match = /^(.+)\.csv$/i.exec(name.trim());
  return match ? tableByName(match[1].toLowerCase()) : undefined;
}

/** Controlla i file di una cartella senza modificare il database. */
export function inspectDatabaseCsv(files: CsvFile[]): DatabaseCsvInspection {
  const tables: DatabaseCsvInspection['tables'] = [];
  const ignored: string[] = [];
  for (const file of files) {
    const spec = tableOfFile(file.name);
    if (!spec) {
      ignored.push(file.name);
      continue;
    }
    const { rows, errors } = parseTableCsv(spec, file.content);
    tables.push({ table: spec.table, file: file.name, rows: rows.length, errors });
  }
  // Ordine di dipendenza, come nelle altre schermate.
  const order = (t: string) => IMPORT_TABLES.findIndex((s) => s.table === t);
  tables.sort((a, b) => order(a.table) - order(b.table));
  return { tables, ignored };
}

/**
 * Sostituisce il contenuto delle tabelle scelte con quello dei CSV.
 * Prima valida TUTTO (nessuna modifica se c'è anche un solo errore), poi
 * scrive in un'unica transazione. Vedi `replaceTables` per i controlli
 * sulle dipendenze tra tabelle.
 */
export async function importDatabaseCsv(db: Database, files: CsvFile[], tables: string[], options: ReplaceOptions = {}): Promise<DatabaseImportResult> {
  if (!Array.isArray(tables) || tables.length === 0) throw validationError('Seleziona almeno una tabella da importare');
  const plan = new Map<string, RowData[]>();
  const problems: string[] = [];

  for (const name of tables) {
    const spec = tableByName(name);
    if (!spec) throw validationError(`Tabella sconosciuta: ${name}`);
    const file = files.find((f) => tableOfFile(f.name)?.table === name);
    if (!file) {
      problems.push(`${name}: file ${name}.csv non trovato`);
      continue;
    }
    const { rows, errors } = parseTableCsv(spec, file.content);
    errors.forEach((e) => problems.push(`${file.name}: ${e}`));
    plan.set(name, rows);
  }
  if (problems.length > 0) {
    throw new DomainError('IMPORT', `Importazione annullata, nessun dato modificato:\n${problems.slice(0, MAX_ERRORS).join('\n')}`);
  }

  const counts = await db.transaction((tx) => replaceTables(tx, plan, options));
  return { tables: counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
}
