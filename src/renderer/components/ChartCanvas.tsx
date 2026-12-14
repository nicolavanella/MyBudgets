import { Chart, type ChartConfiguration } from 'chart.js/auto';
import { useEffect, useRef } from 'react';
import { useTheme } from '../lib/useTheme';

/**
 * Wrapper minimale di Chart.js. Il grafico viene ricreato quando cambia la
 * configurazione o il tema, perché testi e griglia usano colori diversi
 * sullo sfondo chiaro e su quello scuro.
 */
export function ChartCanvas({ config, height = 260 }: { config: ChartConfiguration; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { resolved } = useTheme();

  useEffect(() => {
    if (!ref.current) return;
    const dark = resolved === 'dark';
    Chart.defaults.color = dark ? '#d1d5db' : '#4b5563';
    Chart.defaults.borderColor = dark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.1)';
    const chart = new Chart(ref.current, config);
    return () => chart.destroy();
  }, [config, resolved]);

  return (
    <div style={{ position: 'relative', height }}>
      <canvas ref={ref} />
    </div>
  );
}
