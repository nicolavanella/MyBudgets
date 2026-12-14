import { useEffect, useState } from 'react';
import { errorMessage } from '../lib/api';

/** Riga dell'anteprima prezzi, indipendente dal tipo di strumento (ETF o crypto). */
export interface PriceDialogRow {
  /** Identificativo dello strumento (ISIN per gli ETF, simbolo per le crypto). */
  id: string;
  name: string;
  /** Testo sotto il nome (es. l'ISIN). */
  subtitle: string;
  ticker: string | null;
  price: number | null;
  priceDate: string | null;
  currency: string | null;
  exchange: string | null;
  ok: boolean;
  message: string;
}

export interface PriceDialogSave {
  id: string;
  ticker: string;
  price: string | null;
  priceDate: string | null;
  currency: string | null;
  exchange: string | null;
}

interface Props {
  /** Come chiamare gli strumenti nei testi: «ETF», «crypto». */
  assetLabel: string;
  emptyMessage: string;
  tickerPlaceholder: string;
  /** Spiegazione sotto il titolo. */
  intro: string;
  fetchPrices: (tickers?: Record<string, string>) => Promise<PriceDialogRow[]>;
  savePrices: (rows: PriceDialogSave[]) => Promise<number>;
  onClose: () => void;
  onSaved: (count: number) => void;
}

interface Row extends PriceDialogRow {
  /** Valori modificabili dall'utente (testo dei campi). */
  tickerText: string;
  priceText: string;
  dateText: string;
  selected: boolean;
}

const toRow = (r: PriceDialogRow): Row => ({
  ...r,
  tickerText: r.ticker ?? '',
  priceText: r.price !== null ? String(r.price) : '',
  dateText: r.priceDate ?? '',
  selected: r.ok,
});

/**
 * «Aggiorna prezzi» (ETF e Crypto): recupera da Yahoo Finance il prezzo di ogni strumento posseduto e lo
 * mostra come ANTEPRIMA modificabile (ticker, prezzo, data); si salva solo ciò che è selezionato. Se Yahoo non
 * risponde si può correggere il ticker e riprovare, oppure inserire il prezzo a mano.
 */
export function PricesDialog({ assetLabel, emptyMessage, tickerPlaceholder, intro, fetchPrices, savePrices, onClose, onSaved }: Props) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(tickers?: Record<string, string>) {
    setLoading(true);
    setError(null);
    try {
      setRows((await fetchPrices(tickers)).map(toRow));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (id: string, p: Partial<Row>) => setRows((rs) => (rs ? rs.map((r) => (r.id === id ? { ...r, ...p } : r)) : rs));

  /** Riprova con i ticker scritti a mano nelle righe. */
  const retry = () => {
    const tickers: Record<string, string> = {};
    rows?.forEach((r) => { if (r.tickerText.trim()) tickers[r.id] = r.tickerText.trim(); });
    void load(tickers);
  };

  async function save() {
    const chosen = (rows ?? []).filter((r) => r.selected);
    if (chosen.length === 0) { setError(`Seleziona almeno un elemento (${assetLabel}) da salvare`); return; }
    setBusy(true);
    setError(null);
    try {
      const count = await savePrices(
        chosen.map((r) => ({
          id: r.id,
          ticker: r.tickerText.trim(),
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
        <p className="muted">{intro}</p>
        {loading && <p data-testid="prices-loading">Recupero dei prezzi in corso…</p>}
        {error && <p className="error" role="alert" data-testid="prices-error">{error}</p>}
        {!loading && rows && rows.length === 0 && <p className="muted" data-testid="prices-empty">{emptyMessage}</p>}
        {!loading && rows && rows.length > 0 && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th /><th>{assetLabel} / Strumento</th><th>Ticker</th><th className="num">Prezzo</th><th>Data</th><th>Esito</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-testid={`prices-row-${r.id}`}>
                    <td><input type="checkbox" aria-label={`Salva ${r.name}`} data-testid={`prices-select-${r.id}`} checked={r.selected} onChange={(e) => patch(r.id, { selected: e.target.checked })} /></td>
                    <td className="text" title={`${r.name} (${r.subtitle})`}><b>{r.name}</b><br /><small className="muted">{r.subtitle}</small></td>
                    <td><input className="cell-input" aria-label={`Ticker ${r.id}`} data-testid={`prices-symbol-${r.id}`} value={r.tickerText} maxLength={50} placeholder={tickerPlaceholder} onChange={(e) => patch(r.id, { tickerText: e.target.value })} /></td>
                    <td className="num"><input className="cell-input num" type="number" step="any" min="0" aria-label={`Prezzo ${r.id}`} data-testid={`prices-price-${r.id}`} value={r.priceText} onChange={(e) => patch(r.id, { priceText: e.target.value, selected: true })} /></td>
                    <td><input className="cell-input" type="date" aria-label={`Data ${r.id}`} data-testid={`prices-date-${r.id}`} value={r.dateText} onChange={(e) => patch(r.id, { dateText: e.target.value, selected: true })} /></td>
                    <td className={r.ok ? 'text positive' : 'text negative'} data-testid={`prices-status-${r.id}`} title={r.message}>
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
