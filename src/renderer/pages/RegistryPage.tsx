import type { Lookups } from '../../shared/types';
import { AppSettingsManager } from '../components/AppSettingsManager';
import { CurrencyManager } from '../components/CurrencyManager';
import { EntityManager } from '../components/EntityManager';

/**
 * Anagrafiche di supporto, in quest'ordine: gruppi di categorie, categorie, valute (`currency`), pagatori e
 * impostazioni (`app_settings`, solo amministratori).
 */
export function RegistryPage({ lookups, onLookupsChanged, isAdmin }: { lookups: Lookups; onLookupsChanged: () => void; isAdmin: boolean }) {
  return (
    <div>
      <h2>Anagrafiche</h2>
      <p className="muted">
        Gruppi, categorie e valute sono condivisi; la priorità 0 indica le categorie principali, le altre sono considerate extra.
      </p>
      <EntityManager entityKey="categorygroup" lookups={lookups} onChanged={onLookupsChanged} />
      <EntityManager entityKey="category" lookups={lookups} onChanged={onLookupsChanged} />
      <CurrencyManager onChanged={onLookupsChanged} />
      <EntityManager entityKey="payer" lookups={lookups} onChanged={onLookupsChanged} />
      <AppSettingsManager isAdmin={isAdmin} />
    </div>
  );
}
