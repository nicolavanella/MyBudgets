import type {
  AccountMovement, AccountWithBalance, DashboardData, IncomeByYearCategory, Period, RecapRow, SummaryData,
} from '../../shared/types';
import type { Database, SqlValue } from '../db/database';
import { dateClause, periodRange } from './period';
import { buildSummary, type SummaryInputRow } from './summary';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: unknown) => round2(Number(v ?? 0));

/**
 * Query di aggregazione per dashboard, conti, riepiloghi e recap.
 * Usa solo SQL portabile; le differenze (anno/mese) passano da `db.dialect`.
 */
export class ReportRepository {
  constructor(private readonly db: Database) {}

  /** Totale di una colonna in un periodo, filtrando per data. */
  private async sumInPeriod(table: string, sumColumn: string, dateColumn: string, userId: number, period: Period) {
    const clause = dateClause(`\`${dateColumn}\``, periodRange(period));
    const row = await this.db.queryOne<{ total: number | null }>(
      `SELECT SUM(\`${sumColumn}\`) AS total FROM \`${table}\` WHERE \`userID\` = ?${clause.sql}`,
      [userId, ...clause.params],
    );
    return num(row?.total);
  }

  /** Andamento mensile (12 valori) di una colonna nell'anno indicato. */
  private async monthlySeries(table: string, sumColumn: string, dateColumn: string, userId: number, year: number) {
    const col = `\`${dateColumn}\``;
    const rows = await this.db.query<{ m: number; total: number }>(
      `SELECT ${this.db.dialect.monthOf(col)} AS m, SUM(\`${sumColumn}\`) AS total
       FROM \`${table}\` WHERE \`userID\` = ? AND ${col} >= ? AND ${col} < ? GROUP BY m`,
      [userId, `${year}-01-01`, `${year + 1}-01-01`],
    );
    const series = new Array<number>(12).fill(0);
    for (const r of rows) series[Number(r.m) - 1] = num(r.total);
    return series;
  }

  /**
   * Dashboard. Come nell'app PHP: risparmi = somma di `currentAmount`,
   * investimenti = somma di `investedAmount` (per data di inizio).
   */
  async getDashboard(userId: number, period: Period): Promise<DashboardData> {
    const [income, expense, saving, investment, mIncome, mExpense, mSaving, mInvestment] = await Promise.all([
      this.sumInPeriod('income', 'amount', 'date', userId, period),
      this.sumInPeriod('expense', 'amount', 'date', userId, period),
      this.sumInPeriod('saving', 'currentAmount', 'date', userId, period),
      this.sumInPeriod('investment', 'investedAmount', 'startDate', userId, period),
      this.monthlySeries('income', 'amount', 'date', userId, period.year),
      this.monthlySeries('expense', 'amount', 'date', userId, period.year),
      this.monthlySeries('saving', 'currentAmount', 'date', userId, period.year),
      this.monthlySeries('investment', 'investedAmount', 'startDate', userId, period.year),
    ]);
    return {
      totals: { income, expense, saving, investment },
      monthly: { income: mIncome, expense: mExpense, saving: mSaving, investment: mInvestment },
    };
  }

  /**
   * Conti con saldo attuale = saldo iniziale + entrate - spese
   * + trasferimenti in ingresso - trasferimenti in uscita (come l'app PHP;
   * nessuna conversione di valuta).
   */
  async getAccountsWithBalance(userId: number): Promise<AccountWithBalance[]> {
    const rows = await this.db.query<AccountWithBalance>(
      `SELECT a.*,
        COALESCE(a.\`start_amount\`, 0)
          + COALESCE((SELECT SUM(i.\`amount\`) FROM \`income\` i WHERE i.\`accountID\` = a.\`id\`), 0)
          - COALESCE((SELECT SUM(e.\`amount\`) FROM \`expense\` e WHERE e.\`accountID\` = a.\`id\`), 0)
          + COALESCE((SELECT SUM(t.\`amount\`) FROM \`accounttransfer\` t WHERE t.\`toAccountID\` = a.\`id\`), 0)
          - COALESCE((SELECT SUM(t.\`amount\`) FROM \`accounttransfer\` t WHERE t.\`fromAccountID\` = a.\`id\`), 0)
          AS currentAmount
       FROM \`account\` a WHERE a.\`userID\` = ? ORDER BY a.\`id\``,
      [userId],
    );
    return rows.map((r) => ({ ...r, currentAmount: num(r.currentAmount) }));
  }

  /** Movimenti di un conto (entrate, spese, trasferimenti), dal più recente. */
  async getAccountMovements(userId: number, accountId: number): Promise<AccountMovement[]> {
    const p: SqlValue[] = [userId, accountId];
    const [incomes, expenses, transfersIn, transfersOut] = await Promise.all([
      this.db.query<{ id: number; date: string; name: string; description: string | null; amount: number }>(
        'SELECT `id`, `date`, `name`, `description`, `amount` FROM `income` WHERE `userID` = ? AND `accountID` = ?', p),
      this.db.query<{ id: number; date: string; name: string; description: string | null; amount: number }>(
        'SELECT `id`, `date`, `name`, `description`, `amount` FROM `expense` WHERE `userID` = ? AND `accountID` = ?', p),
      this.db.query<{ id: number; date: string; name: string; description: string | null; amount: number }>(
        `SELECT t.\`id\`, t.\`date\`, a.\`name\` AS name, t.\`description\`, t.\`amount\`
         FROM \`accounttransfer\` t JOIN \`account\` a ON a.\`id\` = t.\`fromAccountID\`
         WHERE t.\`userID\` = ? AND t.\`toAccountID\` = ?`, p),
      this.db.query<{ id: number; date: string; name: string; description: string | null; amount: number }>(
        `SELECT t.\`id\`, t.\`date\`, a.\`name\` AS name, t.\`description\`, t.\`amount\`
         FROM \`accounttransfer\` t JOIN \`account\` a ON a.\`id\` = t.\`toAccountID\`
         WHERE t.\`userID\` = ? AND t.\`fromAccountID\` = ?`, p),
    ]);

    const movements: AccountMovement[] = [
      ...incomes.map((r) => ({ kind: 'income' as const, ...r, signedAmount: num(r.amount) })),
      ...expenses.map((r) => ({ kind: 'expense' as const, ...r, signedAmount: -num(r.amount) })),
      ...transfersIn.map((r) => ({ kind: 'transferIn' as const, ...r, signedAmount: num(r.amount) })),
      ...transfersOut.map((r) => ({ kind: 'transferOut' as const, ...r, signedAmount: -num(r.amount) })),
    ].map(({ amount: _amount, ...rest }) => rest);

    return movements.sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));
  }

  /** Riepilogo spese o entrate (per categoria e per priorità) nel periodo. */
  async getSummary(userId: number, kind: 'expense' | 'income', period: Period, now: Date = new Date()): Promise<SummaryData> {
    const table = kind === 'expense' ? 'expense' : 'income';
    const clause = dateClause('t.`date`', periodRange(period));
    const rows = await this.db.query<SummaryInputRow>(
      `SELECT t.\`date\`, t.\`amount\`, t.\`categoryID\`, c.\`name\` AS categoryName, c.\`priority\` AS categoryPriority
       FROM \`${table}\` t
       JOIN \`category\` c ON c.\`id\` = t.\`categoryID\`
       JOIN \`categorygroup\` g ON g.\`id\` = c.\`groupID\`
       WHERE t.\`userID\` = ?${clause.sql} ORDER BY t.\`date\``,
      [userId, ...clause.params],
    );
    return buildSummary(rows, period, now);
  }

  /** Entrate per anno e categoria (grafico della pagina Entrate). */
  async getIncomeByYearCategory(userId: number): Promise<IncomeByYearCategory> {
    const rows = await this.db.query<{ y: number; categoryName: string; total: number }>(
      `SELECT ${this.db.dialect.yearOf('i.`date`')} AS y, c.\`name\` AS categoryName, SUM(i.\`amount\`) AS total
       FROM \`income\` i JOIN \`category\` c ON c.\`id\` = i.\`categoryID\`
       WHERE i.\`userID\` = ? GROUP BY y, c.\`id\`, c.\`name\` ORDER BY y, c.\`name\``,
      [userId],
    );
    const years: number[] = [];
    const categories: string[] = [];
    const matrix: Record<string, Record<string, number>> = {};
    for (const r of rows) {
      const y = Number(r.y);
      if (!years.includes(y)) years.push(y);
      if (!categories.includes(r.categoryName)) categories.push(r.categoryName);
      (matrix[y] ??= {})[r.categoryName] = num(r.total);
    }
    return { years: years.sort((a, b) => a - b), categories, matrix };
  }

  /**
   * Recap annuale. Replica la logica dell'app PHP, compresa la scelta di
   * usare `currentValue` per gli investimenti (la dashboard usa invece
   * `investedAmount`: incoerenza storica, mantenuta per parità funzionale).
   * Calcolato in JS partendo da aggregazioni per anno, per restare portabile.
   */
  async getRecap(userId: number): Promise<RecapRow[]> {
    const d = this.db.dialect;
    const [income, expense, saving, investment] = await Promise.all([
      this.db.query<{ y: number; p0: number; other: number; total: number }>(
        `SELECT ${d.yearOf('i.`date`')} AS y,
           SUM(CASE WHEN c.\`priority\` = 0 THEN i.\`amount\` ELSE 0 END) AS p0,
           SUM(CASE WHEN c.\`priority\` != 0 THEN i.\`amount\` ELSE 0 END) AS other,
           SUM(i.\`amount\`) AS total
         FROM \`income\` i JOIN \`category\` c ON c.\`id\` = i.\`categoryID\`
         WHERE i.\`userID\` = ? GROUP BY y`, [userId]),
      this.db.query<{ y: number; p0: number; p1: number; total: number }>(
        `SELECT ${d.yearOf('e.`date`')} AS y,
           SUM(CASE WHEN c.\`priority\` = 0 THEN e.\`amount\` ELSE 0 END) AS p0,
           SUM(CASE WHEN c.\`priority\` = 1 THEN e.\`amount\` ELSE 0 END) AS p1,
           SUM(e.\`amount\`) AS total
         FROM \`expense\` e JOIN \`category\` c ON c.\`id\` = e.\`categoryID\`
         WHERE e.\`userID\` = ? GROUP BY y`, [userId]),
      this.db.query<{ y: number; total: number }>(
        `SELECT ${d.yearOf('`date`')} AS y, SUM(\`currentAmount\`) AS total
         FROM \`saving\` WHERE \`userID\` = ? GROUP BY y`, [userId]),
      this.db.query<{ y: number; total: number }>(
        `SELECT ${d.yearOf('`startDate`')} AS y, SUM(\`currentValue\`) AS total
         FROM \`investment\` WHERE \`userID\` = ? AND \`startDate\` IS NOT NULL GROUP BY y`, [userId]),
    ]);

    const years = new Set<number>();
    [income, expense, saving, investment].forEach((rows) => rows.forEach((r) => years.add(Number(r.y))));
    const by = <T extends { y: number }>(rows: T[], y: number) => rows.find((r) => Number(r.y) === y);
    const pct = (part: number, whole: number) => (whole > 0 ? round2((part / whole) * 100) : 0);

    return [...years]
      .sort((a, b) => a - b)
      .map((year) => {
        const i = by(income, year);
        const e = by(expense, year);
        const totalIncome = num(i?.total);
        const totalExpense = num(e?.total);
        const totalSaving = num(by(saving, year)?.total);
        const totalInvestment = num(by(investment, year)?.total);
        return {
          year,
          totalIncome,
          incomePriority0: num(i?.p0),
          incomeOther: num(i?.other),
          totalExpense,
          expensePriority0: num(e?.p0),
          expensePriority1: num(e?.p1),
          totalSaving,
          totalInvestment,
          totalWealth: round2(totalSaving + totalInvestment),
          expensePct: pct(totalExpense, totalIncome),
          savingPct: pct(totalSaving, totalIncome),
          investmentPct: pct(totalInvestment, totalIncome),
          savingRate: pct(totalIncome - totalExpense, totalIncome),
        };
      });
  }
}
