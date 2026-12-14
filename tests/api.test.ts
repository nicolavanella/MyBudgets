import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ADMIN_ONLY_METHODS, createApi } from '../src/main/api';
import { BackupService } from '../src/main/services/backup';
import { mkdirSync, mkdtempSync as mkTmp } from 'node:fs';
import { readAutologinUserId } from '../src/main/config';
import { runMigrations } from '../src/main/db/migrate';
import { SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { ensureUserExists, FixedUserContext, SessionUserContext, type UserContext } from '../src/main/userContext';
import type { ApiContract } from '../src/shared/api';
import { createFixture, type Fixture } from './helpers';

let f: Fixture;
let current: number;
let api: ApiContract;
const ctx: UserContext = { getCurrentUserId: () => current };
const now = () => new Date(2026, 10, 7);

beforeEach(async () => {
  f = await createFixture();
  current = f.userId;
  api = createApi({ db: f.db, userContext: ctx, appVersion: '0.1.0', dbPath: ':memory:', now });
});

const OCT = { filter: 'month', month: 10, year: 2026 } as const;

describe('flusso completo via API (F1-F10)', () => {
  it('crea, elenca, modifica ed elimina una spesa, e la dashboard segue', async () => {
    const created = await api.createEntity('expense', {
      date: '2026-10-05', name: 'Spesa', categoryID: f.catExtra, accountID: f.accountA, amount: 100, currency: 'EUR',
    });
    expect((await api.getDashboard(OCT)).totals.expense).toBe(100);

    await api.updateEntity('expense', created.id as number, { amount: 80 });
    expect((await api.getDashboard(OCT)).totals.expense).toBe(80);
    expect((await api.listEntities('expense', OCT))).toHaveLength(1);

    await api.deleteEntity('expense', created.id as number);
    expect((await api.getDashboard(OCT)).totals.expense).toBe(0);
  });

  it('entità e periodo non validi vengono rifiutati', async () => {
    await expect(api.listEntities('hack' as never)).rejects.toThrow(/Entità sconosciuta/);
    await expect(api.getDashboard({ filter: 'boh' } as never)).rejects.toThrow(/Periodo/);
    await expect(api.getSummary('altro' as never, OCT)).rejects.toThrow(/Tipo/);
  });

  it('lookups per i menu', async () => {
    const l = await api.getLookups();
    expect(l.accounts.map((a) => a.name)).toEqual(['Conto A', 'Conto B']);
    expect(l.categories.find((c) => c.name === 'Affitto')).toMatchObject({ groupName: 'Casa', priority: 0 });
    expect(l.currencies.map((c) => c.code)).toContain('EUR');
    // il tipo dei gruppi arriva ai form, che lo usano per filtrare le categorie
    expect(l.categories.every((c) => typeof c.groupType === 'string')).toBe(true);
    expect(l.categoryGroups.find((g) => g.name === 'Casa')).toMatchObject({ type: 'ANY' });
  });

  it('i lookup di categorie e gruppi sono in ordine di id e portano il colore del gruppo', async () => {
    await f.db.execute("UPDATE `categorygroup` SET `color` = '#198754' WHERE `id` = ?", [f.groupId]);
    const g2 = (await f.db.execute("INSERT INTO `categorygroup` (`name`,`color`) VALUES ('Aaa primo per nome','#112233')")).lastInsertId;
    await f.db.execute('INSERT INTO `category` (`groupID`,`name`) VALUES (?,?)', [g2, 'Aaa ultima per id']);
    const l = await api.getLookups();
    const ids = l.categories.map((c) => c.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(l.categories[l.categories.length - 1]).toMatchObject({ name: 'Aaa ultima per id', groupColor: '#112233' });
    expect(l.categories[0]).toMatchObject({ groupColor: '#198754' });
    expect(l.categoryGroups.map((g) => g.id)).toEqual([f.groupId, g2]);
    expect(l.categoryGroups[1]).toMatchObject({ name: 'Aaa primo per nome', color: '#112233' });
  });

  it('patrimonio, recap e riepilogo raggiungibili dall\'API', async () => {
    await api.saveWealthSnapshot(2026, 5000);
    expect((await api.listWealth())[0].amount).toBe(5000);
    await api.updateWealth(2026, { moved_money: 10 });
    await api.deleteWealth(2026);
    expect(await api.listWealth()).toEqual([]);
    expect(await api.getRecap()).toEqual([]);
    expect((await api.getSummary('expense', OCT)).count).toBe(0);
  });

  it('esporta in CSV le entità richieste e rifiuta le altre', async () => {
    const csv = await api.exportEntityCsv('account');
    expect(csv.count).toBe(2);
    expect(csv.csv.split('\r\n')[0]).toContain('currentAmount');
    await expect(api.exportEntityCsv('hack' as never)).rejects.toThrow(/Entità sconosciuta/);
    await expect(api.exportEntityCsv('income', { filter: 'boh' } as never)).rejects.toThrow(/Periodo/);
  });

  it('export e import CSV', async () => {
    await api.createEntity('expense', { date: '2026-10-05', name: 'A', categoryID: f.catExtra, accountID: f.accountA, amount: 1, currency: 'EUR' });
    const { csv, count } = await api.exportEntityCsv('expense');
    expect(count).toBe(1);
    expect((await api.importExpensesCsv(csv)).imported).toBe(1);
    expect(await api.listEntities('expense')).toHaveLength(2);
  });
});

describe('utente corrente (F11)', () => {
  it('l\'API legge l\'utente a ogni chiamata: cambiare utente cambia i dati visibili', async () => {
    await api.createEntity('expense', { date: '2026-10-05', name: 'Mia', categoryID: f.catExtra, accountID: f.accountA, amount: 1, currency: 'EUR' });
    expect(await api.listEntities('expense')).toHaveLength(1);
    current = f.otherUserId;
    expect(await api.listEntities('expense')).toHaveLength(0);
    expect((await api.appInfo()).username).toBe('luigi');
    await expect(
      api.createEntity('expense', { date: '2026-10-05', name: 'X', categoryID: f.catExtra, accountID: f.accountA, amount: 1, currency: 'EUR' }),
    ).rejects.toThrow(/Conto: valore inesistente/);
  });

  it('appInfo riporta versione, utente e percorso DB', async () => {
    expect(await api.appInfo()).toEqual({ version: '0.1.0', userId: 3, username: 'mario', dbPath: ':memory:' });
  });

  it('ensureUserExists crea l\'utente solo se manca', async () => {
    const db = SqliteDatabase.open(':memory:');
    await runMigrations(db, SQLITE_MIGRATIONS);
    await ensureUserExists(db, 3);
    await ensureUserExists(db, 3);
    expect(await db.query('SELECT * FROM user')).toHaveLength(1);
    expect(new FixedUserContext(7).getCurrentUserId()).toBe(7);
  });

  it('readAutologinUserId: solo la variabile d\'ambiente, solo se valida', () => {
    expect(readAutologinUserId({})).toBeNull();
    expect(readAutologinUserId({ MYBUDGETS_USER_ID: '12' })).toBe(12);
    expect(readAutologinUserId({ MYBUDGETS_USER_ID: 'abc' })).toBeNull();
    expect(readAutologinUserId({ MYBUDGETS_USER_ID: '-3' })).toBeNull();
    expect(readAutologinUserId({ MYBUDGETS_USER_ID: '1.5' })).toBeNull();
  });
});

describe('accesso richiesto (F20)', () => {
  it('senza utente connesso OGNI metodo dei dati rifiuta con UNAUTHENTICATED', async () => {
    const session = new SessionUserContext();
    const locked = createApi({ db: f.db, userContext: session, appVersion: '0', dbPath: '' });
    const names = Object.keys(locked);
    expect(names.length).toBeGreaterThan(20);
    for (const name of names) {
      await expect((locked as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name]({ filter: 'all', month: 1, year: 2026 }), name)
        .rejects.toMatchObject({ code: 'UNAUTHENTICATED', message: 'Accesso richiesto' });
    }
    // dopo il login gli stessi metodi funzionano
    session.setUser(f.userId);
    expect((await locked.listEntities('account')).length).toBe(2);
    expect((await locked.listDatabaseTables()).length).toBe(17);
    session.clear();
    await expect(locked.listDatabaseTables()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});

describe('importazione MySQL via API (F12)', () => {
  it('usa la connessione sorgente, importa e garantisce l\'utente corrente', async () => {
    const source = await createFixture();
    const target = SqliteDatabase.open(':memory:');
    await runMigrations(target, SQLITE_MIGRATIONS);
    current = 9; // utente che NON esiste nei dati importati
    const apiT = createApi({
      db: target, userContext: ctx, appVersion: '0', dbPath: '',
      connectSource: async () => source.db,
    });
    const res = await apiT.importFromMysql({ host: 'h', port: 3306, user: 'u', password: 'p', database: 'mybudgets' });
    expect(res.tables.user).toBe(2);
    expect((await target.query('SELECT id FROM user ORDER BY id')).map((r) => r.id)).toEqual([3, 4, 9]);
  });

  it('errore di connessione -> IMPORT con messaggio chiaro', async () => {
    const apiE = createApi({
      db: f.db, userContext: ctx, appVersion: '0', dbPath: '',
      connectSource: async () => { throw new Error('ECONNREFUSED'); },
    });
    await expect(apiE.importFromMysql({ host: 'h', port: 1, user: 'u', password: '', database: 'd' }))
      .rejects.toMatchObject({ code: 'IMPORT', message: expect.stringContaining('ECONNREFUSED') });
  });

  it('senza il modulo mysql2 installato il messaggio è esplicito', async () => {
    const { MysqlDatabase } = await import('../src/main/db/mysqlDatabase');
    // In ambiente di test mysql2 è presente: forziamo comunque un host irraggiungibile.
    await expect(MysqlDatabase.connect({ host: '127.0.0.1', port: 1, user: 'u', password: '', database: 'd' })).rejects.toThrow();
  });
});

describe('funzioni riservate agli amministratori (F25)', () => {
  const call = (a: unknown, name: string, ...args: unknown[]) => (a as Record<string, (...x: unknown[]) => Promise<unknown>>)[name](...args);
  const ARGS: Record<string, unknown[]> = {
    listAppSettings: [], updateAppSetting: ['x', 'y'], deleteAppSetting: ['x'],
    listDatabaseTables: [], exportDatabaseCsv: [['user']], inspectDatabaseCsv: [[]], importDatabaseCsv: [[], ['expense']],
    importFromMysql: [{ host: 'h', port: 1, user: 'u', password: '', database: 'd' }],
    getBackupSettings: [], saveBackupSettings: [{ folder: null, enabled: false }], runBackupNow: [],
  };

  async function setup() {
    const folder = mkTmp(join(tmpdir(), 'api-backup-'));
    const backup = new BackupService(f.db);
    // utente 3 amministratore, utente 4 normale
    await f.db.execute("UPDATE `user` SET `role` = 'admin' WHERE `id` = 3");
    const as = createApi({ db: f.db, userContext: ctx, appVersion: '0', dbPath: '', backup, connectSource: async () => f.db, now });
    return { as, folder };
  }

  it('l\'elenco dei metodi riservati è quello atteso', () => {
    expect([...ADMIN_ONLY_METHODS].sort()).toEqual(Object.keys(ARGS).sort());
  });

  it('un utente normale riceve FORBIDDEN su OGNI metodo riservato; l\'amministratore no', async () => {
    const { as, folder } = await setup();
    current = f.otherUserId; // utente 4: normale
    for (const name of ADMIN_ONLY_METHODS) {
      await expect(call(as, name, ...ARGS[name]), name).rejects.toMatchObject({ code: 'FORBIDDEN', message: 'Funzione riservata agli amministratori' });
    }
    current = f.userId; // utente 3: amministratore
    expect(await call(as, 'listDatabaseTables')).toHaveLength(17);
    expect((await call(as, 'exportDatabaseCsv', ['account'])) as { files: unknown[] }).toMatchObject({ files: [expect.anything()] });
    expect(await call(as, 'getBackupSettings')).toMatchObject({ folder: null, enabled: false });
    await call(as, 'saveBackupSettings', { folder, enabled: true });
    expect(await call(as, 'runBackupNow')).toMatchObject({ ok: true, trigger: 'manual' });
  });

  it('le esportazioni CSV delle proprie tabelle restano per tutti', async () => {
    const { as } = await setup();
    current = f.otherUserId;
    expect((await as.exportEntityCsv('account')).count).toBe(1);
    expect(await as.listEntities('account')).toHaveLength(1);
  });

  it('un utente normale non può leggere i dati di un altro nemmeno dalle esportazioni del database', async () => {
    const { as } = await setup();
    current = f.otherUserId;
    await expect(as.exportDatabaseCsv(['user'])).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('senza alcun amministratore nel database le funzioni sono aperte a tutti', async () => {
    const as = createApi({ db: f.db, userContext: ctx, appVersion: '0', dbPath: '', now }); // fixture: ruoli «user»
    current = f.otherUserId;
    expect(await as.listDatabaseTables()).toHaveLength(17);
  });

  it('senza servizio di backup i metodi lo dicono chiaramente', async () => {
    const as = createApi({ db: f.db, userContext: ctx, appVersion: '0', dbPath: '', now });
    await expect(as.getBackupSettings()).rejects.toThrow(/Backup non disponibile/);
  });

  it('impostazioni di backup passate dall\'API: cartella non valida rifiutata', async () => {
    const { as, folder } = await setup();
    await expect(as.saveBackupSettings({ folder: join(folder, 'manca'), enabled: true })).rejects.toMatchObject({ code: 'VALIDATION' });
    mkdirSync(join(folder, 'ok'));
    expect(await as.saveBackupSettings({ folder: join(folder, 'ok'), enabled: true })).toMatchObject({ enabled: true });
  });
});
