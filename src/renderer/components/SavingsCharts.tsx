import type { ChartConfiguration } from 'chart.js';
import { useMemo, useState } from 'react';
import type { Period, SavingsSlice } from '../../shared/types';
import { api } from '../lib/api';
import { formatMoney, formatNumber } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { ChartCanvas } from './ChartCanvas';
import { PIE_COLORS } from './EtfCharts';

export const SAVED_COLOR = '#3b82f6';
export const CUMULATIVE_COLOR = '#10b981';
type Mode = 'name' | 'account';
type Kind = 'saving' | 'investment';

/** Dati uniformi dei due grafici (Risparmi e Investimenti hanno lo stesso aspetto, importi diversi). */
interface Normalized {
  byName: SavingsSlice[];
  byAccount: SavingsSlice[];
  yearly: { year: number; value: number; cumulative: number }[];
}

const TEXT: Record<Kind, { bars: string; yearLabel: string; empty: string }> = {
  saving: { bars: 'Risparmi per anno', yearLabel: "Risparmiato nell'anno", empty: 'Nessun risparmio' },
  investment: { bars: 'Investimenti per anno', yearLabel: "Investito nell'anno", empty: 'Nessun investimento' },
};

async function load(kind: Kind, period: Period, search: string): Promise<Normalized> {
  if (kind === 'saving') {
    const d = await api.getSavingsCharts(period, search || undefined);
    return { byName: d.byName, byAccount: d.byAccount, yearly: d.yearly.map((y) => ({ year: y.year, value: y.saved, cumulative: y.cumulative })) };
  }
  const d = await api.getInvestmentsCharts(period, search || undefined);
  return { byName: d.byName, byAccount: d.byAccount, yearly: d.yearly.map((y) => ({ year: y.year, value: y.invested, cumulative: y.cumulative })) };
}

/**
 * Grafici delle pagine Risparmi (importo attuale) e Investimenti (importo investito):
 *  - torta «Per nome» / «Per conto», dalle voci mostrate (segue filtro Data e ricerca);
 *  - barre a coppie per anno: importo dell'anno e totale con gli anni precedenti (tutte le voci).
 * I dati sono calcolati dal processo principale e si ricaricano a ogni modifica (`version`).
 * Per gli investimenti il totale potrà in futuro includere anche i guadagni dovuti al valore attuale.
 */
export function AmountCharts({ kind, period, search, version }: { kind: Kind; period: Period; search: string; version: number }) {
  const [mode, setMode] = useState<Mode>('name');
  const text = TEXT[kind];
  const data = useAsync(() => load(kind, period, search), [kind, period.filter, period.month, period.year, search, version]);

  const slices = mode === 'name' ? data.data?.byName ?? [] : data.data?.byAccount ?? [];
  const yearly = data.data?.yearly ?? [];

  const pieConfig = useMemo<ChartConfiguration>(() => ({
    type: 'pie',
    data: { labels: slices.map((s) => s.label), datasets: [{ data: slices.map((s) => s.value), backgroundColor: slices.map((_, i) => PIE_COLORS[i % PIE_COLORS.length]) }] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: {
        legend: { position: 'bottom' },
        tooltip: { callbacks: { label: (c) => `${c.label}: ${formatMoney(Number(c.parsed))} (${formatNumber(slices[c.dataIndex]?.percent ?? 0)}%)` } },
      },
    },
  }), [slices]);

  const barConfig = useMemo<ChartConfiguration>(() => ({
    type: 'bar',
    data: {
      labels: yearly.map((y) => String(y.year)),
      datasets: [
        { label: text.yearLabel, data: yearly.map((y) => y.value), backgroundColor: SAVED_COLOR },
        { label: 'Totale con gli anni precedenti', data: yearly.map((y) => y.cumulative), backgroundColor: CUMULATIVE_COLOR },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      scales: { y: { ticks: { callback: (v) => formatMoney(Number(v)) } } },
      plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${formatMoney(Number(c.parsed.y))}` } } },
    },
  }), [yearly, text.yearLabel]);

  return (
    <div className="chart-grid" data-testid={`${kind}-charts`}>
      <section className="card" data-testid={`${kind}-chart-bars-card`}>
        <div className="card-head"><h3>{text.bars}</h3></div>
        {data.data && yearly.length === 0
          ? <p className="empty" data-testid={`${kind}-chart-bars-empty`}>{text.empty}</p>
          : <ChartCanvas config={barConfig} height={300} testId={`${kind}-chart-bars`} />}
      </section>
      <section className="card" data-testid={`${kind}-chart-pie-card`}>
        <div className="card-head">
          <h3>{mode === 'name' ? 'Distribuzione per nome' : 'Distribuzione per conto'}</h3>
          <div className="view-switch" role="group" aria-label="Raggruppamento">
            <button className={mode === 'name' ? 'primary' : ''} aria-pressed={mode === 'name'} data-testid={`${kind}-pie-name`} onClick={() => setMode('name')}>Per nome</button>
            <button className={mode === 'account' ? 'primary' : ''} aria-pressed={mode === 'account'} data-testid={`${kind}-pie-account`} onClick={() => setMode('account')}>Per conto</button>
          </div>
        </div>
        {data.data && slices.length === 0
          ? <p className="empty" data-testid={`${kind}-chart-pie-empty`}>{text.empty}</p>
          : <ChartCanvas config={pieConfig} height={300} testId={`${kind}-chart-pie`} />}
      </section>
    </div>
  );
}

/** Grafici della pagina Risparmi. */
export const SavingsCharts = (props: { period: Period; search: string; version: number }) => <AmountCharts kind="saving" {...props} />;
