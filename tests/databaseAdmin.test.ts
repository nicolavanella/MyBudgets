import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../src/main/api';
import { runMigrations } from '../src/main/db/migrate';
import { SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { DatabaseAdmin, resetBackupName } from '../src/main/services/databaseAdmin';
import { applyDefaultData } from '../src/main/services/defaultData';
import { FixedUserContext } from '../src/main/userContext';
import { createFixture, insertExpense, type Fixture } from './helpers';

const DEFAULTS = join(__dirname, '..', 'resources', 'defaults');
const NOW = new Date('2026-12-15T09:08:07Z');

let f: Fixture;
beforeEach(async () => { f = await createFixture(); });

describe('scheda Database: elenco delle tabelle (F46)', () => {
  it('elenca tutte le tabelle, anche quelle interne, in ordine alfabetico e con il numero di righe', async () => {
    await insertExpense(f.db, f, { date: '2026-01-01', amount: 5, categoryID: f.catExtra, name: 'A' });
    const tables = await new DatabaseAdmin(f.db, { dbPath: ':memory:' }).listTables();
    const names = tables.map((t) => t.table);
    expect(names).toEqual([...names].sort());
    expect(names).toEqual(expect.arrayContaining(['account', 'app_settings', 'auth_session', 'crypto', 'expense', 'saved_query', 'schema_migrations', 'user', 'wealth']));
    expect(names.some((n) => n.startsWith('sqlite_'))).toBe(false);
    expect(names).not.toContain('transaction');
    expect(tables.find((t) => t.table === 'expense')!.rows).toBe(1);
    expect(tables.find((t) => t.table === 'user')!.rows).toBe(2);
    expect(tables.find((t) => t.table === 'schema_migrations')!.rows).toBe(SQLITE_MIGRATIONS.length);
  });
});

describe('Reset del database (F46)', () => {
  it('richiede di scrivere RESET e non tocca nulla altrimenti', async () => {
    const admin = new DatabaseAdmin(f.db, { dbPath: ':memory:' });
    for (const bad of ['', 'reset', 'Reset ', undefined, null, 1]) {
      await expect(admin.reset(bad)).rejects.toThrow(/Per confermare scrivi RESET/);
    }
    expect((await f.db.query('SELECT * FROM user')).length).toBe(2);
  });

  it('ricrea il database da zero: nessun utente né dato, schema completo e migrazioni registrate', async () => {
    await insertExpense(f.db, f, { date: '2026-01-01', amount: 5, categoryID: f.catExtra, name: 'A' });
    await f.db.execute("INSERT INTO app_settings (key, value) VALUES ('backup.folder', '/x')");
    const res = await new DatabaseAdmin(f.db, { dbPath: ':memory:', now: () => NOW }).reset('RESET');
    expect(res.backupPath).toBeNull(); // database in memoria: niente copia
    const count = (t: string) => res.tables.find((x) => x.table === t)!.rows;
    for (const t of ['user', 'account', 'expense', 'income', 'saving', 'investment', 'etf', 'crypto', 'saved_query', 'auth_session', 'wealth']) expect(count(t), t).toBe(0);
    expect(count('schema_migrations')).toBe(SQLITE_MIGRATIONS.length);
    expect(await f.db.queryOne("SELECT * FROM app_settings WHERE key = 'backup.folder'")).toBeUndefined(); // anche le impostazioni
    expect(count('app_settings')).toBe(7); // solo i predefiniti delle colonne, ricreati dalla migrazione 9
    // lo schema è utilizzabile: nuovo utente e conto
    await f.db.execute("INSERT INTO user (username, fullname, email, password, role) VALUES ('nuovo','N','n@x.it','x','admin')");
    expect((await f.db.queryOne<{ id: number }>('SELECT id FROM user'))!.id).toBe(1);
  });

  it('con la cartella dei default ricarica valute, gruppi e categorie', async () => {
    const res = await new DatabaseAdmin(f.db, { dbPath: ':memory:', defaultsDir: DEFAULTS }).reset('RESET');
    expect(res.tables.find((t) => t.table === 'categorygroup')!.rows).toBeGreaterThan(0);
    expect(res.tables.find((t) => t.table === 'category')!.rows).toBeGreaterThan(0);
    expect(res.tables.find((t) => t.table === 'currency')!.rows).toBeGreaterThan(0);
    expect(res.tables.find((t) => t.table === 'user')!.rows).toBe(0);
    // il marcatore dei default c'è: un nuovo avvio non li ricarica
    expect((await applyDefaultData(f.db, DEFAULTS)).applied).toBe(false);
  });

  it('le chiavi esterne tornano attive dopo il Reset', async () => {
    await new DatabaseAdmin(f.db, { dbPath: ':memory:' }).reset('RESET');
    expect((await f.db.queryOne<{ foreign_keys: number }>('PRAGMA foreign_keys'))!.foreign_keys).toBe(1);
    await expect(f.db.execute("INSERT INTO account (userID, name, currency) VALUES (999, 'x', 'EUR')")).rejects.toThrow(/foreign key/i);
  });

  describe('copia di sicurezza su file', () => {
    let dir: string;
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'mybudgets-reset-')); });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('crea accanto al database una copia con i dati di prima, poi ricrea il database', async () => {
      const dbPath = join(dir, 'mybudgets.sqlite');
      const db = SqliteDatabase.open(dbPath);
      await runMigrations(db, SQLITE_MIGRATIONS);
      await db.execute("INSERT INTO user (id, username, fullname, email, password, role) VALUES (3,'u','U','u@x.it','x','admin')");
      const res = await new DatabaseAdmin(db, { dbPath, now: () => NOW }).reset('RESET');
      expect(res.backupPath).toBe(join(dir, 'mybudgets-prima-del-reset-20261215-090807.sqlite'));
      expect(readdirSync(dir).filter((n) => n.includes('prima-del-reset'))).toHaveLength(1);
      expect(res.tables.find((t) => t.table === 'user')!.rows).toBe(0);
      const copy = SqliteDatabase.open(res.backupPath!);
      expect((await copy.query('SELECT username FROM user'))).toEqual([{ username: 'u' }]);
      await copy.close();
      await db.close();
      expect(existsSync(dbPath)).toBe(true);
    });
  });

  it('il nome della copia è ordinabile per data', () => {
    expect(resetBackupName(NOW)).toBe('mybudgets-prima-del-reset-20261215-090807.sqlite');
  });

  describe('via API', () => {
    it('è riservato agli amministratori; dopo il Reset si riverifica la sessione', async () => {
      await f.db.execute("UPDATE user SET role = 'admin' WHERE id = ?", [f.userId]);
      await f.db.execute("UPDATE user SET role = 'user' WHERE id = ?", [f.otherUserId]);
      let revalidated = 0;
      const mk = (id: number) => createApi({ db: f.db, userContext: new FixedUserContext(id), appVersion: 't', dbPath: ':memory:', afterImport: async () => { revalidated += 1; } });
      await expect(mk(f.otherUserId).getDatabaseOverview()).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(mk(f.otherUserId).resetDatabase('RESET')).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect((await f.db.query('SELECT * FROM user')).length).toBe(2);
      const admin = mk(f.userId);
      expect((await admin.getDatabaseOverview()).length).toBeGreaterThan(10);
      await expect(admin.resetDatabase('no')).rejects.toThrow(/RESET/);
      expect(revalidated).toBe(0);
      const res = await admin.resetDatabase('RESET');
      expect(res.tables.find((t) => t.table === 'user')!.rows).toBe(0);
      expect(revalidated).toBe(1);
    });
  });
});

describe('primo anno delle voci per il filtro Anno (F47)', () => {
  const api = () => createApi({ db: f.db, userContext: new FixedUserContext(f.userId), appVersion: 't', dbPath: ':memory:' });

  it('senza voci è null', async () => {
    expect(await api().getFirstEntryYear()).toBeNull();
  });

  it('è l\'anno della voce più vecchia tra entrate, spese, risparmi e investimenti (data di inizio per gli investimenti)', async () => {
    const ins = (sql: string, params: unknown[]) => f.db.execute(sql, params as never);
    await insertExpense(f.db, f, { date: '2023-06-01', amount: 1, categoryID: f.catExtra, name: 'S' });
    expect(await api().getFirstEntryYear()).toBe(2023);
    await ins("INSERT INTO `saving` (`userID`,`accountID`,`categoryID`,`name`,`date`,`currentAmount`,`currency`) VALUES (?,?,?,?,?,?,?)", [f.userId, f.accountA, f.catExtra, 's', '2021-03-10', 1, 'EUR']);
    expect(await api().getFirstEntryYear()).toBe(2021);
    await ins("INSERT INTO `investment` (`userID`,`accountID`,`categoryID`,`name`,`startDate`,`investedAmount`,`currency`) VALUES (?,?,?,?,?,?,?)", [f.userId, f.accountA, f.catExtra, 'i', '2019-12-31', 1, 'EUR']);
    expect(await api().getFirstEntryYear()).toBe(2019);
    await ins("INSERT INTO `income` (`userID`,`accountID`,`categoryID`,`name`,`date`,`amount`,`currency`) VALUES (?,?,?,?,?,?,?)", [f.userId, f.accountA, f.catSalary, 'in', '2017-01-01', 1, 'EUR']);
    expect(await api().getFirstEntryYear()).toBe(2017);
  });

  it('conta solo le voci dell\'utente connesso', async () => {
    await f.db.execute("INSERT INTO `expense` (`userID`,`categoryID`,`accountID`,`name`,`date`,`amount`,`currency`) VALUES (?,?,?,?,?,?,?)", [f.otherUserId, f.catExtra, f.otherAccount, 'altrui', '2010-01-01', 1, 'EUR']);
    expect(await api().getFirstEntryYear()).toBeNull();
    await insertExpense(f.db, f, { date: '2024-02-02', amount: 1, categoryID: f.catExtra, name: 'mia' });
    expect(await api().getFirstEntryYear()).toBe(2024);
  });
});
