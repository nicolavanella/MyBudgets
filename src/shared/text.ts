/**
 * Normalizza un testo per i confronti: minuscolo, senza accenti e con gli spazi ridotti a uno.
 * Condivisa da ricerca (processo principale) e completamento automatico (interfaccia).
 */
export function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ') // spazi multipli (anche a-capo) = uno solo
    .trim();
}
