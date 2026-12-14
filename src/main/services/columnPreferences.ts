import { nowSql, type Database } from '../db/database';
import { validationError } from '../errors';

/** Sezioni con il selettore delle colonne. */
export const COLUMN_SECTIONS = ['expense', 'income', 'saving', 'investment', 'etf', 'crypto', 'account'] as const;
export type ColumnSection = (typeof COLUMN_SECTIONS)[number];

export const COLUMN_KEY_RE = /^[A-Za-z0-9_.]{1,60}$/;
const KEY_RE = COLUMN_KEY_RE;
const MAX_HIDDEN = 80;

/**
 * Colonne nascoste scelte dall'utente in ciascuna sezione, salvate PER UTENTE in `app_settings`
 * (chiave `columns:<utente>:<sezione>`, valore = elenco JSON delle chiavi nascoste).
 * Si salvano le colonne NASCOSTE (non le visibili) così una colonna aggiunta in futuro compare da sola.
 * Nessun valore salvato = valgono i **predefiniti della sezione**, salvati in `app_settings` con chiave
 * `columns.default:<sezione>` (elenco JSON delle colonne nascoste; modificabili da un amministratore in Anagrafiche).
 */
export class ColumnPreferences {
  constructor(private readonly db: Database) {}

  private key(userId: number, section: string): string {
    if (!(COLUMN_SECTIONS as readonly string[]).includes(section)) throw validationError('Sezione non valida');
    return `columns:${userId}:${section}`;
  }

  /** Predefiniti della sezione (`columns.default:<sezione>`); se la riga manca o è rovinata, nessuna colonna nascosta. */
  async getDefaults(section: string): Promise<string[]> {
    if (!(COLUMN_SECTIONS as readonly string[]).includes(section)) throw validationError('Sezione non valida');
    const row = await this.db.queryOne<{ value: string | null }>('SELECT `value` FROM `app_settings` WHERE `key` = ?', [`columns.default:${section}`]);
    return parseHiddenList(row?.value) ?? [];
  }

  /** Colonne nascoste in vigore per l'utente: la sua scelta se c'è, altrimenti i predefiniti. */
  async getEffective(userId: number, section: string): Promise<{ hidden: string[]; defaults: string[]; custom: boolean }> {
    const [saved, defaults] = await Promise.all([this.get(userId, section), this.getDefaults(section)]);
    return { hidden: saved ?? defaults, defaults, custom: saved !== null };
  }

  /** Colonne nascoste salvate, oppure `null` se l'utente non ha mai scelto (si usano i predefiniti). */
  async get(userId: number, section: string): Promise<string[] | null> {
    const row = await this.db.queryOne<{ value: string | null }>('SELECT `value` FROM `app_settings` WHERE `key` = ?', [this.key(userId, section)]);
    return parseHiddenList(row?.value); // valore assente o rovinato → null: si torna ai predefiniti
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

/** Elenco JSON di chiavi di colonna → array (le chiavi non valide si scartano); `null` se non è un elenco. */
export function parseHiddenList(value: string | null | undefined): string[] | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string' && KEY_RE.test(k)) : null;
  } catch {
    return null;
  }
}
