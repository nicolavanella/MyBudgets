import { api } from '../lib/api';
import { PricesDialog } from './PricesDialog';

/** «Aggiorna prezzi» delle crypto: l'identificativo è il simbolo (es. BTC), il ticker Yahoo è in euro (BTC-EUR). */
export function CryptoPricesDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (count: number) => void }) {
  return (
    <PricesDialog
      assetLabel="Simbolo"
      emptyMessage="Nessuna crypto posseduta: aggiungi prima un'operazione di acquisto."
      tickerPlaceholder="es. BTC-EUR"
      intro="I prezzi arrivano da Yahoo Finance (servizio non ufficiale: può non rispondere), in euro: il ticker è del tipo BTC-EUR. Controlla o correggi ticker, prezzo e data, poi salva le crypto selezionate."
      fetchPrices={async (tickers) =>
        (await api.fetchCryptoPrices(tickers)).map((r) => ({
          id: r.symbol, name: r.name, subtitle: r.symbol, ticker: r.ticker, price: r.price, priceDate: r.priceDate,
          currency: r.currency, exchange: r.exchange, ok: r.ok, message: r.message,
        }))}
      savePrices={(rows) =>
        api.saveCryptoPrices(rows.map((r) => ({ symbol: r.id, ticker: r.ticker, price: r.price, priceDate: r.priceDate, currency: r.currency, exchange: r.exchange })))}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}
