import { useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import { ChartCanvas } from '../components/ChartCanvas';
import { PeriodFilterBar } from '../components/PeriodFilter';
import type { Lookups } from '../../shared/types';
import { api } from '../lib/api';
import { typeColors } from '../lib/colors';
import { defaultPeriod, formatMoney, MONTH_NAMES } from '../lib/format';
import { useAsync } from '../lib/useAsync';

/** I colori delle serie sono quelli dei gruppi di categorie (Entrata, Spesa, Risparmio, Investimento). */
export function DashboardPage({ lookups }: { lookups: Lookups }) {
  const colors = useMemo(() => typeColors(lookups.categoryGroups), [lookups.categoryGroups]);
  const [period, setPeriod] = useState(defaultPeriod('month'));
  const { data, error } = useAsync(() => api.getDashboard(period), [period.filter, period.month, period.year]);

  const summaryChart = useMemo<ChartConfiguration | null>(() => data && ({
    type: 'bar',
    data: {
      labels: ['Entrate', 'Uscite', 'Risparmi', 'Investimenti'],
      datasets: [{
        data: [data.totals.income, data.totals.expense, data.totals.saving, data.totals.investment],
        backgroundColor: [colors.INCOME, colors.EXPENSE, colors.SAVING, colors.INVESTMENT],
      }],
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
  }), [data, colors]);

  const monthlyChart = useMemo<ChartConfiguration | null>(() => data && ({
    type: 'bar',
    data: {
      labels: MONTH_NAMES.map((m) => m.slice(0, 3)),
      datasets: [
        { label: 'Entrate', data: data.monthly.income, backgroundColor: colors.INCOME },
        { label: 'Uscite', data: data.monthly.expense, backgroundColor: colors.EXPENSE },
        { label: 'Risparmi', data: data.monthly.saving, backgroundColor: colors.SAVING },
        { label: 'Investimenti', data: data.monthly.investment, backgroundColor: colors.INVESTMENT },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false },
  }), [data, colors]);

  const rows: [string, number | undefined, string][] = [
    ['Entrate', data?.totals.income, 'row-income'],
    ['Uscite', data?.totals.expense, 'row-expense'],
    ['Risparmi', data?.totals.saving, 'row-saving'],
    ['Investimenti', data?.totals.investment, 'row-investment'],
  ];

  return (
    <div>
      <h2>Entrate vs Uscite</h2>
      <PeriodFilterBar value={period} onChange={setPeriod} />
      {error && <p className="error">{error}</p>}
      <table className="summary" data-testid="dashboard-totals">
        <thead><tr><th>Voce</th><th className="num">Importo</th></tr></thead>
        <tbody>
          {rows.map(([label, value, cls]) => (
            <tr key={label} className={cls}><td>{label}</td><td className="num" data-testid={`total-${label}`}>{formatMoney(value ?? 0)}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="grid-2">
        <section className="card"><h3>Confronto totali</h3>{summaryChart && <ChartCanvas config={summaryChart} testId="chart-home-totals" />}</section>
        <section className="card"><h3>Andamento mensile {period.year}</h3>{monthlyChart && <ChartCanvas config={monthlyChart} testId="chart-home-monthly" />}</section>
      </div>
    </div>
  );
}
