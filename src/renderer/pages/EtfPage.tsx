import { useMemo, useState } from 'react';
import type { EtfOperation, EtfOperationInput, EtfPosition } from '../../shared/types';
import { ColumnPicker } from '../components/ColumnPicker';
import { ColumnTable, toPickerGroup, type TableColumn } from '../components/ColumnTable';
import { EtfCharts } from '../components/EtfCharts';
import { EtfOperationForm } from '../components/EtfOperationForm';
import { EtfPricesDialog } from '../components/EtfPricesDialog';
import { PeriodFilterBar } from '../components/PeriodFilter';
import { SearchBox } from '../components/SearchBox';
import { api, errorMessage, files } from '../lib/api';
import { defaultPeriod, formatDate, formatMoney, formatNumber, formatPrice, formatQuantity } from '../lib/format';
import { sortRows, type SortValue } from '../lib/sort';
import { useAsync } from '../lib/useAsync';
import { useColumnPrefs } from '../lib/useColumnPrefs';
import { useDebounced } from '../lib/useDebounced';
import { useSort } from '../lib/useSort';

type View = 'operations' | 'groups';

const TYPE_LABEL = { ACQUISTO: 'Acquisto', VENDITA: 'Vendita' } as const;
const plClass = (n: number | null) => (n === null ? '' : n >= 0 ? 'positive' : 'negative');

/** Colonne della tabella Posizioni. */
const POSITION_COLUMNS: TableColumn<EtfPosition>[] = [
  { key: 'instrument', label: 'ISIN / Strumento', sortKey: 'titolo', locked: true, title: (p) => `${p.titolo} (${p.isin})`,
    cell: (p) => <><b>{p.titolo}</b><br /><small className="muted">{p.isin}{p.symbol ? ` · ${p.symbol}` : ''}</small></> },
  { key: 'quantity', label: 'Q.tà', numeric: true, testId: 'etf-position-quantity', cell: (p) => formatQuantity(p.quantity) },
  { key: 'broker', label: 'Broker', cell: (p) => p.broker },
  { key: 'tags', label: 'Tags', title: (p) => p.tags, cell: (p) => p.tags },
  { key: 'invested', label: 'Investito', numeric: true, testId: 'etf-position-invested', cell: (p) => formatMoney(p.invested) },
  { key: 'value', label: 'Valore', numeric: true, testId: 'etf-position-value', cell: (p) => (p.value === null ? '—' : formatMoney(p.value)) },
  { key: 'price', label: 'Prezzo e Data quotazione', numeric: true, testId: 'etf-position-price', cellClass: () => 'price-cell', cell: (p) => <PriceCell p={p} /> },
  { key: 'pl', label: 'P/L', numeric: true, testId: 'etf-position-pl', cellClass: (p) => plClass(p.pl),
    cell: (p) => (p.pl === null ? '—' : <>{formatMoney(p.pl)} {p.plPct !== null && <small>({p.plPct > 0 ? '+' : ''}{formatNumber(p.plPct)}%)</small>}</>) },
];

/** Colonne della tabella Operazioni (elenco piatto). */
const OPERATION_COLUMNS: TableColumn<EtfOperation>[] = [
  { key: 'date', label: 'Data', sortKey: 'data_operazione', locked: true, cell: (o) => formatDate(o.data_operazione) },
  { key: 'type', label: 'Operazione', sortKey: 'operazione', cell: (o) => <span className={`badge ${o.operazione === 'ACQUISTO' ? 'buy' : 'sell'}`}>{TYPE_LABEL[o.operazione]}</span> },
  { key: 'instrument', label: 'ISIN / Strumento', sortKey: 'titolo', locked: true, title: (o) => `${o.titolo} (${o.isin})`,
    cell: (o) => <><b>{o.titolo}</b><br /><small className="muted">{o.isin}</small></> },
  { key: 'broker', label: 'Broker', cell: (o) => o.broker },
  { key: 'quantity', label: 'Q.tà', sortKey: 'quantita', numeric: true, cell: (o) => formatQuantity(o.quantita) },
  { key: 'price', label: 'Prezzo', sortKey: 'prezzo', numeric: true, cell: (o) => formatPrice(o.prezzo) },
  { key: 'subtotal', label: 'Subtotale', sortKey: 'sub_totale', numeric: true, cell: (o) => formatMoney(o.sub_totale) },
  { key: 'fx', label: 'Cambio', sortKey: 'cambio', numeric: true, cell: (o) => (o.cambio === null ? '' : formatQuantity(o.cambio)) },
  { key: 'fee', label: 'Commissione', sortKey: 'commissione', numeric: true, cell: (o) => formatMoney(o.commissione) },
  { key: 'total', label: 'Totale', sortKey: 'totale', numeric: true, cell: (o) => <b>{formatMoney(o.totale)}</b> },
  { key: 'tags', label: 'Tags', title: (o) => o.tags ?? '', cell: (o) => o.tags },
];

/** Colonne della vista Raggruppate: la riga del gruppo e, per ciascuna, la cella delle operazioni annidate. */
const sign = (o: EtfOperation) => (o.operazione === 'VENDITA' ? '−' : '');
const GROUP_COLUMNS: TableColumn<EtfPosition, EtfOperation>[] = [
  { key: 'instrument', label: 'ISIN / Strumento', sortKey: 'titolo', locked: true, title: (g) => `${g.titolo} (${g.isin})`,
    cell: (g) => <><b>{g.titolo}</b><br /><small className="muted">{g.isin}</small></>,
    nested: (o) => <>{formatDate(o.data_operazione)} · <span className={`badge ${o.operazione === 'ACQUISTO' ? 'buy' : 'sell'}`}>{TYPE_LABEL[o.operazione]}</span></> },
  { key: 'broker', label: 'Broker', cell: (g) => g.broker },
  { key: 'tags', label: 'Tags', title: (g) => g.tags, cell: (g) => g.tags },
  { key: 'quantity', label: 'Q.tà', numeric: true, cell: (g) => formatQuantity(g.quantity), nested: (o) => <>{sign(o)}{formatQuantity(o.quantita)}</> },
  { key: 'invested', label: 'Investito', numeric: true, cell: (g) => formatMoney(g.invested), nested: (o) => <>{sign(o)}{formatMoney(o.totale)}</> },
  { key: 'fees', label: 'Commissioni', sortKey: 'commissions', numeric: true, cell: (g) => formatMoney(g.commissions), nested: (o) => formatMoney(o.commissione) },
  { key: 'avgPrice', label: 'Prezzo medio', numeric: true, cell: (g) => (g.avgPrice ? formatPrice(g.avgPrice) : '—'), nested: (o) => formatPrice(o.prezzo) },
  { key: 'operations', label: 'Operazioni', numeric: true, cell: (g) => g.operations },
];

export const ETF_PICKER_GROUPS = [
  toPickerGroup('positions', 'Posizioni', POSITION_COLUMNS),
  toPickerGroup('operations', 'Operazioni', OPERATION_COLUMNS),
  toPickerGroup('groups', 'Raggruppate', GROUP_COLUMNS),
];

/**
 * Sezione ETF: recap, tabella delle posizioni aperte (per ISIN + broker + tag), le operazioni
 * (elenco piatto oppure raggruppate con le operazioni espandibili, con uno switch) e in fondo i grafici.
 * Tutto segue il filtro Data (default «Tutto») e la ricerca. Le colonne si possono nascondere dal menu «Colonne»
 * (scelta salvata per utente). Le vendite riducono quantità e investito (vedi `etf/calc.ts`).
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
  const columns = useColumnPrefs('etf');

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
    <>
      <button title="Modifica" aria-label="Modifica operazione" data-testid={`etf-edit-${op.id}`} onClick={() => setEditing({ op })}>✎</button>
      <button title="Elimina" aria-label="Elimina operazione" className="danger" data-testid={`etf-delete-${op.id}`} onClick={() => removeOperation(op)}>🗑</button>
    </>
  );

  const recap = data?.recap;
  const loaded = Boolean(data);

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
        <ColumnPicker groups={ETF_PICKER_GROUPS} hidden={columns.hidden} onChange={columns.change} onReset={columns.reset} />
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

      <section className="card" data-testid="etf-positions">
        <div className="card-head"><h3>Posizioni</h3></div>
        <ColumnTable
          tableId="positions" columns={POSITION_COLUMNS} hidden={columns.hidden} sort={positionsSort.sort} onSort={positionsSort.toggle}
          rows={positions} rowKey={(p) => p.key} rowTestId="etf-position-row" rowAttrs={(p) => ({ 'data-isin': p.isin })}
          loaded={loaded} emptyText="Nessuna posizione aperta" emptyTestId="etf-positions-empty"
        />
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
          <ColumnTable
            tableId="operations" testId="etf-operations-table" columns={OPERATION_COLUMNS} hidden={columns.hidden}
            sort={operationsSort.sort} onSort={operationsSort.toggle}
            rows={operations} rowKey={(o) => o.id} rowTestId="etf-operation-row" actions={actionButtons}
            loaded={loaded} emptyText="Nessuna operazione"
          />
        ) : (
          <ColumnTable<EtfPosition, EtfOperation>
            tableId="groups" testId="etf-groups-table" columns={GROUP_COLUMNS} hidden={columns.hidden}
            sort={groupsSort.sort} onSort={groupsSort.toggle}
            rows={groups} rowKey={(g) => g.key} rowTestId="etf-group-row" rowAttrs={(g) => ({ 'data-isin': g.isin })}
            expandable={{
              isOpen: (g) => expanded.has(g.key), toggle: (g) => toggle(g.key),
              children: (g) => opsByGroup.get(g.key) ?? [], childKey: (o) => o.id, childTestId: 'etf-nested-row',
            }}
            nestedActions={actionButtons}
            loaded={loaded} emptyText="Nessuna operazione"
          />
        )}
      </section>

      {data && <EtfCharts positions={data.positions} />}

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
