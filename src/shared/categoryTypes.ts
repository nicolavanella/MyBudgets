/**
 * Tipo di un gruppo di categorie: stabilisce in quali form le sue categorie
 * possono essere scelte (es. i gruppi «Expense» solo nelle Spese).
 * «ANY» (Generico) = utilizzabile ovunque; è il valore dei gruppi non classificati.
 * I valori ricalcolano quelli dell'enum `transaction.type` del database.
 */
export const CATEGORY_TYPES = ['INCOME', 'EXPENSE', 'SAVING', 'INVESTMENT', 'ANY'] as const;
export type CategoryType = (typeof CATEGORY_TYPES)[number];

export const CATEGORY_TYPE_LABELS: Record<CategoryType, string> = {
  INCOME: 'Entrata',
  EXPENSE: 'Spesa',
  SAVING: 'Risparmio',
  INVESTMENT: 'Investimento',
  ANY: 'Generico',
};

export function isCategoryType(value: unknown): value is CategoryType {
  return typeof value === 'string' && (CATEGORY_TYPES as readonly string[]).includes(value);
}

const NAME_TO_TYPE: Record<string, CategoryType> = {
  income: 'INCOME', entrate: 'INCOME',
  expense: 'EXPENSE', spese: 'EXPENSE',
  saving: 'SAVING', savings: 'SAVING', risparmi: 'SAVING',
  investment: 'INVESTMENT', investments: 'INVESTMENT', investimenti: 'INVESTMENT',
};
const ID_TO_TYPE: Record<number, CategoryType> = { 1: 'INCOME', 2: 'EXPENSE', 3: 'SAVING', 4: 'INVESTMENT' };

/**
 * Deduce il tipo di un gruppo che non ce l'ha ancora (database importati da
 * MySQL o da vecchie versioni): prima dal nome, poi dalla convenzione degli id
 * dell'app PHP (1 Income, 2 Expense, 3 Saving, 4 Investment), altrimenti Generico.
 * ATTENZIONE: la migrazione SQL n. 3 (schema.ts) applica la stessa regola:
 * i due punti vanno tenuti allineati (c'è un test che lo verifica).
 */
export function inferGroupType(id: number, name: string): CategoryType {
  return NAME_TO_TYPE[name.trim().toLowerCase()] ?? ID_TO_TYPE[id] ?? 'ANY';
}

/** True se una categoria di un gruppo di tipo `groupType` è ammessa in un form che richiede `required`. */
export function categoryAllowed(required: CategoryType | undefined, groupType: CategoryType): boolean {
  return !required || groupType === 'ANY' || groupType === required;
}
