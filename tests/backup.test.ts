import BetterSqlite3 from 'better-sqlite3';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/main/db/migrate';
import { SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { backupFileName, BackupService, listBackups, MAX_BACKUPS } from '../src/main/services/backup';

let dir: string;
let folder: string;
let db: SqliteDatabase;
let clock: number;

/** Servizio con orologio controllabile: ogni chiamata a `tick()` avanza di un secondo. */
const service = (max?: number) => new BackupService(db, { now: () => new Date(clock), maxBackups: max });
const tick = (s = 1) => { clock += s * 1000; };
const files = () => readdirSync(folder).sort();
const copyOf = (name: string) => new BetterSqlite3(join(folder, name), { readonly: true });

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mybudgets-backup-'));
  folder = join(dir, 'backups');
  mkdirSync(folder);
  // database su file (come in produzione: journal WAL) con un po' di dati
  db = SqliteDatabase.open(join(dir, 'app.sqlite'));
  await runMigrations(db, SQLITE_MIGRATIONS);
  await db.execute("INSERT INTO `user` (`id`,`username`,`fullname`,`email`,`password`,`role`) VALUES (3,'mario','Mario','m@e.it','x','admin')");
  clock = new Date(2026, 10, 10, 18, 30, 0).getTime(); // 10/11/2026 18:30:00 (ora locale)
});

describe('nomi e elenco dei backup (F23)', () => {
  it('il nome usa l\'ora locale ed è ordinabile; i duplicati ottengono un numero progressivo', () => {
    const d = new Date(2026, 0, 5, 7, 8, 9);
    expect(backupFileName(d)).toBe('mybudgets-backup-2026-01-05_070809.sqlite');
    expect(backupFileName(d, 2)).toBe('mybudgets-backup-2026-01-05_070809-2.sqlite');
  });

  it('listBackups considera solo i file con il nostro nome, dal più recente, anche con i progressivi', () => {
    for (const n of [
      'mybudgets-backup-2026-11-10_100000.sqlite', 'mybudgets-backup-2026-11-10_100000-2.sqlite',
      'mybudgets-backup-2026-11-09_235959.sqlite', 'mybudgets-backup-2026-11-10_100000-10.sqlite',
      // estranei: non devono comparire
      'notes.txt', 'altro.sqlite', 'mybudgets-backup-manuale.sqlite', 'mybudgets-backup-2026-11-10_100000.sqlite.part', 'x-mybudgets-backup-2026-11-10_100000.sqlite',
    ]) writeFileSync(join(folder, n), 'x');
    const list = listBackups(folder);
    expect(list.map((b) => b.name)).toEqual([
      'mybudgets-backup-2026-11-10_100000-10.sqlite', 'mybudgets-backup-2026-11-10_100000-2.sqlite',
      'mybudgets-backup-2026-11-10_100000.sqlite', 'mybudgets-backup-2026-11-09_235959.sqlite',
    ]);
    expect(list[3]).toMatchObject({ createdAt: '2026-11-09 23:59:59', size: 1 });
    expect(listBackups(join(dir, 'non-esiste'))).toEqual([]);
  });
});

describe('impostazioni del backup (F23)', () => {
  it('di partenza: nessuna cartella, disattivato, nessun backup', async () => {
    expect(await service().getSettings()).toEqual({ folder: null, enabled: false, maxBackups: 10, last: null, backups: [] });
    expect(MAX_BACKUPS).toBe(10);
  });

  it('salva cartella e attivazione e le rilegge', async () => {
    const s = await service().saveSettings({ folder, enabled: true });
    expect(s).toMatchObject({ folder, enabled: true });
    expect(await service().getSettings()).toMatchObject({ folder, enabled: true });
    await service().saveSettings({ folder, enabled: false });
    expect(await service().getSettings()).toMatchObject({ folder, enabled: false });
  });

  it('non si può attivare senza cartella; togliere la cartella disattiva il backup', async () => {
    await expect(service().saveSettings({ folder: null, enabled: true })).rejects.toMatchObject({ code: 'VALIDATION', field: 'folder' });
    await service().saveSettings({ folder, enabled: true });
    const cleared = await service().saveSettings({ folder: null, enabled: true }).catch((e) => e);
    expect(cleared.code).toBe('VALIDATION');
    const off = await service().saveSettings({ folder: '', enabled: false });
    expect(off).toMatchObject({ folder: null, enabled: false });
  });

  it('rifiuta cartelle inesistenti o che sono file', async () => {
    await expect(service().saveSettings({ folder: join(dir, 'manca'), enabled: false })).rejects.toThrow(/non esiste o non è scrivibile/);
    const file = join(dir, 'file.txt');
    writeFileSync(file, 'x');
    await expect(service().saveSettings({ folder: file, enabled: false })).rejects.toThrow(/non esiste o non è scrivibile/);
  });
});

describe('esecuzione del backup (F23)', () => {
  beforeEach(async () => {
    await service().saveSettings({ folder, enabled: true });
  });

  it('crea una copia completa e integra, senza file temporanei, e registra l\'esito', async () => {
    const run = await service().runBackup('manual');
    expect(run).toMatchObject({ ok: true, trigger: 'manual', message: 'mybudgets-backup-2026-11-10_183000.sqlite' });
    expect(files()).toEqual(['mybudgets-backup-2026-11-10_183000.sqlite']); // un solo file: niente .part, -wal o -shm
    const copy = copyOf(run.message);
    expect(copy.prepare('SELECT username FROM user').all()).toEqual([{ username: 'mario' }]);
    expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(copy.pragma('journal_mode', { simple: true })).toBe('delete'); // copia autonoma, non WAL
    copy.close();
    expect(files()).toHaveLength(1); // aprirla in sola lettura non lascia file accessori
    const s = await service().getSettings();
    expect(s.last).toMatchObject({ ok: true, trigger: 'manual', message: run.message });
    expect(s.backups.map((b) => b.name)).toEqual([run.message]);
  });

  it('include i dati scritti subito prima (anche quelli ancora nel journal WAL)', async () => {
    for (let i = 0; i < 50; i++) await db.execute("INSERT INTO `categorygroup` (`name`) VALUES (?)", [`gruppo ${i}`]);
    const run = await service().runBackup('manual');
    const copy = copyOf(run.message);
    expect((copy.prepare('SELECT COUNT(*) AS n FROM categorygroup').get() as { n: number }).n).toBe(50);
    copy.close();
  });

  it('non si intreccia con scritture in corso: la copia è coerente', async () => {
    const writes = Promise.all(Array.from({ length: 30 }, (_, i) => db.execute('INSERT INTO `categorygroup` (`name`) VALUES (?)', [`g${i}`])));
    const run = await service().runBackup('manual');
    await writes;
    const copy = copyOf(run.message);
    expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
    const n = (copy.prepare('SELECT COUNT(*) AS n FROM categorygroup').get() as { n: number }).n;
    expect(n).toBeGreaterThanOrEqual(0);
    expect(n).toBeLessThanOrEqual(30);
    copy.close();
  });

  it('due backup nello stesso secondo non si sovrascrivono: il secondo ha un progressivo', async () => {
    const a = await service().runBackup('manual');
    const b = await service().runBackup('manual');
    const c = await service().runBackup('manual');
    expect([a.message, b.message, c.message]).toEqual([
      'mybudgets-backup-2026-11-10_183000.sqlite', 'mybudgets-backup-2026-11-10_183000-2.sqlite', 'mybudgets-backup-2026-11-10_183000-3.sqlite',
    ]);
    expect((await service().getSettings()).backups.map((x) => x.name)).toEqual([c.message, b.message, a.message]);
  });

  it('ne conserva al massimo 10: dal 11° elimina i più vecchi', async () => {
    const names: string[] = [];
    for (let i = 0; i < 13; i++) {
      names.push((await service().runBackup('quit')).message);
      tick(60);
    }
    const left = files();
    expect(left).toHaveLength(10);
    expect(left).toEqual(names.slice(3).sort()); // spariti i 3 più vecchi, restano gli ultimi 10
    expect((await service().getSettings()).backups).toHaveLength(10);
  });

  it('la rotazione tocca SOLO i nostri file: gli altri nella cartella restano intatti', async () => {
    const others = ['notes.txt', 'altro.sqlite', 'mybudgets-backup-manuale.sqlite', 'foto.png'];
    for (const o of others) writeFileSync(join(folder, o), 'importante');
    for (let i = 0; i < 12; i++) { await service().runBackup('quit'); tick(60); }
    const left = files();
    for (const o of others) expect(left).toContain(o);
    expect(left.filter((n) => n.startsWith('mybudgets-backup-2026'))).toHaveLength(10);
  });

  it('il limite è configurabile e i residui .part di un backup interrotto vengono ripuliti', async () => {
    writeFileSync(join(folder, 'mybudgets-backup-2026-01-01_000000.sqlite.part'), 'a metà');
    for (let i = 0; i < 5; i++) { await service(3).runBackup('quit'); tick(60); }
    expect(files()).toHaveLength(3);
    expect(files().some((n) => n.endsWith('.part'))).toBe(false);
  });

  it('cartella sparita: errore chiaro registrato e nessun file; ripristinata la cartella tutto riparte', async () => {
    const gone = join(dir, 'gone');
    mkdirSync(gone);
    await service().saveSettings({ folder: gone, enabled: true });
    rmFolder(gone);
    await expect(service().runBackup('manual')).rejects.toMatchObject({ code: 'BACKUP', message: expect.stringContaining('non esiste o non è scrivibile') });
    expect((await service().getSettings()).last).toMatchObject({ ok: false, trigger: 'manual' });
    mkdirSync(gone);
    expect((await service().runBackup('manual')).ok).toBe(true);
    expect((await service().getSettings()).last?.ok).toBe(true);
  });

  it('una copia danneggiata non diventa un backup: si elimina e si segnala', async () => {
    const broken = Object.create(db) as SqliteDatabase;
    broken.backupTo = async (dest: string) => { writeFileSync(dest, 'non sono un database'); };
    await expect(new BackupService(broken, { now: () => new Date(clock) }).runBackup('manual')).rejects.toThrow(/controllo di integrità/);
    expect(files()).toEqual([]); // né il file finale né il .part
    expect((await service().getSettings()).last).toMatchObject({ ok: false });
  });

  it('senza cartella impostata il backup manuale è rifiutato', async () => {
    await service().saveSettings({ folder: null, enabled: false });
    await expect(service().runBackup('manual')).rejects.toMatchObject({ code: 'VALIDATION', field: 'folder' });
  });
});

describe('backup alla chiusura (F23)', () => {
  it('se non è attivo non fa nulla', async () => {
    await service().saveSettings({ folder, enabled: false });
    expect(await service().runIfEnabled()).toBeNull();
    expect(files()).toEqual([]);
  });

  it('se è attivo crea il backup con origine «quit»', async () => {
    await service().saveSettings({ folder, enabled: true });
    const run = await service().runIfEnabled();
    expect(run).toMatchObject({ ok: true, trigger: 'quit' });
    expect(files()).toHaveLength(1);
  });

  it('non solleva mai errori (non deve bloccare la chiusura) e li lascia registrati', async () => {
    const f2 = join(dir, 'f2');
    mkdirSync(f2);
    await service().saveSettings({ folder: f2, enabled: true });
    rmFolder(f2);
    const run = await service().runIfEnabled();
    expect(run).toMatchObject({ ok: false, trigger: 'quit' });
    expect(existsSync(f2)).toBe(false);
    expect((await service().getSettings()).last).toMatchObject({ ok: false });
  });

  it('un database senza impostazioni salvate (primo avvio) non fa nulla', async () => {
    expect(await service().runIfEnabled()).toBeNull();
  });
});

import { rmSync } from 'node:fs';
function rmFolder(p: string) {
  rmSync(p, { recursive: true, force: true });
}
