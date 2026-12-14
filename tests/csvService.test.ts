import { beforeEach, describe, expect, it } from 'vitest';
import { CrudRepository } from '../src/main/repositories/crudRepository';
import { exportExpensesCsv, importExpensesCsv } from '../src/main/services/csvService';
import { parseCsv } from '../src/main/services/csv';
import { createFixture, insertExpense, type Fixture } from './helpers';

let f: Fixture;
beforeEach(async () => {
  f = await createFixture();
});

describe('export CSV (F9)', () => {
  it('esporta solo le spese dell\'utente con le colonne dell\'app PHP', async () => {
    await insertExpense(f.db, f, { date: '2026-10-01', amount: 12.5, categoryID: f.catExtra, name: 'Caffè, "bar"' });
    await insertExpense(f.db, f, { date: '2026-10-02', amount: 1, categoryID: f.catExtra, userID: 4, accountID: f.otherAccount });
    const res = await exportExpensesCsv(f.db, f.userId, new Date('2026-11-07T10:00:00Z'));
    const rows = parseCsv(res.csv);
    expect(res.count).toBe(1);
    expect(res.suggestedName).toBe('spese-2026-11-07.csv');
    expect(rows[0]).toEqual(['Id', 'userID', 'categoryID', 'accountID', 'name', 'description', 'date', 'amount', 'currency', 'tags']);
    expect(rows[1][4]).toBe('Caffè, "bar"');
    expect(rows[1][7]).toBe('12.5');
  });
});

describe('import CSV (F9)', () => {
  const header = 'Id,userID,categoryID,accountID,name,description,date,amount,currency,tags';

  it('importa le righe valide per l\'utente corrente, ignorando Id e userID del file', async () => {
    const csv = `${header}\n55,4,${f.catExtra},${f.accountA},Cinema,"serata, amici",2026-10-09,18.00,EUR,svago\n`;
    const res = await importExpensesCsv(f.db, f.userId, csv);
    expect(res).toEqual({ imported: 1, errors: [] });
    const rows = await new CrudRepository(f.db).list('expense', f.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Cinema', description: 'serata, amici', userID: 3, amount: 18, tags: 'svago' });
    expect(rows[0].id).not.toBe(55);
    expect(await new CrudRepository(f.db).list('expense', 4)).toHaveLength(0);
  });

  it('riconosce le colonne per nome, anche in ordine diverso e con BOM', async () => {
    const csv = `\uFEFFname,amount,date,currency,categoryID,accountID\nPane,2.5,2026-10-09,EUR,${f.catExtra},${f.accountA}`;
    expect((await importExpensesCsv(f.db, f.userId, csv)).imported).toBe(1);
  });

  it('tutto o niente: con righe errate non importa nulla e indica le righe', async () => {
    const csv = [
      header,
      `1,3,${f.catExtra},${f.accountA},Buona,,2026-10-09,5,EUR,`,
      `2,3,${f.catExtra},${f.accountA},Data errata,,09/10/2026,5,EUR,`,
      `3,3,9999,${f.accountA},Categoria errata,,2026-10-09,5,EUR,`,
    ].join('\n');
    const res = await importExpensesCsv(f.db, f.userId, csv);
    expect(res.imported).toBe(0);
    expect(res.errors.map((e) => e.line)).toEqual([3, 4]);
    expect(await new CrudRepository(f.db).list('expense', f.userId)).toHaveLength(0);
  });

  it('rifiuta un conto di un altro utente', async () => {
    const csv = `${header}\n1,3,${f.catExtra},${f.otherAccount},X,,2026-10-09,5,EUR,`;
    const res = await importExpensesCsv(f.db, f.userId, csv);
    expect(res.imported).toBe(0);
    expect(res.errors[0].message).toMatch(/Conto/);
  });

  it('errore chiaro per file vuoto o colonne mancanti', async () => {
    await expect(importExpensesCsv(f.db, f.userId, '')).rejects.toThrow(/vuoto/);
    await expect(importExpensesCsv(f.db, f.userId, 'a,b\n1,2')).rejects.toThrow(/Colonne mancanti.*categoryID/);
  });

  it('round-trip export -> import su un altro utente', async () => {
    await insertExpense(f.db, f, { date: '2026-10-01', amount: 12.5, categoryID: f.catExtra, name: 'Uno' });
    const { csv } = await exportExpensesCsv(f.db, f.userId);
    // si importa come utente 4: il conto deve essere suo, quindi lo riscriviamo
    const adapted = csv.replace(new RegExp(`,${f.accountA},`), `,${f.otherAccount},`);
    const res = await importExpensesCsv(f.db, 4, adapted);
    expect(res.imported).toBe(1);
    expect((await new CrudRepository(f.db).list('expense', 4))[0]).toMatchObject({ name: 'Uno', amount: 12.5 });
  });
});
