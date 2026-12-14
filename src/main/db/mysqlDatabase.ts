import type { MysqlConnectionConfig } from '../../shared/types';
import {
  MYSQL_DIALECT, type Database, type Dialect, type ExecResult, type SqlRow, type SqlValue,
} from './database';

/**
 * Adattatore MySQL (mysql2).
 *
 * `mysql2` è una dipendenza OPZIONALE: viene caricata solo quando serve
 * (importazione dal vecchio DB o, in futuro, uso di MySQL come database
 * principale). Così chi usa solo SQLite non la installa e non la carica.
 *
 * Opzioni importanti della connessione:
 *  - dateStrings: le date arrivano come stringhe 'YYYY-MM-DD' (niente Date/fusi orari);
 *  - decimalNumbers: i DECIMAL arrivano come number, non come stringhe.
 */

// Tipi minimi (strutturali) per non dipendere dai tipi di mysql2 a compile-time.
interface MysqlQueryable {
  query(sql: string, params?: unknown[]): Promise<[unknown, unknown]>;
}
interface MysqlConnection extends MysqlQueryable {
  beginTransaction(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  release(): void;
}
interface MysqlPool extends MysqlQueryable {
  getConnection(): Promise<MysqlConnection>;
  end(): Promise<void>;
}

async function loadMysql(): Promise<{ createPool(options: object): MysqlPool }> {
  const moduleName = 'mysql2/promise';
  try {
    return await import(moduleName);
  } catch {
    throw new Error(
      "Il modulo opzionale 'mysql2' non è installato: eseguire 'npm install mysql2' per usare MySQL.",
    );
  }
}

const normalize = (params: SqlValue[] = []) =>
  params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));

class MysqlExecutor implements Database {
  readonly dialect: Dialect = MYSQL_DIALECT;

  constructor(protected readonly client: MysqlQueryable) {}

  async query<T = SqlRow>(sql: string, params?: SqlValue[]): Promise<T[]> {
    const [rows] = await this.client.query(sql, normalize(params));
    return rows as T[];
  }

  async queryOne<T = SqlRow>(sql: string, params?: SqlValue[]): Promise<T | undefined> {
    return (await this.query<T>(sql, params))[0];
  }

  async execute(sql: string, params?: SqlValue[]): Promise<ExecResult> {
    const [res] = await this.client.query(sql, normalize(params));
    const info = res as { affectedRows?: number; insertId?: number };
    return { changes: info.affectedRows ?? 0, lastInsertId: Number(info.insertId ?? 0) };
  }

  async transaction<T>(fn: (tx: Database) => Promise<T>): Promise<T> {
    return fn(this);
  }

  async close(): Promise<void> {
    /* gestita da MysqlDatabase */
  }
}

export class MysqlDatabase extends MysqlExecutor {
  private constructor(private readonly pool: MysqlPool) {
    super(pool);
  }

  static async connect(config: MysqlConnectionConfig): Promise<MysqlDatabase> {
    const mysql = await loadMysql();
    const pool = mysql.createPool({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      database: config.database,
      charset: 'utf8mb4',
      dateStrings: true,
      decimalNumbers: true,
      connectionLimit: 4,
    });
    // Verifica subito la connessione, per restituire un errore chiaro.
    await pool.query('SELECT 1');
    return new MysqlDatabase(pool);
  }

  override async transaction<T>(fn: (tx: Database) => Promise<T>): Promise<T> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(new MysqlExecutor(conn));
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  override async close(): Promise<void> {
    await this.pool.end();
  }
}
