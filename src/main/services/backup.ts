import BetterSqlite3 from 'better-sqlite3';
import { accessSync, constants, existsSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { BackupInfo, BackupLastRun, BackupSettings } from '../../shared/types';
import { nowSql, type Database } from '../db/database';
import { DomainError, validationError } from '../errors';

/** Quanti backup si conservano: oltre questo numero il più vecchio viene eliminato. */
export const MAX_BACKUPS = 10;

/** Sorgente copiabile (implementata da `SqliteDatabase`). */
export interface BackupSource {
  backupTo(destination: string): Promise<void>;
}

const FILE_RE = /^mybudgets-backup-(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})(?:-(\d+))?\.sqlite$/;
const PART_RE = /^mybudgets-backup-.*\.sqlite\.part(-wal|-shm|-journal)?$/;
const pad = (n: number) => String(n).padStart(2, '0');

const KEY_FOLDER = 'backup.folder';
const KEY_ENABLED = 'backup.enabled';
const KEY_LAST = 'backup.last';

/** Nome del file di backup dall'ora locale: ordinabile alfabeticamente e riconoscibile con certezza. */
export function backupFileName(date: Date, sequence = 1): string {
  const d = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const t = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `mybudgets-backup-${d}_${t}${sequence > 1 ? `-${sequence}` : ''}.sqlite`;
}

/** Elenca i backup della cartella, dal più recente. Considera SOLO i file con il nostro nome. */
export function listBackups(folder: string): BackupInfo[] {
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return [];
  }
  return names
    .map((name) => ({ name, m: FILE_RE.exec(name) }))
    .filter((x): x is { name: string; m: RegExpExecArray } => x.m !== null)
    .map(({ name, m }) => ({
      name,
      createdAt: `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}`,
      sequence: m[7] ? Number(m[7]) : 1,
      size: (() => { try { return statSync(join(folder, name)).size; } catch { return 0; } })(),
    }))
    .sort((a, b) => (a.createdAt === b.createdAt ? b.sequence - a.sequence : a.createdAt < b.createdAt ? 1 : -1))
    .map(({ name, createdAt, size }) => ({ name, createdAt, size }));
}

/**
 * Rende la copia un file SINGOLO e autonomo e ne verifica l'integrità.
 * Il database in uso è in modalità WAL (che crea file di servizio `-wal` e `-shm`) e la copia
 * ne eredita l'impostazione: la si riporta alla modalità classica, così non restano file
 * accessori nella cartella dei backup e per ripristinare basta copiare un solo file.
 */
function finalizeCopy(file: string): boolean {
  let copy: BetterSqlite3.Database | null = null;
  try {
    copy = new BetterSqlite3(file, { fileMustExist: true });
    copy.pragma('journal_mode = DELETE');
    return copy.pragma('integrity_check', { simple: true }) === 'ok';
  } catch {
    return false;
  } finally {
    copy?.close();
  }
}

export interface BackupOptions {
  now?: () => Date;
  maxBackups?: number;
}

/**
 * Backup del database: copia coerente del file SQLite in una cartella scelta
 * dall'utente, con rotazione degli ultimi `MAX_BACKUPS`.
 *
 * Garanzie:
 *  - la copia si scrive in un file temporaneo `.part` e si rinomina solo dopo
 *    la verifica d'integrità: nella cartella non restano backup a metà;
 *  - la rotazione elimina SOLO file con il nome dei nostri backup, mai altri;
 *  - un errore (cartella sparita, disco pieno…) non blocca mai la chiusura
 *    dell'app e resta registrato, visibile in Impostazioni.
 * Le impostazioni valgono per l'installazione (non per utente) e stanno in `app_settings`.
 */
export class BackupService {
  private readonly now: () => Date;
  private readonly max: number;

  constructor(private readonly db: Database & BackupSource, options: BackupOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.max = options.maxBackups ?? MAX_BACKUPS;
  }

  private async getSetting(key: string): Promise<string | null> {
    const row = await this.db.queryOne<{ value: string | null }>('SELECT `value` FROM `app_settings` WHERE `key` = ?', [key]);
    return row?.value ?? null;
  }

  private async setSetting(key: string, value: string): Promise<void> {
    const stamp = nowSql(this.now());
    const res = await this.db.execute('UPDATE `app_settings` SET `value` = ?, `updatedAt` = ? WHERE `key` = ?', [value, stamp, key]);
    if (res.changes === 0) {
      await this.db.execute('INSERT INTO `app_settings` (`key`, `value`, `updatedAt`) VALUES (?,?,?)', [key, value, stamp]);
    }
  }

  async getSettings(): Promise<BackupSettings> {
    const folder = (await this.getSetting(KEY_FOLDER)) || null;
    const lastRaw = await this.getSetting(KEY_LAST);
    let last: BackupLastRun | null = null;
    try {
      last = lastRaw ? (JSON.parse(lastRaw) as BackupLastRun) : null;
    } catch {
      last = null;
    }
    return {
      folder,
      enabled: (await this.getSetting(KEY_ENABLED)) === '1' && folder !== null,
      maxBackups: this.max,
      last,
      backups: folder ? listBackups(folder) : [],
    };
  }

  /** Salva cartella e attivazione. La cartella deve esistere e permettere la scrittura. */
  async saveSettings(input: { folder: string | null; enabled: boolean }): Promise<BackupSettings> {
    const folder = input.folder === null || input.folder === undefined ? null : String(input.folder).trim() || null;
    const enabled = Boolean(input.enabled);
    if (folder) this.assertUsableFolder(folder);
    if (enabled && !folder) throw validationError('Imposta prima la cartella di backup', 'folder');
    await this.setSetting(KEY_FOLDER, folder ?? '');
    await this.setSetting(KEY_ENABLED, enabled && folder ? '1' : '0');
    return this.getSettings();
  }

  private assertUsableFolder(folder: string): void {
    try {
      if (!statSync(folder).isDirectory()) throw new Error('non è una cartella');
      accessSync(folder, constants.W_OK);
    } catch {
      throw validationError(`La cartella «${folder}» non esiste o non è scrivibile`, 'folder');
    }
  }

  private async record(run: BackupLastRun): Promise<void> {
    await this.setSetting(KEY_LAST, JSON.stringify(run));
  }

  /** Esegue un backup nella cartella impostata. In caso di errore lo registra e lo rilancia. */
  async runBackup(trigger: BackupLastRun['trigger']): Promise<BackupLastRun> {
    const folder = (await this.getSetting(KEY_FOLDER)) || null;
    if (!folder) throw validationError('Imposta prima la cartella di backup', 'folder');
    const at = nowSql(this.now());
    let tmp: string | null = null;
    try {
      this.assertUsableFolder(folder);
      // Residui di un backup interrotto in passato
      for (const name of readdirSync(folder)) if (PART_RE.test(name)) rmSync(join(folder, name), { force: true });

      let sequence = 1;
      let name = backupFileName(this.now(), sequence);
      while (existsSync(join(folder, name))) name = backupFileName(this.now(), ++sequence);
      tmp = join(folder, `${name}.part`);

      await this.db.backupTo(tmp);
      if (!finalizeCopy(tmp)) throw new Error('la copia non ha superato il controllo di integrità');
      renameSync(tmp, join(folder, name));
      tmp = null;

      // Rotazione: si tengono i `max` più recenti.
      for (const old of listBackups(folder).slice(this.max)) {
        try { rmSync(join(folder, old.name), { force: true }); } catch { /* resta: sarà ritentato al prossimo backup */ }
      }
      const run: BackupLastRun = { at, ok: true, message: name, trigger };
      await this.record(run);
      return run;
    } catch (err) {
      if (tmp) for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${tmp}${suffix}`, { force: true });
      const message = err instanceof DomainError ? err.message : `Backup non riuscito: ${(err as Error).message}`;
      await this.record({ at, ok: false, message, trigger });
      throw new DomainError('BACKUP', message);
    }
  }

  /** Usato alla chiusura dell'app: esegue il backup solo se attivo e NON solleva mai errori. */
  async runIfEnabled(): Promise<BackupLastRun | null> {
    try {
      const settings = await this.getSettings();
      if (!settings.enabled || !settings.folder) return null;
      return await this.runBackup('quit');
    } catch {
      return (await this.getSettings().catch(() => null))?.last ?? null; // l'errore è già registrato
    }
  }
}
