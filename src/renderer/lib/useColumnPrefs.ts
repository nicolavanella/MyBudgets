import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

/**
 * Colonne nascoste di una sezione, salvate per utente (vedi `ColumnPreferences` nel processo principale).
 * Finché non si è scelto nulla valgono i `defaultHidden`; ogni modifica si salva subito. Un errore di
 * lettura/salvataggio non blocca la pagina: resta la scelta corrente a schermo.
 */
export function useColumnPrefs(section: string, defaultHidden: string[] = []) {
  const [hidden, setHidden] = useState<string[]>(defaultHidden);
  const defaults = useRef(defaultHidden);

  useEffect(() => {
    let cancelled = false;
    api.getColumnPreferences(section).then((saved) => { if (!cancelled && saved) setHidden(saved); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [section]);

  const change = useCallback((next: string[]) => {
    setHidden(next);
    api.saveColumnPreferences(section, next).catch(() => undefined);
  }, [section]);

  const reset = useCallback(() => {
    setHidden(defaults.current);
    api.saveColumnPreferences(section, null).catch(() => undefined);
  }, [section]);

  return { hidden, change, reset };
}
