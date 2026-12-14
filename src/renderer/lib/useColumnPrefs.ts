import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

/**
 * Colonne nascoste di una sezione, salvate per utente (vedi `ColumnPreferences` nel processo principale).
 * Finché l'utente non sceglie valgono i predefiniti della sezione, salvati in `app_settings`
 * (`columns.default:<sezione>`, modificabili da un amministratore in Anagrafiche); `initialHidden` serve solo per il
 * primo disegno, prima che arrivi la risposta. Ogni modifica si salva subito. Un errore di lettura/salvataggio non
 * blocca la pagina: resta la scelta corrente a schermo.
 */
export function useColumnPrefs(section: string, initialHidden: string[] = []) {
  const [hidden, setHidden] = useState<string[]>(initialHidden);
  const defaults = useRef<string[]>(initialHidden);

  useEffect(() => {
    let cancelled = false;
    api.getColumnPreferences(section).then((res) => {
      if (cancelled) return;
      defaults.current = res.defaults;
      setHidden(res.hidden);
    }).catch(() => undefined);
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
