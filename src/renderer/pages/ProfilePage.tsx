import { useState, type FormEvent } from 'react';
import { validateEmail, validateFullname, validatePasswordPair, validateUsername } from '../../shared/authValidation';
import type { PublicUser } from '../../shared/types';
import { PasswordField } from '../components/PasswordField';
import { api, errorMessage } from '../lib/api';

const ROLE_LABEL = (role: string) => (role.trim().toLowerCase() === 'admin' ? 'Amministratore' : 'Utente');

/** Profilo dell'utente connesso: dati personali e cambio password. Si apre cliccando il nome utente nell'intestazione. */
export function ProfilePage({ user, onChanged }: { user: PublicUser; onChanged: () => void }) {
  return (
    <div className="profile-grid">
      <h2>Profilo</h2>
      <ProfileForm user={user} onChanged={onChanged} />
      <PasswordForm user={user} />
    </div>
  );
}

function ProfileForm({ user, onChanged }: { user: PublicUser; onChanged: () => void }) {
  const [v, setV] = useState({ username: user.username, fullname: user.fullname, email: user.email });
  const [errors, setErrors] = useState<Partial<Record<'username' | 'fullname' | 'email', string>>>({});
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const dirty = v.username.trim() !== user.username || v.fullname.trim() !== user.fullname || v.email.trim() !== user.email;
  const set = (k: keyof typeof v) => (value: string) => { setV((s) => ({ ...s, [k]: value })); setInfo(null); setError(null); setErrors({}); };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const local = {
      username: validateUsername(v.username) ?? undefined,
      fullname: validateFullname(v.fullname) ?? undefined,
      email: validateEmail(v.email) ?? undefined,
    };
    if (local.username || local.fullname || local.email) { setErrors(local); return; }
    setBusy(true);
    try {
      await api.updateProfile(v);
      setInfo('Dati salvati.');
      onChanged(); // aggiorna il nome nell'intestazione
    } catch (err) {
      const message = errorMessage(err);
      if (/Nome utente già/.test(message)) setErrors({ username: message });
      else if (/Email già/.test(message)) setErrors({ email: message });
      else setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" data-testid="profile-card">
      <h3>Dati utente</h3>
      <form onSubmit={submit} className="auth-form" noValidate>
        <label className="auth-field"><span>Nome utente</span>
          <input value={v.username} autoComplete="username" data-testid="profile-username" onChange={(e) => set('username')(e.target.value)} />
          {errors.username && <small className="field-error" role="alert">{errors.username}</small>}
        </label>
        <label className="auth-field"><span>Nome completo</span>
          <input value={v.fullname} autoComplete="name" data-testid="profile-fullname" onChange={(e) => set('fullname')(e.target.value)} />
          {errors.fullname && <small className="field-error" role="alert">{errors.fullname}</small>}
        </label>
        <label className="auth-field"><span>Email</span>
          <input type="email" value={v.email} autoComplete="email" data-testid="profile-email" onChange={(e) => set('email')(e.target.value)} />
          {errors.email && <small className="field-error" role="alert">{errors.email}</small>}
        </label>
        <div className="auth-field"><span>Ruolo</span><div data-testid="profile-role">{ROLE_LABEL(user.role)}</div></div>
        <small className="muted">Il nome utente e l'email servono anche per accedere: dopo averli cambiati usa quelli nuovi.</small>
        {error && <p className="error" role="alert" data-testid="profile-error">{error}</p>}
        {info && <p className="info" data-testid="profile-info">{info}</p>}
        <div className="toolbar">
          <button type="submit" className="primary" disabled={!dirty || busy} data-testid="profile-save">Salva modifiche</button>
          <button type="button" disabled={!dirty || busy} onClick={() => { setV({ username: user.username, fullname: user.fullname, email: user.email }); setErrors({}); setInfo(null); }}>Annulla</button>
        </div>
      </form>
    </section>
  );
}

function PasswordForm({ user }: { user: PublicUser }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [fieldError, setFieldError] = useState<{ field: 'current' | 'password' | 'confirm'; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => { setFieldError(null); setError(null); setInfo(null); };

  async function submit(e: FormEvent) {
    e.preventDefault();
    reset();
    if (!current) { setFieldError({ field: 'current', message: 'Inserisci la password attuale' }); return; }
    const problems = validatePasswordPair(next, confirm, user.username);
    if (problems.length > 0) {
      setFieldError({ field: problems[0].field === 'confirmPassword' ? 'confirm' : 'password', message: problems[0].message });
      return;
    }
    setBusy(true);
    try {
      await api.changePassword({ currentPassword: current, newPassword: next, confirmPassword: confirm });
      setCurrent(''); setNext(''); setConfirm('');
      setInfo('Password cambiata. Gli accessi con «Resta connesso» salvati in precedenza sono stati chiusi.');
    } catch (err) {
      const message = errorMessage(err);
      if (/password attuale/.test(message)) setFieldError({ field: 'current', message });
      else setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" data-testid="password-card">
      <h3>Cambia password</h3>
      <form onSubmit={submit} className="auth-form" noValidate>
        <PasswordField label="Password attuale" value={current} onChange={(v) => { setCurrent(v); reset(); }} autoComplete="current-password" testId="pw-current" error={fieldError?.field === 'current' ? fieldError.message : undefined} />
        <PasswordField label="Nuova password" value={next} onChange={(v) => { setNext(v); reset(); }} autoComplete="new-password" testId="pw-new" error={fieldError?.field === 'password' ? fieldError.message : undefined} />
        <PasswordField label="Conferma nuova password" value={confirm} onChange={(v) => { setConfirm(v); reset(); }} autoComplete="new-password" testId="pw-confirm" error={fieldError?.field === 'confirm' ? fieldError.message : undefined} />
        <small className="muted">Almeno 8 caratteri, con almeno una lettera e un numero.</small>
        {error && <p className="error" role="alert" data-testid="pw-error">{error}</p>}
        {info && <p className="info" data-testid="pw-info">{info}</p>}
        <div className="toolbar">
          <button type="submit" className="primary" disabled={busy || !current || !next} data-testid="pw-save">Cambia password</button>
        </div>
      </form>
    </section>
  );
}
