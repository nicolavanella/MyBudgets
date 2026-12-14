import { useState } from 'react';
import { ThemeToggle } from './components/ThemeToggle';
import { api } from './lib/api';
import { useAsync } from './lib/useAsync';
import { AccountsPage } from './pages/AccountsPage';
import { DashboardPage } from './pages/DashboardPage';
import { MovementsPage } from './pages/MovementsPage';
import { RecapPage } from './pages/RecapPage';
import { RegistryPage } from './pages/RegistryPage';
import { SettingsPage } from './pages/SettingsPage';
import { WealthPage } from './pages/WealthPage';

const PAGES = [
  ['home', 'Home'], ['income', 'Entrate'], ['expense', 'Spese'], ['saving', 'Risparmi'],
  ['investment', 'Investimenti'], ['accounts', 'Conti'], ['recap', 'Recap'], ['wealth', 'Patrimonio'],
  ['registry', 'Anagrafiche'], ['settings', 'Impostazioni'],
] as const;
type PageId = (typeof PAGES)[number][0];

export function App() {
  const [page, setPage] = useState<PageId>('home');
  // `epoch` cambia dopo un'importazione massiva di dati: ricarica anagrafiche e informazioni senza
  // rimontare la pagina corrente (altrimenti l'esito dell'importazione scomparirebbe subito).
  // Le altre pagine si ricaricano da sole quando vengono aperte.
  const [epoch, setEpoch] = useState(0);
  const lookups = useAsync(() => api.getLookups(), [page, epoch]);
  const info = useAsync(() => api.appInfo(), [epoch]);

  const refresh = () => setEpoch((e) => e + 1);
  const l = lookups.data;

  return (
    <div className="container">
      <header>
        <h1>MyBudgets</h1>
        {info.data && <small>Utente: {info.data.username} (ID {info.data.userId})</small>}
        <ThemeToggle />
        <nav data-testid="nav">
          {PAGES.map(([id, label]) => (
            <button key={id} className={page === id ? 'primary' : ''} onClick={() => setPage(id)}>{label}</button>
          ))}
        </nav>
      </header>
      {lookups.error && <p className="error">{lookups.error}</p>}
      {l && (
        <main key={page}>
          {page === 'home' && <DashboardPage />}
          {page === 'income' && <MovementsPage kind="income" lookups={l} />}
          {page === 'expense' && <MovementsPage kind="expense" lookups={l} />}
          {page === 'saving' && <MovementsPage kind="saving" lookups={l} />}
          {page === 'investment' && <MovementsPage kind="investment" lookups={l} />}
          {page === 'accounts' && <AccountsPage lookups={l} onLookupsChanged={lookups.reload} />}
          {page === 'recap' && <RecapPage />}
          {page === 'wealth' && <WealthPage />}
          {page === 'registry' && <RegistryPage lookups={l} onLookupsChanged={lookups.reload} />}
          {page === 'settings' && <SettingsPage dataVersion={epoch} onDataChanged={refresh} />}
        </main>
      )}
    </div>
  );
}
