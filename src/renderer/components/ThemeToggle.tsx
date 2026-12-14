import { normalizePreference, THEME_LABELS, type ThemePreference } from '../lib/theme';
import { useTheme } from '../lib/useTheme';

/** Selettore del tema: Automatico (segue il sistema) / Chiaro / Scuro. */
export function ThemeToggle() {
  const { preference, setPreference } = useTheme();
  return (
    <label className="theme-toggle">
      <span>Tema</span>
      <select
        aria-label="Tema"
        data-testid="theme-select"
        value={preference}
        onChange={(e) => setPreference(normalizePreference(e.target.value))}
      >
        {(Object.keys(THEME_LABELS) as ThemePreference[]).map((p) => (
          <option key={p} value={p}>{THEME_LABELS[p]}</option>
        ))}
      </select>
    </label>
  );
}
