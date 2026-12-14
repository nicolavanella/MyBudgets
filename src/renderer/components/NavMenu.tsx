import { useEffect, useRef, useState } from 'react';

export interface NavItem {
  id: string;
  label: string;
  /** Voci del sottomenu: se presenti, il pulsante apre il sottomenu invece di navigare. */
  children?: { id: string; label: string }[];
}

interface Props {
  items: NavItem[];
  /** Pagina attiva: evidenzia la voce (e il suo gruppo, se è una voce del sottomenu). */
  active: string;
  onSelect: (id: string) => void;
}

/**
 * Menu di navigazione con sottomenu (es. «Investimenti ▾» → Investimenti, ETF, Crypto).
 * Il sottomenu si apre con clic o tastiera (Invio, Spazio, freccia giù), si chiude con Esc o cliccando
 * fuori, e le frecce su/giù si spostano tra le voci.
 */
export function NavMenu({ items, active, onSelect }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const moveFocus = (e: React.KeyboardEvent, delta: number) => {
    const entries = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const i = entries.indexOf(document.activeElement as HTMLButtonElement);
    if (entries.length === 0) return;
    e.preventDefault();
    entries[(i + delta + entries.length) % entries.length].focus();
  };

  return (
    <nav data-testid="nav" ref={root}>
      {items.map((item) =>
        item.children ? (
          <div className="nav-group" key={item.id}>
            <button
              className={item.children.some((c) => c.id === active) ? 'primary' : ''}
              aria-haspopup="menu"
              aria-expanded={open === item.id}
              data-testid={`nav-group-${item.id}`}
              onClick={() => setOpen(open === item.id ? null : item.id)}
              onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(item.id); } }}
            >
              {item.label}
              <span aria-hidden="true" className="caret"> ▾</span>
            </button>
            {open === item.id && (
              <div className="nav-menu" role="menu" ref={menu} onKeyDown={(e) => { if (e.key === 'ArrowDown') moveFocus(e, 1); else if (e.key === 'ArrowUp') moveFocus(e, -1); }}>
                {item.children.map((c) => (
                  <button
                    key={c.id}
                    role="menuitem"
                    className={active === c.id ? 'active' : ''}
                    data-testid={`nav-item-${c.id}`}
                    onClick={() => { setOpen(null); onSelect(c.id); }}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <button key={item.id} className={active === item.id ? 'primary' : ''} onClick={() => { setOpen(null); onSelect(item.id); }}>
            {item.label}
          </button>
        ),
      )}
    </nav>
  );
}
