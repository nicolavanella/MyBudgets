import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { filterSuggestions, type SuggestionOption } from '../lib/autocomplete';

interface Props {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: SuggestionOption[];
  /** Chiamata quando si sceglie una voce del menu (con click o tastiera). */
  onPick?: (option: SuggestionOption) => void;
  /** Campo su più righe (Descrizione). */
  multiline?: boolean;
  maxLength?: number;
  testId?: string;
}

/**
 * Campo di testo con completamento automatico: mentre si scrive propone le voci già usate che
 * corrispondono. Frecce su/giù per scorrere, Invio o Tab per scegliere, Esc per chiudere. Il menu non si
 * apre a campo vuoto e Invio senza una voce evidenziata non cambia il comportamento del form.
 */
export function AutocompleteInput({ name, label, value, onChange, options, onPick, multiline, maxLength, testId }: Props) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [focused, setFocused] = useState(false);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const shown = useMemo(() => (focused ? filterSuggestions(options, value) : []), [options, value, focused]);
  const visible = open && shown.length > 0;
  useEffect(() => { setActive(-1); }, [value]);
  useEffect(() => () => clearTimeout(blurTimer.current), []);

  const pick = (option: SuggestionOption) => {
    onChange(option.value);
    onPick?.(option);
    setOpen(false);
    setActive(-1);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && visible) { e.preventDefault(); e.stopPropagation(); setOpen(false); return; }
    if (e.key === 'ArrowDown' && shown.length > 0) { e.preventDefault(); setOpen(true); setActive((i) => (i + 1) % shown.length); return; }
    if (e.key === 'ArrowUp' && visible) { e.preventDefault(); setActive((i) => (i <= 0 ? shown.length - 1 : i - 1)); return; }
    // Invio sceglie solo se una voce è evidenziata (altrimenti il form si comporta come sempre).
    if ((e.key === 'Enter' || e.key === 'Tab') && visible && active >= 0) {
      if (e.key === 'Enter') e.preventDefault();
      pick(shown[active]);
    }
  };

  const common = {
    name,
    'aria-label': label,
    autoComplete: 'off',
    role: 'combobox' as const,
    'aria-expanded': visible,
    'aria-controls': listId,
    'aria-autocomplete': 'list' as const,
    'data-testid': testId,
    value,
    maxLength,
    onKeyDown,
    onChange: (e: { target: { value: string } }) => { onChange(e.target.value); setOpen(true); },
    onFocus: () => { setFocused(true); setOpen(true); },
    // ritardo: permette al click su una voce di arrivare prima che il menu si chiuda
    onBlur: () => { blurTimer.current = setTimeout(() => { setFocused(false); setOpen(false); }, 120); },
  };

  return (
    <span className="autocomplete">
      {multiline ? <textarea {...common} rows={2} /> : <input {...common} type="text" />}
      {visible && (
        <ul className="autocomplete-list" role="listbox" id={listId} data-testid={testId ? `${testId}-list` : undefined}>
          {shown.map((o, i) => (
            <li
              key={o.value}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : undefined}
              data-testid={testId ? `${testId}-option` : undefined}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }}
              onMouseEnter={() => setActive(i)}
            >
              <span>{o.value}</span>
              {o.hint && <small className="muted">{o.hint}</small>}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
