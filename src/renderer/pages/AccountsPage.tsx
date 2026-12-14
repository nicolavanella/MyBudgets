import { useState } from 'react';
import type { Lookups } from '../../shared/types';
import { ColumnPicker } from '../components/ColumnPicker';
import { EntityManager, entityPickerGroup, type ExtraColumn } from '../components/EntityManager';
import { SearchBox } from '../components/SearchBox';
import { api } from '../lib/api';
import { formatDate, formatMoney } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useColumnPrefs } from '../lib/useColumnPrefs';
import { useDebounced } from '../lib/useDebounced';

const KIND_LABEL = {
  income: 'Entrata', expense: 'Spesa', transferIn: 'Trasferimento in entrata', transferOut: 'Trasferimento in uscita',
} as const;

/** Tipologie abilitate di un conto, per la tabella (es. «Entrate, Spese»). */
const TYPE_COLUMNS = [['useForIncome', 'Entrate'], ['useForExpense', 'Spese'], ['useForSaving', 'Risparmi'], ['useForInvestment', 'Investimenti']] as const;
const typesLabel = (row: Record<string, unknown>) => {
  const on = TYPE_COLUMNS.filter(([key]) => Number(row[key]) === 1).map(([, label]) => label);
  return on.length === 0 ? '—' : on.length === TYPE_COLUMNS.length ? 'Tutte' : on.join(', ');
};

/** Colonne aggiuntive della tabella Conti (calcolate: non sono campi del database). */
const ACCOUNT_EXTRA_COLUMNS: ExtraColumn[] = [{
  key: 'types',
  label: 'Tipologie',
  sortValue: (row) => typesLabel(row),
  render: (row) => <span data-testid={`types-${row.id}`}>{typesLabel(row)}</span>,
}, {
  key: 'currentAmount',
  label: 'Saldo attuale',
  sortValue: (row) => Number(row.currentAmount),
  render: (row) => (
    <span className={Number(row.currentAmount) < 0 ? 'negative' : undefined} data-testid={`balance-${row.id}`}>
      {formatMoney(row.currentAmount, String(row.currency))}
    </span>
  ),
}];

/** Gruppo del menu «Colonne» della tabella Conti (usato anche da Anagrafiche per i predefiniti). */
export const ACCOUNT_PICKER_GROUPS = [entityPickerGroup('account', ACCOUNT_EXTRA_COLUMNS)];

export function AccountsPage({ lookups, onLookupsChanged }: { lookups: Lookups; onLookupsChanged: () => void }) {
  const [selected, setSelected] = useState<{ id: number; name: string; currency: string } | null>(null);
  const [version, setVersion] = useState(0);
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText.trim(), 250);
  const columns = useColumnPrefs('account');

  const movements = useAsync(
    () => (selected ? api.getAccountMovements(selected.id) : Promise.resolve([])),
    [selected?.id, version],
  );
  const changed = () => { setVersion((v) => v + 1); onLookupsChanged(); };

  return (
    <div>
      <h2>Conti</h2>
      <p className="muted">Clicca su una riga per vedere i movimenti del conto.</p>
      <div className="toolbar" data-testid="accounts-toolbar">
        <SearchBox value={searchText} onChange={setSearchText} placeholder="Cerca in nome, descrizione, banca, IBAN, BIC/SWIFT, valuta…" />
        <ColumnPicker groups={ACCOUNT_PICKER_GROUPS} hidden={columns.hidden} onChange={columns.change} onReset={columns.reset} />
      </div>
      <EntityManager
        key={`accounts-${version}`}
        entityKey="account"
        lookups={lookups}
        exportable
        loadRows={() => api.getAccountsWithBalance(search || undefined) as never}
        extraColumns={ACCOUNT_EXTRA_COLUMNS}
        search={search}
        hiddenColumns={columns.hidden}
        selectedId={selected?.id}
        onRowClick={(row) => setSelected({ id: Number(row.id), name: String(row.name), currency: String(row.currency) })}
        onChanged={changed}
      />

      {selected && (
        <section className="card" data-testid="movements">
          <h3>Movimenti — {selected.name}</h3>
          <table>
            <thead><tr><th>Data</th><th>Tipo</th><th>Nome</th><th>Descrizione</th><th className="num">Importo</th></tr></thead>
            <tbody>
              {(movements.data ?? []).map((m) => (
                <tr key={`${m.kind}-${m.id}`}>
                  <td>{formatDate(m.date)}</td><td>{KIND_LABEL[m.kind]}</td><td>{m.name}</td><td>{m.description}</td>
                  <td className={`num ${m.signedAmount < 0 ? 'negative' : 'positive'}`}>{formatMoney(m.signedAmount, selected.currency)}</td>
                </tr>
              ))}
              {movements.data && movements.data.length === 0 && <tr><td colSpan={5} className="empty">Nessun movimento</td></tr>}
            </tbody>
          </table>
        </section>
      )}

      <EntityManager entityKey="accounttransfer" lookups={lookups} onChanged={changed} exportable />
    </div>
  );
}
