import { useMemo } from 'react';
import type { ChartConfiguration } from 'chart.js';
import type { Lookups, RecapRow } from '../../shared/types';
import { ChartCanvas } from '../components/ChartCanvas';
import { SortableTh } from '../components/SortableTh';
import { api } from '../lib/api';
import { typeColors } from '../lib/colors';
import { formatNumber } from '../lib/format';
import { sortRows } from '../lib/sort';
import { useAsync } from '../lib/useAsync';
import { useSort } from '../lib/useSort';

/** Colonne del recap: chiave del dato, titolo e se è una percentuale. */
const COLUMNS: { key: Exclude<keyof RecapRow, 'year'>; label: string; pct?: boolean }[] = [
  { key: 'totalIncome', label: 'Entrate' }, { key: 'incomePriority0', label: 'Entrate P0' }, { key: 'incomeOther', label: 'Entrate altre' },
  { key: 'totalExpense', label: 'Spese' }, { key: 'expensePriority0', label: 'Spese P0' }, { key: 'expensePriority1', label: 'Spese P1' },
  { key: 'totalSaving', label: 'Risparmi' }, { key: 'totalInvestment', label: 'Investimenti' }, { key: 'totalProfit', label: 'Profitti' }, { key: 'totalCrypto', label: 'Crypto' },
  { key: 'totalWealth', label: 'Patrimonio' },
  { key: 'expensePct', label: 'Spese %', pct: true }, { key: 'savingPct', label: 'Risp. %', pct: true },
  { key: 'investmentPct', label: 'Inv. %', pct: true }, { key: 'cryptoPct', label: 'Crypto %', pct: true }, { key: 'savingRate', label: 'Tasso risparmio', pct: true },
];

/** Colori delle serie del grafico: quelli dei gruppi di categorie. */
export function RecapPage({ lookups }: { lookups: Lookups }) {
  const { data, error } = useAsync(() => api.getRecap(), []);
  const colors = useMemo(() => typeColors(lookups.categoryGroups), [lookups.categoryGroups]);
  const { sort, toggle } = useSort();
  // La tabella parte dall'anno più recente (il grafico resta in ordine cronologico); il terzo clic su un titolo torna a questo ordine.
  const rows = useMemo(() => sortRows([...(data ?? [])].sort((a, b) => b.year - a.year), sort, (r, key) => Number(r[key as keyof RecapRow])), [data, sort]);

  const chart = useMemo<ChartConfiguration | null>(() => data && ({
    type: 'bar',
    data: {
      labels: data.map((r) => String(r.year)),
      datasets: [
        { label: 'Entrate', data: data.map((r) => r.totalIncome), backgroundColor: colors.INCOME },
        { label: 'Spese', data: data.map((r) => r.totalExpense), backgroundColor: colors.EXPENSE },
        { label: 'Risparmi', data: data.map((r) => r.totalSaving), backgroundColor: colors.SAVING },
        { label: 'Investimenti', data: data.map((r) => r.totalInvestment), backgroundColor: colors.INVESTMENT },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false },
  }), [data, colors]);

  return (
    <div>
      <h2>Recap</h2>
      {error && <p className="error">{error}</p>}
      <section className="card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <SortableTh label="Anno" sortKey="year" sort={sort} onSort={toggle} />
                {COLUMNS.map((c) => <SortableTh key={c.key} label={c.label} sortKey={c.key} sort={sort} onSort={toggle} numeric />)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.year}>
                  <td>{r.year}</td>
                  {COLUMNS.map((c) => <td key={c.key} className="num">{formatNumber(r[c.key])}{c.pct ? '%' : ''}</td>)}
                </tr>
              ))}
              {data && data.length === 0 && <tr><td colSpan={17} className="empty">Nessun dato</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card"><h3>Entrate vs Uscite per anno</h3>{chart && <ChartCanvas config={chart} height={300} testId="chart-recap" />}</section>
    </div>
  );
}
