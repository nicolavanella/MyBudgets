import { nowSql, type Database } from '../db/database';
import { SqliteDatabase } from '../db/sqliteDatabase';
import { notFoundError, validationError } from '../errors';
import type { AnalysisResult, AnalysisSchemaTable, CsvExportResult, SavedQuery } from '../../shared/types';
import { stringifyCsv } from './csv';

/** Righe mostrate nella tabella dei risultati. */
export const MAX_ROWS = 10_000;
/** Righe massime dell'esportazione CSV dei risultati. */
export const MAX_EXPORT_ROWS = 100_000;
const MAX_SQL_LENGTH = 20_000;
const MAX_NAME_LENGTH = 100;

/** Toglie commenti SQL (`-- …` e `/* … *\/`) e spazi iniziali, per riconoscere la prima parola della query. */
function stripLeading(sql: string): string {
  let s = sql;
  for (;;) {
    const next = s.replace(/^\s+/, '').replace(/^--[^\n]*(\n|$)/, '').replace(/^\/\*[\s\S]*?\*\//, '');
    if (next === s) return next;
    s = next;
  }
}

/**
 * Sezione Analisi: esegue query SQL scritte dall'utente sul database dell'app, SOLO IN LETTURA, e gestisce le
 * query salvate. La sola lettura è garantita su più livelli: la query deve iniziare con SELECT o WITH, SQLite deve
 * considerarla di sola lettura (`stmt.readonly`: un `WITH … INSERT` o un `PRAGMA` che modifica viene rifiutato),
 * è ammessa una sola istruzione e durante l'esecuzione la connessione è in modalità `query_only`.
 *
 * ATTENZIONE (scelta di progetto): la query vede TUTTE le tabelle, anche i dati degli altri utenti e la tabella
 * `user` (con gli hash delle password): vedi SPEC F37.
 */
export class AnalysisService {
  constructor(private readonly db: Database, private readonly now: () => Date = () => new Date()) {}

  private sqlite(): SqliteDatabase {
    if (!(this.db instanceof SqliteDatabase)) throw validationError('Analisi disponibile solo con il database SQLite');
    return this.db;
  }

  private checkSql(sql: unknown): string {
    if (typeof sql !== 'string' || sql.trim() === '') throw validationError('Scrivi una query');
    if (sql.length > MAX_SQL_LENGTH) throw validationError(`Query troppo lunga (massimo ${MAX_SQL_LENGTH} caratteri)`);
    if (!/^(select|with)\b/i.test(stripLeading(sql))) throw validationError('Sono ammesse solo query di lettura: devono iniziare con SELECT o WITH');
    return sql;
  }

  async run(sql: string, maxRows: number = MAX_ROWS): Promise<AnalysisResult> {
    const text = this.checkSql(sql);
    const started = Date.now();
    try {
      const res = await this.sqlite().readOnlySelect(text, maxRows);
      return {
        columns: res.columns,
        rows: res.rows.map((row) => row.map((v) => (Buffer.isBuffer(v) ? `[BLOB ${v.length} byte]` : typeof v === 'bigint' ? Number(v) : (v as string | number | null)))),
        truncated: res.truncated,
        limit: maxRows,
        elapsedMs: Date.now() - started,
      };
    } catch (err) {
      throw validationError(translateSqlError(err));
    }
  }

  /** Tabelle e colonne del database, per il pannello di riferimento. */
  async schema(): Promise<AnalysisSchemaTable[]> {
    const rows = await this.db.query<{ tbl: string; col: string; type: string }>(
      "SELECT m.name AS tbl, p.name AS col, p.type AS type FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite_%' ORDER BY m.name, p.cid",
    );
    const out: AnalysisSchemaTable[] = [];
    for (const r of rows) {
      let table = out[out.length - 1];
      if (!table || table.name !== r.tbl) { table = { name: r.tbl, columns: [] }; out.push(table); }
      table.columns.push({ name: r.col, type: r.type });
    }
    return out;
  }

  async exportCsv(sql: string): Promise<CsvExportResult> {
    const res = await this.run(sql, MAX_EXPORT_ROWS);
    const stamp = this.now().toISOString().slice(0, 10);
    return { csv: stringifyCsv([res.columns, ...res.rows]), count: res.rows.length, suggestedName: `analisi-${stamp}.csv` };
  }

  // ── query salvate (per utente) ──

  listSaved(userId: number): Promise<SavedQuery[]> {
    return this.db.query<SavedQuery>('SELECT `id`, `name`, `sql`, `updatedAt` FROM `saved_query` WHERE `userID` = ? ORDER BY `name` COLLATE NOCASE', [userId]);
  }

  /** Salva con un nome; se esiste già una query con lo stesso nome (senza distinguere le maiuscole) la sostituisce. */
  async save(userId: number, name: string, sql: string): Promise<SavedQuery> {
    const cleanName = String(name ?? '').trim();
    if (!cleanName) throw validationError('Il nome della query è obbligatorio', 'name');
    if (cleanName.length > MAX_NAME_LENGTH) throw validationError(`Nome troppo lungo (massimo ${MAX_NAME_LENGTH} caratteri)`, 'name');
    const text = this.checkSql(sql);
    const stamp = nowSql(this.now());
    const existing = await this.db.queryOne<{ id: number }>('SELECT `id` FROM `saved_query` WHERE `userID` = ? AND `name` = ? COLLATE NOCASE', [userId, cleanName]);
    let id: number;
    if (existing) {
      await this.db.execute('UPDATE `saved_query` SET `name` = ?, `sql` = ?, `updatedAt` = ? WHERE `id` = ?', [cleanName, text, stamp, existing.id]);
      id = existing.id;
    } else {
      id = (await this.db.execute('INSERT INTO `saved_query` (`userID`,`name`,`sql`,`updatedAt`) VALUES (?,?,?,?)', [userId, cleanName, text, stamp])).lastInsertId;
    }
    return (await this.db.queryOne<SavedQuery>('SELECT `id`, `name`, `sql`, `updatedAt` FROM `saved_query` WHERE `id` = ?', [id])) as SavedQuery;
  }

  async deleteSaved(userId: number, id: number): Promise<void> {
    const res = await this.db.execute('DELETE FROM `saved_query` WHERE `id` = ? AND `userID` = ?', [id, userId]);
    if (res.changes === 0) throw notFoundError('Query non trovata');
  }
}

/** Messaggi di SQLite più comprensibili (i restanti restano come sono, preceduti da «Errore SQL»). */
function translateSqlError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/more than one statement/i.test(message)) return 'Esegui una sola query alla volta';
  if (/does not return data|statement is not a reader|not.*readonly|read-?only/i.test(message)) return 'Sono ammesse solo query di lettura (SELECT)';
  return `Errore SQL: ${message}`;
}
