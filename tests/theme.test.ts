import { describe, expect, it, vi } from 'vitest';
import {
  createThemeStore, loadPreference, normalizePreference, resolveTheme, savePreference, THEME_STORAGE_KEY,
  type ResolvedTheme, type ThemeDeps,
} from '../src/renderer/lib/theme';

function fakeEnv(initial: { stored?: string; systemDark?: boolean } = {}) {
  const data = new Map<string, string>();
  if (initial.stored) data.set(THEME_STORAGE_KEY, initial.stored);
  let systemDark = initial.systemDark ?? false;
  let systemListener: (() => void) | null = null;
  const applied: ResolvedTheme[] = [];
  const deps: ThemeDeps = {
    storage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) },
    systemDark: () => systemDark,
    onSystemChange: (l) => { systemListener = l; return () => { systemListener = null; }; },
    apply: (t) => void applied.push(t),
  };
  return {
    deps, data, applied,
    setSystemDark(v: boolean) { systemDark = v; systemListener?.(); },
  };
}

describe('preferenza di tema', () => {
  it('normalizza i valori sconosciuti ad "auto"', () => {
    expect(normalizePreference('dark')).toBe('dark');
    expect(normalizePreference('light')).toBe('light');
    expect(normalizePreference('viola')).toBe('auto');
    expect(normalizePreference(null)).toBe('auto');
  });
  it('"auto" segue il sistema, le scelte manuali no', () => {
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
  it('salva e rilegge dalla storage; tollera storage assente o guasta', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    savePreference(storage, 'dark');
    expect(loadPreference(storage)).toBe('dark');
    expect(loadPreference(null)).toBe('auto');
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    expect(loadPreference(broken)).toBe('auto');
    expect(() => savePreference(broken, 'dark')).not.toThrow();
  });
});

describe('createThemeStore', () => {
  it('all\'avvio applica il tema salvato', () => {
    const env = fakeEnv({ stored: 'dark', systemDark: false });
    const store = createThemeStore(env.deps);
    expect(store.getState()).toEqual({ preference: 'dark', resolved: 'dark' });
    expect(env.applied).toEqual(['dark']);
  });
  it('senza preferenza salvata parte da "auto" e usa il tema del sistema', () => {
    const store = createThemeStore(fakeEnv({ systemDark: true }).deps);
    expect(store.getState()).toEqual({ preference: 'auto', resolved: 'dark' });
  });
  it('setPreference salva, applica e avvisa gli ascoltatori', () => {
    const env = fakeEnv();
    const store = createThemeStore(env.deps);
    const listener = vi.fn();
    store.subscribe(listener);
    store.setPreference('dark');
    expect(store.getState()).toEqual({ preference: 'dark', resolved: 'dark' });
    expect(env.data.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(env.applied.at(-1)).toBe('dark');
    expect(listener).toHaveBeenCalledTimes(1);
  });
  it('"auto" reagisce ai cambi del sistema; una scelta manuale li ignora', () => {
    const env = fakeEnv({ systemDark: false });
    const store = createThemeStore(env.deps);
    env.setSystemDark(true);
    expect(store.getState().resolved).toBe('dark');
    store.setPreference('light');
    env.setSystemDark(false);
    env.setSystemDark(true);
    expect(store.getState()).toEqual({ preference: 'light', resolved: 'light' });
  });
  it('lo stato è un riferimento stabile se nulla cambia (richiesto da useSyncExternalStore)', () => {
    const env = fakeEnv();
    const store = createThemeStore(env.deps);
    const before = store.getState();
    store.setPreference('auto');
    expect(store.getState()).toBe(before);
  });
  it('subscribe restituisce la funzione per annullare l\'iscrizione', () => {
    const store = createThemeStore(fakeEnv().deps);
    const listener = vi.fn();
    const off = store.subscribe(listener);
    off();
    store.setPreference('dark');
    expect(listener).not.toHaveBeenCalled();
  });
});
