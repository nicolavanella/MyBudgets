import { beforeEach, describe, expect, it } from 'vitest';
import { createApi } from '../src/main/api';
import { runMigrations } from '../src/main/db/migrate';
import { SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { LookupRepository } from '../src/main/repositories/lookupRepository';
import { CrudRepository } from '../src/main/repositories/crudRepository';
import { exportEntityCsv } from '../src/main/services/entityCsvExport';
import { parseCsv } from '../src/main/services/csv';
import { FixedUserContext } from '../src/main/userContext';
import { createFixture, type Fixture } from './helpers';

let f: Fixture;
let crud: CrudRepository;
beforeEach(async () => {
  f = await createFixture();
  crud = new CrudRepository(f.db);
});

const flags = async (userId: number) =>
  f.db.query<{ id: number; isDefaultIncome: number; isDefaultExpense: number }>(
    'SELECT `id`,`isDefaultIncome`,`isDefaultExpense` FROM `account` WHERE `userID` = ? ORDER BY `id`', [userId]);

describe('conto predefinito per entrate e spese (F32)', () => {
  it('per default nessun conto è predefinito', async () => {
    expect((await flags(f.userId)).every((a) => a.isDefaultIncome === 0 && a.isDefaultExpense === 0)).toBe(true);
  });

  it('si imposta il conto delle entrate e quello delle spese in modo indipendente', async () => {
    await crud.update('account', f.userId, f.accountA, { isDefaultIncome: true });
    await crud.update('account', f.userId, f.accountB, { isDefaultExpense: true });
    expect(await flags(f.userId)).toEqual([
      { id: f.accountA, isDefaultIncome: 1, isDefaultExpense: 0 },
      { id: f.accountB, isDefaultIncome: 0, isDefaultExpense: 1 },
    ]);
  });

  it('lo stesso conto può essere predefinito per entrambi', async () => {
    await crud.update('account', f.userId, f.accountA, { isDefaultIncome: true, isDefaultExpense: true });
    expect((await flags(f.userId))[0]).toMatchObject({ isDefaultIncome: 1, isDefaultExpense: 1 });
  });

  it('impostare un nuovo predefinito toglie il flag al precedente (solo per quel tipo)', async () => {
    await crud.update('account', f.userId, f.accountA, { isDefaultIncome: true, isDefaultExpense: true });
    await crud.update('account', f.userId, f.accountB, { isDefaultIncome: true });
    expect(await flags(f.userId)).toEqual([
      { id: f.accountA, isDefaultIncome: 0, isDefaultExpense: 1 },
      { id: f.accountB, isDefaultIncome: 1, isDefaultExpense: 0 },
    ]);
  });

  it('anche creando un conto già predefinito', async () => {
    await crud.update('account', f.userId, f.accountA, { isDefaultExpense: true });
    const created = await crud.create('account', f.userId, { name: 'Nuovo', currency: 'EUR', isDefaultExpense: true });
    expect(created.isDefaultExpense).toBe(1);
    expect((await flags(f.userId))[0].isDefaultExpense).toBe(0);
  });

  it('togliere il flag non ne attiva altri; salvare un conto senza flag non tocca gli altri', async () => {
    await crud.update('account', f.userId, f.accountA, { isDefaultIncome: true });
    await crud.update('account', f.userId, f.accountB, { name: 'Rinominato' });
    expect((await flags(f.userId))[0].isDefaultIncome).toBe(1);
    await crud.update('account', f.userId, f.accountA, { isDefaultIncome: false });
    expect((await flags(f.userId)).every((a) => a.isDefaultIncome === 0)).toBe(true);
  });

  it('ogni utente ha i propri predefiniti: non si toccano a vicenda', async () => {
    await crud.update('account', f.userId, f.accountA, { isDefaultIncome: true });
    await crud.update('account', f.otherUserId, f.otherAccount, { isDefaultIncome: true });
    expect((await flags(f.userId))[0].isDefaultIncome).toBe(1);
    expect((await flags(f.otherUserId))[0].isDefaultIncome).toBe(1);
  });

  it('il database garantisce l\'unicità anche con scritture dirette', async () => {
    await f.db.execute('UPDATE `account` SET `isDefaultIncome` = 1 WHERE `id` = ?', [f.accountA]);
    await expect(f.db.execute('UPDATE `account` SET `isDefaultIncome` = 1 WHERE `id` = ?', [f.accountB])).rejects.toThrow(/UNIQUE/i);
  });

  it('eliminando il conto predefinito il predefinito sparisce senza lasciare riferimenti', async () => {
    const created = await crud.create('account', f.userId, { name: 'Da eliminare', currency: 'EUR', isDefaultIncome: true });
    await crud.delete('account', f.userId, Number(created.id));
    expect((await flags(f.userId)).some((a) => a.isDefaultIncome === 1)).toBe(false);
  });

  it('anche Risparmi e Investimenti hanno il proprio conto predefinito, indipendente dagli altri (F32)', async () => {
    await crud.update('account', f.userId, f.accountA, { isDefaultSaving: true, isDefaultIncome: true });
    await crud.update('account', f.userId, f.accountB, { isDefaultInvestment: true, isDefaultSaving: true });
    expect(await f.db.query('SELECT `id`,`isDefaultIncome`,`isDefaultSaving`,`isDefaultInvestment` FROM `account` WHERE `userID` = ? ORDER BY `id`', [f.userId])).toEqual([
      { id: f.accountA, isDefaultIncome: 1, isDefaultSaving: 0, isDefaultInvestment: 0 },
      { id: f.accountB, isDefaultIncome: 0, isDefaultSaving: 1, isDefaultInvestment: 1 },
    ]);
    const l = await new LookupRepository(f.db).getAll(f.userId);
    expect(l.accounts.find((a) => a.id === f.accountB)).toMatchObject({ isDefaultSaving: 1, isDefaultInvestment: 1 });
  });

  it('la tabella dei conti non mostra flag, IBAN e BIC/SWIFT, che restano nel form', async () => {
    const { ENTITIES } = await import('../src/shared/entities');
    const { listColumns, fields } = ENTITIES.account;
    expect(listColumns).toEqual(['name', 'description', 'start_amount', 'bank']);
    for (const name of ['iban', 'BIC_SWIFT', 'isDefaultIncome', 'isDefaultExpense', 'isDefaultSaving', 'isDefaultInvestment']) {
      expect(fields.map((x) => x.name)).toContain(name);
    }
  });

  it('i lookups espongono i flag (la UI li usa per preselezionare il conto)', async () => {
    await crud.update('account', f.userId, f.accountB, { isDefaultExpense: true });
    const l = await new LookupRepository(f.db).getAll(f.userId);
    expect(l.accounts.find((a) => a.id === f.accountB)).toMatchObject({ isDefaultExpense: 1, isDefaultIncome: 0 });
  });

  it('l\'esportazione CSV dei conti include le due colonne', async () => {
    await crud.update('account', f.userId, f.accountA, { isDefaultIncome: true });
    const { csv } = await exportEntityCsv(f.db, f.userId, 'account');
    const [head, first] = parseCsv(csv);
    expect(head).toEqual(expect.arrayContaining(['isDefaultIncome', 'isDefaultExpense']));
    expect(first[head.indexOf('isDefaultIncome')]).toBe('1');
  });
});

describe('migrazione 6 su un database esistente', () => {
  it('i conti esistenti restano senza predefinito e i dati non vengono toccati', async () => {
    const db = SqliteDatabase.open(':memory:');
    await runMigrations(db, SQLITE_MIGRATIONS.filter((m) => m.version < 6));
    await db.execute("INSERT INTO `user` (`id`,`username`,`fullname`,`email`,`password`,`role`) VALUES (3,'m','m','m@t.it','x','user')");
    await db.execute("INSERT INTO `account` (`userID`,`name`,`currency`,`start_amount`) VALUES (3,'Vecchio','EUR',10)");
    expect(await runMigrations(db, SQLITE_MIGRATIONS)).toEqual([6, 7, 8, 9]);
    expect(await db.queryOne('SELECT `name`,`start_amount`,`isDefaultIncome`,`isDefaultExpense`,`isDefaultSaving`,`isDefaultInvestment` FROM `account`')).toEqual({ name: 'Vecchio', start_amount: 10, isDefaultIncome: 0, isDefaultExpense: 0, isDefaultSaving: 0, isDefaultInvestment: 0 });
    const names = (await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'")).map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(['crypto', 'crypto_price']));
    await db.close();
  });
});

describe('API: i metodi nuovi richiedono un utente connesso', () => {
  it('getEntrySuggestions rifiuta tipi non validi', async () => {
    const api = createApi({ db: f.db, userContext: new FixedUserContext(f.userId), appVersion: 't', dbPath: ':memory:' });
    await expect(api.getEntrySuggestions('saving' as never)).rejects.toThrow(/non valido/);
    await expect(api.getEntrySuggestions('expense')).resolves.toEqual({ names: [], descriptions: [] });
  });
});
