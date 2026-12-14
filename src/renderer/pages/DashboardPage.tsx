import { useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import { ChartCanvas } from '../components/ChartCanvas';
import { PeriodFilterBar } from '../components/PeriodFilter';
import { api } from '../lib/api';
import { defaultPeriod, formatMoney, MONTH_NAMES } from '../lib/format';
import { useAsync } from '../lib/useAsync';

const COLORS = { income: '#28a745', expense: '#dc3545', saving: '#5bc8d6', investment: '#e0cf4a' };

export function DashboardPage() {
  const [period, setPeriod] = useState(defaultPeriod('month'));
  const { data, error } = useAsync(() => api.getDashboard(period), [period.filter, period.month, period.year]);

  const summaryChart = useMemo<ChartConfiguration | null>(() => data && ({
    type: 'bar',
    data: {
      labels: ['Entrate', 'Uscite', 'Risparmi', 'Investimenti'],
      datasets: [{
        data: [data.totals.income, data.totals.expense, data.totals.saving, data.totals.investment],
        backgroundColor: [COLORS.income, COLORS.expense, COLORS.saving, COLORS.investment],
      }],
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
  }), [data]);

  const monthlyChart = useMemo<ChartConfiguration | null>(() => data && ({
    type: 'bar',
    data: {
      labels: MONTH_NAMES.map((m) => m.slice(0, 3)),
      datasets: [
        { label: 'Entrate', data: data.monthly.income, backgroundColor: COLORS.income },
        { label: 'Uscite', data: data.monthly.expense, backgroundColor: COLORS.expense },
        { label: 'Risparmi', data: data.monthly.saving, backgroundColor: COLORS.saving },
        { label: 'Investimenti', data: data.monthly.investment, backgroundColor: COLORS.investment },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false },
  }), [data]);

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
        <section className="card"><h3>Confronto totali</h3>{summaryChart && <ChartCanvas config={summaryChart} />}</section>
        <section className="card"><h3>Andamento mensile {period.year}</h3>{monthlyChart && <ChartCanvas config={monthlyChart} />}</section>
      </div>
    </div>
  );
}
