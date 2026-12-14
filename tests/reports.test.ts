import { beforeEach, describe, expect, it } from 'vitest';
import { CrudRepository } from '../src/main/repositories/crudRepository';
import { ReportRepository } from '../src/main/repositories/reportRepository';
import { createFixture, insertExpense, insertIncome, type Fixture } from './helpers';

let f: Fixture;
let reports: ReportRepository;

beforeEach(async () => {
  f = await createFixture();
  reports = new ReportRepository(f.db);
  const { db } = f;
  await insertIncome(db, f, { date: '2026-10-01', amount: 2000, categoryID: f.catSalary });
  await insertIncome(db, f, { date: '2026-11-01', amount: 2100, categoryID: f.catSalary });
  await insertIncome(db, f, { date: '2025-10-01', amount: 1500, categoryID: f.catSalary });
  await insertExpense(db, f, { date: '2026-10-03', amount: 600, categoryID: f.catEssential });
  await insertExpense(db, f, { date: '2026-10-20', amount: 150.5, categoryID: f.catExtra });
  await insertExpense(db, f, { date: '2026-12-02', amount: 90, categoryID: f.catExtra });
  await insertExpense(db, f, { date: '2025-05-02', amount: 300, categoryID: f.catEssential });
  // dati di un altro utente: non devono mai comparire
  await insertIncome(db, f, { date: '2026-10-01', amount: 99999, categoryID: f.catSalary, userID: 4, accountID: f.otherAccount });
  await insertExpense(db, f, { date: '2026-10-01', amount: 88888, categoryID: f.catExtra, userID: 4, accountID: f.otherAccount });
  await db.execute(
    'INSERT INTO `saving` (`userID`,`accountID`,`categoryID`,`name`,`date`,`currentAmount`,`currency`) VALUES (?,?,?,?,?,?,?)',
    [3, f.accountA, f.catExtra, 'Fondo', '2026-10-10', 400, 'EUR'],
  );
  await db.execute(
    'INSERT INTO `investment` (`userID`,`accountID`,`categoryID`,`name`,`investedAmount`,`currentValue`,`currency`,`startDate`) VALUES (?,?,?,?,?,?,?,?)',
    [3, f.accountA, f.catExtra, 'ETF', 1000, 1100, 'EUR', '2026-10-15'],
  );
  await db.execute(
    'INSERT INTO `investment` (`userID`,`accountID`,`categoryID`,`name`,`investedAmount`,`currentValue`,`currency`) VALUES (?,?,?,?,?,?,?)',
    [3, f.accountA, f.catExtra, 'Senza data', 50, 60, 'EUR'],
  );
});

describe('dashboard (F1)', () => {
  it('totali del mese', async () => {
    const d = await reports.getDashboard(f.userId, { filter: 'month', month: 10, year: 2026 });
    expect(d.totals).toEqual({ income: 2000, expense: 750.5, saving: 400, investment: 1000 });
  });
  it('totali dell\'anno', async () => {
    const d = await reports.getDashboard(f.userId, { filter: 'year', month: 1, year: 2026 });
    expect(d.totals).toEqual({ income: 4100, expense: 840.5, saving: 400, investment: 1000 });
  });
  it('tutto: include anche investimenti senza data', async () => {
    const d = await reports.getDashboard(f.userId, { filter: 'all', month: 1, year: 2026 });
    expect(d.totals).toEqual({ income: 5600, expense: 1140.5, saving: 400, investment: 1050 });
  });
  it('periodo senza dati = zeri', async () => {
    const d = await reports.getDashboard(f.userId, { filter: 'month', month: 2, year: 2020 });
    expect(d.totals).toEqual({ income: 0, expense: 0, saving: 0, investment: 0 });
  });
  it('andamento mensile dell\'anno: 12 valori', async () => {
    const { monthly } = await reports.getDashboard(f.userId, { filter: 'year', month: 1, year: 2026 });
    expect(monthly.income).toHaveLength(12);
    expect(monthly.income[9]).toBe(2000);
    expect(monthly.income[10]).toBe(2100);
    expect(monthly.expense[9]).toBe(750.5);
    expect(monthly.expense[11]).toBe(90);
    expect(monthly.expense[0]).toBe(0);
    expect(monthly.saving[9]).toBe(400);
    expect(monthly.investment[9]).toBe(1000);
  });
  it('isola i dati per utente', async () => {
    const d = await reports.getDashboard(f.otherUserId, { filter: 'all', month: 1, year: 2026 });
    expect(d.totals.income).toBe(99999);
    expect(d.totals.expense).toBe(88888);
  });
});

describe('conti (F2)', () => {
  it('saldo = iniziale + entrate - spese + trasferimenti in - trasferimenti out', async () => {
    const crud = new CrudRepository(f.db);
    await crud.create('accounttransfer', f.userId, { date: '2026-10-05', fromAccountID: f.accountA, toAccountID: f.accountB, amount: 250, currency: 'EUR' });
    const accounts = await reports.getAccountsWithBalance(f.userId);
    const a = accounts.find((x) => x.id === f.accountA)!;
    const b = accounts.find((x) => x.id === f.accountB)!;
    // A: 1000 + (2000+2100+1500) - (600+150.5+90+300) - 250 = 5209.5
    expect(a.currentAmount).toBe(5209.5);
    expect(b.currentAmount).toBe(250);
    expect(accounts.map((x) => x.id)).not.toContain(f.otherAccount);
  });

  it('movimenti del conto: tutti i tipi, con segno, dal più recente', async () => {
    const crud = new CrudRepository(f.db);
    await crud.create('accounttransfer', f.userId, { date: '2026-11-05', fromAccountID: f.accountA, toAccountID: f.accountB, amount: 250, currency: 'EUR' });
    const moves = await reports.getAccountMovements(f.userId, f.accountB);
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ kind: 'transferIn', signedAmount: 250, name: 'Conto A' });

    const movesA = await reports.getAccountMovements(f.userId, f.accountA);
    expect(movesA[0]).toMatchObject({ kind: 'expense', date: '2026-12-02', signedAmount: -90 });
    expect(movesA.find((m) => m.kind === 'transferOut')).toMatchObject({ signedAmount: -250, name: 'Conto B' });
    expect(movesA.find((m) => m.kind === 'income')!.signedAmount).toBeGreaterThan(0);
    const dates = movesA.map((m) => m.date);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it('movimenti di un conto altrui: vuoti', async () => {
    expect(await reports.getAccountMovements(f.userId, f.otherAccount)).toEqual([]);
  });
});

describe('riepiloghi spese/entrate (F3, F4)', () => {
  it('spese del mese per categoria e priorità', async () => {
    const s = await reports.getSummary(f.userId, 'expense', { filter: 'month', month: 10, year: 2026 }, new Date(2026, 10, 7));
    expect(s.total).toBe(750.5);
    expect(s.months).toBe(1);
    expect(s.byCategory.map((c) => c.categoryName)).toEqual(['Affitto', 'Svago']);
    expect(s.byPriority.principali.amount).toBe(600);
    expect(s.byPriority.extra.amount).toBe(150.5);
  });
  it('entrate: media su mesi trascorsi dell\'anno corrente', async () => {
    const s = await reports.getSummary(f.userId, 'income', { filter: 'year', month: 1, year: 2026 }, new Date(2026, 10, 7));
    expect(s.total).toBe(4100);
    expect(s.months).toBe(11);
    expect(s.byCategory[0].avgPerMonth).toBeCloseTo(372.73, 2);
  });
  it('entrate per anno e categoria', async () => {
    const r = await reports.getIncomeByYearCategory(f.userId);
    expect(r.years).toEqual([2025, 2026]);
    expect(r.categories).toEqual([{ id: f.catSalary, name: 'Stipendio' }]);
    expect(r.matrix['2026'][String(f.catSalary)]).toBe(4100);
    expect(r.matrix['2025'][String(f.catSalary)]).toBe(1500);
  });
});

describe('recap annuale (F7)', () => {
  it('righe per anno con percentuali', async () => {
    const recap = await reports.getRecap(f.userId);
    expect(recap.map((r) => r.year)).toEqual([2025, 2026]);
    const y = recap.find((r) => r.year === 2026)!;
    expect(y).toMatchObject({
      totalIncome: 4100, incomePriority0: 4100, incomeOther: 0,
      totalExpense: 840.5, expensePriority0: 600, expensePriority1: 240.5,
      totalSaving: 400, totalInvestment: 1000, totalProfit: 100, totalWealth: 1500,
    });
    expect(y.expensePct).toBe(20.5);
    expect(y.savingPct).toBe(9.76);
    expect(y.investmentPct).toBe(24.39); // calcolata sull'importo investito
    expect(y.savingRate).toBe(79.5);
  });
  it('Investimenti = importo investito; Profitti = valore attuale - investito; Patrimonio = Risparmi + Investimenti + Profitti', async () => {
    const add = (name: string, invested: number, current: number | null, start: string | null) =>
      f.db.execute(
        'INSERT INTO `investment` (`userID`,`accountID`,`categoryID`,`name`,`investedAmount`,`currentValue`,`currency`,`startDate`) VALUES (?,?,?,?,?,?,?,?)',
        [3, f.accountA, f.catExtra, name, invested, current, 'EUR', start],
      );
    await add('Senza valore attuale', 500, null, '2026-02-01'); // valore sconosciuto: profitto 0
    await add('In perdita', 200, 150, '2026-03-01'); // -50
    await add('Altro anno', 300, 360, '2025-06-01'); // +60 nel 2025
    const recap = await reports.getRecap(f.userId);
    const y26 = recap.find((r) => r.year === 2026)!;
    expect(y26.totalInvestment).toBe(1700); // 1000 + 500 + 200 (non il valore attuale)
    expect(y26.totalProfit).toBe(50); // +100 + 0 - 50
    expect(y26.totalWealth).toBe(400 + 1700 + 50);
    expect(y26.investmentPct).toBe(41.46); // 1700 / 4100
    const y25 = recap.find((r) => r.year === 2025)!;
    expect(y25).toMatchObject({ totalInvestment: 300, totalProfit: 60 });
  });

  it('anno con sole spese: percentuali a zero e nessuna riga con anno nullo', async () => {
    await insertExpense(f.db, f, { date: '2024-01-01', amount: 10, categoryID: f.catExtra });
    const recap = await reports.getRecap(f.userId);
    expect(recap[0]).toMatchObject({ year: 2024, totalIncome: 0, expensePct: 0, savingRate: 0 });
    expect(recap.every((r) => Number.isInteger(r.year))).toBe(true);
  });
});
