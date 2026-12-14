import { useMemo, useState } from 'react';
import type { CryptoOperation, CryptoOperationInput, CryptoPosition } from '../../shared/types';
import { ColumnPicker } from '../components/ColumnPicker';
import { ColumnTable, toPickerGroup, type TableColumn } from '../components/ColumnTable';
import { CryptoCharts } from '../components/CryptoCharts';
import { CryptoOperationForm } from '../components/CryptoOperationForm';
import { CryptoPricesDialog } from '../components/CryptoPricesDialog';
import { PeriodFilterBar } from '../components/PeriodFilter';
import { SearchBox } from '../components/SearchBox';
import { api, errorMessage, files } from '../lib/api';
import { defaultPeriod, formatCryptoPrice, formatCryptoQuantity, formatDate, formatMoney, formatNumber } from '../lib/format';
import { sortRows, type SortValue } from '../lib/sort';
import { useAsync } from '../lib/useAsync';
import { useColumnPrefs } from '../lib/useColumnPrefs';
import { useDebounced } from '../lib/useDebounced';
import { useSort } from '../lib/useSort';

type View = 'operations' | 'groups';

const TYPE_LABEL = { BUY: 'Acquisto', SELL: 'Vendita' } as const;
const plClass = (n: number | null) => (n === null ? '' : n >= 0 ? 'positive' : 'negative');
const dash = (p: string) => p || '—';
const badge = (o: CryptoOperation) => <span className={`badge ${o.operation === 'BUY' ? 'buy' : 'sell'}`}>{TYPE_LABEL[o.operation]}</span>;
const nameCell = (x: { name: string; symbol: string }) => <><b>{x.name}</b><br /><small className="muted">{x.symbol}</small></>;

/** Colonne della tabella Posizioni. */
const POSITION_COLUMNS: TableColumn<CryptoPosition>[] = [
  { key: 'crypto', label: 'Crypto', sortKey: 'name', locked: true, title: (p) => `${p.name} (${p.symbol})`,
    cell: (p) => <><b>{p.name}</b><br /><small className="muted">{p.symbol}{p.ticker ? ` · ${p.ticker}` : ''}</small></> },
  { key: 'quantity', label: 'Q.tà', numeric: true, testId: 'crypto-position-quantity', cell: (p) => formatCryptoQuantity(p.quantity) },
  { key: 'platform', label: 'Piattaforma', cell: (p) => dash(p.platform) },
  { key: 'tags', label: 'Tags', title: (p) => p.tags, cell: (p) => p.tags },
  { key: 'invested', label: 'Investito', numeric: true, testId: 'crypto-position-invested', cell: (p) => formatMoney(p.invested) },
  { key: 'value', label: 'Valore', numeric: true, testId: 'crypto-position-value', cell: (p) => (p.value === null ? '—' : formatMoney(p.value)) },
  { key: 'price', label: 'Prezzo e Data quotazione', numeric: true, testId: 'crypto-position-price', cellClass: () => 'price-cell', cell: (p) => <PriceCell p={p} /> },
  { key: 'pl', label: 'P/L', numeric: true, testId: 'crypto-position-pl', cellClass: (p) => plClass(p.pl),
    cell: (p) => (p.pl === null ? '—' : <>{formatMoney(p.pl)} {p.plPct !== null && <small>({p.plPct > 0 ? '+' : ''}{formatNumber(p.plPct)}%)</small>}</>) },
];

/** Colonne della tabella Operazioni (elenco piatto). */
const OPERATION_COLUMNS: TableColumn<CryptoOperation>[] = [
  { key: 'date', label: 'Data', locked: true, cell: (o) => formatDate(o.date) },
  { key: 'type', label: 'Operazione', sortKey: 'operation', cell: badge },
  { key: 'crypto', label: 'Crypto', sortKey: 'name', locked: true, title: (o) => `${o.name} (${o.symbol})`, cell: nameCell },
  { key: 'platform', label: 'Piattaforma', cell: (o) => dash(o.platform) },
  { key: 'quantity', label: 'Q.tà', numeric: true, cell: (o) => formatCryptoQuantity(o.quantity) },
  { key: 'price', label: 'Prezzo', numeric: true, cell: (o) => formatCryptoPrice(o.price) },
  { key: 'subtotal', label: 'Subtotale', numeric: true, cell: (o) => formatMoney(o.subtotal) },
  { key: 'fee', label: 'Commissione', numeric: true, cell: (o) => formatMoney(o.fee) },
  { key: 'total', label: 'Totale', numeric: true, cell: (o) => <b>{formatMoney(o.total)}</b> },
  { key: 'tags', label: 'Tags', title: (o) => o.tags ?? '', cell: (o) => o.tags },
];

/** Colonne della vista Raggruppate: riga del gruppo e, per ciascuna, la cella delle operazioni annidate. */
const sign = (o: CryptoOperation) => (o.operation === 'SELL' ? '−' : '');
const GROUP_COLUMNS: TableColumn<CryptoPosition, CryptoOperation>[] = [
  { key: 'crypto', label: 'Crypto', sortKey: 'name', locked: true, title: (g) => `${g.name} (${g.symbol})`, cell: nameCell,
    nested: (o) => <>{formatDate(o.date)} · {badge(o)}</> },
  { key: 'platform', label: 'Piattaforma', cell: (g) => dash(g.platform) },
  { key: 'tags', label: 'Tags', title: (g) => g.tags, cell: (g) => g.tags },
  { key: 'quantity', label: 'Q.tà', numeric: true, cell: (g) => formatCryptoQuantity(g.quantity), nested: (o) => <>{sign(o)}{formatCryptoQuantity(o.quantity)}</> },
  { key: 'invested', label: 'Investito', numeric: true, cell: (g) => formatMoney(g.invested), nested: (o) => <>{sign(o)}{formatMoney(o.total)}</> },
  { key: 'fees', label: 'Commissioni', numeric: true, cell: (g) => formatMoney(g.fees), nested: (o) => formatMoney(o.fee) },
  { key: 'avgPrice', label: 'Prezzo medio', numeric: true, cell: (g) => (g.avgPrice ? formatCryptoPrice(g.avgPrice) : '—'), nested: (o) => formatCryptoPrice(o.price) },
  { key: 'operations', label: 'Operazioni', numeric: true, cell: (g) => g.operations },
];

export const CRYPTO_PICKER_GROUPS = [
  toPickerGroup('positions', 'Posizioni', POSITION_COLUMNS),
  toPickerGroup('operations', 'Operazioni', OPERATION_COLUMNS),
  toPickerGroup('groups', 'Raggruppate', GROUP_COLUMNS),
];

/**
 * Sezione Crypto: recap, tabella delle posizioni aperte (per simbolo + piattaforma + tag), le operazioni
 * (elenco piatto oppure raggruppate con le operazioni espandibili) e in fondo i grafici. Tutto segue il filtro
 * Data (default «Tutto») e la ricerca; le colonne si scelgono dal menu «Colonne» (salvato per utente).
 * Stesse regole degli ETF, con quantità e prezzi fino a 8 decimali (vedi `crypto/calc.ts`).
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
  const columns = useColumnPrefs('crypto');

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
    <>
      <button title="Modifica" aria-label="Modifica operazione" data-testid={`crypto-edit-${op.id}`} onClick={() => setEditing({ op })}>✎</button>
      <button title="Elimina" aria-label="Elimina operazione" className="danger" data-testid={`crypto-delete-${op.id}`} onClick={() => removeOperation(op)}>🗑</button>
    </>
  );

  const recap = data?.recap;
  const loaded = Boolean(data);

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
        <ColumnPicker groups={CRYPTO_PICKER_GROUPS} hidden={columns.hidden} onChange={columns.change} onReset={columns.reset} />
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
        <ColumnTable
          tableId="positions" columns={POSITION_COLUMNS} hidden={columns.hidden} sort={positionsSort.sort} onSort={positionsSort.toggle}
          rows={positions} rowKey={(p) => p.key} rowTestId="crypto-position-row" rowAttrs={(p) => ({ 'data-symbol': p.symbol })}
          loaded={loaded} emptyText="Nessuna posizione aperta" emptyTestId="crypto-positions-empty"
        />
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
          <ColumnTable
            tableId="operations" testId="crypto-operations-table" columns={OPERATION_COLUMNS} hidden={columns.hidden}
            sort={operationsSort.sort} onSort={operationsSort.toggle}
            rows={operations} rowKey={(o) => o.id} rowTestId="crypto-operation-row" actions={actionButtons}
            loaded={loaded} emptyText="Nessuna operazione"
          />
        ) : (
          <ColumnTable<CryptoPosition, CryptoOperation>
            tableId="groups" testId="crypto-groups-table" columns={GROUP_COLUMNS} hidden={columns.hidden}
            sort={groupsSort.sort} onSort={groupsSort.toggle}
            rows={groups} rowKey={(g) => g.key} rowTestId="crypto-group-row" rowAttrs={(g) => ({ 'data-symbol': g.symbol })}
            expandable={{
              isOpen: (g) => expanded.has(g.key), toggle: (g) => toggle(g.key),
              children: (g) => opsByGroup.get(g.key) ?? [], childKey: (o) => o.id, childTestId: 'crypto-nested-row',
            }}
            nestedActions={actionButtons}
            loaded={loaded} emptyText="Nessuna operazione"
          />
        )}
      </section>

      {data && <CryptoCharts positions={data.positions} />}

      {editing && data && (
        <CryptoOperationForm initial={editing.op} assets={data.assets} platforms={data.platforms} onSave={saveOperation} onCancel={() => setEditing(null)} />
      )}
      {pricesOpen && (
        <CryptoPricesDialog
          onClose={() => setPricesOpen(false)}
          onSaved={(count) => { setPricesOpen(false); setInfo(`Prezzi aggiornati: ${count} crypto.`); reload(); }}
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
