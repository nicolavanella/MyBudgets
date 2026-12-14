/**
 * Logica del tema (chiaro / scuro / automatico).
 *
 * Tutto ciò che dipende dal browser (localStorage, matchMedia, DOM) arriva
 * tramite `ThemeDeps`, così la logica si testa senza finestra.
 */

export type ThemePreference = 'auto' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'mybudgets.theme';
export const THEME_LABELS: Record<ThemePreference, string> = {
  auto: 'Automatico',
  light: 'Chiaro',
  dark: 'Scuro',
};

export function normalizePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'auto' ? value : 'auto';
}

/** "Automatico" segue il tema del sistema operativo. */
export function resolveTheme(preference: ThemePreference, systemDark: boolean): ResolvedTheme {
  if (preference === 'auto') return systemDark ? 'dark' : 'light';
  return preference;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function loadPreference(storage: StorageLike | null): ThemePreference {
  try {
    return normalizePreference(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'auto'; // storage non disponibile: si usa il default
  }
}

export function savePreference(storage: StorageLike | null, preference: ThemePreference): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    /* non bloccante: la preferenza vale solo per questa sessione */
  }
}

export interface ThemeDeps {
  storage: StorageLike | null;
  systemDark: () => boolean;
  /** Registra un ascoltatore sui cambi di tema del sistema; restituisce la funzione per rimuoverlo. */
  onSystemChange: (listener: () => void) => () => void;
  /** Applica il tema alla pagina (es. attributo data-theme). */
  apply: (resolved: ResolvedTheme) => void;
}

export interface ThemeState {
  preference: ThemePreference;
  resolved: ResolvedTheme;
}

export interface ThemeStore {
  getState(): ThemeState;
  setPreference(preference: ThemePreference): void;
  subscribe(listener: () => void): () => void;
}

export function createThemeStore(deps: ThemeDeps): ThemeStore {
  const listeners = new Set<() => void>();
  const preference = loadPreference(deps.storage);
  let state: ThemeState = { preference, resolved: resolveTheme(preference, deps.systemDark()) };
  deps.apply(state.resolved);

  const update = (next: ThemeState) => {
    const changed = next.preference !== state.preference || next.resolved !== state.resolved;
    state = changed ? next : state; // riferimento stabile se nulla cambia (serve a useSyncExternalStore)
    deps.apply(state.resolved);
    if (changed) listeners.forEach((l) => l());
  };

  deps.onSystemChange(() => {
    if (state.preference === 'auto') {
      update({ preference: 'auto', resolved: resolveTheme('auto', deps.systemDark()) });
    }
  });

  return {
    getState: () => state,
    setPreference(next) {
      savePreference(deps.storage, next);
      update({ preference: next, resolved: resolveTheme(next, deps.systemDark()) });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
