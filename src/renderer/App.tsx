import { useEffect, useState } from 'react';
import type { AuthState, PublicUser } from '../shared/types';
import { NavMenu, type NavItem } from './components/NavMenu';
import { ThemeToggle } from './components/ThemeToggle';
import { api, AUTH_REQUIRED_EVENT } from './lib/api';
import { useAsync } from './lib/useAsync';
import { AccountsPage } from './pages/AccountsPage';
import { AuthPage } from './pages/AuthPage';
import { AnalysisPage } from './pages/AnalysisPage';
import { CryptoPage } from './pages/CryptoPage';
import { DashboardPage } from './pages/DashboardPage';
import { EtfPage } from './pages/EtfPage';
import { MovementsPage } from './pages/MovementsPage';
import { ProfilePage } from './pages/ProfilePage';
import { RecapPage } from './pages/RecapPage';
import { RegistryPage } from './pages/RegistryPage';
import { SettingsPage } from './pages/SettingsPage';
import { WealthPage } from './pages/WealthPage';

/** Menu di navigazione: «Investimenti» ha un sottomenu con le pagine ETF e Crypto. */
const NAV: NavItem[] = [
  { id: 'home', label: 'Home' },
  { id: 'income', label: 'Entrate' },
  { id: 'expense', label: 'Spese' },
  { id: 'saving', label: 'Risparmi' },
  { id: 'investment', label: 'Investimenti', children: [{ id: 'investment', label: 'Investimenti' }, { id: 'etf', label: 'ETF' }, { id: 'crypto', label: 'Crypto' }] },
  { id: 'accounts', label: 'Conti' },
  { id: 'recap', label: 'Recap' },
  { id: 'wealth', label: 'Patrimonio' },
  { id: 'registry', label: 'Anagrafiche' },
  { id: 'analysis', label: 'Analisi' },
  { id: 'settings', label: 'Impostazioni' },
];
type PageId = 'home' | 'income' | 'expense' | 'saving' | 'investment' | 'etf' | 'crypto' | 'accounts' | 'recap' | 'wealth' | 'registry' | 'analysis' | 'settings';

/**
 * Radice dell'app: finché non si è connessi mostra la pagina di accesso/registrazione;
 * dopo l'accesso mostra l'applicazione. Se la sessione viene a mancare (es. un'importazione
 * ha sostituito gli utenti) si torna automaticamente alla pagina di accesso.
 */
export function App() {
  const auth = useAsync<AuthState>(() => api.getAuthState(), []);

  useEffect(() => {
    window.addEventListener(AUTH_REQUIRED_EVENT, auth.reload);
    return () => window.removeEventListener(AUTH_REQUIRED_EVENT, auth.reload);
  }, [auth.reload]);

  if (auth.error) return <div className="container"><p className="error">{auth.error}</p></div>;
  if (!auth.data) return <div className="container"><p className="muted">Caricamento…</p></div>;
  if (!auth.data.authenticated || !auth.data.user) {
    return <AuthPage key={auth.data.hasUsers ? 'users' : 'empty'} state={auth.data} onAuthenticated={auth.reload} />;
  }
  return <MainApp user={auth.data.user} isAdmin={auth.data.isAdmin} onAuthChange={auth.reload} />;
}

function MainApp({ user, isAdmin, onAuthChange }: { user: PublicUser; isAdmin: boolean; onAuthChange: () => void }) {
  // «profile» non è nel menu: si apre cliccando il nome utente nell'intestazione.
  const [page, setPage] = useState<PageId | 'profile'>('home');
  // `epoch` cambia dopo un'importazione massiva di dati: ricarica anagrafiche e informazioni senza
  // rimontare la pagina corrente (altrimenti l'esito dell'importazione scomparirebbe subito).
  // Le altre pagine si ricaricano da sole quando vengono aperte.
  const [epoch, setEpoch] = useState(0);
  const lookups = useAsync(() => api.getLookups(), [page, epoch]);

  // Dopo un'importazione gli utenti possono essere cambiati: si riverifica anche la sessione.
  const refresh = () => { setEpoch((e) => e + 1); onAuthChange(); };
  const l = lookups.data;

  async function logout() {
    await api.logout();
    onAuthChange();
  }

  return (
    <div className="container">
      <header>
        <h1>MyBudgets</h1>
        <button className="user-link" data-testid="current-user" title="Modifica profilo e password" onClick={() => setPage('profile')}>
          Utente: {user.username} (ID {user.id})
        </button>
        <ThemeToggle />
        <button onClick={logout} data-testid="logout-button">Esci</button>
        <NavMenu items={NAV} active={page} onSelect={(id) => setPage(id as PageId)} />
      </header>
      {lookups.error && <p className="error">{lookups.error}</p>}
      {l && (
        <main key={page}>
          {page === 'home' && <DashboardPage lookups={l} />}
          {page === 'income' && <MovementsPage kind="income" lookups={l} />}
          {page === 'expense' && <MovementsPage kind="expense" lookups={l} />}
          {page === 'saving' && <MovementsPage kind="saving" lookups={l} />}
          {page === 'investment' && <MovementsPage kind="investment" lookups={l} />}
          {page === 'etf' && <EtfPage />}
          {page === 'crypto' && <CryptoPage />}
          {page === 'analysis' && <AnalysisPage />}
          {page === 'accounts' && <AccountsPage lookups={l} onLookupsChanged={lookups.reload} />}
          {page === 'recap' && <RecapPage lookups={l} />}
          {page === 'wealth' && <WealthPage />}
          {page === 'registry' && <RegistryPage lookups={l} onLookupsChanged={lookups.reload} isAdmin={isAdmin} />}
          {page === 'settings' && <SettingsPage dataVersion={epoch} isAdmin={isAdmin} onDataChanged={refresh} />}
          {page === 'profile' && <ProfilePage user={user} onChanged={onAuthChange} />}
        </main>
      )}
    </div>
  );
}
