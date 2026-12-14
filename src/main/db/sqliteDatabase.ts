import BetterSqlite3 from 'better-sqlite3';
import {
  SQLITE_DIALECT, type Database, type Dialect, type ExecResult, type SqlRow, type SqlValue,
} from './database';

/** better-sqlite3 non accetta boolean né undefined: li normalizziamo. */
function normalizeParams(params: SqlValue[] = []): (string | number | null)[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

/** Esecuzione diretta (sincrona) sulla connessione: usata anche dentro le transazioni. */
class SqliteExecutor implements Database {
  readonly dialect: Dialect = SQLITE_DIALECT;

  constructor(protected readonly raw: BetterSqlite3.Database) {}

  async query<T = SqlRow>(sql: string, params?: SqlValue[]): Promise<T[]> {
    return this.raw.prepare(sql).all(...normalizeParams(params)) as T[];
  }

  async queryOne<T = SqlRow>(sql: string, params?: SqlValue[]): Promise<T | undefined> {
    return this.raw.prepare(sql).get(...normalizeParams(params)) as T | undefined;
  }

  async execute(sql: string, params?: SqlValue[]): Promise<ExecResult> {
    const res = this.raw.prepare(sql).run(...normalizeParams(params));
    return { changes: res.changes, lastInsertId: Number(res.lastInsertRowid) };
  }

  /** Dentro una transazione già aperta ci si limita a "unirsi" ad essa. */
  async transaction<T>(fn: (tx: Database) => Promise<T>): Promise<T> {
    return fn(this);
  }

  async close(): Promise<void> {
    /* la connessione è gestita da SqliteDatabase */
  }
}

/**
 * Adattatore SQLite (better-sqlite3).
 *
 * La connessione è una sola e le API sono asincrone: per evitare che due
 * transazioni (o una transazione e una query) si intreccino sulla stessa
 * connessione, ogni operazione passa da una coda seriale.
 */
export class SqliteDatabase extends SqliteExecutor {
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(raw: BetterSqlite3.Database) {
    super(raw);
  }

  /** Apre (o crea) il database. Usare ':memory:' per i test. */
  static open(path: string): SqliteDatabase {
    const raw = new BetterSqlite3(path);
    // Le chiavi esterne in SQLite sono disattivate di default: le vogliamo attive
    // per mantenere lo stesso comportamento del DB MySQL originale.
    raw.pragma('foreign_keys = ON');
    if (path !== ':memory:') raw.pragma('journal_mode = WAL');
    return new SqliteDatabase(raw);
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job);
    this.queue = run.catch(() => undefined); // un errore non deve bloccare la coda
    return run;
  }

  override query<T = SqlRow>(sql: string, params?: SqlValue[]): Promise<T[]> {
    return this.enqueue(() => super.query<T>(sql, params));
  }

  override queryOne<T = SqlRow>(sql: string, params?: SqlValue[]): Promise<T | undefined> {
    return this.enqueue(() => super.queryOne<T>(sql, params));
  }

  override execute(sql: string, params?: SqlValue[]): Promise<ExecResult> {
    return this.enqueue(() => super.execute(sql, params));
  }

  override transaction<T>(fn: (tx: Database) => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      this.raw.exec('BEGIN');
      try {
        const result = await fn(new SqliteExecutor(this.raw));
        this.raw.exec('COMMIT');
        return result;
      } catch (err) {
        this.raw.exec('ROLLBACK');
        throw err;
      }
    });
  }

  /**
   * Esegue UNA query di sola lettura e restituisce colonne e righe (come array), fermandosi a `maxRows`
   * (`truncated` = ce n'erano altre). Rifiuta ciò che SQLite non considera di sola lettura e blocca ogni
   * scrittura durante l'esecuzione (`query_only`). Passa dalla coda: non si intreccia con altre operazioni.
   */
  readOnlySelect(sql: string, maxRows: number): Promise<{ columns: string[]; rows: unknown[][]; truncated: boolean }> {
    return this.enqueue(async () => {
      const stmt = this.raw.prepare(sql); // più istruzioni o errori di sintassi → eccezione
      if (!stmt.reader || !stmt.readonly) throw new Error('not readonly: la query non è di sola lettura');
      this.raw.pragma('query_only = ON');
      try {
        const columns = stmt.columns().map((c) => c.name);
        const rows: unknown[][] = [];
        let truncated = false;
        for (const row of stmt.raw(true).iterate()) {
          if (rows.length >= maxRows) { truncated = true; break; }
          rows.push(row as unknown[]);
        }
        return { columns, rows, truncated };
      } finally {
        this.raw.pragma('query_only = OFF');
      }
    });
  }

  /**
   * Copia coerente del database in un file (API di backup di SQLite): include tutto,
   * anche i dati ancora nel journal WAL. Passa dalla coda delle operazioni, quindi non
   * si intreccia con scritture o transazioni in corso.
   */
  backupTo(destination: string): Promise<void> {
    return this.enqueue(async () => {
      await this.raw.backup(destination);
    });
  }

  override async close(): Promise<void> {
    await this.queue;
    this.raw.close();
  }
}
