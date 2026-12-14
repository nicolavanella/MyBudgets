import type { ChartConfiguration } from 'chart.js';
import { useMemo, useState } from 'react';
import type { Period } from '../../shared/types';
import { api } from '../lib/api';
import { formatMoney, formatNumber } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { ChartCanvas } from './ChartCanvas';
import { PIE_COLORS } from './EtfCharts';

export const SAVED_COLOR = '#3b82f6';
export const CUMULATIVE_COLOR = '#10b981';
type Mode = 'name' | 'account';

/**
 * Grafici della pagina Risparmi (sull'importo attuale delle voci):
 *  - torta «Per nome» / «Per conto», dalle voci mostrate (segue filtro Data e ricerca);
 *  - barre a coppie per anno: risparmiato nell'anno e totale con gli anni precedenti (tutte le voci).
 * I dati sono calcolati dal processo principale (`getSavingsCharts`) e si ricaricano a ogni modifica (`version`).
 */
export function SavingsCharts({ period, search, version }: { period: Period; search: string; version: number }) {
  const [mode, setMode] = useState<Mode>('name');
  const data = useAsync(
    () => api.getSavingsCharts(period, search || undefined),
    [period.filter, period.month, period.year, search, version],
  );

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
        { label: "Risparmiato nell'anno", data: yearly.map((y) => y.saved), backgroundColor: SAVED_COLOR },
        { label: 'Totale con gli anni precedenti', data: yearly.map((y) => y.cumulative), backgroundColor: CUMULATIVE_COLOR },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      scales: { y: { ticks: { callback: (v) => formatMoney(Number(v)) } } },
      plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${formatMoney(Number(c.parsed.y))}` } } },
    },
  }), [yearly]);

  return (
    <div className="chart-grid" data-testid="saving-charts">
      <section className="card" data-testid="saving-chart-bars-card">
        <div className="card-head"><h3>Risparmi per anno</h3></div>
        {data.data && yearly.length === 0
          ? <p className="empty" data-testid="saving-chart-bars-empty">Nessun risparmio</p>
          : <ChartCanvas config={barConfig} height={300} testId="saving-chart-bars" />}
      </section>
      <section className="card" data-testid="saving-chart-pie-card">
        <div className="card-head">
          <h3>{mode === 'name' ? 'Distribuzione per nome' : 'Distribuzione per conto'}</h3>
          <div className="view-switch" role="group" aria-label="Raggruppamento">
            <button className={mode === 'name' ? 'primary' : ''} aria-pressed={mode === 'name'} data-testid="saving-pie-name" onClick={() => setMode('name')}>Per nome</button>
            <button className={mode === 'account' ? 'primary' : ''} aria-pressed={mode === 'account'} data-testid="saving-pie-account" onClick={() => setMode('account')}>Per conto</button>
          </div>
        </div>
        {data.data && slices.length === 0
          ? <p className="empty" data-testid="saving-chart-pie-empty">Nessun risparmio</p>
          : <ChartCanvas config={pieConfig} height={300} testId="saving-chart-pie" />}
      </section>
    </div>
  );
}
