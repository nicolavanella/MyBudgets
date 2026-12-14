import { useState, type FormEvent } from 'react';
import {
  validateEmail, validateFullname, validatePassword, validatePasswordPair, validateUsername,
  type FieldError,
} from '../../shared/authValidation';
import type { AuthState } from '../../shared/types';
import { ThemeToggle } from '../components/ThemeToggle';
import { api, errorMessage } from '../lib/api';

type Tab = 'login' | 'register';

interface Props {
  state: AuthState;
  /** Chiamata dopo un accesso o una registrazione riuscita. */
  onAuthenticated: () => void;
}

/** Campo password con pulsante «mostra/nascondi». */
function PasswordField({ label, value, onChange, autoComplete, testId, error }: {
  label: string; value: string; onChange: (v: string) => void; autoComplete: string; testId: string; error?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="auth-field">
      <span>{label}</span>
      <span className="password-row">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          autoComplete={autoComplete}
          data-testid={testId}
          onChange={(e) => onChange(e.target.value)}
        />
        <button type="button" className="ghost" onClick={() => setVisible((v) => !v)} aria-label={visible ? 'Nascondi password' : 'Mostra password'}>
          {visible ? '🙈' : '👁'}
        </button>
      </span>
      {error && <small className="field-error" role="alert">{error}</small>}
    </label>
  );
}

/** Pagina mostrata finché non si è connessi: accesso, registrazione, impostazione password degli account esistenti. */
export function AuthPage({ state, onAuthenticated }: Props) {
  const [tab, setTab] = useState<Tab>(state.hasUsers ? 'login' : 'register');
  const [claiming, setClaiming] = useState<AuthState['claimable'][number] | null>(null);

  return (
    <div className="auth-wrap" data-testid="auth-page">
      <div className="auth-theme"><ThemeToggle /></div>
      <div className="auth-card">
        <h1>MyBudgets</h1>
        <p className="muted">Gestione del budget personale</p>

        {claiming ? (
          <ClaimForm
            account={claiming}
            rememberAvailable={state.rememberAvailable}
            onCancel={() => setClaiming(null)}
            onDone={onAuthenticated}
          />
        ) : (
          <>
            <div className="auth-tabs" role="tablist">
              <button role="tab" aria-selected={tab === 'login'} className={tab === 'login' ? 'primary' : ''} data-testid="auth-tab-login" onClick={() => setTab('login')}>Accedi</button>
              <button role="tab" aria-selected={tab === 'register'} className={tab === 'register' ? 'primary' : ''} data-testid="auth-tab-register" onClick={() => setTab('register')}>Registrati</button>
            </div>
            {tab === 'login' ? (
              <>
                <LoginForm rememberAvailable={state.rememberAvailable} onDone={onAuthenticated} />
                {state.claimable.length > 0 && (
                  <div className="claim-box" data-testid="claim-list">
                    <h3>Account esistenti senza password</h3>
                    <p className="muted">
                      Questi account contengono già dei dati (di una versione precedente o importati). Imposta una password per poterli usare.
                    </p>
                    {state.claimable.map((c) => (
                      <button key={c.id} data-testid={`claim-${c.username}`} onClick={() => setClaiming(c)}>
                        Imposta password per <b>{c.username}</b>{c.fullname && c.fullname !== c.username ? ` (${c.fullname})` : ''}
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <RegisterForm hasUsers={state.hasUsers} onDone={onAuthenticated} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function LoginForm({ rememberAvailable, onDone }: { rememberAvailable: boolean; onDone: () => void }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login({ identifier, password, remember: remember && rememberAvailable });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="auth-form" data-testid="login-form">
      <label className="auth-field">
        <span>Nome utente o email</span>
        <input value={identifier} autoComplete="username" data-testid="login-identifier" onChange={(e) => setIdentifier(e.target.value)} autoFocus />
      </label>
      <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="current-password" testId="login-password" />
      <label className="check" title={rememberAvailable ? undefined : 'Non disponibile: il sistema non permette di proteggere la sessione'}>
        <input type="checkbox" checked={remember} disabled={!rememberAvailable} data-testid="login-remember" onChange={(e) => setRemember(e.target.checked)} />
        <span>Resta connesso su questo computer{rememberAvailable ? '' : ' (non disponibile)'}</span>
      </label>
      {error && <p className="error" role="alert" data-testid="auth-error">{error}</p>}
      <button type="submit" className="primary" disabled={busy || !identifier || !password} data-testid="login-submit">Accedi</button>
    </form>
  );
}

function RegisterForm({ hasUsers, onDone }: { hasUsers: boolean; onDone: () => void }) {
  const [v, setV] = useState({ username: '', fullname: '', email: '', password: '', confirmPassword: '' });
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<FieldError | { field: null; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof v) => (value: string) => { setV((s) => ({ ...s, [k]: value })); setServerError(null); };

  // Feedback immediato con le stesse regole del processo principale.
  const local: Partial<Record<FieldError['field'], string>> = {};
  const add = (f: FieldError['field'], m: string | null) => { if (m && !local[f]) local[f] = m; };
  add('username', validateUsername(v.username));
  add('fullname', validateFullname(v.fullname));
  add('email', validateEmail(v.email));
  if (v.password) add('password', validatePassword(v.password, v.username));
  validatePasswordPair(v.password, v.confirmPassword, v.username).forEach((e) => { if (e.field === 'confirmPassword' && v.confirmPassword) add('confirmPassword', e.message); });

  const shown = (f: FieldError['field']) =>
    serverError && serverError.field === f ? serverError.message : touched ? local[f] : undefined;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (Object.keys(local).length > 0 || !v.password) return;
    setBusy(true);
    setServerError(null);
    try {
      await api.register(v);
      onDone();
    } catch (err) {
      const message = errorMessage(err);
      // Il server indica un campo solo tramite il messaggio: riconosciamo i due casi di duplicato.
      const field: FieldError['field'] | null = /Nome utente già/.test(message) ? 'username' : /Email già/.test(message) ? 'email' : null;
      setServerError({ field, message } as FieldError);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="auth-form" data-testid="register-form" noValidate>
      {!hasUsers && <p className="info-box">Nessun utente presente: questo sarà il primo account e diventerà l'amministratore.</p>}
      <label className="auth-field"><span>Nome utente</span>
        <input value={v.username} autoComplete="username" data-testid="register-username" onChange={(e) => set('username')(e.target.value)} />
        {shown('username') && <small className="field-error" role="alert">{shown('username')}</small>}
      </label>
      <label className="auth-field"><span>Nome completo</span>
        <input value={v.fullname} autoComplete="name" data-testid="register-fullname" onChange={(e) => set('fullname')(e.target.value)} />
        {shown('fullname') && <small className="field-error" role="alert">{shown('fullname')}</small>}
      </label>
      <label className="auth-field"><span>Email</span>
        <input type="email" value={v.email} autoComplete="email" data-testid="register-email" onChange={(e) => set('email')(e.target.value)} />
        {shown('email') && <small className="field-error" role="alert">{shown('email')}</small>}
      </label>
      <PasswordField label="Password" value={v.password} onChange={set('password')} autoComplete="new-password" testId="register-password" error={shown('password')} />
      <PasswordField label="Conferma password" value={v.confirmPassword} onChange={set('confirmPassword')} autoComplete="new-password" testId="register-confirm" error={shown('confirmPassword')} />
      <small className="muted">Almeno 8 caratteri, con almeno una lettera e un numero.</small>
      {serverError && serverError.field === null && <p className="error" role="alert" data-testid="auth-error">{serverError.message}</p>}
      <button type="submit" className="primary" disabled={busy} data-testid="register-submit">Crea account</button>
    </form>
  );
}

function ClaimForm({ account, rememberAvailable, onCancel, onDone }: {
  account: AuthState['claimable'][number]; rememberAvailable: boolean; onCancel: () => void; onDone: () => void;
}) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problems = validatePasswordPair(password, confirm, account.username);
    if (problems.length > 0) { setError(problems[0].message); return; }
    setBusy(true);
    setError(null);
    try {
      await api.claimAccount({ userId: account.id, password, confirmPassword: confirm, remember: remember && rememberAvailable });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="auth-form" data-testid="claim-form">
      <h3>Imposta la password per «{account.username}»</h3>
      <p className="muted">I dati di questo account resteranno suoi.</p>
      <PasswordField label="Nuova password" value={password} onChange={setPassword} autoComplete="new-password" testId="claim-password" />
      <PasswordField label="Conferma password" value={confirm} onChange={setConfirm} autoComplete="new-password" testId="claim-confirm" />
      <label className="check">
        <input type="checkbox" checked={remember} disabled={!rememberAvailable} onChange={(e) => setRemember(e.target.checked)} />
        <span>Resta connesso su questo computer{rememberAvailable ? '' : ' (non disponibile)'}</span>
      </label>
      {error && <p className="error" role="alert" data-testid="auth-error">{error}</p>}
      <div className="toolbar">
        <button type="button" onClick={onCancel}>Annulla</button>
        <button type="submit" className="primary" disabled={busy || !password} data-testid="claim-submit">Imposta password e accedi</button>
      </div>
    </form>
  );
}
