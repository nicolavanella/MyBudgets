import { useState, type FormEvent } from 'react';
import type { AppSettingRow } from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import { COLUMN_SECTION_INFO, describeSetting, parseColumnSettingKey } from '../lib/columnCatalog';
import { formatDate } from '../lib/format';
import { useAsync } from '../lib/useAsync';

/**
 * Tabella `app_settings` (solo amministratori): si modifica il valore di una riga esistente e si può eliminarla.
 * Le righe delle colonne nascoste (`columns.default:<sezione>`, predefiniti di tutti; `columns:<utente>:<sezione>`,
 * scelta di un utente) si modificano con un elenco di caselle, una per colonna: spuntata = nascosta.
 */
export function AppSettingsManager({ isAdmin }: { isAdmin: boolean }) {
  const [version, setVersion] = useState(0);
  const rows = useAsync(() => (isAdmin ? api.listAppSettings() : Promise.resolve([] as AppSettingRow[])), [version, isAdmin]);
  const [editing, setEditing] = useState<AppSettingRow | null>(null);
  const [text, setText] = useState('');
  const [hidden, setHidden] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <section className="card" data-testid="manager-app_settings">
        <h3>app_settings</h3>
        <p className="muted" data-testid="admin-only-note">Le impostazioni dell'applicazione riguardano tutti gli utenti e sono riservate agli amministratori.</p>
      </section>
    );
  }

  const columnInfo = editing ? parseColumnSettingKey(editing.key) : null;
  const groups = columnInfo ? COLUMN_SECTION_INFO[columnInfo.section]?.groups ?? [] : [];

  const open = (row: AppSettingRow) => {
    setEditing(row);
    setError(null);
    setText(row.value ?? '');
    try { setHidden(parseColumnSettingKey(row.key) ? (JSON.parse(row.value ?? '[]') as string[]) : []); } catch { setHidden([]); }
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    try {
      await api.updateAppSetting(editing.key, columnInfo ? JSON.stringify(hidden) : text);
      setEditing(null);
      setPageError(null);
      setVersion((v) => v + 1);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function remove(row: AppSettingRow) {
    if (!window.confirm(`Eliminare l'impostazione «${row.key}»?`)) return;
    try {
      await api.deleteAppSetting(row.key);
      setPageError(null);
      setVersion((v) => v + 1);
    } catch (err) {
      setPageError(errorMessage(err));
    }
  }

  const toggle = (key: string) => setHidden((h) => (h.includes(key) ? h.filter((k) => k !== key) : [...h, key]));

  return (
    <section className="card" data-testid="manager-app_settings">
      <div className="card-head"><h3>app_settings</h3></div>
      <p className="muted">
        Impostazioni dell'applicazione. Le righe <code>columns.default:…</code> sono le colonne nascoste di default di ogni sezione
        (valgono per chi non ha ancora scelto); le righe <code>columns:utente:…</code> sono le scelte dei singoli utenti.
      </p>
      {pageError && <p className="error" role="alert" data-testid="setting-error">{pageError}</p>}
      <div className="table-scroll">
        <table>
          <thead><tr><th>Chiave</th><th>Valore</th><th>Aggiornata</th><th className="actions" /></tr></thead>
          <tbody>
            {(rows.data ?? []).map((r) => (
              <tr key={r.key} data-testid="setting-row" data-key={r.key}>
                <td className="text"><code>{r.key}</code></td>
                <td className="text" data-testid={`setting-value-${r.key}`} title={r.value ?? ''}>{describeSetting(r.key, r.value)}</td>
                <td>{r.updatedAt ? formatDate(r.updatedAt.slice(0, 10)) : ''}</td>
                <td className="actions">
                  <button title="Modifica" aria-label={`Modifica ${r.key}`} data-testid={`setting-edit-${r.key}`} onClick={() => open(r)}>✎</button>
                  <button title="Elimina" aria-label={`Elimina ${r.key}`} className="danger" data-testid={`setting-delete-${r.key}`} onClick={() => remove(r)}>🗑</button>
                </td>
              </tr>
            ))}
            {rows.data && rows.data.length === 0 && <tr><td colSpan={4} className="empty">Nessuna impostazione</td></tr>}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal" onSubmit={save} data-testid="setting-form">
            <h3>Modifica impostazione</h3>
            <p><code>{editing.key}</code></p>
            {columnInfo ? (
              <div data-testid="setting-columns">
                <p className="muted">
                  {columnInfo.userId === null ? 'Colonne nascoste di default per' : `Colonne nascoste dall'utente ${columnInfo.userId} in`} {COLUMN_SECTION_INFO[columnInfo.section]?.label ?? columnInfo.section}: spunta quelle da nascondere.
                </p>
                {groups.map((g) => (
                  <fieldset key={g.id} className="column-group">
                    {g.label && <legend>{g.label}</legend>}
                    {g.columns.filter((c) => !c.locked).map((c) => (
                      <label key={c.key} className="column-option">
                        <input type="checkbox" data-testid={`setting-hide-${c.key}`} checked={hidden.includes(c.key)} onChange={() => toggle(c.key)} />
                        <span>{c.label}</span>
                      </label>
                    ))}
                  </fieldset>
                ))}
              </div>
            ) : (
              <label className="auth-field"><span>Valore</span>
                <textarea aria-label="Valore" data-testid="setting-value" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
              </label>
            )}
            {error && <p className="error" role="alert" data-testid="setting-form-error">{error}</p>}
            <div className="modal-actions">
              <button type="button" onClick={() => setEditing(null)}>Annulla</button>
              <button type="submit" className="primary" data-testid="setting-save">Salva</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
