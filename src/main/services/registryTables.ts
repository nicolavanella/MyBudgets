import { nowSql, type Database } from '../db/database';
import { notFoundError, validationError } from '../errors';
import type { AppSettingRow, CurrencyRow } from '../../shared/types';
import { COLUMN_KEY_RE, COLUMN_SECTIONS } from './columnPreferences';

/** Tabelle con una colonna `currency` che contiene il codice di una valuta dell'utente (le quotazioni di ETF/crypto non contano). */
const CURRENCY_USERS = ['account', 'accounttransfer', 'expense', 'income', 'saving', 'investment'] as const;
const CODE_RE = /^[A-Z]{3}$/;

/**
 * Anagrafica delle valute (tabella `currency`, comune a tutti gli utenti come gruppi e categorie).
 * Il codice (3 lettere maiuscole, es. EUR) identifica la valuta e dopo la creazione non si cambia;
 * una valuta usata da conti, spese, entrate, risparmi, investimenti o trasferimenti non si può eliminare.
 */
export class CurrencyService {
  constructor(private readonly db: Database, private readonly now: () => Date = () => new Date()) {}

  private async usage(code: string): Promise<number> {
    let total = 0;
    for (const table of CURRENCY_USERS) {
      const row = await this.db.queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM \`${table}\` WHERE \`currency\` = ?`, [code]);
      total += Number(row?.n ?? 0);
    }
    return total;
  }

  async list(): Promise<CurrencyRow[]> {
    const rows = await this.db.query<{ code: string; name: string; symbol: string | null }>('SELECT `code`, `name`, `symbol` FROM `currency` ORDER BY `code`');
    const out: CurrencyRow[] = [];
    for (const r of rows) out.push({ code: r.code, name: r.name, symbol: r.symbol ?? '', inUse: await this.usage(r.code) });
    return out;
  }

  private clean(name: unknown, symbol: unknown): { name: string; symbol: string } {
    const n = String(name ?? '').trim();
    const sym = String(symbol ?? '').trim();
    if (!n) throw validationError('Nome è obbligatorio', 'name');
    if (n.length > 50) throw validationError('Nome: massimo 50 caratteri', 'name');
    if (sym.length > 10) throw validationError('Simbolo: massimo 10 caratteri', 'symbol');
    return { name: n, symbol: sym };
  }

  async create(input: { code: string; name: string; symbol?: string }): Promise<CurrencyRow> {
    const code = String(input?.code ?? '').trim().toUpperCase();
    if (!CODE_RE.test(code)) throw validationError('Codice non valido: 3 lettere (es. EUR)', 'code');
    const { name, symbol } = this.clean(input.name, input.symbol);
    if (await this.db.queryOne('SELECT `code` FROM `currency` WHERE `code` = ?', [code])) throw validationError(`La valuta ${code} esiste già`, 'code');
    const stamp = nowSql(this.now());
    await this.db.execute('INSERT INTO `currency` (`code`,`name`,`symbol`,`createdAt`,`modifiedAt`) VALUES (?,?,?,?,?)', [code, name, symbol, stamp, stamp]);
    return { code, name, symbol, inUse: 0 };
  }

  async update(code: string, input: { name: string; symbol?: string }): Promise<CurrencyRow> {
    const existing = await this.db.queryOne('SELECT `code` FROM `currency` WHERE `code` = ?', [code]);
    if (!existing) throw notFoundError('Valuta non trovata');
    const { name, symbol } = this.clean(input?.name, input?.symbol);
    await this.db.execute('UPDATE `currency` SET `name` = ?, `symbol` = ?, `modifiedAt` = ? WHERE `code` = ?', [name, symbol, nowSql(this.now()), code]);
    return { code, name, symbol, inUse: await this.usage(code) };
  }

  async delete(code: string): Promise<void> {
    if (!(await this.db.queryOne('SELECT `code` FROM `currency` WHERE `code` = ?', [code]))) throw notFoundError('Valuta non trovata');
    const used = await this.usage(code);
    if (used > 0) throw validationError(`La valuta ${code} è usata da ${used} ${used === 1 ? 'voce' : 'voci'}: non si può eliminare`);
    await this.db.execute('DELETE FROM `currency` WHERE `code` = ?', [code]);
  }
}

const MAX_VALUE_LENGTH = 20_000;

/**
 * Tabella `app_settings` in Anagrafiche (solo amministratori): si leggono tutte le righe, si modifica il VALORE di una
 * riga esistente e si può eliminarla; non si creano chiavi nuove (le righe nascono dall'app). Le righe delle colonne
 * nascoste (`columns.default:<sezione>` e `columns:<utente>:<sezione>`) devono contenere un elenco JSON di chiavi valide.
 */
export class AppSettingsService {
  constructor(private readonly db: Database, private readonly now: () => Date = () => new Date()) {}

  list(): Promise<AppSettingRow[]> {
    return this.db.query<AppSettingRow>('SELECT `key`, `value`, `updatedAt` FROM `app_settings` ORDER BY `key`');
  }

  private checkValue(key: string, value: unknown): string {
    if (typeof value !== 'string') throw validationError('Valore non valido', 'value');
    if (value.length > MAX_VALUE_LENGTH) throw validationError(`Valore troppo lungo (massimo ${MAX_VALUE_LENGTH} caratteri)`, 'value');
    if (key.startsWith('columns.default:') || key.startsWith('columns:')) {
      let parsed: unknown;
      try { parsed = JSON.parse(value); } catch { throw validationError('Le colonne nascoste devono essere un elenco JSON, es. ["notes","tags"]', 'value'); }
      if (!Array.isArray(parsed) || parsed.length > 80 || parsed.some((k) => typeof k !== 'string' || !COLUMN_KEY_RE.test(k))) {
        throw validationError('Colonne nascoste non valide: serve un elenco di nomi di colonna', 'value');
      }
      if (key.startsWith('columns.default:') && !(COLUMN_SECTIONS as readonly string[]).includes(key.slice('columns.default:'.length))) {
        throw validationError('Sezione sconosciuta', 'key');
      }
      return JSON.stringify([...new Set(parsed as string[])]);
    }
    return value;
  }

  async update(key: string, value: string): Promise<AppSettingRow> {
    if (!(await this.db.queryOne('SELECT `key` FROM `app_settings` WHERE `key` = ?', [key]))) throw notFoundError('Impostazione non trovata');
    const clean = this.checkValue(key, value);
    const stamp = nowSql(this.now());
    await this.db.execute('UPDATE `app_settings` SET `value` = ?, `updatedAt` = ? WHERE `key` = ?', [clean, stamp, key]);
    return { key, value: clean, updatedAt: stamp };
  }

  async delete(key: string): Promise<void> {
    const res = await this.db.execute('DELETE FROM `app_settings` WHERE `key` = ?', [key]);
    if (res.changes === 0) throw notFoundError('Impostazione non trovata');
  }
}
