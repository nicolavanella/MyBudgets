import { beforeEach, describe, expect, it } from 'vitest';
import { LookupRepository } from '../src/main/repositories/lookupRepository';
import { CrudRepository } from '../src/main/repositories/crudRepository';
import { exportEntityCsv } from '../src/main/services/entityCsvExport';
import { parseCsv } from '../src/main/services/csv';
import { createFixture, type Fixture } from './helpers';

let f: Fixture;
let crud: CrudRepository;
beforeEach(async () => { f = await createFixture(); crud = new CrudRepository(f.db); });

describe('tipologie dei conti (F39)', () => {
  it('i conti esistenti e i nuovi sono usabili per tutte le tipologie', async () => {
    const created = await crud.create('account', f.userId, { name: 'Nuovo', currency: 'EUR' });
    expect(created).toMatchObject({ useForIncome: 1, useForExpense: 1, useForSaving: 1, useForInvestment: 1 });
    const l = await new LookupRepository(f.db).getAll(f.userId);
    expect(l.accounts.every((a) => a.useForIncome === 1 && a.useForExpense === 1 && a.useForSaving === 1 && a.useForInvestment === 1)).toBe(true);
  });

  it('si può togliere una tipologia; i lookups la riportano', async () => {
    await crud.update('account', f.userId, f.accountA, { useForInvestment: false, useForSaving: false });
    const l = await new LookupRepository(f.db).getAll(f.userId);
    expect(l.accounts.find((a) => a.id === f.accountA)).toMatchObject({ useForInvestment: 0, useForSaving: 0, useForIncome: 1 });
  });

  it('un conto non usato per un tipo non può esserne il predefinito (anche con una modifica parziale)', async () => {
    await expect(crud.create('account', f.userId, { name: 'X', currency: 'EUR', useForIncome: false, isDefaultIncome: true })).rejects.toThrow(/non usato per le entrate/);
    await crud.update('account', f.userId, f.accountA, { useForExpense: false });
    await expect(crud.update('account', f.userId, f.accountA, { isDefaultExpense: true })).rejects.toThrow(/non usato per le spese/);
    await crud.update('account', f.userId, f.accountB, { isDefaultSaving: true });
    await expect(crud.update('account', f.userId, f.accountB, { useForSaving: false })).rejects.toThrow(/non usato per i risparmi/);
    // coerente: tolgo il predefinito e la tipologia insieme
    await crud.update('account', f.userId, f.accountB, { useForSaving: false, isDefaultSaving: false });
    expect(await f.db.queryOne('SELECT useForSaving, isDefaultSaving FROM account WHERE id = ?', [f.accountB])).toEqual({ useForSaving: 0, isDefaultSaving: 0 });
  });

  it('predefinito e tipologia coerenti si salvano insieme', async () => {
    const c = await crud.create('account', f.userId, { name: 'Solo spese', currency: 'EUR', useForIncome: false, useForSaving: false, useForInvestment: false, isDefaultExpense: true });
    expect(c).toMatchObject({ useForIncome: 0, useForExpense: 1, isDefaultExpense: 1 });
  });

  it('un movimento già registrato su un conto non più usato per quel tipo resta valido', async () => {
    await f.db.execute("INSERT INTO `expense` (`userID`,`categoryID`,`accountID`,`name`,`date`,`amount`,`currency`) VALUES (?,?,?,?,?,?,?)", [f.userId, f.catExtra, f.accountA, 'Vecchia', '2026-01-01', 5, 'EUR']);
    await crud.update('account', f.userId, f.accountA, { useForExpense: false });
    expect(await f.db.query('SELECT name FROM expense WHERE accountID = ?', [f.accountA])).toHaveLength(1);
  });

  it('l\'esportazione CSV dei conti include le colonne delle tipologie', async () => {
    const { csv } = await exportEntityCsv(f.db, f.userId, 'account');
    expect(parseCsv(csv)[0]).toEqual(expect.arrayContaining(['useForIncome', 'useForExpense', 'useForSaving', 'useForInvestment']));
  });
});
