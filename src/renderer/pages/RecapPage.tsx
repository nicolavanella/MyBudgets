import { useMemo } from 'react';
import type { ChartConfiguration } from 'chart.js';
import { ChartCanvas } from '../components/ChartCanvas';
import { api } from '../lib/api';
import { formatNumber } from '../lib/format';
import { useAsync } from '../lib/useAsync';

export function RecapPage() {
  const { data, error } = useAsync(() => api.getRecap(), []);

  const chart = useMemo<ChartConfiguration | null>(() => data && ({
    type: 'bar',
    data: {
      labels: data.map((r) => String(r.year)),
      datasets: [
        { label: 'Entrate', data: data.map((r) => r.totalIncome), backgroundColor: '#28a745' },
        { label: 'Spese', data: data.map((r) => r.totalExpense), backgroundColor: '#dc3545' },
        { label: 'Risparmi', data: data.map((r) => r.totalSaving), backgroundColor: '#5bc8d6' },
        { label: 'Investimenti', data: data.map((r) => r.totalInvestment), backgroundColor: '#e0cf4a' },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false },
  }), [data]);

  return (
    <div>
      <h2>Recap</h2>
      {error && <p className="error">{error}</p>}
      <section className="card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Anno</th>
                {['Entrate', 'Entrate P0', 'Entrate altre', 'Spese', 'Spese P0', 'Spese P1', 'Risparmi', 'Investimenti', 'Patrimonio',
                  'Spese %', 'Risp. %', 'Inv. %', 'Tasso risparmio'].map((h) => <th key={h} className="num">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {(data ?? []).map((r) => (
                <tr key={r.year}>
                  <td>{r.year}</td>
                  {[r.totalIncome, r.incomePriority0, r.incomeOther, r.totalExpense, r.expensePriority0, r.expensePriority1,
                    r.totalSaving, r.totalInvestment, r.totalWealth].map((v, i) => <td key={i} className="num">{formatNumber(v)}</td>)}
                  {[r.expensePct, r.savingPct, r.investmentPct, r.savingRate].map((v, i) => <td key={i} className="num">{formatNumber(v)}%</td>)}
                </tr>
              ))}
              {data && data.length === 0 && <tr><td colSpan={14} className="empty">Nessun dato</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card"><h3>Entrate vs Uscite per anno</h3>{chart && <ChartCanvas config={chart} height={300} />}</section>
    </div>
  );
}
