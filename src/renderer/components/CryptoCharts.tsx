import { useMemo, useState } from 'react';
import { cryptoPositionBars, cryptoSymbolDistribution, distributeByTag } from '../../shared/etfCharts';
import type { CryptoPosition } from '../../shared/types';
import { PositionCharts } from './EtfCharts';

type Mode = 'symbol' | 'tag';

/**
 * Grafici della pagina Crypto, calcolati dalle posizioni aperte già caricate (seguono filtro Data e ricerca):
 * barre investito/valore per posizione e torta del valore attuale «Per crypto» (predefinito) oppure «Per tag».
 */
export function CryptoCharts({ positions }: { positions: CryptoPosition[] }) {
  const [mode, setMode] = useState<Mode>('symbol');
  const bars = useMemo(() => cryptoPositionBars(positions), [positions]);
  const slices = useMemo(() => (mode === 'symbol' ? cryptoSymbolDistribution(positions) : distributeByTag(positions)), [positions, mode]);
  return (
    <PositionCharts
      prefix="crypto"
      bars={bars}
      slices={slices}
      pieTitle={mode === 'symbol' ? 'Distribuzione per crypto' : 'Distribuzione per tag'}
      pieControls={(
        <div className="view-switch" role="group" aria-label="Distribuzione">
          <button className={mode === 'symbol' ? 'primary' : ''} aria-pressed={mode === 'symbol'} data-testid="crypto-pie-symbol" onClick={() => setMode('symbol')}>Per crypto</button>
          <button className={mode === 'tag' ? 'primary' : ''} aria-pressed={mode === 'tag'} data-testid="crypto-pie-tag" onClick={() => setMode('tag')}>Per tag</button>
        </div>
      )}
    />
  );
}
