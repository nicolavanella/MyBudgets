import { useSyncExternalStore } from 'react';
import { createThemeStore, type ThemePreference, type ThemeStore } from './theme';

function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Istanza unica del tema per l'app, collegata a localStorage, matchMedia e al DOM. */
export const themeStore: ThemeStore = createThemeStore({
  storage: browserStorage(),
  systemDark: () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  onSystemChange: (listener) => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  },
  apply: (resolved) => {
    document.documentElement.dataset.theme = resolved;
  },
});

export function useTheme() {
  const state = useSyncExternalStore(themeStore.subscribe, themeStore.getState);
  return {
    preference: state.preference,
    resolved: state.resolved,
    setPreference: (p: ThemePreference) => themeStore.setPreference(p),
  };
}
