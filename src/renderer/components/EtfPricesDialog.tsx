import { api } from '../lib/api';
import { PricesDialog } from './PricesDialog';

/** «Aggiorna prezzi» degli ETF: l'identificativo è l'ISIN (vedi `PricesDialog`). */
export function EtfPricesDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (count: number) => void }) {
  return (
    <PricesDialog
      assetLabel="ISIN"
      emptyMessage="Nessun ETF posseduto: aggiungi prima un'operazione di acquisto."
      tickerPlaceholder="es. VWCE.MI"
      intro="I prezzi arrivano da Yahoo Finance (servizio non ufficiale: può non rispondere). Controlla o correggi ticker, prezzo e data, poi salva gli ETF selezionati."
      fetchPrices={async (tickers) =>
        (await api.fetchEtfPrices(tickers)).map((r) => ({
          id: r.isin, name: r.titolo, subtitle: r.isin, ticker: r.symbol, price: r.price, priceDate: r.priceDate,
          currency: r.currency, exchange: r.exchange, ok: r.ok, message: r.message,
        }))}
      savePrices={(rows) =>
        api.saveEtfPrices(rows.map((r) => ({ isin: r.id, symbol: r.ticker, price: r.price, priceDate: r.priceDate, currency: r.currency, exchange: r.exchange })))}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}
