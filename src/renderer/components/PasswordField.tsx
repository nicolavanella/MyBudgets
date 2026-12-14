import { useState } from 'react';

/** Campo password con pulsante «mostra/nascondi» e messaggio d'errore sotto al campo. */
export function PasswordField({ label, value, onChange, autoComplete, testId, error }: {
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
