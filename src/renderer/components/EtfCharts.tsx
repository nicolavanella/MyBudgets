import type { ChartConfiguration } from 'chart.js';
import { useMemo, type ReactNode } from 'react';
import { positionBars, tagDistribution, NO_TAG_LABEL, type PositionBar, type TagSlice } from '../../shared/etfCharts';
import type { EtfPosition } from '../../shared/types';
import { formatMoney, formatNumber } from '../lib/format';
import { ChartCanvas } from './ChartCanvas';

/** Colori delle fette della torta (si ripetono se i tag sono più di 12); «Senza tag» è sempre grigio. */
export const PIE_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16', '#f97316', '#14b8a6', '#6366f1', '#a855f7'];
export const INVESTED_COLOR = '#94a3b8';
export const VALUE_COLOR = '#10b981';
const NO_TAG_COLOR = '#6c757d';

interface PositionChartsProps {
  /** Prefisso degli identificativi di test: `etf` o `crypto`. */
  prefix: string;
  bars: PositionBar[];
  slices: TagSlice[];
  pieTitle: string;
  /** Controlli sopra la torta (es. «Per crypto / Per tag»). */
  pieControls?: ReactNode;
}

/**
 * Coppia di grafici delle posizioni, uguale per ETF e Crypto:
 *  - barre: per ogni posizione il capitale investito e il valore attuale;
 *  - torta: distribuzione del valore attuale (per tag o per moneta, scelta dal chiamante).
 */
export function PositionCharts({ prefix, bars, slices, pieTitle, pieControls }: PositionChartsProps) {
  const barConfig = useMemo<ChartConfiguration>(() => ({
    type: 'bar',
    data: {
      labels: bars.map((b) => b.label),
      datasets: [
        { label: 'Investito', data: bars.map((b) => b.invested), backgroundColor: INVESTED_COLOR },
        { label: 'Valore attuale', data: bars.map((b) => b.value), backgroundColor: VALUE_COLOR },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      scales: { y: { beginAtZero: true, ticks: { callback: (v) => formatMoney(Number(v)) } } },
      plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${formatMoney(Number(c.parsed.y))}` } } },
    },
  }), [bars]);

  const pieConfig = useMemo<ChartConfiguration>(() => ({
    type: 'pie',
    data: {
      labels: slices.map((s) => s.tag),
      datasets: [{
        data: slices.map((s) => s.value),
        backgroundColor: slices.map((s, i) => (s.tag === NO_TAG_LABEL ? NO_TAG_COLOR : PIE_COLORS[i % PIE_COLORS.length])),
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { position: 'bottom' },
        tooltip: { callbacks: { label: (c) => `${c.label}: ${formatMoney(Number(c.parsed))} (${formatNumber(slices[c.dataIndex]?.percent ?? 0)}%)` } },
      },
    },
  }), [slices]);

  return (
    <div className="chart-grid" data-testid={`${prefix}-charts`}>
      <section className="card" data-testid={`${prefix}-chart-bars-card`}>
        <div className="card-head"><h3>Investito e valore attuale</h3></div>
        {bars.length === 0
          ? <p className="empty" data-testid={`${prefix}-chart-bars-empty`}>Nessuna posizione aperta</p>
          : <ChartCanvas config={barConfig} height={300} testId={`${prefix}-chart-bars`} />}
      </section>
      <section className="card" data-testid={`${prefix}-chart-tags-card`}>
        <div className="card-head"><h3>{pieTitle}</h3>{pieControls}</div>
        {slices.length === 0
          ? <p className="empty" data-testid={`${prefix}-chart-tags-empty`}>Nessuna posizione aperta</p>
          : <ChartCanvas config={pieConfig} height={300} testId={`${prefix}-chart-tags`} />}
      </section>
    </div>
  );
}

/**
 * Grafici della pagina ETF, calcolati dalle posizioni aperte già caricate (seguono quindi filtro Data e ricerca):
 * barre investito/valore e torta per tag (con più tag il valore si divide in parti uguali).
 */
export function EtfCharts({ positions }: { positions: EtfPosition[] }) {
  const bars = useMemo(() => positionBars(positions), [positions]);
  const slices = useMemo(() => tagDistribution(positions), [positions]);
  return <PositionCharts prefix="etf" bars={bars} slices={slices} pieTitle="Distribuzione per tag" />;
}
