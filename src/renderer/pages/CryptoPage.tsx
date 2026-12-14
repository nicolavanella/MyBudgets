import { Fragment, useMemo, useState } from 'react';
import type { CryptoOperation, CryptoOperationInput, CryptoPosition } from '../../shared/types';
import { CryptoOperationForm } from '../components/CryptoOperationForm';
import { CryptoPricesDialog } from '../components/CryptoPricesDialog';
import { PeriodFilterBar } from '../components/PeriodFilter';
import { SearchBox } from '../components/SearchBox';
import { SortableTh } from '../components/SortableTh';
import { api, errorMessage, files } from '../lib/api';
import { defaultPeriod, formatCryptoPrice, formatCryptoQuantity, formatDate, formatMoney, formatNumber } from '../lib/format';
import { sortRows, type SortValue } from '../lib/sort';
import { useAsync } from '../lib/useAsync';
import { useDebounced } from '../lib/useDebounced';
import { useSort } from '../lib/useSort';

type View = 'operations' | 'groups';

const TYPE_LABEL = { BUY: 'Acquisto', SELL: 'Vendita' } as const;

/**
 * Sezione Crypto: recap, tabella delle posizioni aperte (per simbolo + piattaforma + tag), e sotto le operazioni
 * (elenco piatto oppure raggruppate con le operazioni espandibili). Tutto segue il filtro Data (default «Tutto»)
 * e la ricerca. Stesse regole degli ETF, con quantità e prezzi fino a 8 decimali (vedi `crypto/calc.ts`).
 */
export function CryptoPage() {
  const [period, setPeriod] = useState(defaultPeriod('all'));
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText.trim(), 250);
  const [version, setVersion] = useState(0);
  const [view, setView] = useState<View>('operations');
  const [editing, setEditing] = useState<{ op?: CryptoOperation } | null>(null);
  const [pricesOpen, setPricesOpen] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const overview = useAsync(
    () => api.getCryptoOverview(period, search || undefined),
    [period.filter, period.month, period.year, search, version],
  );
  const data = overview.data;
  const reload = () => setVersion((v) => v + 1);

  const positionsSort = useSort();
  const operationsSort = useSort();
  const groupsSort = useSort();

  const positions = useMemo(() => sortRows(data?.positions ?? [], positionsSort.sort, (p, key): SortValue => {
    switch (key) {
      case 'name': return p.name;
      case 'price': return p.displayPrice;
      default: return (p as unknown as Record<string, SortValue>)[key];
    }
  }), [data, positionsSort.sort]);

  const operations = useMemo(() => sortRows(data?.operations ?? [], operationsSort.sort, (o, key): SortValue =>
    (o as unknown as Record<string, SortValue>)[key]), [data, operationsSort.sort]);

  const groups = useMemo(() => sortRows(data?.groups ?? [], groupsSort.sort, (g, key): SortValue =>
    (g as unknown as Record<string, SortValue>)[key]), [data, groupsSort.sort]);

  const opsByGroup = useMemo(() => {
    const map = new Map<string, CryptoOperation[]>();
    for (const o of data?.operations ?? []) {
      const key = `${o.symbol}|${o.platform}|${o.tags ?? ''}`;
      map.set(key, [...(map.get(key) ?? []), o]);
    }
    // dentro un gruppo le operazioni si leggono in ordine cronologico (la storia della posizione)
    for (const [key, list] of map) map.set(key, [...list].sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1)));
    return map;
  }, [data]);

  async function saveOperation(input: CryptoOperationInput) {
    if (editing?.op) await api.updateCryptoOperation(editing.op.id, input);
    else await api.createCryptoOperation(input);
    setEditing(null);
    setError(null);
    reload();
  }

  async function removeOperation(op: CryptoOperation) {
    if (!window.confirm(`Eliminare l'operazione del ${formatDate(op.date)} su «${op.name}»?`)) return;
    try {
      await api.deleteCryptoOperation(op.id);
      setError(null);
      reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function exportCsv() {
    try {
      const res = await api.exportCryptoCsv(view, period, search || undefined);
      const saved = await files.save(res.suggestedName, res.csv);
      setError(null);
      setInfo(saved ? `CSV salvato: ${res.count} ${res.count === 1 ? 'riga' : 'righe'}.` : null);
    } catch (err) {
      setInfo(null);
      setError(errorMessage(err));
    }
  }

  const toggle = (key: string) => setExpanded((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  const actionButtons = (op: CryptoOperation) => (
    <td className="actions" onClick={(e) => e.stopPropagation()}>
      <button title="Modifica" aria-label="Modifica operazione" data-testid={`crypto-edit-${op.id}`} onClick={() => setEditing({ op })}>✎</button>
      <button title="Elimina" aria-label="Elimina operazione" className="danger" data-testid={`crypto-delete-${op.id}`} onClick={() => removeOperation(op)}>🗑</button>
    </td>
  );

  const recap = data?.recap;
  const plClass = (n: number | null) => (n === null ? '' : n >= 0 ? 'positive' : 'negative');
  const dash = (p: string) => p || '—';

  return (
    <div>
      <div className="page-head">
        <h2>Crypto</h2>
        <div className="buttons">
          <button className="primary" onClick={() => setEditing({})} data-testid="crypto-new">＋ Nuova operazione</button>
          <button onClick={() => setPricesOpen(true)} data-testid="crypto-update-prices">⟳ Aggiorna prezzi</button>
          <button onClick={exportCsv} data-testid="crypto-export">⭳ Esporta CSV</button>
        </div>
      </div>

      <PeriodFilterBar value={period} onChange={setPeriod}>
        <SearchBox value={searchText} onChange={setSearchText} placeholder="Cerca in nome, simbolo, piattaforma, tag, tipo, data…" />
      </PeriodFilterBar>
      {error && <p className="error" role="alert" data-testid="crypto-error">{error}</p>}
      {overview.error && <p className="error">{overview.error}</p>}
      {info && <p className="info" data-testid="crypto-info">{info}</p>}
      {search && data && (
        <p className="muted" data-testid="crypto-search-count">
          {data.operations.length === 0 ? 'Nessun risultato' : `${data.operations.length} ${data.operations.length === 1 ? 'operazione trovata' : 'operazioni trovate'}`} per «{search}»
        </p>
      )}

      <div className="recap-cards" data-testid="crypto-recap">
        <div className="recap-card"><span>Num crypto</span><b data-testid="crypto-recap-count">{recap ? recap.count : '—'}</b></div>
        <div className="recap-card"><span>Capitale investito</span><b data-testid="crypto-recap-invested">{recap ? formatMoney(recap.invested) : '—'}</b></div>
        <div className="recap-card"><span>Valore attuale</span><b data-testid="crypto-recap-value">{recap ? formatMoney(recap.value) : '—'}</b></div>
        <div className="recap-card"><span>P/L</span><b className={recap ? plClass(recap.pl) : ''} data-testid="crypto-recap-pl">{recap ? formatMoney(recap.pl) : '—'}</b></div>
      </div>

      <section className="card" data-testid="crypto-positions">
        <div className="card-head"><h3>Posizioni</h3></div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <SortableTh label="Crypto" sortKey="name" sort={positionsSort.sort} onSort={positionsSort.toggle} />
                <SortableTh label="Q.tà" sortKey="quantity" sort={positionsSort.sort} onSort={positionsSort.toggle} numeric />
                <SortableTh label="Piattaforma" sortKey="platform" sort={positionsSort.sort} onSort={positionsSort.toggle} />
                <SortableTh label="Tags" sortKey="tags" sort={positionsSort.sort} onSort={positionsSort.toggle} />
                <SortableTh label="Investito" sortKey="invested" sort={positionsSort.sort} onSort={positionsSort.toggle} numeric />
                <SortableTh label="Valore" sortKey="value" sort={positionsSort.sort} onSort={positionsSort.toggle} numeric />
                <SortableTh label="Prezzo e Data quotazione" sortKey="price" sort={positionsSort.sort} onSort={positionsSort.toggle} numeric />
                <SortableTh label="P/L" sortKey="pl" sort={positionsSort.sort} onSort={positionsSort.toggle} numeric />
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => (
                <tr key={p.key} data-testid="crypto-position-row" data-symbol={p.symbol}>
                  <td className="text" title={`${p.name} (${p.symbol})`}>
                    <b>{p.name}</b><br /><small className="muted">{p.symbol}{p.ticker ? ` · ${p.ticker}` : ''}</small>
                  </td>
                  <td className="num" data-testid="crypto-position-quantity">{formatCryptoQuantity(p.quantity)}</td>
                  <td className="text">{dash(p.platform)}</td>
                  <td className="text" title={p.tags}>{p.tags}</td>
                  <td className="num" data-testid="crypto-position-invested">{formatMoney(p.invested)}</td>
                  <td className="num" data-testid="crypto-position-value">{p.value === null ? '—' : formatMoney(p.value)}</td>
                  <td className="num price-cell" data-testid="crypto-position-price"><PriceCell p={p} /></td>
                  <td className={`num ${plClass(p.pl)}`} data-testid="crypto-position-pl">
                    {p.pl === null ? '—' : <>{formatMoney(p.pl)} {p.plPct !== null && <small>({p.plPct > 0 ? '+' : ''}{formatNumber(p.plPct)}%)</small>}</>}
                  </td>
                </tr>
              ))}
              {data && positions.length === 0 && <tr><td colSpan={8} className="empty" data-testid="crypto-positions-empty">Nessuna posizione aperta</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" data-testid="crypto-operations">
        <div className="card-head">
          <h3>Operazioni Crypto</h3>
          <div className="view-switch" role="group" aria-label="Vista">
            <button className={view === 'operations' ? 'primary' : ''} aria-pressed={view === 'operations'} data-testid="crypto-view-operations" onClick={() => setView('operations')}>Operazioni</button>
            <button className={view === 'groups' ? 'primary' : ''} aria-pressed={view === 'groups'} data-testid="crypto-view-groups" onClick={() => setView('groups')}>Raggruppate</button>
          </div>
        </div>

        {view === 'operations' ? (
          <div className="table-scroll">
            <table data-testid="crypto-operations-table">
              <thead>
                <tr>
                  <SortableTh label="Data" sortKey="date" sort={operationsSort.sort} onSort={operationsSort.toggle} />
                  <SortableTh label="Operazione" sortKey="operation" sort={operationsSort.sort} onSort={operationsSort.toggle} />
                  <SortableTh label="Crypto" sortKey="name" sort={operationsSort.sort} onSort={operationsSort.toggle} />
                  <SortableTh label="Piattaforma" sortKey="platform" sort={operationsSort.sort} onSort={operationsSort.toggle} />
                  <SortableTh label="Q.tà" sortKey="quantity" sort={operationsSort.sort} onSort={operationsSort.toggle} numeric />
                  <SortableTh label="Prezzo" sortKey="price" sort={operationsSort.sort} onSort={operationsSort.toggle} numeric />
                  <SortableTh label="Subtotale" sortKey="subtotal" sort={operationsSort.sort} onSort={operationsSort.toggle} numeric />
                  <SortableTh label="Commissione" sortKey="fee" sort={operationsSort.sort} onSort={operationsSort.toggle} numeric />
                  <SortableTh label="Totale" sortKey="total" sort={operationsSort.sort} onSort={operationsSort.toggle} numeric />
                  <SortableTh label="Tags" sortKey="tags" sort={operationsSort.sort} onSort={operationsSort.toggle} />
                  <th className="actions" />
                </tr>
              </thead>
              <tbody>
                {operations.map((o) => (
                  <tr key={o.id} data-testid="crypto-operation-row">
                    <td>{formatDate(o.date)}</td>
                    <td><span className={`badge ${o.operation === 'BUY' ? 'buy' : 'sell'}`}>{TYPE_LABEL[o.operation]}</span></td>
                    <td className="text" title={`${o.name} (${o.symbol})`}><b>{o.name}</b><br /><small className="muted">{o.symbol}</small></td>
                    <td className="text">{dash(o.platform)}</td>
                    <td className="num">{formatCryptoQuantity(o.quantity)}</td>
                    <td className="num">{formatCryptoPrice(o.price)}</td>
                    <td className="num">{formatMoney(o.subtotal)}</td>
                    <td className="num">{formatMoney(o.fee)}</td>
                    <td className="num"><b>{formatMoney(o.total)}</b></td>
                    <td className="text" title={o.tags ?? ''}>{o.tags}</td>
                    {actionButtons(o)}
                  </tr>
                ))}
                {data && operations.length === 0 && <tr><td colSpan={11} className="empty">Nessuna operazione</td></tr>}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-scroll">
            <table data-testid="crypto-groups-table">
              <thead>
                <tr>
                  <th />
                  <SortableTh label="Crypto" sortKey="name" sort={groupsSort.sort} onSort={groupsSort.toggle} />
                  <SortableTh label="Piattaforma" sortKey="platform" sort={groupsSort.sort} onSort={groupsSort.toggle} />
                  <SortableTh label="Tags" sortKey="tags" sort={groupsSort.sort} onSort={groupsSort.toggle} />
                  <SortableTh label="Q.tà" sortKey="quantity" sort={groupsSort.sort} onSort={groupsSort.toggle} numeric />
                  <SortableTh label="Investito" sortKey="invested" sort={groupsSort.sort} onSort={groupsSort.toggle} numeric />
                  <SortableTh label="Commissioni" sortKey="fees" sort={groupsSort.sort} onSort={groupsSort.toggle} numeric />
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
                      <tr className="clickable group-row" data-testid="crypto-group-row" data-symbol={g.symbol} onClick={() => toggle(g.key)}>
                        <td className="caret-cell" aria-hidden="true">{open ? '▾' : '▸'}</td>
                        <td className="text" title={`${g.name} (${g.symbol})`}><b>{g.name}</b><br /><small className="muted">{g.symbol}</small></td>
                        <td className="text">{dash(g.platform)}</td>
                        <td className="text" title={g.tags}>{g.tags}</td>
                        <td className="num">{formatCryptoQuantity(g.quantity)}</td>
                        <td className="num">{formatMoney(g.invested)}</td>
                        <td className="num">{formatMoney(g.fees)}</td>
                        <td className="num">{g.avgPrice ? formatCryptoPrice(g.avgPrice) : '—'}</td>
                        <td className="num">{g.operations}</td>
                        <td />
                      </tr>
                      {open && (opsByGroup.get(g.key) ?? []).map((o) => (
                        <tr key={o.id} className="nested" data-testid="crypto-nested-row">
                          <td />
                          <td className="text">{formatDate(o.date)} · <span className={`badge ${o.operation === 'BUY' ? 'buy' : 'sell'}`}>{TYPE_LABEL[o.operation]}</span></td>
                          <td /><td />
                          <td className="num">{o.operation === 'SELL' ? '−' : ''}{formatCryptoQuantity(o.quantity)}</td>
                          <td className="num">{o.operation === 'SELL' ? '−' : ''}{formatMoney(o.total)}</td>
                          <td className="num">{formatMoney(o.fee)}</td>
                          <td className="num">{formatCryptoPrice(o.price)}</td>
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
        <CryptoOperationForm initial={editing.op} assets={data.assets} platforms={data.platforms} onSave={saveOperation} onCancel={() => setEditing(null)} />
      )}
      {pricesOpen && (
        <CryptoPricesDialog
          onClose={() => setPricesOpen(false)}
          onSaved={(count) => { setPricesOpen(false); setInfo(`Prezzi aggiornati: ${count} ${count === 1 ? 'crypto' : 'crypto'}.`); reload(); }}
        />
      )}
    </div>
  );
}

/** Prezzo di una posizione con la data della quotazione e lo stato (aggiornata / vecchia / stimata dal prezzo medio). */
function PriceCell({ p }: { p: CryptoPosition }) {
  if (p.priceStatus === 'estimated') {
    return (
      <>
        {p.displayPrice === null ? '—' : formatCryptoPrice(p.displayPrice)}<br />
        <small className="badge estimated" title="Nessuna quotazione: si usa il prezzo medio di acquisto">prezzo medio</small>
      </>
    );
  }
  return (
    <>
      {formatCryptoPrice(p.price)}<br />
      <small className="muted">{formatDate(p.priceDate)}</small>{' '}
      {p.priceStatus === 'old' && <small className="badge old" title="Quotazione più vecchia di 7 giorni">vecchia</small>}
    </>
  );
}
