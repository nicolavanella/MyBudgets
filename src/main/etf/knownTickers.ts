/**
 * Ticker Yahoo Finance noti per alcuni ISIN, copiati da `updateEtfPrices.php` dell'app PHP.
 * Servono solo come SUGGERIMENTO quando un ETF non ha ancora un ticker in `etf_price.symbol`:
 * il ticker confermato dall'utente viene salvato nel database ed è quello a vincere.
 * (In etf3.php quattro ticker erano diversi: IE00B3XXRP09 VUAA.MI, LU1900066033 SMH.PA,
 * IE00B5L8K969 CSEMAS.MI, IE00BK5BC891 GLUG.MI. Qui valgono quelli di updateEtfPrices.php,
 * che sono quelli che nel PHP salvavano davvero i prezzi nel database.)
 */
export const KNOWN_TICKERS: Record<string, string> = {
  IE0031442068: 'IUSA.MI',
  IE00B1XNHC34: 'INRG.MI',
  IE00BMVB5P51: 'V60A.DE',
  IE00B3XXRP09: 'VUSA.MI',
  IE00BK5BQT80: 'VWCE.MI',
  LU1900066033: 'SEMI.PA',
  IE00BGV5VN51: 'XAIX.DE',
  IE00B5L8K969: 'CEMA.MI',
  IE00BK5BC891: 'XMLC.MI',
};
