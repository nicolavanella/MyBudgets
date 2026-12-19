import { dirname, join } from 'node:path';
import { runMigrations } from '../db/migrate';
import { SQLITE_MIGRATIONS } from '../db/schema';
import type { Database } from '../db/database';
import { SqliteDatabase } from '../db/sqliteDatabase';
import { validationError } from '../errors';
import type { DatabaseResetResult, DatabaseTableInfo } from '../../shared/types';
import { applyDefaultData } from './defaultData';

/** Parola da digitare per confermare il Reset (è anche il testo mostrato dall'interfaccia). */
export const RESET_CONFIRMATION = 'RESET';

export interface DatabaseAdminOptions {
  /** Percorso del file del database; con `:memory:` o vuoto non si crea la copia di sicurezza. */
  dbPath: string;
  /** Cartella dei dati di default (valute, gruppi e categorie) da ricaricare dopo il Reset; assente = non si caricano. */
  defaultsDir?: string;
  now?: () => Date;
}

/** Nome del file di copia: `mybudgets-prima-del-reset-AAAAMMGG-HHMMSS.sqlite` (UTC). */
export function resetBackupName(now: Date): string {
  const p = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `mybudgets-prima-del-reset-${p}.sqlite`;
}

/**
 * Funzioni sull'intero database (solo amministratori): elenco delle tabelle con il numero di righe e Reset.
 *
 * Il **Reset** ricrea il database da zero: salva una copia del file, elimina TUTTE le tabelle (utenti compresi),
 * riesegue le migrazioni e ricarica i dati di default. Dopo il Reset non esiste nessun utente: l'app riparte dalla
 * registrazione. Se qualcosa si interrompe a metà, la copia resta e al prossimo avvio le migrazioni ricreano lo schema.
 */
export class DatabaseAdmin {
  constructor(private readonly db: Database, private readonly options: DatabaseAdminOptions) {}

  /** Tutte le tabelle del database (anche quelle interne dell'app) con il numero di righe, in ordine alfabetico. */
  async listTables(): Promise<DatabaseTableInfo[]> {
    const names = await this.db.query<{ name: string }>("SELECT `name` FROM `sqlite_master` WHERE `type` = 'table' AND `name` NOT LIKE 'sqlite_%' ORDER BY `name`");
    const out: DatabaseTableInfo[] = [];
    for (const { name } of names) {
      const row = await this.db.queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM \`${name}\``);
      out.push({ table: name, rows: Number(row?.n ?? 0) });
    }
    return out;
  }

  async reset(confirmation: unknown): Promise<DatabaseResetResult> {
    if (confirmation !== RESET_CONFIRMATION) throw validationError(`Per confermare scrivi ${RESET_CONFIRMATION}`);
    const now = this.options.now?.() ?? new Date();

    // 1. Copia di sicurezza accanto al database (se il database è su file).
    let backupPath: string | null = null;
    const { dbPath } = this.options;
    if (dbPath && dbPath !== ':memory:' && this.db instanceof SqliteDatabase) {
      backupPath = join(dirname(dbPath), resetBackupName(now));
      await this.db.backupTo(backupPath);
    }

    // 2. Elimina tutte le tabelle. Le chiavi esterne si spengono solo per questo passaggio (non si può farlo dentro una transazione).
    await this.db.execute('PRAGMA foreign_keys = OFF');
    try {
      await this.db.transaction(async (tx) => {
        const tables = await tx.query<{ name: string }>("SELECT `name` FROM `sqlite_master` WHERE `type` = 'table' AND `name` NOT LIKE 'sqlite_%'");
        for (const { name } of tables) await tx.execute(`DROP TABLE \`${name}\``);
      });
    } finally {
      await this.db.execute('PRAGMA foreign_keys = ON');
    }

    // 3. Schema nuovo e dati di default.
    await runMigrations(this.db, SQLITE_MIGRATIONS);
    if (this.options.defaultsDir) await applyDefaultData(this.db, this.options.defaultsDir);
    return { backupPath, tables: await this.listTables() };
  }
}
