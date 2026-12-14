import { useEffect, useState } from 'react';
import type { EtfPriceFetchRow } from '../../shared/types';
import { api, errorMessage } from '../lib/api';

interface Row extends EtfPriceFetchRow {
  /** Valori modificabili dall'utente (testo dei campi). */
  symbolText: string;
  priceText: string;
  dateText: string;
  selected: boolean;
}

const toRow = (r: EtfPriceFetchRow): Row => ({
  ...r,
  symbolText: r.symbol ?? '',
  priceText: r.price !== null ? String(r.price) : '',
  dateText: r.priceDate ?? '',
  selected: r.ok,
});

/**
 * «Aggiorna prezzi»: recupera da Yahoo Finance il prezzo di ogni ETF posseduto e lo mostra come ANTEPRIMA
 * modificabile (ticker, prezzo, data); si salva solo ciò che è selezionato. Se Yahoo non risponde si può
 * correggere il ticker e riprovare, oppure inserire il prezzo a mano. Il ticker salvato resta in `etf_price.symbol`.
 */
export function EtfPricesDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (count: number) => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(symbols?: Record<string, string>) {
    setLoading(true);
    setError(null);
    try {
      setRows((await api.fetchEtfPrices(symbols)).map(toRow));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (isin: string, p: Partial<Row>) => setRows((rs) => (rs ? rs.map((r) => (r.isin === isin ? { ...r, ...p } : r)) : rs));

  /** Riprova con i ticker scritti a mano nelle righe (solo quelli diversi da quelli usati). */
  const retry = () => {
    const symbols: Record<string, string> = {};
    rows?.forEach((r) => { if (r.symbolText.trim()) symbols[r.isin] = r.symbolText.trim(); });
    void load(symbols);
  };

  async function save() {
    const chosen = (rows ?? []).filter((r) => r.selected);
    if (chosen.length === 0) { setError('Seleziona almeno un ETF da salvare'); return; }
    setBusy(true);
    setError(null);
    try {
      const count = await api.saveEtfPrices(
        chosen.map((r) => ({
          isin: r.isin,
          symbol: r.symbolText.trim(),
          price: r.priceText.trim() === '' ? null : r.priceText,
          priceDate: r.dateText || null,
          currency: r.currency,
          exchange: r.exchange,
        })),
      );
      onSaved(count);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal wide" data-testid="prices-dialog">
        <h3>Aggiorna prezzi</h3>
        <p className="muted">
          I prezzi arrivano da Yahoo Finance (servizio non ufficiale: può non rispondere). Controlla o correggi ticker, prezzo e data, poi salva gli ETF selezionati.
        </p>
        {loading && <p data-testid="prices-loading">Recupero dei prezzi in corso…</p>}
        {error && <p className="error" role="alert" data-testid="prices-error">{error}</p>}
        {!loading && rows && rows.length === 0 && <p className="muted" data-testid="prices-empty">Nessun ETF posseduto: aggiungi prima un'operazione di acquisto.</p>}
        {!loading && rows && rows.length > 0 && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th /><th>ISIN / Strumento</th><th>Ticker</th><th className="num">Prezzo</th><th>Data</th><th>Esito</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.isin} data-testid={`prices-row-${r.isin}`}>
                    <td><input type="checkbox" aria-label={`Salva ${r.titolo}`} data-testid={`prices-select-${r.isin}`} checked={r.selected} onChange={(e) => patch(r.isin, { selected: e.target.checked })} /></td>
                    <td className="text" title={`${r.titolo} (${r.isin})`}><b>{r.titolo}</b><br /><small className="muted">{r.isin}</small></td>
                    <td><input className="cell-input" aria-label={`Ticker ${r.isin}`} data-testid={`prices-symbol-${r.isin}`} value={r.symbolText} maxLength={50} placeholder="es. VWCE.MI" onChange={(e) => patch(r.isin, { symbolText: e.target.value })} /></td>
                    <td className="num"><input className="cell-input num" type="number" step="any" min="0" aria-label={`Prezzo ${r.isin}`} data-testid={`prices-price-${r.isin}`} value={r.priceText} onChange={(e) => patch(r.isin, { priceText: e.target.value, selected: true })} /></td>
                    <td><input className="cell-input" type="date" aria-label={`Data ${r.isin}`} data-testid={`prices-date-${r.isin}`} value={r.dateText} onChange={(e) => patch(r.isin, { dateText: e.target.value, selected: true })} /></td>
                    <td className={r.ok ? 'text positive' : 'text negative'} data-testid={`prices-status-${r.isin}`} title={r.message}>
                      {r.ok ? `OK${r.currency ? ` · ${r.currency}` : ''}` : r.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onClose} disabled={busy} data-testid="prices-cancel">Chiudi</button>
          <button type="button" onClick={retry} disabled={busy || loading || !rows?.length} data-testid="prices-retry">Riprova con questi ticker</button>
          <button type="button" className="primary" onClick={save} disabled={busy || loading || !rows?.length} data-testid="prices-save">Salva selezionati</button>
        </div>
      </div>
    </div>
  );
}
