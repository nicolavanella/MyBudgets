import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EtfService } from '../src/main/etf/service';
import { createApi } from '../src/main/api';
import { parseCsv } from '../src/main/services/csv';
import type { EtfOperationInput, Period } from '../src/shared/types';
import { createFixture, type Fixture } from './helpers';

const NOW = new Date('2026-11-13T12:00:00Z');
const ALL: Period = { filter: 'all', month: 1, year: 2026 };
const WORLD = 'IE00B4L5Y983'; // MSCI World
const VWCE = 'IE00BK5BQT80'; // ticker noto: VWCE.MI
const SEMI = 'LU1900066033'; // ticker noto: SEMI.PA
const UNKNOWN = 'US0378331005'; // nessun ticker noto

const base = (patch: Partial<EtfOperationInput> = {}): EtfOperationInput => ({
  data_operazione: '2026-01-10', operazione: 'ACQUISTO', broker: 'DEGIRO', titolo: 'iShares MSCI World', isin: WORLD, prezzo: 100, quantita: 10, commissione: 1, ...patch,
});

const chart = (price: number, date = '2026-11-12') => ({
  chart: { error: null, result: [{ meta: { regularMarketPrice: price, currency: 'EUR', fullExchangeName: 'Milan', gmtoffset: 3600 }, timestamp: [Date.parse(`${date}T08:00:00Z`) / 1000], indicators: { quote: [{ close: [price] }] } }] },
});
/** `fetch` finto: risponde in base al ticker richiesto. */
const fakeFetch = (routes: Record<string, () => Response | Promise<Response>>) =>
  vi.fn(async (url: string) => {
    const symbol = decodeURIComponent(/chart\/([^?]+)/.exec(String(url))![1]);
    const route = routes[symbol];
    return route ? route() : new Response('{}', { status: 404 });
  });
const ok = (price: number, date?: string) => () => new Response(JSON.stringify(chart(price, date)), { status: 200 });

let f: Fixture;
let svc: EtfService;
let fetchFn: ReturnType<typeof fakeFetch>;
const uid = (): number => f.userId;

const setup = (routes: Record<string, () => Response | Promise<Response>> = {}, concurrency?: number) => {
  fetchFn = fakeFetch(routes);
  svc = new EtfService(f.db, { now: () => NOW, fetchFn: fetchFn as unknown as typeof fetch, concurrency });
};

beforeEach(async () => {
  f = await createFixture();
  setup();
});

describe('operazioni ETF per utente (F29)', () => {
  it('l\'operazione appartiene a chi la crea (anche se il client indica un altro utente) e i totali si calcolano', async () => {
    const op = await svc.create(f.userId, { ...base(), userID: 4, totale: 1, sub_totale: 1 } as EtfOperationInput);
    expect(op).toMatchObject({ userID: f.userId, sub_totale: 1000, totale: 1001, isin: WORLD, operazione: 'ACQUISTO', broker: 'DEGIRO' });
    expect(await svc.overview(f.otherUserId, ALL)).toMatchObject({ operations: [], positions: [] });
  });

  it('ogni utente vede solo le proprie operazioni, e non può modificarle né eliminarle', async () => {
    const mine = await svc.create(f.userId, base());
    const theirs = await svc.create(f.otherUserId, base({ titolo: 'Dell\'altro' }));
    expect((await svc.overview(f.userId, ALL)).operations.map((o) => o.id)).toEqual([mine.id]);
    expect((await svc.overview(f.otherUserId, ALL)).operations.map((o) => o.id)).toEqual([theirs.id]);
    await expect(svc.update(f.userId, theirs.id, base())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(svc.delete(f.userId, theirs.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await svc.overview(f.otherUserId, ALL)).operations).toHaveLength(1); // intatta
  });

  it('modifica: ricalcola i totali; eliminazione: rimuove l\'operazione', async () => {
    const op = await svc.create(f.userId, base());
    const updated = await svc.update(f.userId, op.id, base({ operazione: 'VENDITA', prezzo: 120, quantita: 5, commissione: 2 }));
    expect(updated).toMatchObject({ id: op.id, operazione: 'VENDITA', sub_totale: 600, totale: 598 });
    await svc.delete(f.userId, op.id);
    expect((await svc.overview(f.userId, ALL)).operations).toEqual([]);
    await expect(svc.delete(f.userId, op.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('dati non validi: rifiutati e nulla viene salvato', async () => {
    await expect(svc.create(f.userId, base({ isin: 'XX' }))).rejects.toMatchObject({ code: 'VALIDATION', field: 'isin' });
    await expect(svc.create(f.userId, base({ prezzo: 0 }))).rejects.toMatchObject({ field: 'prezzo' });
    const op = await svc.create(f.userId, base());
    await expect(svc.update(f.userId, op.id, base({ quantita: -1 }))).rejects.toMatchObject({ field: 'quantita' });
    expect((await svc.overview(f.userId, ALL)).operations[0].quantita).toBe(10); // invariata
  });
});

describe('panoramica ETF con filtri (F29)', () => {
  beforeEach(async () => {
    await svc.create(uid(), base({ tags: 'pensione' })); // A1: gennaio, 10 @ 100 (+1)
    await svc.create(uid(), base({ data_operazione: '2026-02-10', prezzo: 110, quantita: 5, commissione: 2, tags: 'pensione' })); // A2
    await svc.create(uid(), base({ data_operazione: '2026-03-10', operazione: 'VENDITA', prezzo: 120, quantita: 3, commissione: 2, tags: 'pensione' })); // A3
    await svc.create(uid(), base({ data_operazione: '2026-10-05', isin: VWCE, titolo: 'Vanguard FTSE All-World', broker: 'Directa', prezzo: 50, quantita: 2, commissione: 0 })); // B1
  });

  it('tutto il periodo: recap, posizioni aperte, gruppi e operazioni (dalla più recente)', async () => {
    const o = await svc.overview(uid(), ALL);
    expect(o.operations.map((x) => x.data_operazione)).toEqual(['2026-10-05', '2026-03-10', '2026-02-10', '2026-01-10']);
    expect(o.groups).toHaveLength(2);
    expect(o.positions.map((p) => p.isin)).toEqual([WORLD, VWCE].sort());
    const world = o.positions.find((p) => p.isin === WORLD)!;
    expect(world).toMatchObject({ quantity: 12, invested: 1195, tags: 'pensione' }); // 10 + 5 − 3 pezzi; 1001 + 552 − 358 (la vendita vale il netto: 360 − 2)
    expect(o.recap.count).toBe(2);
    expect(o.recap.quantity).toBe(14);
  });

  it('il filtro del periodo restringe TUTTO (recap, posizioni, operazioni); strumenti e broker restano quelli di sempre', async () => {
    const oct = await svc.overview(uid(), { filter: 'month', month: 10, year: 2026 });
    expect(oct.operations).toHaveLength(1);
    expect(oct.recap).toMatchObject({ count: 1, quantity: 2, invested: 100 });
    expect(oct.positions.map((p) => p.isin)).toEqual([VWCE]);
    expect(oct.instruments.map((i) => i.isin).sort()).toEqual([WORLD, VWCE].sort());
    expect(oct.brokers).toEqual(['DEGIRO', 'Directa']);

    const jan = await svc.overview(uid(), { filter: 'month', month: 1, year: 2026 });
    expect(jan.recap).toMatchObject({ count: 1, quantity: 10, invested: 1001 });
    const none = await svc.overview(uid(), { filter: 'year', month: 1, year: 2020 });
    expect(none.recap).toEqual({ count: 0, quantity: 0, invested: 0, value: 0 });
    expect(none.operations).toEqual([]);
  });

  it('una vendita senza gli acquisti nel periodo non è una posizione aperta, ma compare tra i gruppi e le operazioni', async () => {
    const march = await svc.overview(uid(), { filter: 'month', month: 3, year: 2026 });
    expect(march.positions).toEqual([]);
    expect(march.groups[0]).toMatchObject({ quantity: -3, value: null });
    expect(march.operations).toHaveLength(1);
    expect(march.recap.count).toBe(0);
  });

  it('ricerca: strumento, ISIN, broker, tag, tipo di operazione e data (senza accenti né maiuscole)', async () => {
    const ids = async (search: string, period: Period = ALL) => (await svc.overview(uid(), period, search)).operations.map((o) => o.isin + o.data_operazione.slice(5, 7));
    expect(await ids('vanguard')).toEqual([`${VWCE}10`]); // strumento
    expect(await ids('lu19')).toEqual([]);
    expect(await ids('ie00bk5')).toEqual([`${VWCE}10`]); // ISIN parziale
    expect(await ids('DIRECTA')).toEqual([`${VWCE}10`]); // broker
    expect(await ids('pensione')).toHaveLength(3); // tag
    expect(await ids('vendita')).toEqual([`${WORLD}03`]); // tipo di operazione
    expect(await ids('acquisto')).toHaveLength(3);
    expect(await ids('10/03/2026')).toEqual([`${WORLD}03`]); // data
    expect(await ids('2026-02')).toEqual([`${WORLD}02`]);
    expect(await ids('world pensione vendita')).toEqual([`${WORLD}03`]); // più parole in AND
    expect(await ids('msci directa')).toEqual([]); // «msci» è solo del primo ETF, «directa» solo del secondo
    expect(await ids('world directa')).toEqual([`${VWCE}10`]); // «World» compare anche in «Vanguard FTSE All-World»
    expect(await ids('pensione', { filter: 'month', month: 2, year: 2026 })).toEqual([`${WORLD}02`]); // + periodo
  });

  it('la ricerca restringe anche il recap e i gruppi', async () => {
    const o = await svc.overview(uid(), ALL, 'directa');
    expect(o.groups).toHaveLength(1);
    expect(o.recap).toMatchObject({ count: 1, quantity: 2 });
  });

  it('usa le quotazioni di etf_price: aggiornata, vecchia (> 7 giorni) o assente (prezzo medio)', async () => {
    await f.db.execute("INSERT INTO etf_price (isin, price, price_date, symbol) VALUES (?,?,?,?)", [WORLD, 130, '2026-11-12', 'SWDA.MI']);
    await f.db.execute("INSERT INTO etf_price (isin, price, price_date) VALUES (?,?,?)", [VWCE, 60, '2026-10-01']);
    const o = await svc.overview(uid(), ALL);
    const world = o.positions.find((p) => p.isin === WORLD)!;
    const vwce = o.positions.find((p) => p.isin === VWCE)!;
    expect(world).toMatchObject({ priceStatus: 'current', price: 130, symbol: 'SWDA.MI', value: 1560 }); // 12 × 130
    expect(vwce).toMatchObject({ priceStatus: 'old', price: 60, value: 120 });
    await f.db.execute('DELETE FROM etf_price WHERE isin = ?', [VWCE]);
    expect((await svc.overview(uid(), ALL)).positions.find((p) => p.isin === VWCE)).toMatchObject({ priceStatus: 'estimated', value: 100 });
  });

  it('i suggerimenti del form arrivano da tutte le operazioni con l\'ultimo strumento e il ticker salvato', async () => {
    await f.db.execute("INSERT INTO etf_price (isin, symbol) VALUES (?,?)", [VWCE, 'VWCE.DE']); // solo ticker, nessun prezzo
    const o = await svc.overview(uid(), ALL, 'zzznulla');
    expect(o.operations).toEqual([]);
    expect(o.instruments).toEqual([
      { isin: WORLD, titolo: 'iShares MSCI World', broker: 'DEGIRO', symbol: null },
      { isin: VWCE, titolo: 'Vanguard FTSE All-World', broker: 'Directa', symbol: 'VWCE.DE' },
    ]);
  });
});

describe('recupero prezzi da Yahoo (F29)', () => {
  beforeEach(async () => {
    await svc.create(uid(), base({ titolo: 'Beta World' })); // WORLD, nessun ticker noto
    await svc.create(uid(), base({ isin: VWCE, titolo: 'Alfa All-World' })); // ticker noto VWCE.MI
    await svc.create(uid(), base({ isin: SEMI, titolo: 'Gamma Semi' })); // ticker noto SEMI.PA
    await svc.create(uid(), base({ isin: UNKNOWN, titolo: 'Delta Sconosciuto' })); // nessun ticker
    await svc.create(uid(), base({ isin: 'IE00B1XNHC34', titolo: 'Chiuso' })); // acquistato e venduto: non posseduto
    await svc.create(uid(), base({ isin: 'IE00B1XNHC34', titolo: 'Chiuso', operazione: 'VENDITA' }));
    await svc.create(f.otherUserId, base({ isin: 'IE00BMVB5P51', titolo: 'Di un altro' }));
  });

  it('considera solo gli ETF posseduti dall\'utente (quantità > 0), in ordine di nome', async () => {
    setup({ 'VWCE.MI': ok(100), 'SEMI.PA': ok(50) });
    const rows = await svc.fetchPrices(uid());
    expect(rows.map((r) => r.titolo)).toEqual(['Alfa All-World', 'Beta World', 'Delta Sconosciuto', 'Gamma Semi']);
  });

  it('usa il ticker noto, mostra prezzo, data, valuta e borsa; chi non ha ticker lo segnala senza bloccare gli altri', async () => {
    setup({ 'VWCE.MI': ok(123.456, '2026-11-12'), 'SEMI.PA': ok(50.5, '2026-11-11') });
    const rows = await svc.fetchPrices(uid());
    const by = Object.fromEntries(rows.map((r) => [r.isin, r]));
    expect(by[VWCE]).toMatchObject({ ok: true, symbol: 'VWCE.MI', price: 123.456, priceDate: '2026-11-12', currency: 'EUR', exchange: 'Milan', message: 'OK' });
    expect(by[SEMI]).toMatchObject({ ok: true, symbol: 'SEMI.PA', price: 50.5, priceDate: '2026-11-11' });
    expect(by[UNKNOWN]).toMatchObject({ ok: false, symbol: null, message: expect.stringContaining('Ticker non configurato') });
    expect(by[WORLD]).toMatchObject({ ok: false, symbol: null });
    expect(fetchFn).toHaveBeenCalledTimes(2); // nessuna richiesta senza ticker
  });

  it('precedenza dei ticker: indicato nella richiesta > salvato in etf_price > noto', async () => {
    await f.db.execute("INSERT INTO etf_price (isin, symbol, price, price_date) VALUES (?,?,?,?)", [VWCE, 'SALVATO.MI', 77, '2026-11-01']);
    setup({ 'SALVATO.MI': ok(101), 'VWCE.MI': ok(1), 'RICHIESTO.DE': ok(202), 'SEMI.PA': ok(3) });
    let rows = await svc.fetchPrices(uid());
    expect(rows.find((r) => r.isin === VWCE)).toMatchObject({ symbol: 'SALVATO.MI', price: 101, savedPrice: 77, savedDate: '2026-11-01' });
    rows = await svc.fetchPrices(uid(), { [VWCE]: ' RICHIESTO.DE ', [UNKNOWN]: '' });
    expect(rows.find((r) => r.isin === VWCE)).toMatchObject({ symbol: 'RICHIESTO.DE', price: 202 });
    expect(rows.find((r) => r.isin === UNKNOWN)!.symbol).toBeNull(); // un ticker vuoto non conta
  });

  it('un errore su un ETF non blocca gli altri; in caso di errore restano il prezzo e la data già salvati', async () => {
    await f.db.execute("INSERT INTO etf_price (isin, symbol, price, price_date, currency) VALUES (?,?,?,?,?)", [VWCE, 'VWCE.MI', 77, '2026-11-01', 'EUR']);
    setup({ 'VWCE.MI': () => new Response('{}', { status: 429 }), 'SEMI.PA': ok(50) });
    const rows = await svc.fetchPrices(uid());
    expect(rows.find((r) => r.isin === VWCE)).toMatchObject({ ok: false, message: expect.stringContaining('Troppe richieste'), price: 77, priceDate: '2026-11-01', savedPrice: 77 });
    expect(rows.find((r) => r.isin === SEMI)).toMatchObject({ ok: true, price: 50 });
  });

  it('è solo un\'anteprima: non scrive nulla in etf_price', async () => {
    setup({ 'VWCE.MI': ok(100), 'SEMI.PA': ok(50) });
    await svc.fetchPrices(uid());
    expect(await f.db.query('SELECT * FROM etf_price')).toEqual([]);
  });

  it('limita le richieste contemporanee', async () => {
    let active = 0;
    let peak = 0;
    const slow = () => async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 15));
      active--;
      return new Response(JSON.stringify(chart(10)), { status: 200 });
    };
    setup({ 'VWCE.MI': slow(), 'SEMI.PA': slow(), 'IUSA.MI': slow(), 'INRG.MI': slow() }, 2);
    for (const [isin, titolo] of [['IE0031442068', 'Epsilon'], ['IE00B1XNHC34', 'Zeta']] as const) await svc.create(uid(), base({ isin, titolo }));
    await svc.fetchPrices(uid());
    expect(peak).toBeLessThanOrEqual(2);
    expect(peak).toBe(2);
  });

  it('senza ETF posseduti: elenco vuoto e nessuna richiesta', async () => {
    expect(await svc.fetchPrices(f.otherUserId + 100)).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('salvataggio prezzi e ticker (F29)', () => {
  beforeEach(async () => {
    await svc.create(uid(), base());
    await svc.create(uid(), base({ isin: VWCE, titolo: 'Vanguard' }));
    await svc.create(f.otherUserId, base({ isin: SEMI, titolo: 'Di un altro' }));
  });
  const rowOf = (isin: string) => f.db.queryOne<Record<string, unknown>>('SELECT * FROM etf_price WHERE isin = ?', [isin]);

  it('salva prezzo, data, valuta, borsa e ticker; il prezzo entra subito nella panoramica', async () => {
    const n = await svc.savePrices(uid(), [{ isin: WORLD, symbol: ' SWDA.MI ', price: '123,45678', priceDate: '2026-11-12', currency: 'eur', exchange: 'Milan' }]);
    expect(n).toBe(1);
    expect(await rowOf(WORLD)).toMatchObject({ isin: WORLD, price: 123.4568, price_date: '2026-11-12', currency: 'EUR', symbol: 'SWDA.MI', exchange: 'Milan' });
    expect((await svc.overview(uid(), ALL)).positions.find((p) => p.isin === WORLD)).toMatchObject({ priceStatus: 'current', price: 123.4568, symbol: 'SWDA.MI' });
  });

  it('aggiorna una riga esistente; salvare solo il ticker NON cancella il prezzo; ticker vuoto = nessun ticker', async () => {
    await svc.savePrices(uid(), [{ isin: WORLD, symbol: 'SWDA.MI', price: 100, priceDate: '2026-11-01', currency: 'EUR' }]);
    await svc.savePrices(uid(), [{ isin: WORLD, symbol: 'NUOVO.MI' }]);
    expect(await rowOf(WORLD)).toMatchObject({ symbol: 'NUOVO.MI', price: 100, price_date: '2026-11-01', currency: 'EUR' });
    await svc.savePrices(uid(), [{ isin: WORLD, price: 110, priceDate: '2026-11-12' }]);
    expect(await rowOf(WORLD)).toMatchObject({ symbol: 'NUOVO.MI', price: 110, price_date: '2026-11-12', currency: 'EUR' }); // il ticker resta
    await svc.savePrices(uid(), [{ isin: WORLD, symbol: '  ' }]);
    expect((await rowOf(WORLD))!.symbol).toBeNull();
    expect((await rowOf(WORLD))!.price).toBe(110);
  });

  it('un ticker si può salvare prima della prima quotazione (prezzo e data assenti)', async () => {
    expect(await svc.savePrices(uid(), [{ isin: VWCE, symbol: 'VWCE.MI' }])).toBe(1);
    expect(await rowOf(VWCE)).toMatchObject({ symbol: 'VWCE.MI', price: null, price_date: null });
    expect((await svc.overview(uid(), ALL)).positions.find((p) => p.isin === VWCE)).toMatchObject({ priceStatus: 'estimated', symbol: 'VWCE.MI' });
  });

  it('righe senza nulla da salvare vengono ignorate', async () => {
    expect(await svc.savePrices(uid(), [{ isin: WORLD }, { isin: VWCE, price: '' }])).toBe(0);
    expect(await f.db.query('SELECT * FROM etf_price')).toEqual([]);
  });

  it('rifiuta ISIN non validi o che l\'utente non possiede (anche se li possiede un altro), e dati errati', async () => {
    await expect(svc.savePrices(uid(), [{ isin: 'XX', price: 1, priceDate: '2026-11-12' }])).rejects.toMatchObject({ code: 'VALIDATION', field: 'isin' });
    await expect(svc.savePrices(uid(), [{ isin: SEMI, price: 1, priceDate: '2026-11-12' }])).rejects.toThrow(/non è presente nelle tue operazioni/);
    await expect(svc.savePrices(uid(), [{ isin: WORLD, price: 0, priceDate: '2026-11-12' }])).rejects.toMatchObject({ field: 'price' });
    await expect(svc.savePrices(uid(), [{ isin: WORLD, price: 'abc', priceDate: '2026-11-12' }])).rejects.toMatchObject({ field: 'price' });
    await expect(svc.savePrices(uid(), [{ isin: WORLD, price: 5 }])).rejects.toMatchObject({ field: 'priceDate' }); // il prezzo richiede la data
    await expect(svc.savePrices(uid(), [{ isin: WORLD, price: 5, priceDate: '2026-02-30' }])).rejects.toMatchObject({ field: 'priceDate' });
    await expect(svc.savePrices(uid(), [{ isin: WORLD, symbol: 'x'.repeat(51) }])).rejects.toMatchObject({ field: 'symbol' });
    await expect(svc.savePrices(uid(), [])).rejects.toThrow(/Nessun prezzo/);
  });

  it('tutto o niente: una riga errata impedisce di salvare anche quelle valide', async () => {
    await expect(
      svc.savePrices(uid(), [{ isin: WORLD, price: 100, priceDate: '2026-11-12' }, { isin: VWCE, price: -1, priceDate: '2026-11-12' }]),
    ).rejects.toMatchObject({ field: 'price' });
    expect(await f.db.query('SELECT * FROM etf_price')).toEqual([]);
  });

  it('i prezzi sono comuni a tutti gli utenti', async () => {
    await svc.savePrices(uid(), [{ isin: WORLD, price: 120, priceDate: '2026-11-12', symbol: 'SWDA.MI' }]);
    await svc.create(f.otherUserId, base());
    expect((await svc.overview(f.otherUserId, ALL)).positions[0]).toMatchObject({ isin: WORLD, price: 120, symbol: 'SWDA.MI' });
  });
});

describe('esportazione CSV ETF (F29)', () => {
  beforeEach(async () => {
    await svc.create(uid(), base({ tags: 'pensione' }));
    await svc.create(uid(), base({ data_operazione: '2026-10-05', isin: VWCE, titolo: 'Vanguard, "All-World"', broker: 'Directa', commissione: 0 }));
  });
  const parse = (csv: string) => { const [h, ...rows] = parseCsv(csv); return rows.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };

  it('operazioni: colonne del database, con periodo e ricerca', async () => {
    const all = await svc.exportCsv(uid(), 'operations', ALL);
    expect(all).toMatchObject({ count: 2, suggestedName: 'etf-operazioni-2026-11-13.csv' });
    expect(parseCsv(all.csv)[0]).toEqual(['id', 'data_operazione', 'operazione', 'broker', 'titolo', 'isin', 'prezzo', 'quantita', 'sub_totale', 'cambio', 'commissione', 'totale', 'tags']);
    const rows = parse(all.csv);
    expect(rows[0]).toMatchObject({ data_operazione: '2026-10-05', titolo: 'Vanguard, "All-World"', broker: 'Directa', totale: '1000' }); // la più recente prima, con virgolette e virgole preservate
    expect(rows[1]).toMatchObject({ isin: WORLD, tags: 'pensione', totale: '1001' });
    expect((await svc.exportCsv(uid(), 'operations', ALL, 'directa')).count).toBe(1);
    expect((await svc.exportCsv(uid(), 'operations', { filter: 'month', month: 1, year: 2026 })).count).toBe(1);
  });

  it('gruppi: una riga per ISIN+broker+tag con quantità, investito, prezzo e P/L', async () => {
    await f.db.execute("INSERT INTO etf_price (isin, price, price_date) VALUES (?,?,?)", [WORLD, 120, '2026-11-12']);
    const res = await svc.exportCsv(uid(), 'groups', ALL);
    expect(res).toMatchObject({ count: 2, suggestedName: 'etf-raggruppati-2026-11-13.csv' });
    const rows = parse(res.csv);
    expect(Object.keys(rows[0])).toEqual(['isin', 'titolo', 'broker', 'tags', 'quantita', 'investito', 'commissioni', 'prezzo_medio', 'prezzo', 'data_prezzo', 'stato_prezzo', 'valore', 'pl', 'pl_percentuale', 'operazioni']);
    const world = rows.find((r) => r.isin === WORLD)!;
    expect(world).toMatchObject({ quantita: '10', investito: '1001', prezzo: '120', data_prezzo: '2026-11-12', stato_prezzo: 'current', valore: '1200', pl: '199', pl_percentuale: '19.88' });
    expect(rows.find((r) => r.isin === VWCE)).toMatchObject({ stato_prezzo: 'estimated', data_prezzo: '' });
  });

  it('vista non valida: rifiutata', async () => {
    await expect(svc.exportCsv(uid(), 'altro' as never)).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});

describe('API ETF (F29)', () => {
  it('i metodi passano dall\'utente corrente, validano il periodo e usano il fetch iniettato', async () => {
    let current = f.userId;
    const fetchStub = fakeFetch({ 'VWCE.MI': ok(99) });
    const api = createApi({ db: f.db, userContext: { getCurrentUserId: () => current }, appVersion: '0', dbPath: '', now: () => NOW, fetchFn: fetchStub as unknown as typeof fetch });
    const created = await api.createEtfOperation(base({ isin: VWCE, titolo: 'Vanguard' }));
    expect(created.userID).toBe(f.userId);
    expect((await api.getEtfOverview(ALL)).recap.count).toBe(1);
    await expect(api.getEtfOverview({ filter: 'boh' } as never)).rejects.toThrow(/Periodo/);
    const prices = await api.fetchEtfPrices();
    expect(prices[0]).toMatchObject({ isin: VWCE, ok: true, price: 99 });
    expect(await api.saveEtfPrices([{ isin: VWCE, price: prices[0].price, priceDate: prices[0].priceDate, symbol: prices[0].symbol }])).toBe(1);
    expect((await api.getEtfOverview()).positions[0]).toMatchObject({ price: 99, symbol: 'VWCE.MI' });
    expect((await api.exportEtfCsv('operations')).count).toBe(1);
    await api.updateEtfOperation(created.id, base({ isin: VWCE, titolo: 'Vanguard', quantita: 4 }));
    current = f.otherUserId; // un altro utente non vede nulla e non può toccare
    expect((await api.getEtfOverview()).operations).toEqual([]);
    await expect(api.deleteEtfOperation(created.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    current = f.userId;
    await api.deleteEtfOperation(created.id);
    expect((await api.getEtfOverview()).operations).toEqual([]);
  });
});
