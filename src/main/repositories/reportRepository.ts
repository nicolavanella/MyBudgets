import type {
  AccountMovement, AccountWithBalance, DashboardData, IncomeByYearCategory, Period, RecapRow, SummaryData,
} from '../../shared/types';
import type { Database, SqlValue } from '../db/database';
import { dateClause, periodRange } from './period';
import { parseSearchTerms, rowMatches } from './search';
import { buildSummary, monthsForAverage, type SummaryInputRow } from './summary';
import { round2 } from '../../shared/math';

const num = (v: unknown) => round2(Number(v ?? 0));

/**
 * Query di aggregazione per dashboard, conti, riepiloghi e recap.
 * Le differenze di sintassi (anno/mese) passano da `db.dialect`.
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

  /**
   * Riepilogo spese o entrate (per categoria e per priorità) nel periodo, eventualmente
   * ristretto da una ricerca. I mesi della media si calcolano sul periodo, non sulle sole righe trovate:
   * così le medie di una ricerca restano confrontabili con quelle del totale.
   */
  async getSummary(userId: number, kind: 'expense' | 'income', period: Period, now: Date = new Date(), search?: string): Promise<SummaryData> {
    const table = kind === 'expense' ? 'expense' : 'income';
    const clause = dateClause('t.`date`', periodRange(period));
    const rows = await this.db.query<SummaryInputRow & { name: string; description: string | null; tags: string | null; accountName: string | null }>(
      `SELECT t.\`date\`, t.\`amount\`, t.\`name\`, t.\`description\`, t.\`tags\`, a.\`name\` AS accountName,
              t.\`categoryID\`, c.\`name\` AS categoryName, c.\`priority\` AS categoryPriority
       FROM \`${table}\` t
       JOIN \`category\` c ON c.\`id\` = t.\`categoryID\`
       JOIN \`categorygroup\` g ON g.\`id\` = c.\`groupID\`
       LEFT JOIN \`account\` a ON a.\`id\` = t.\`accountID\`
       WHERE t.\`userID\` = ?${clause.sql} ORDER BY t.\`date\``,
      [userId, ...clause.params],
    );
    const months = monthsForAverage(period, rows, now);
    const terms = parseSearchTerms(search);
    const found = terms.length > 0 ? rows.filter((r) => rowMatches(r, terms)) : rows;
    return buildSummary(found, period, now, months);
  }

  /** Entrate per anno e categoria (grafico della pagina Entrate), eventualmente ristrette da una ricerca. */
  async getIncomeByYearCategory(userId: number, search?: string): Promise<IncomeByYearCategory> {
    const rows = await this.db.query<{
      date: string; amount: number; name: string; description: string | null; tags: string | null;
      accountName: string | null; categoryID: number; categoryName: string;
    }>(
      `SELECT i.\`date\`, i.\`amount\`, i.\`name\`, i.\`description\`, i.\`tags\`, a.\`name\` AS accountName,
              i.\`categoryID\`, c.\`name\` AS categoryName
       FROM \`income\` i JOIN \`category\` c ON c.\`id\` = i.\`categoryID\`
       LEFT JOIN \`account\` a ON a.\`id\` = i.\`accountID\`
       WHERE i.\`userID\` = ? ORDER BY i.\`date\``,
      [userId],
    );
    const terms = parseSearchTerms(search);
    const found = terms.length > 0 ? rows.filter((r) => rowMatches(r, terms)) : rows;

    const years = new Set<number>();
    const categories = new Map<number, string>();
    const matrix: Record<string, Record<string, number>> = {};
    for (const r of found) {
      const year = Number(String(r.date).slice(0, 4));
      years.add(year);
      categories.set(r.categoryID, r.categoryName);
      const byCategory = (matrix[year] ??= {});
      byCategory[r.categoryID] = round2((byCategory[r.categoryID] ?? 0) + Number(r.amount));
    }
    return {
      years: [...years].sort((a, b) => a - b),
      categories: [...categories.entries()].sort((a, b) => a[0] - b[0]).map(([id, name]) => ({ id, name })),
      matrix,
    };
  }

  /**
   * Primo anno in cui l'utente ha una voce di entrate, spese, risparmi o investimenti (data di inizio per gli
   * investimenti); `null` se non ne ha. Serve al filtro Anno, che parte da lì.
   */
  async getFirstEntryYear(userId: number): Promise<number | null> {
    const row = await this.db.queryOne<{ d: string | null }>(
      `SELECT MIN(d) AS d FROM (
         SELECT MIN(\`date\`) AS d FROM \`income\` WHERE \`userID\` = ?
         UNION ALL SELECT MIN(\`date\`) FROM \`expense\` WHERE \`userID\` = ?
         UNION ALL SELECT MIN(\`date\`) FROM \`saving\` WHERE \`userID\` = ?
         UNION ALL SELECT MIN(\`startDate\`) FROM \`investment\` WHERE \`userID\` = ?
       )`,
      [userId, userId, userId, userId],
    );
    const year = Number(String(row?.d ?? '').slice(0, 4));
    return Number.isInteger(year) && year >= 1900 ? year : null;
  }

  /**
   * Recap annuale, calcolato in JS partendo da aggregazioni per anno (per restare portabile).
   * `crypto` è il contributo delle crypto per anno, già calcolato da `CryptoService.recapByYear`:
   * investito netto in «Crypto», P/L delle posizioni aperte in «Profitti».
   * Investimenti = somma di `investedAmount` (come la dashboard); Profitti = `currentValue - investedAmount`
   * sugli investimenti che hanno un valore attuale (se manca, contano 0); Patrimonio = Risparmi + Investimenti + Profitti.
   */
  async getRecap(userId: number, crypto: Map<number, { invested: number; profit: number }> = new Map()): Promise<RecapRow[]> {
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
      this.db.query<{ y: number; total: number; profit: number }>(
        `SELECT ${d.yearOf('`startDate`')} AS y, SUM(\`investedAmount\`) AS total,
           SUM(CASE WHEN \`currentValue\` IS NULL THEN 0 ELSE \`currentValue\` - \`investedAmount\` END) AS profit
         FROM \`investment\` WHERE \`userID\` = ? AND \`startDate\` IS NOT NULL GROUP BY y`, [userId]),
    ]);

    const years = new Set<number>();
    [income, expense, saving, investment].forEach((rows) => rows.forEach((r) => years.add(Number(r.y))));
    crypto.forEach((_, y) => years.add(y));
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
        const totalCrypto = round2(crypto.get(year)?.invested ?? 0);
        const totalProfit = round2(num(by(investment, year)?.profit) + (crypto.get(year)?.profit ?? 0));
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
          totalCrypto,
          totalProfit,
          totalWealth: round2(totalSaving + totalInvestment + totalCrypto + totalProfit),
          expensePct: pct(totalExpense, totalIncome),
          savingPct: pct(totalSaving, totalIncome),
          investmentPct: pct(totalInvestment, totalIncome),
          cryptoPct: pct(totalCrypto, totalIncome),
          savingRate: pct(totalIncome - totalExpense, totalIncome),
        };
      });
  }
}
