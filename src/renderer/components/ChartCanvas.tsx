import { Chart, type ChartConfiguration } from 'chart.js/auto';
import { useEffect, useRef } from 'react';

/** Wrapper minimale di Chart.js: crea il grafico e lo distrugge quando cambia la configurazione. */
export function ChartCanvas({ config, height = 260 }: { config: ChartConfiguration; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const chart = new Chart(ref.current, config);
    return () => chart.destroy();
  }, [config]);
  return (
    <div style={{ position: 'relative', height }}>
      <canvas ref={ref} />
    </div>
  );
}
