import { useEffect, useRef, useState } from 'react';

export interface PickerColumn {
  /** Chiave completa salvata tra le colonne nascoste. */
  key: string;
  label: string;
  /** Colonna sempre visibile (identifica la riga): non compare nell'elenco. */
  locked?: boolean;
}

export interface PickerGroup {
  id: string;
  /** Titolo del gruppo (vuoto = nessun titolo, quando la sezione ha una sola tabella). */
  label: string;
  columns: PickerColumn[];
}

interface Props {
  groups: PickerGroup[];
  hidden: string[];
  onChange: (hidden: string[]) => void;
  onReset: () => void;
}

/**
 * Menu a tendina con una casella per colonna: spuntata = visibile. Si chiude con Esc, cliccando fuori
 * o ripremendo il pulsante. «Ripristina» riporta le colonne predefinite della sezione.
 */
export function ColumnPicker({ groups, hidden, onChange, onReset }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const all = groups.flatMap((g) => g.columns).filter((c) => !c.locked);
  const hiddenCount = all.filter((c) => hidden.includes(c.key)).length;
  const toggle = (key: string) => onChange(hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key]);

  return (
    <div className="column-picker" ref={box}>
      <button type="button" aria-haspopup="true" aria-expanded={open} data-testid="columns-picker" onClick={() => setOpen((o) => !o)}>
        Colonne{hiddenCount > 0 ? ` (${hiddenCount} nascost${hiddenCount === 1 ? 'a' : 'e'})` : ''} ▾
      </button>
      {open && (
        <div className="column-picker-menu" role="group" aria-label="Colonne visibili" data-testid="columns-menu">
          {groups.map((g) => (
            <fieldset key={g.id}>
              {g.label && <legend>{g.label}</legend>}
              {g.columns.filter((c) => !c.locked).map((c) => (
                <label key={c.key} className="column-option">
                  <input type="checkbox" data-testid={`column-toggle-${c.key}`} checked={!hidden.includes(c.key)} onChange={() => toggle(c.key)} />
                  <span>{c.label}</span>
                </label>
              ))}
            </fieldset>
          ))}
          <button type="button" className="link-button" data-testid="columns-reset" onClick={onReset}>Ripristina predefinite</button>
        </div>
      )}
    </div>
  );
}
