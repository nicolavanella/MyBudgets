/**
 * Astrazione minima sul database.
 *
 * Perché esiste: l'app usa SQLite, ma deve poter passare a MySQL (e importare
 * da esso) senza riscrivere i repository. I repository parlano solo con questa
 * interfaccia; le differenze di dialetto sono confinate in `Dialect` e negli
 * adattatori (`SqliteDatabase`, `MysqlDatabase`).
 *
 * Convenzioni valide per ogni adattatore:
 *  - parametri posizionali `?`;
 *  - identificatori quotati con backtick (supportati da SQLite e MySQL);
 *  - date come stringhe 'YYYY-MM-DD', importi come numeri JS.
 */

export type SqlValue = string | number | boolean | null | undefined;
export type SqlRow = Record<string, unknown>;

export interface ExecResult {
  changes: number;
  lastInsertId: number;
}

/** Differenze di sintassi SQL tra i database supportati. */
export interface Dialect {
  readonly name: 'sqlite' | 'mysql';
  /** Espressione SQL che estrae l'anno (intero) da una colonna data. */
  yearOf(column: string): string;
  /** Espressione SQL che estrae il mese (1-12) da una colonna data. */
  monthOf(column: string): string;
}

export const SQLITE_DIALECT: Dialect = {
  name: 'sqlite',
  yearOf: (c) => `CAST(strftime('%Y', ${c}) AS INTEGER)`,
  monthOf: (c) => `CAST(strftime('%m', ${c}) AS INTEGER)`,
};

export const MYSQL_DIALECT: Dialect = {
  name: 'mysql',
  yearOf: (c) => `YEAR(${c})`,
  monthOf: (c) => `MONTH(${c})`,
};

export interface Database {
  readonly dialect: Dialect;
  query<T = SqlRow>(sql: string, params?: SqlValue[]): Promise<T[]>;
  queryOne<T = SqlRow>(sql: string, params?: SqlValue[]): Promise<T | undefined>;
  execute(sql: string, params?: SqlValue[]): Promise<ExecResult>;
  /**
   * Esegue `fn` in una transazione (commit se termina, rollback se lancia).
   * All'interno di `fn` va usato SOLO il `Database` ricevuto come argomento:
   * usare quello esterno causerebbe un deadlock.
   */
  transaction<T>(fn: (tx: Database) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Restituisce true se l'errore deriva da un vincolo di chiave esterna. */
export function isForeignKeyError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /foreign key/i.test(message);
}

/** Data/ora corrente nel formato 'YYYY-MM-DD HH:MM:SS' (UTC), come CURRENT_TIMESTAMP. */
export function nowSql(date: Date = new Date()): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}
