import { normalizeText } from '../../shared/text';

export interface SuggestionOption {
  /** Testo inserito nel campo quando si sceglie la voce. */
  value: string;
  /** Testo secondario mostrato accanto (es. la descrizione o il nome della voce). */
  hint?: string;
}

/** Massimo di voci mostrate nel menu. */
export const MAX_SUGGESTIONS = 8;

/**
 * Voci che corrispondono a ciò che si sta scrivendo: senza maiuscole/accenti, prima quelle che INIZIANO
 * con il testo e poi quelle che lo CONTENGONO (ordine originale a parità). Con campo vuoto non si propone
 * nulla; una voce identica al testo scritto non viene riproposta.
 */
export function filterSuggestions(options: SuggestionOption[], query: string, max = MAX_SUGGESTIONS): SuggestionOption[] {
  const q = normalizeText(query);
  if (!q) return [];
  const starts: SuggestionOption[] = [];
  const contains: SuggestionOption[] = [];
  const seen = new Set<string>();
  for (const option of options) {
    const text = normalizeText(option.value);
    if (text === q || seen.has(text)) continue;
    if (text.startsWith(q)) starts.push(option);
    else if (text.includes(q)) contains.push(option);
    else continue;
    seen.add(text);
  }
  return [...starts, ...contains].slice(0, max);
}
