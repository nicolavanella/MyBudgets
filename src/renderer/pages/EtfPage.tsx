import { Fragment, useMemo, useState } from 'react';
import type { EtfOperation, EtfOperationInput, EtfPosition } from '../../shared/types';
import { EtfCharts } from '../components/EtfCharts';
import { EtfOperationForm } from '../components/EtfOperationForm';
import { EtfPricesDialog } from '../components/EtfPricesDialog';
import { PeriodFilterBar } from '../components/PeriodFilter';
import { SearchBox } from '../components/SearchBox';
import { SortableTh } from '../components/SortableTh';
import { api, errorMessage, files } from '../lib/api';
import { defaultPeriod, formatDate, formatMoney, formatNumber, formatPrice, formatQuantity } from '../lib/format';
import { sortRows, type SortValue } from '../lib/sort';
import { useAsync } from '../lib/useAsync';
import { useDebounced } from '../lib/useDebounced';
import { useSort } from '../lib/useSort';

type View = 'operations' | 'groups';

const TYPE_LABEL = { ACQUISTO: 'Acquisto', VENDITA: 'Vendita' } as const;

/**
 * Sezione ETF: recap, tabella delle posizioni aperte (per ISIN + broker + tag), e sotto le operazioni
 * (elenco piatto oppure raggruppate con le operazioni espandibili, con uno switch). Tutto segue il filtro
 * Data (default «Tutto») e la ricerca. Le vendite riducono quantità e investito (vedi `etf/calc.ts`).
 */
export function EtfPage() {
  const [period, setPeriod] = useState(defaultPeriod('all'));
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText.trim(), 250);
  const [version, setVersion] = useState(0);
  const [view, setView] = useState<View>('operations');
  const [editing, setEditing] = useState<{ op?: EtfOperation } | null>(null);
  const [pricesOpen, setPricesOpen] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const overview = useAsync(
    () => api.getEtfOverview(period, search || undefined),
    [period.filter, period.month, period.year, search, version],
  );
  const data = overview.data;
  const reload = () => setVersion((v) => v + 1);

  const positionsSort = useSort();
  const operationsSort = useSort();
  const groupsSort = useSort();

  const positions = useMemo(() => sortRows(data?.positions ?? [], positionsSort.sort, (p, key): SortValue => {
    switch (key) {
      case 'titolo': return p.titolo;
      case 'price': return p.displayPrice;
      default: return (p as unknown as Record<string, SortValue>)[key];
    }
  }), [data, positionsSort.sort]);

  const operations = useMemo(() => sortRows(data?.operations ?? [], operationsSort.sort, (o, key): SortValue =>
    (o as unknown as Record<string, SortValue>)[key]), [data, operationsSort.sort]);

  const groups = useMemo(() => sortRows(data?.groups ?? [], groupsSort.sort, (g, key): SortValue =>
    (g as unknown as Record<string, SortValue>)[key]), [data, groupsSort.sort]);

  const opsByGroup = useMemo(() => {
    const map = new Map<string, EtfOperation[]>();
    for (const o of data?.operations ?? []) {
      const key = `${o.isin}|${o.broker}|${o.tags ?? ''}`;
      map.set(key, [...(map.get(key) ?? []), o]);
    }
    // dentro un gruppo le operazioni si leggono in ordine cronologico (la storia della posizione)
    for (const [key, list] of map) map.set(key, [...list].sort((a, b) => (a.data_operazione === b.data_operazione ? a.id - b.id : a.data_operazione < b.data_operazione ? -1 : 1)));
    return map;
  }, [data]);

  async function saveOperation(input: EtfOperationInput) {
    if (editing?.op) await api.updateEtfOperation(editing.op.id, input);
    else await api.createEtfOperation(input);
    setEditing(null);
    setError(null);
    reload();
  }

  async function removeOperation(op: EtfOperation) {
    if (!window.confirm(`Eliminare l'operazione del ${formatDate(op.data_operazione)} su «${op.titolo}»?`)) return;
    try {
      await api.deleteEtfOperation(op.id);
      setError(null);
      reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function exportCsv() {
    try {
      const res = await api.exportEtfCsv(view, period, search || undefined);
      const saved = await files.save(res.suggestedName, res.csv);
      setError(null);
      setInfo(saved ? `CSV salvato: ${res.count} ${res.count === 1 ? 'riga' : 'righe'}.` : null);
    } catch (err) {
      setInfo(null);
      setError(errorMessage(err));
    }
  }

  const toggle = (key: string) => setExpanded((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  const actionButtons = (op: EtfOperation) => (
    <td className="actions" onClick={(e) => e.stopPropagation()}>
      <button title="Modifica" aria-label="Modifica operazione" data-testid={`etf-edit-${op.id}`} onClick={() => setEditing({ op })}>✎</button>
      <button title="Elimina" aria-label="Elimina operazione" className="danger" data-testid={`etf-delete-${op.id}`} onClick={() => removeOperation(op)}>🗑</button>
    </td>
  );

  const recap = data?.recap;
  const plClass = (n: number | null) => (n === null ? '' : n >= 0 ? 'positive' : 'negative');

  return (
    <div>
      <div className="page-head">
        <h2>ETF</h2>
        <div className="buttons">
          <button className="primary" onClick={() => setEditing({})} data-testid="etf-new">＋ Nuova operazione</button>
          <button onClick={() => setPricesOpen(true)} data-testid="etf-update-prices">⟳ Aggiorna prezzi</button>
          <button onClick={exportCsv} data-testid="etf-export">⭳ Esporta CSV</button>
        </div>
      </div>

      <PeriodFilterBar value={period} onChange={setPeriod}>
        <SearchBox value={searchText} onChange={setSearchText} placeholder="Cerca in strumento, ISIN, broker, tag, tipo, data…" />
      </PeriodFilterBar>
      {error && <p className="error" role="alert" data-testid="etf-error">{error}</p>}
      {overview.error && <p className="error">{overview.error}</p>}
      {info && <p className="info" data-testid="etf-info">{info}</p>}
      {search && data && (
        <p className="muted" data-testid="etf-search-count">
          {data.operations.length === 0 ? 'Nessun risultato' : `${data.operations.length} ${data.operations.length === 1 ? 'operazione trovata' : 'operazioni trovate'}`} per «{search}»
        </p>
      )}

      <div className="recap-cards" data-testid="etf-recap">
        <div className="recap-card"><span>Num ETF</span><b data-testid="etf-recap-count">{recap ? recap.count : '—'}</b></div>
        <div className="recap-card"><span>Quantità</span><b data-testid="etf-recap-quantity">{recap ? formatQuantity(recap.quantity) : '—'}</b></div>
        <div className="recap-card"><span>Capitale investito</span><b data-testid="etf-recap-invested">{recap ? formatMoney(recap.invested) : '—'}</b></div>
        <div className="recap-card"><span>Valore attuale</span><b data-testid="etf-recap-value">{recap ? formatMoney(recap.value) : '—'}</b></div>
      </div>

      {data && <EtfCharts positions={data.positions} />}

      <section className="card" data-testid="etf-positions">
        <div className="card-head"><h3>Posizioni</h3></div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <SortableTh label="ISIN / Strumento" sortKey="titolo" sort={positionsSort.sort} onSort={positionsSort.toggle} />
                <SortableTh label="Q.tà" sortKey="quantity" sort={positionsSort.sort} onSort={positionsSort.toggle} numeric />
                <SortableTh label="Broker" sortKey="broker" sort={positionsSort.sort} onSort={positionsSort.toggle} />
                <SortableTh label="Tags" sortKey="tags" sort={positionsSort.sort} onSort={positionsSort.toggle} />
                <SortableTh label="Investito" sortKey="invested" sort={positionsSort.sort} onSort={positionsSort.toggle} numeric />
                <SortableTh label="Valore" sortKey="value" sort={positionsSort.sort} onSort={positionsSort.toggle} numeric />
                <SortableTh label="Prezzo e Data quotazione" sortKey="price" sort={positionsSort.sort} onSort={positionsSort.toggle} numeric />
                <SortableTh label="P/L" sortKey="pl" sort={positionsSort.sort} onSort={positionsSort.toggle} numeric />
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => (
                <tr key={p.key} data-testid="etf-position-row" data-isin={p.isin}>
                  <td className="text" title={`${p.titolo} (${p.isin})`}>
                    <b>{p.titolo}</b><br /><small className="muted">{p.isin}{p.symbol ? ` · ${p.symbol}` : ''}</small>
                  </td>
                  <td className="num" data-testid="etf-position-quantity">{formatQuantity(p.quantity)}</td>
                  <td className="text">{p.broker}</td>
                  <td className="text" title={p.tags}>{p.tags}</td>
                  <td className="num" data-testid="etf-position-invested">{formatMoney(p.invested)}</td>
                  <td className="num" data-testid="etf-position-value">{p.value === null ? '—' : formatMoney(p.value)}</td>
                  <td className="num price-cell" data-testid="etf-position-price">
                    <PriceCell p={p} />
                  </td>
                  <td className={`num ${plClass(p.pl)}`} data-testid="etf-position-pl">
                    {p.pl === null ? '—' : <>{formatMoney(p.pl)} {p.plPct !== null && <small>({p.plPct > 0 ? '+' : ''}{formatNumber(p.plPct)}%)</small>}</>}
                  </td>
                </tr>
              ))}
              {data && positions.length === 0 && <tr><td colSpan={8} className="empty" data-testid="etf-positions-empty">Nessuna posizione aperta</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" data-testid="etf-operations">
        <div className="card-head">
          <h3>Operazioni ETF</h3>
          <div className="view-switch" role="group" aria-label="Vista">
            <button className={view === 'operations' ? 'primary' : ''} aria-pressed={view === 'operations'} data-testid="etf-view-operations" onClick={() => setView('operations')}>Operazioni</button>
            <button className={view === 'groups' ? 'primary' : ''} aria-pressed={view === 'groups'} data-testid="etf-view-groups" onClick={() => setView('groups')}>Raggruppate</button>
          </div>
        </div>

        {view === 'operations' ? (
          <div className="table-scroll">
            <table data-testid="etf-operations-table">
              <thead>
                <tr>
                  <SortableTh label="Data" sortKey="data_operazione" sort={operationsSort.sort} onSort={operationsSort.toggle} />
                  <SortableTh label="Operazione" sortKey="operazione" sort={operationsSort.sort} onSort={operationsSort.toggle} />
                  <SortableTh label="ISIN / Strumento" sortKey="titolo" sort={operationsSort.sort} onSort={operationsSort.toggle} />
                  <SortableTh label="Broker" sortKey="broker" sort={operationsSort.sort} onSort={operationsSort.toggle} />
                  <SortableTh label="Q.tà" sortKey="quantita" sort={operationsSort.sort} onSort={operationsSort.toggle} numeric />
                  <SortableTh label="Prezzo" sortKey="prezzo" sort={operationsSort.sort} onSort={operationsSort.toggle} numeric />
                  <SortableTh label="Subtotale" sortKey="sub_totale" sort={operationsSort.sort} onSort={operationsSort.toggle} numeric />
                  <SortableTh label="Cambio" sortKey="cambio" sort={operationsSort.sort} onSort={operationsSort.toggle} numeric />
                  <SortableTh label="Commissione" sortKey="commissione" sort={operationsSort.sort} onSort={operationsSort.toggle} numeric />
                  <SortableTh label="Totale" sortKey="totale" sort={operationsSort.sort} onSort={operationsSort.toggle} numeric />
                  <SortableTh label="Tags" sortKey="tags" sort={operationsSort.sort} onSort={operationsSort.toggle} />
                  <th className="actions" />
                </tr>
              </thead>
              <tbody>
                {operations.map((o) => (
                  <tr key={o.id} data-testid="etf-operation-row">
                    <td>{formatDate(o.data_operazione)}</td>
                    <td><span className={`badge ${o.operazione === 'ACQUISTO' ? 'buy' : 'sell'}`}>{TYPE_LABEL[o.operazione]}</span></td>
                    <td className="text" title={`${o.titolo} (${o.isin})`}><b>{o.titolo}</b><br /><small className="muted">{o.isin}</small></td>
                    <td className="text">{o.broker}</td>
                    <td className="num">{formatQuantity(o.quantita)}</td>
                    <td className="num">{formatPrice(o.prezzo)}</td>
                    <td className="num">{formatMoney(o.sub_totale)}</td>
                    <td className="num">{o.cambio === null ? '' : formatQuantity(o.cambio)}</td>
                    <td className="num">{formatMoney(o.commissione)}</td>
                    <td className="num"><b>{formatMoney(o.totale)}</b></td>
                    <td className="text" title={o.tags ?? ''}>{o.tags}</td>
                    {actionButtons(o)}
                  </tr>
                ))}
                {data && operations.length === 0 && <tr><td colSpan={12} className="empty">Nessuna operazione</td></tr>}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-scroll">
            <table data-testid="etf-groups-table">
              <thead>
                <tr>
                  <th />
                  <SortableTh label="ISIN / Strumento" sortKey="titolo" sort={groupsSort.sort} onSort={groupsSort.toggle} />
                  <SortableTh label="Broker" sortKey="broker" sort={groupsSort.sort} onSort={groupsSort.toggle} />
                  <SortableTh label="Tags" sortKey="tags" sort={groupsSort.sort} onSort={groupsSort.toggle} />
                  <SortableTh label="Q.tà" sortKey="quantity" sort={groupsSort.sort} onSort={groupsSort.toggle} numeric />
                  <SortableTh label="Investito" sortKey="invested" sort={groupsSort.sort} onSort={groupsSort.toggle} numeric />
                  <SortableTh label="Commissioni" sortKey="commissions" sort={groupsSort.sort} onSort={groupsSort.toggle} numeric />
                  <SortableTh label="Prezzo medio" sortKey="avgPrice" sort={groupsSort.sort} onSort={groupsSort.toggle} numeric />
                  <SortableTh label="Operazioni" sortKey="operations" sort={groupsSort.sort} onSort={groupsSort.toggle} numeric />
                  <th className="actions" />
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const open = expanded.has(g.key);
                  return (
                    <Fragment key={g.key}>
                      <tr className="clickable group-row" data-testid="etf-group-row" data-isin={g.isin} onClick={() => toggle(g.key)}>
                        <td className="caret-cell" aria-hidden="true">{open ? '▾' : '▸'}</td>
                        <td className="text" title={`${g.titolo} (${g.isin})`}><b>{g.titolo}</b><br /><small className="muted">{g.isin}</small></td>
                        <td className="text">{g.broker}</td>
                        <td className="text" title={g.tags}>{g.tags}</td>
                        <td className="num">{formatQuantity(g.quantity)}</td>
                        <td className="num">{formatMoney(g.invested)}</td>
                        <td className="num">{formatMoney(g.commissions)}</td>
                        <td className="num">{g.avgPrice ? formatPrice(g.avgPrice) : '—'}</td>
                        <td className="num">{g.operations}</td>
                        <td />
                      </tr>
                      {open && (opsByGroup.get(g.key) ?? []).map((o) => (
                        <tr key={o.id} className="nested" data-testid="etf-nested-row">
                          <td />
                          <td className="text">{formatDate(o.data_operazione)} · <span className={`badge ${o.operazione === 'ACQUISTO' ? 'buy' : 'sell'}`}>{TYPE_LABEL[o.operazione]}</span></td>
                          <td /><td />
                          <td className="num">{o.operazione === 'VENDITA' ? '−' : ''}{formatQuantity(o.quantita)}</td>
                          <td className="num">{o.operazione === 'VENDITA' ? '−' : ''}{formatMoney(o.totale)}</td>
                          <td className="num">{formatMoney(o.commissione)}</td>
                          <td className="num">{formatPrice(o.prezzo)}</td>
                          <td />
                          {actionButtons(o)}
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
                {data && groups.length === 0 && <tr><td colSpan={10} className="empty">Nessuna operazione</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && data && (
        <EtfOperationForm initial={editing.op} instruments={data.instruments} brokers={data.brokers} onSave={saveOperation} onCancel={() => setEditing(null)} />
      )}
      {pricesOpen && (
        <EtfPricesDialog
          onClose={() => setPricesOpen(false)}
          onSaved={(count) => { setPricesOpen(false); setInfo(`Prezzi aggiornati: ${count} ${count === 1 ? 'ETF' : 'ETF'}.`); reload(); }}
        />
      )}
    </div>
  );
}

/** Prezzo di una posizione con la data della quotazione e lo stato (aggiornata / vecchia / stimata dal prezzo medio). */
function PriceCell({ p }: { p: EtfPosition }) {
  if (p.priceStatus === 'estimated') {
    return (
      <>
        {p.displayPrice === null ? '—' : formatPrice(p.displayPrice)}<br />
        <small className="badge estimated" title="Nessuna quotazione: si usa il prezzo medio di acquisto">prezzo medio</small>
      </>
    );
  }
  return (
    <>
      {formatPrice(p.price)}<br />
      <small className="muted">{formatDate(p.priceDate)}</small>{' '}
      {p.priceStatus === 'old' && <small className="badge old" title="Quotazione più vecchia di 7 giorni">vecchia</small>}
    </>
  );
}
