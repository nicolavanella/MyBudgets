/** Casella di ricerca con pulsante per svuotarla. Va inserita accanto ai filtri Mese/Anno. */
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <span className="search-box">
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label="Cerca"
        data-testid="search-input"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') onChange(''); }}
      />
      {value && (
        <button type="button" className="ghost" aria-label="Svuota la ricerca" title="Svuota la ricerca" data-testid="search-clear" onClick={() => onChange('')}>✕</button>
      )}
    </span>
  );
}
