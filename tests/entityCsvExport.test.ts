import { beforeEach, describe, expect, it } from 'vitest';
import { CrudRepository } from '../src/main/repositories/crudRepository';
import { parseCsv } from '../src/main/services/csv';
import { exportEntityCsv, EXPORTABLE_ENTITIES } from '../src/main/services/entityCsvExport';
import { createFixture, insertIncome, type Fixture } from './helpers';

let f: Fixture;
let crud: CrudRepository;
const NOW = new Date('2026-11-08T10:00:00Z');

beforeEach(async () => {
  f = await createFixture();
  crud = new CrudRepository(f.db);
});

const table = async (key: Parameters<typeof exportEntityCsv>[2], period?: Parameters<typeof exportEntityCsv>[3]) => {
  const res = await exportEntityCsv(f.db, f.userId, key, period, NOW);
  const [header, ...rows] = parseCsv(res.csv);
  const objects = rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
  return { res, header, objects };
};

describe('esportazione CSV di entità (F13)', () => {
  it('copre Spese, Entrate, Risparmi, Investimenti, Conti e Trasferimenti', () => {
    expect([...EXPORTABLE_ENTITIES].sort()).toEqual(['account', 'accounttransfer', 'expense', 'income', 'investment', 'saving']);
  });

  it('entrate: id + campi + nomi leggibili di categoria, conto e pagatore', async () => {
    const payer = await crud.create('payer', f.userId, { name: 'Azienda, SRL' });
    await crud.create('income', f.userId, {
      date: '2026-10-01', name: 'Stipendio', categoryID: f.catSalary, accountID: f.accountA, payerID: payer.id,
      amount: 2000, grossAmount: 2600, withholdings: 600, currency: 'EUR', description: 'ottobre "netto"',
    });
    const { res, header, objects } = await table('income');
    expect(res.count).toBe(1);
    expect(res.suggestedName).toBe('entrate-2026-11-08.csv');
    expect(header.slice(0, 2)).toEqual(['id', 'date']);
    expect(header).toEqual(expect.arrayContaining(['categoryID', 'categoryName', 'accountID', 'accountName', 'payerID', 'payerName']));
    expect(objects[0]).toMatchObject({
      name: 'Stipendio', categoryName: 'Stipendio', accountName: 'Conto A', payerName: 'Azienda, SRL',
      amount: '2000', grossAmount: '2600', description: 'ottobre "netto"', categoryID: String(f.catSalary),
    });
  });

  it('rispetta il periodo selezionato e l\'isolamento tra utenti', async () => {
    await insertIncome(f.db, f, { date: '2026-10-05', amount: 1, categoryID: f.catSalary });
    await insertIncome(f.db, f, { date: '2026-11-05', amount: 2, categoryID: f.catSalary });
    await insertIncome(f.db, f, { date: '2026-10-06', amount: 99, categoryID: f.catSalary, userID: 4, accountID: f.otherAccount });
    const oct = await table('income', { filter: 'month', month: 10, year: 2026 });
    expect(oct.objects.map((o) => o.amount)).toEqual(['1']);
    const all = await table('income', { filter: 'all', month: 1, year: 2026 });
    expect(all.objects.map((o) => o.amount).sort()).toEqual(['1', '2']);
    const noPeriod = await table('income');
    expect(noPeriod.res.count).toBe(2);
  });

  it('conti: include il saldo attuale e ignora il periodo', async () => {
    await insertIncome(f.db, f, { date: '2020-01-01', amount: 500, categoryID: f.catSalary });
    const { res, header, objects } = await table('account', { filter: 'month', month: 1, year: 2030 });
    expect(res.suggestedName).toBe('conti-2026-11-08.csv');
    expect(header[header.length - 1]).toBe('currentAmount');
    expect(objects.map((o) => o.name)).toEqual(['Conto A', 'Conto B']);
    expect(objects[0].currentAmount).toBe('1500');
    expect(objects[1].currentAmount).toBe('0');
  });

  it('trasferimenti: nomi dei conti di origine e destinazione', async () => {
    await crud.create('accounttransfer', f.userId, { date: '2026-10-05', fromAccountID: f.accountA, toAccountID: f.accountB, amount: 100, currency: 'EUR' });
    const { res, objects } = await table('accounttransfer');
    expect(res.suggestedName).toBe('trasferimenti-2026-11-08.csv');
    expect(objects[0]).toMatchObject({ fromAccountName: 'Conto A', toAccountName: 'Conto B', amount: '100' });
  });

  it('risparmi e investimenti', async () => {
    await crud.create('saving', f.userId, { date: '2026-10-01', name: 'Fondo', categoryID: f.catExtra, accountID: f.accountA, currentAmount: 400, targetAmount: 1000, currency: 'EUR' });
    await crud.create('investment', f.userId, { startDate: '2026-10-15', name: 'ETF', categoryID: f.catExtra, accountID: f.accountA, investedAmount: 1000, currentValue: 1100, currency: 'EUR' });
    const s = await table('saving');
    expect(s.res.suggestedName).toBe('risparmi-2026-11-08.csv');
    expect(s.objects[0]).toMatchObject({ name: 'Fondo', currentAmount: '400', targetAmount: '1000', categoryName: 'Svago' });
    const i = await table('investment', { filter: 'year', month: 1, year: 2026 });
    expect(i.res.suggestedName).toBe('investimenti-2026-11-08.csv');
    expect(i.objects[0]).toMatchObject({ name: 'ETF', investedAmount: '1000', currentValue: '1100', accountName: 'Conto A' });
  });

  it('elenco vuoto: solo intestazione', async () => {
    const { res, objects } = await table('saving');
    expect(res.count).toBe(0);
    expect(objects).toEqual([]);
  });

  it('spese: periodo, nomi leggibili e colonna isTaxDeductible', async () => {
    await crud.create('expense', f.userId, { date: '2026-10-05', name: 'Visita', categoryID: f.catExtra, accountID: f.accountA, amount: 80, currency: 'EUR', isTaxDeductible: true });
    await crud.create('expense', f.userId, { date: '2026-09-05', name: 'Vecchia', categoryID: f.catExtra, accountID: f.accountA, amount: 1, currency: 'EUR' });
    const { res, header, objects } = await table('expense', { filter: 'month', month: 10, year: 2026 });
    expect(res.suggestedName).toBe('spese-2026-11-08.csv');
    expect(header).toEqual(expect.arrayContaining(['categoryID', 'categoryName', 'accountID', 'accountName', 'isTaxDeductible']));
    expect(objects).toHaveLength(1);
    expect(objects[0]).toMatchObject({ name: 'Visita', categoryName: 'Svago', accountName: 'Conto A', isTaxDeductible: '1' });
  });

  it('entità non esportabili vengono rifiutate', async () => {
    await expect(exportEntityCsv(f.db, f.userId, 'category')).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(exportEntityCsv(f.db, f.userId, 'payer')).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});
