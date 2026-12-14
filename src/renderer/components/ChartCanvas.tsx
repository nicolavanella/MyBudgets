import { Chart, type ChartConfiguration } from 'chart.js/auto';
import { useEffect, useRef } from 'react';
import { useTheme } from '../lib/useTheme';

/** Colori distinti usati dai dataset: esposti nell'attributo `data-colors` per poterli verificare nei test. */
function configColors(config: ChartConfiguration): string[] {
  const colors = new Set<string>();
  for (const dataset of config.data.datasets) {
    const bg = (dataset as { backgroundColor?: unknown }).backgroundColor;
    if (typeof bg === 'string') colors.add(bg);
    else if (Array.isArray(bg)) bg.forEach((c) => typeof c === 'string' && colors.add(c));
  }
  return [...colors];
}

/**
 * Wrapper minimale di Chart.js. Il grafico viene ricreato quando cambia la
 * configurazione o il tema, perché testi e griglia usano colori diversi
 * sullo sfondo chiaro e su quello scuro.
 */
export function ChartCanvas({ config, height = 260, testId }: { config: ChartConfiguration; height?: number; testId?: string }) {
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
    <div style={{ position: 'relative', height }} data-testid={testId} data-colors={JSON.stringify(configColors(config))}>
      <canvas ref={ref} />
    </div>
  );
}
