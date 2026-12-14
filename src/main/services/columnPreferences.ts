import { nowSql, type Database } from '../db/database';
import { validationError } from '../errors';

/** Sezioni con il selettore delle colonne. */
export const COLUMN_SECTIONS = ['expense', 'income', 'saving', 'investment', 'etf', 'crypto'] as const;
export type ColumnSection = (typeof COLUMN_SECTIONS)[number];

const KEY_RE = /^[A-Za-z0-9_.]{1,60}$/;
const MAX_HIDDEN = 80;

/**
 * Colonne nascoste scelte dall'utente in ciascuna sezione, salvate PER UTENTE in `app_settings`
 * (chiave `columns:<utente>:<sezione>`, valore = elenco JSON delle chiavi nascoste).
 * Si salvano le colonne NASCOSTE (non le visibili) così una colonna aggiunta in futuro compare da sola.
 * Nessun valore salvato = valgono i predefiniti della sezione, decisi dall'interfaccia.
 */
export class ColumnPreferences {
  constructor(private readonly db: Database) {}

  private key(userId: number, section: string): string {
    if (!(COLUMN_SECTIONS as readonly string[]).includes(section)) throw validationError('Sezione non valida');
    return `columns:${userId}:${section}`;
  }

  /** Colonne nascoste salvate, oppure `null` se l'utente non ha mai scelto (si usano i predefiniti). */
  async get(userId: number, section: string): Promise<string[] | null> {
    const row = await this.db.queryOne<{ value: string | null }>('SELECT `value` FROM `app_settings` WHERE `key` = ?', [this.key(userId, section)]);
    if (!row?.value) return null;
    try {
      const parsed: unknown = JSON.parse(row.value);
      return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string' && KEY_RE.test(k)) : null;
    } catch {
      return null; // valore rovinato: si torna ai predefiniti
    }
  }

  /** Salva le colonne nascoste; `null` ripristina i predefiniti (cancella la scelta). */
  async save(userId: number, section: string, hidden: string[] | null): Promise<void> {
    const key = this.key(userId, section);
    if (hidden === null) {
      await this.db.execute('DELETE FROM `app_settings` WHERE `key` = ?', [key]);
      return;
    }
    if (!Array.isArray(hidden) || hidden.length > MAX_HIDDEN || hidden.some((k) => typeof k !== 'string' || !KEY_RE.test(k))) {
      throw validationError('Colonne non valide');
    }
    const value = JSON.stringify([...new Set(hidden)]);
    const stamp = nowSql(new Date());
    const res = await this.db.execute('UPDATE `app_settings` SET `value` = ?, `updatedAt` = ? WHERE `key` = ?', [value, stamp, key]);
    if (res.changes === 0) {
      await this.db.execute('INSERT INTO `app_settings` (`key`, `value`, `updatedAt`) VALUES (?,?,?)', [key, value, stamp]);
    }
  }
}
