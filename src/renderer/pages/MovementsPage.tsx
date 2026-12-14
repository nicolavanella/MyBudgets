import { useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import type { EntityKey } from '../../shared/entities';
import type { Lookups } from '../../shared/types';
import { ChartCanvas } from '../components/ChartCanvas';
import { EntityManager } from '../components/EntityManager';
import { PeriodFilterBar } from '../components/PeriodFilter';
import { SummaryTables } from '../components/SummaryTables';
import { api } from '../lib/api';
import { defaultPeriod } from '../lib/format';
import { useAsync } from '../lib/useAsync';

interface Props {
  kind: 'expense' | 'income' | 'saving' | 'investment';
  lookups: Lookups;
}

const PAGE: Record<Props['kind'], { title: string; filter: 'month' | 'year'; sumField?: string }> = {
  expense: { title: 'Spese', filter: 'month' },
  income: { title: 'Entrate', filter: 'year' },
  saving: { title: 'Risparmi', filter: 'year', sumField: 'currentAmount' },
  investment: { title: 'Investimenti', filter: 'year', sumField: 'investedAmount' },
};

const PALETTE = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'];

/** Pagina di elenco per spese, entrate, risparmi e investimenti, con filtro per periodo. */
export function MovementsPage({ kind, lookups }: Props) {
  const cfg = PAGE[kind];
  const [period, setPeriod] = useState(defaultPeriod(cfg.filter));
  const [version, setVersion] = useState(0);
  const hasSummary = kind === 'expense' || kind === 'income';

  const summary = useAsync(
    () => (hasSummary ? api.getSummary(kind as 'expense' | 'income', period) : Promise.resolve(null)),
    [kind, period.filter, period.month, period.year, version],
  );
  const byYear = useAsync(
    () => (kind === 'income' ? api.getIncomeByYearCategory() : Promise.resolve(null)),
    [kind, version],
  );

  // Spese: barre per categoria. Entrate: barre impilate per anno e categoria.
  const chart = useMemo<ChartConfiguration | null>(() => {
    if (kind === 'expense' && summary.data) {
      return {
        type: 'bar',
        data: {
          labels: summary.data.byCategory.map((c) => c.categoryName),
          datasets: [{ data: summary.data.byCategory.map((c) => c.amount), backgroundColor: '#dc3545' }],
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
      };
    }
    if (kind === 'income' && byYear.data) {
      const { years, categories, matrix } = byYear.data;
      return {
        type: 'bar',
        data: {
          labels: years.map(String),
          datasets: categories.map((cat, i) => ({
            label: cat,
            data: years.map((y) => matrix[String(y)]?.[cat] ?? 0),
            backgroundColor: PALETTE[i % PALETTE.length],
          })),
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true } } },
      };
    }
    return null;
  }, [kind, summary.data, byYear.data]);

  return (
    <div>
      <h2>{cfg.title}</h2>
      <PeriodFilterBar value={period} onChange={setPeriod} />
      <EntityManager
        entityKey={kind as EntityKey}
        lookups={lookups}
        period={period}
        sumField={cfg.sumField}
        exportable
        importable={kind === 'expense'}
        onChanged={() => setVersion((v) => v + 1)}
      />
      {summary.data && <SummaryTables summary={summary.data} showCategories={kind === 'expense'} />}
      {chart && (
        <section className="card">
          <h3>{kind === 'expense' ? 'Spese per categoria' : 'Entrate per anno e categoria'}</h3>
          <ChartCanvas config={chart} height={300} />
        </section>
      )}
    </div>
  );
}
