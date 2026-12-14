/**
 * Metadati delle entità gestite dall'app (CRUD).
 *
 * Questo file è condiviso tra processo principale e interfaccia: lo stesso
 * dato guida sia la validazione lato server sia la generazione di tabelle e
 * form lato UI. Così aggiungere un campo significa toccare un solo punto.
 */

import { CATEGORY_TYPE_LABELS, CATEGORY_TYPES, type CategoryType } from './categoryTypes';

export type FieldType = 'text' | 'textarea' | 'number' | 'int' | 'date' | 'bool' | 'select';

/** Anagrafiche a cui un campo `select` può fare riferimento. */
export type LookupKey = 'account' | 'category' | 'payer' | 'currency' | 'categorygroup';

export type EntityKey =
  | 'account'
  | 'accounttransfer'
  | 'expense'
  | 'income'
  | 'saving'
  | 'investment'
  | 'payer'
  | 'category'
  | 'categorygroup';

export interface FieldMeta {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  lookup?: LookupKey;
  maxLength?: number;
  /** Espressione regolare (testo) che il valore deve rispettare, con il messaggio da mostrare. */
  pattern?: string;
  patternMessage?: string;
  /** Valori ammessi per un `select` con elenco fisso (alternativa a `lookup`). */
  options?: { value: string; label: string }[];
  /** Valore usato in creazione se il campo non viene fornito. */
  default?: string | number | boolean | null;
}

export interface EntityMeta {
  key: EntityKey;
  /** Nome della tabella nel database (uguale a quello del DB MySQL originale). */
  table: string;
  label: string;
  labelPlural: string;
  /** True se la tabella ha la colonna `userID` e i dati sono per-utente. */
  userScoped: boolean;
  /** Colonna data su cui applicare il filtro per periodo (se presente). */
  dateColumn?: string;
  /** Ordinamento SQL (espressione sicura, definita qui e mai da input utente). */
  orderBy: string;
  /** Campi in creazione/modifica, nell'ordine di visualizzazione. */
  fields: FieldMeta[];
  /** Colonne mostrate nell'elenco (nomi dei campi). */
  listColumns: string[];
  /** Tipo di categorie ammesso dal campo `categoryID` (solo i gruppi di quel tipo o Generici). */
  categoryType?: CategoryType;
}

const CURRENCY: FieldMeta = {
  name: 'currency',
  label: 'Valuta',
  type: 'select',
  lookup: 'currency',
  required: true,
  default: 'EUR',
};

export const ENTITIES: Record<EntityKey, EntityMeta> = {
  account: {
    key: 'account',
    table: 'account',
    label: 'Conto',
    labelPlural: 'Conti',
    userScoped: true,
    orderBy: '`id`',
    fields: [
      { name: 'name', label: 'Nome', type: 'text', required: true, maxLength: 100 },
      { name: 'description', label: 'Descrizione', type: 'textarea' },
      CURRENCY,
      { name: 'start_amount', label: 'Saldo iniziale', type: 'number', default: 0 },
      { name: 'date', label: 'Data saldo iniziale', type: 'date' },
      { name: 'bank', label: 'Banca', type: 'text', maxLength: 100 },
      { name: 'iban', label: 'IBAN', type: 'text', maxLength: 50 },
      { name: 'BIC_SWIFT', label: 'BIC/SWIFT', type: 'text', maxLength: 20 },
      { name: 'isDefaultIncome', label: 'Predefinito per le nuove entrate', type: 'bool' },
      { name: 'isDefaultExpense', label: 'Predefinito per le nuove spese', type: 'bool' },
      { name: 'isDefaultSaving', label: 'Predefinito per i nuovi risparmi', type: 'bool' },
      { name: 'isDefaultInvestment', label: 'Predefinito per i nuovi investimenti', type: 'bool' },
      // Tipologie: per quali voci il conto compare nel form «Nuova …». Nel form sono un menu a tre stati per tipo.
      { name: 'useForIncome', label: 'Usato per le entrate', type: 'bool', default: true },
      { name: 'useForExpense', label: 'Usato per le spese', type: 'bool', default: true },
      { name: 'useForSaving', label: 'Usato per i risparmi', type: 'bool', default: true },
      { name: 'useForInvestment', label: 'Usato per gli investimenti', type: 'bool', default: true },
    ],
    // IBAN, BIC/SWIFT e i conti predefiniti si vedono e si modificano nel form, non nella tabella.
    listColumns: ['name', 'description', 'start_amount', 'bank'],
  },
  accounttransfer: {
    key: 'accounttransfer',
    table: 'accounttransfer',
    label: 'Trasferimento',
    labelPlural: 'Trasferimenti',
    userScoped: true,
    dateColumn: 'date',
    orderBy: '`date` DESC, `id` DESC',
    fields: [
      { name: 'date', label: 'Data', type: 'date', required: true },
      { name: 'fromAccountID', label: 'Dal conto', type: 'select', lookup: 'account', required: true },
      { name: 'toAccountID', label: 'Al conto', type: 'select', lookup: 'account', required: true },
      { name: 'amount', label: 'Importo', type: 'number', required: true },
      CURRENCY,
      { name: 'description', label: 'Descrizione', type: 'textarea' },
    ],
    listColumns: ['date', 'fromAccountID', 'toAccountID', 'amount', 'description'],
  },
  expense: {
    key: 'expense',
    table: 'expense',
    label: 'Spesa',
    labelPlural: 'Spese',
    userScoped: true,
    dateColumn: 'date',
    orderBy: '`date` DESC, `id` DESC',
    fields: [
      { name: 'date', label: 'Data', type: 'date', required: true },
      { name: 'name', label: 'Nome', type: 'text', required: true, maxLength: 100 },
      { name: 'description', label: 'Descrizione', type: 'textarea' },
      { name: 'categoryID', label: 'Categoria', type: 'select', lookup: 'category', required: true },
      { name: 'accountID', label: 'Conto', type: 'select', lookup: 'account', required: true },
      { name: 'amount', label: 'Importo', type: 'number', required: true },
      CURRENCY,
      { name: 'tags', label: 'Tag', type: 'text', maxLength: 255 },
      { name: 'isTaxDeductible', label: 'Detraibile', type: 'bool', default: false },
    ],
    listColumns: ['date', 'name', 'description', 'categoryID', 'amount', 'accountID', 'tags'],
    categoryType: 'EXPENSE',
  },
  income: {
    key: 'income',
    table: 'income',
    label: 'Entrata',
    labelPlural: 'Entrate',
    userScoped: true,
    dateColumn: 'date',
    orderBy: '`date` DESC, `id` DESC',
    fields: [
      { name: 'date', label: 'Data', type: 'date', required: true },
      { name: 'name', label: 'Nome', type: 'text', required: true, maxLength: 100 },
      { name: 'description', label: 'Descrizione', type: 'textarea' },
      { name: 'categoryID', label: 'Categoria', type: 'select', lookup: 'category', required: true },
      { name: 'accountID', label: 'Conto', type: 'select', lookup: 'account', required: true },
      { name: 'payerID', label: 'Pagatore', type: 'select', lookup: 'payer' },
      { name: 'amount', label: 'Importo netto', type: 'number', required: true },
      { name: 'grossAmount', label: 'Importo lordo', type: 'number' },
      { name: 'withholdings', label: 'Ritenute', type: 'number' },
      CURRENCY,
      { name: 'source', label: 'Fonte', type: 'text', maxLength: 100 },
      { name: 'notes', label: 'Note', type: 'textarea' },
      { name: 'tags', label: 'Tag', type: 'text', maxLength: 255 },
      { name: 'isTaxDeductible', label: 'Detraibile', type: 'bool', default: false },
    ],
    listColumns: [
      'date', 'name', 'description', 'categoryID', 'amount', 'grossAmount',
      'withholdings', 'accountID', 'source', 'notes', 'tags',
    ],
    categoryType: 'INCOME',
  },
  saving: {
    key: 'saving',
    table: 'saving',
    label: 'Risparmio',
    labelPlural: 'Risparmi',
    userScoped: true,
    dateColumn: 'date',
    orderBy: '`date` DESC, `id` DESC',
    fields: [
      { name: 'date', label: 'Data', type: 'date', required: true },
      { name: 'name', label: 'Nome', type: 'text', required: true, maxLength: 100 },
      { name: 'description', label: 'Descrizione', type: 'textarea' },
      { name: 'categoryID', label: 'Categoria', type: 'select', lookup: 'category', required: true },
      { name: 'accountID', label: 'Conto', type: 'select', lookup: 'account', required: true },
      { name: 'currentAmount', label: 'Importo attuale', type: 'number', default: 0 },
      { name: 'targetAmount', label: 'Obiettivo', type: 'number' },
      { name: 'targetDate', label: 'Data obiettivo', type: 'date' },
      CURRENCY,
    ],
    listColumns: ['date', 'name', 'description', 'categoryID', 'currentAmount', 'targetAmount', 'accountID'],
    categoryType: 'SAVING',
  },
  investment: {
    key: 'investment',
    table: 'investment',
    label: 'Investimento',
    labelPlural: 'Investimenti',
    userScoped: true,
    dateColumn: 'startDate',
    orderBy: '`startDate` DESC, `id` DESC',
    fields: [
      { name: 'startDate', label: 'Data inizio', type: 'date' },
      { name: 'name', label: 'Nome', type: 'text', required: true, maxLength: 100 },
      { name: 'description', label: 'Descrizione', type: 'textarea' },
      { name: 'type', label: 'Tipo', type: 'text', maxLength: 100 },
      { name: 'categoryID', label: 'Categoria', type: 'select', lookup: 'category', required: true },
      { name: 'accountID', label: 'Conto', type: 'select', lookup: 'account', required: true },
      { name: 'investedAmount', label: 'Importo investito', type: 'number', required: true },
      { name: 'currentFee', label: 'Commissioni', type: 'number' },
      { name: 'currentValue', label: 'Valore attuale', type: 'number' },
      CURRENCY,
    ],
    listColumns: ['startDate', 'name', 'description', 'categoryID', 'type', 'investedAmount', 'currentValue', 'accountID'],
    categoryType: 'INVESTMENT',
  },
  payer: {
    key: 'payer',
    table: 'payers',
    label: 'Pagatore',
    labelPlural: 'Pagatori',
    userScoped: true,
    orderBy: '`name`',
    fields: [
      { name: 'name', label: 'Nome', type: 'text', required: true, maxLength: 100 },
      { name: 'type', label: 'Tipo', type: 'text', maxLength: 50 },
      { name: 'email', label: 'Email', type: 'text', maxLength: 100 },
      { name: 'phone', label: 'Telefono', type: 'text', maxLength: 50 },
      { name: 'vatNumber', label: 'Partita IVA', type: 'text', maxLength: 50 },
      { name: 'address', label: 'Indirizzo', type: 'textarea' },
    ],
    listColumns: ['name', 'type', 'email', 'phone', 'vatNumber'],
  },
  category: {
    key: 'category',
    table: 'category',
    label: 'Categoria',
    labelPlural: 'Categorie',
    userScoped: false,
    orderBy: '`id`', // ordine originale della tabella (anche per i menu dei form)
    fields: [
      { name: 'groupID', label: 'Gruppo', type: 'select', lookup: 'categorygroup', required: true },
      { name: 'name', label: 'Nome', type: 'text', required: true, maxLength: 100 },
      { name: 'description', label: 'Descrizione', type: 'textarea' },
      { name: 'icon', label: 'Icona', type: 'text', maxLength: 100 },
      { name: 'priority', label: 'Priorità (0 = principale)', type: 'int', default: 0 },
      { name: 'keywords', label: 'Parole chiave', type: 'text', maxLength: 255 },
    ],
    listColumns: ['groupID', 'name', 'description', 'priority', 'keywords'],
  },
  categorygroup: {
    key: 'categorygroup',
    table: 'categorygroup',
    label: 'Gruppo di categorie',
    labelPlural: 'Gruppi di categorie',
    userScoped: false,
    orderBy: '`id`',
    fields: [
      { name: 'name', label: 'Nome', type: 'text', required: true, maxLength: 100 },
      { name: 'description', label: 'Descrizione', type: 'textarea' },
      { name: 'icon', label: 'Icona', type: 'text', maxLength: 100 },
      {
        name: 'type',
        label: 'Tipo',
        type: 'select',
        required: true,
        default: 'ANY',
        options: CATEGORY_TYPES.map((t) => ({ value: t, label: CATEGORY_TYPE_LABELS[t] })),
      },
      {
        name: 'color',
        label: 'Colore (#RRGGBB)',
        type: 'text',
        maxLength: 7,
        pattern: '^#[0-9A-Fa-f]{6}$',
        patternMessage: 'Colore non valido: usa il formato #RRGGBB (es. #198754)',
      },
    ],
    listColumns: ['name', 'description', 'type', 'icon', 'color'],
  },
};

export const ENTITY_KEYS = Object.keys(ENTITIES) as EntityKey[];

export function isEntityKey(value: unknown): value is EntityKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ENTITIES, value);
}
