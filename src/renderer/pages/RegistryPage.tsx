import type { Lookups } from '../../shared/types';
import { EntityManager } from '../components/EntityManager';

/** Anagrafiche di supporto: gruppi di categorie, categorie e pagatori. */
export function RegistryPage({ lookups, onLookupsChanged }: { lookups: Lookups; onLookupsChanged: () => void }) {
  return (
    <div>
      <h2>Anagrafiche</h2>
      <p className="muted">
        Gruppi e categorie sono condivisi; la priorità 0 indica le categorie principali, le altre sono considerate extra.
      </p>
      <EntityManager entityKey="categorygroup" lookups={lookups} onChanged={onLookupsChanged} />
      <EntityManager entityKey="category" lookups={lookups} onChanged={onLookupsChanged} />
      <EntityManager entityKey="payer" lookups={lookups} onChanged={onLookupsChanged} />
    </div>
  );
}
