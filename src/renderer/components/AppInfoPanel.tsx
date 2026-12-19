import { useState } from 'react';
import { APP_AUTHOR, APP_DESCRIPTION, APP_LICENSE_NAME, APP_NAME } from '../../shared/appMeta';
import { api } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import iconUrl from '../assets/app-icon.png';
import licenseText from '../../../LICENSE?raw';

/** Versioni delle librerie dell'interfaccia, inserite da Vite in fase di compilazione (assenti nei test). */
const uiDeps: Record<string, string> = typeof __APP_DEPS__ === 'undefined' ? {} : __APP_DEPS__;

/**
 * Impostazioni → Info: icona, nome, versione e descrizione dell'app, chi l'ha creata, con quali tecnologie, la licenza
 * (il nome è un link che mostra il testo del file `LICENSE`), l'utente connesso e il database in uso.
 */
export function AppInfoPanel({ dataVersion }: { dataVersion: number }) {
  const info = useAsync(() => api.appInfo(), [dataVersion]);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const i = info.data;

  const technologies = [
    i && `Electron ${i.runtime.electron}`,
    i && `Chromium ${i.runtime.chrome}`,
    i && `Node.js ${i.runtime.node}`,
    ...Object.entries(uiDeps).map(([name, v]) => `${name} ${v}`),
    i && `SQLite ${i.runtime.sqlite}`,
  ].filter((t): t is string => Boolean(t));

  return (
    <section className="card app-info" data-testid="app-info">
      <div className="app-info-head">
        <img src={iconUrl} alt={`Icona di ${APP_NAME}`} width={72} height={72} data-testid="app-icon" />
        <div>
          <h3 data-testid="app-name">{APP_NAME}</h3>
          <div className="muted" data-testid="app-version">Versione: {i?.version ?? '…'}</div>
        </div>
      </div>
      <p data-testid="app-description">{APP_DESCRIPTION}</p>
      <dl className="info-list">
        <dt>Creato da</dt><dd data-testid="app-author">{APP_AUTHOR}</dd>
        <dt>Realizzato con</dt><dd data-testid="app-tech">{technologies.join(' · ')}</dd>
        <dt>Licenza</dt>
        <dd><button type="button" className="link-button" data-testid="app-license-link" onClick={() => setLicenseOpen(true)}>{APP_LICENSE_NAME}</button></dd>
        <dt>Utente</dt><dd data-testid="app-user">{i ? `${i.username} (ID ${i.userId})` : '…'}</dd>
        <dt>Database</dt><dd data-testid="app-db"><code>{i?.dbPath ?? '…'}</code></dd>
      </dl>

      {licenseOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={APP_LICENSE_NAME}>
          <div className="modal" data-testid="license-dialog">
            <h3>{APP_LICENSE_NAME}</h3>
            <pre className="license-text" data-testid="license-text">{licenseText}</pre>
            <div className="modal-actions"><button type="button" onClick={() => setLicenseOpen(false)} data-testid="license-close">Chiudi</button></div>
          </div>
        </div>
      )}
    </section>
  );
}
