/**
 * Schema SQLite e migrazioni.
 *
 * Lo schema v1 replica la struttura del DB MySQL originale (dump 2026-10-01):
 * stessi nomi di tabelle e colonne, per rendere banali sia l'importazione da
 * MySQL sia un eventuale ritorno a MySQL. Differenze di tipo:
 *  - DECIMAL -> REAL, DATE/DATETIME/TIMESTAMP -> TEXT ('YYYY-MM-DD[ HH:MM:SS]'),
 *    tinyint(1) -> INTEGER, ENUM -> TEXT con CHECK;
 *  - `modifiedAt` non si aggiorna da solo (SQLite non ha ON UPDATE): lo
 *    imposta il repository a ogni modifica.
 */

export interface Migration {
  version: number;
  name: string;
  statements: string[];
}

const TS = "TEXT DEFAULT CURRENT_TIMESTAMP";

export const SQLITE_MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'schema iniziale (replica del dump MySQL)',
    statements: [
      `CREATE TABLE \`user\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`username\` TEXT NOT NULL UNIQUE,
        \`fullname\` TEXT NOT NULL,
        \`email\` TEXT NOT NULL UNIQUE,
        \`password\` TEXT NOT NULL,
        \`role\` TEXT NOT NULL,
        \`avatar\` TEXT,
        \`createdAt\` ${TS},
        \`modifiedAt\` ${TS}
      )`,
      `CREATE TABLE \`currency\` (
        \`code\` TEXT PRIMARY KEY,
        \`name\` TEXT NOT NULL,
        \`symbol\` TEXT,
        \`exchangeRateToBase\` REAL,
        \`exchangeRateDate\` TEXT,
        \`createdAt\` ${TS},
        \`modifiedAt\` ${TS}
      )`,
      `CREATE TABLE \`categorygroup\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`name\` TEXT NOT NULL,
        \`description\` TEXT,
        \`icon\` TEXT,
        \`color\` TEXT,
        \`createdAt\` ${TS},
        \`modifiedAt\` ${TS}
      )`,
      `CREATE TABLE \`category\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`groupID\` INTEGER NOT NULL REFERENCES \`categorygroup\`(\`id\`) ON DELETE CASCADE,
        \`name\` TEXT NOT NULL,
        \`description\` TEXT,
        \`icon\` TEXT,
        \`priority\` INTEGER NOT NULL DEFAULT 0,
        \`keywords\` TEXT,
        \`createdAt\` ${TS},
        \`modifiedAt\` ${TS}
      )`,
      `CREATE TABLE \`account\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`userID\` INTEGER NOT NULL REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
        \`name\` TEXT NOT NULL,
        \`description\` TEXT,
        \`currency\` TEXT NOT NULL,
        \`start_amount\` REAL DEFAULT 0,
        \`date\` TEXT,
        \`bank\` TEXT,
        \`iban\` TEXT,
        \`BIC_SWIFT\` TEXT,
        \`createdAt\` ${TS},
        \`modifiedAt\` ${TS}
      )`,
      `CREATE TABLE \`payers\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`userID\` INTEGER NOT NULL,
        \`name\` TEXT NOT NULL,
        \`type\` TEXT,
        \`email\` TEXT,
        \`phone\` TEXT,
        \`vatNumber\` TEXT,
        \`address\` TEXT,
        \`createdAt\` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`modifiedAt\` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE \`accounttransfer\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`userID\` INTEGER NOT NULL REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
        \`fromAccountID\` INTEGER NOT NULL REFERENCES \`account\`(\`id\`),
        \`toAccountID\` INTEGER NOT NULL REFERENCES \`account\`(\`id\`),
        \`amount\` REAL NOT NULL,
        \`currency\` TEXT NOT NULL,
        \`date\` TEXT NOT NULL,
        \`description\` TEXT,
        \`createdAt\` ${TS},
        \`modifiedAt\` ${TS}
      )`,
      `CREATE TABLE \`expense\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`userID\` INTEGER NOT NULL REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
        \`categoryID\` INTEGER NOT NULL REFERENCES \`category\`(\`id\`),
        \`accountID\` INTEGER NOT NULL REFERENCES \`account\`(\`id\`),
        \`name\` TEXT NOT NULL,
        \`description\` TEXT,
        \`date\` TEXT NOT NULL,
        \`amount\` REAL NOT NULL,
        \`currency\` TEXT NOT NULL,
        \`createdAt\` ${TS},
        \`modifiedAt\` ${TS},
        \`tags\` TEXT,
        \`isTaxDeductible\` INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE \`income\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`userID\` INTEGER NOT NULL REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
        \`accountID\` INTEGER NOT NULL REFERENCES \`account\`(\`id\`),
        \`payerID\` INTEGER,
        \`categoryID\` INTEGER NOT NULL,
        \`name\` TEXT NOT NULL,
        \`description\` TEXT,
        \`notes\` TEXT,
        \`tags\` TEXT,
        \`date\` TEXT NOT NULL,
        \`amount\` REAL NOT NULL,
        \`grossAmount\` REAL,
        \`withholdings\` REAL,
        \`currency\` TEXT NOT NULL,
        \`source\` TEXT,
        \`createdAt\` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`modifiedAt\` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`isTaxDeductible\` INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE \`saving\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`userID\` INTEGER NOT NULL REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
        \`accountID\` INTEGER NOT NULL REFERENCES \`account\`(\`id\`),
        \`categoryID\` INTEGER NOT NULL,
        \`name\` TEXT NOT NULL,
        \`description\` TEXT,
        \`date\` TEXT NOT NULL,
        \`targetAmount\` REAL,
        \`currentAmount\` REAL DEFAULT 0,
        \`currency\` TEXT NOT NULL,
        \`targetDate\` TEXT,
        \`createdAt\` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`modifiedAt\` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE \`investment\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`userID\` INTEGER NOT NULL REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
        \`accountID\` INTEGER NOT NULL REFERENCES \`account\`(\`id\`),
        \`categoryID\` INTEGER NOT NULL,
        \`name\` TEXT NOT NULL,
        \`description\` TEXT,
        \`type\` TEXT,
        \`investedAmount\` REAL NOT NULL,
        \`currentFee\` REAL,
        \`currentValue\` REAL,
        \`currency\` TEXT NOT NULL,
        \`startDate\` TEXT,
        \`createdAt\` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`modifiedAt\` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE \`wealth\` (
        \`userID\` INTEGER NOT NULL,
        \`year\` INTEGER NOT NULL,
        \`amount\` REAL NOT NULL,
        \`min_amount\` REAL NOT NULL,
        \`max_amount\` REAL NOT NULL,
        \`moved_money\` REAL DEFAULT 0,
        \`created_at\` ${TS},
        \`updated_at\` ${TS},
        PRIMARY KEY (\`userID\`, \`year\`)
      )`,
      `CREATE TABLE \`transaction\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`userID\` INTEGER NOT NULL REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
        \`type\` TEXT NOT NULL CHECK (\`type\` IN ('EXPENSE','INCOME','TRANSFER','SAVING','INVESTMENT')),
        \`categoryID\` INTEGER REFERENCES \`category\`(\`id\`),
        \`name\` TEXT NOT NULL,
        \`description\` TEXT,
        \`transactionDate\` TEXT NOT NULL,
        \`currency\` TEXT NOT NULL,
        \`referenceID\` INTEGER,
        \`createdAt\` ${TS},
        \`modifiedAt\` ${TS}
      )`,
      `CREATE TABLE \`transactionentry\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`transactionID\` INTEGER NOT NULL REFERENCES \`transaction\`(\`id\`) ON DELETE CASCADE,
        \`accountID\` INTEGER NOT NULL REFERENCES \`account\`(\`id\`),
        \`amount\` REAL NOT NULL,
        \`entryType\` TEXT NOT NULL CHECK (\`entryType\` IN ('DEBIT','CREDIT')),
        \`createdAt\` ${TS}
      )`,
      // Tabelle ETF: create e importabili, ma senza interfaccia (rimandate).
      `CREATE TABLE \`etf\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`data_operazione\` TEXT NOT NULL,
        \`operazione\` TEXT NOT NULL CHECK (\`operazione\` IN ('ACQUISTO','VENDITA')),
        \`broker\` TEXT NOT NULL DEFAULT 'DEGIRO',
        \`titolo\` TEXT NOT NULL,
        \`isin\` TEXT NOT NULL,
        \`prezzo\` REAL NOT NULL,
        \`quantita\` REAL NOT NULL,
        \`sub_totale\` REAL NOT NULL,
        \`cambio\` REAL,
        \`commissione\` REAL DEFAULT 0,
        \`totale\` REAL NOT NULL,
        \`tags\` TEXT
      )`,
      `CREATE TABLE \`etf_price\` (
        \`isin\` TEXT PRIMARY KEY,
        \`price\` REAL NOT NULL,
        \`price_date\` TEXT NOT NULL,
        \`currency\` TEXT,
        \`symbol\` TEXT,
        \`exchange\` TEXT,
        \`updated_at\` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE TABLE \`etf_prices\` (
        \`isin\` TEXT PRIMARY KEY,
        \`last_price\` REAL,
        \`last_price_date\` TEXT
      )`,
      // Indici equivalenti alle KEY del dump.
      'CREATE INDEX `idx_category_group` ON `category`(`groupID`)',
      'CREATE INDEX `idx_account_user` ON `account`(`userID`)',
      'CREATE INDEX `idx_transfer_user` ON `accounttransfer`(`userID`)',
      'CREATE INDEX `idx_expense_user_date` ON `expense`(`userID`, `date`)',
      'CREATE INDEX `idx_expense_category` ON `expense`(`categoryID`)',
      'CREATE INDEX `idx_expense_account` ON `expense`(`accountID`)',
      'CREATE INDEX `idx_income_user_date` ON `income`(`userID`, `date`)',
      'CREATE INDEX `idx_income_account` ON `income`(`accountID`)',
      'CREATE INDEX `idx_saving_user_date` ON `saving`(`userID`, `date`)',
      'CREATE INDEX `idx_investment_user` ON `investment`(`userID`)',
      'CREATE INDEX `idx_etf_isin` ON `etf`(`isin`)',
      'CREATE INDEX `idx_etf_data` ON `etf`(`data_operazione`)',
    ],
  },
  {
    version: 2,
    name: 'valute di base',
    statements: [
      "INSERT OR IGNORE INTO `currency` (`code`,`name`,`symbol`) VALUES ('EUR','Euro','€')",
      "INSERT OR IGNORE INTO `currency` (`code`,`name`,`symbol`) VALUES ('USD','Dollaro statunitense','$')",
      "INSERT OR IGNORE INTO `currency` (`code`,`name`,`symbol`) VALUES ('GBP','Sterlina britannica','£')",
      "INSERT OR IGNORE INTO `currency` (`code`,`name`,`symbol`) VALUES ('CHF','Franco svizzero','CHF')",
    ],
  },
  {
    version: 3,
    name: 'tipo dei gruppi di categorie',
    statements: [
      // Ogni gruppo ha un tipo che decide in quali form compaiono le sue categorie.
      // Gli esistenti restano «ANY» (Generico) e poi vengono classificati qui sotto.
      "ALTER TABLE `categorygroup` ADD COLUMN `type` TEXT NOT NULL DEFAULT 'ANY' CHECK (`type` IN ('INCOME','EXPENSE','SAVING','INVESTMENT','ANY'))",
      // Stessa regola di inferGroupType() in shared/categoryTypes.ts: prima il nome, poi gli id 1-4 dell'app PHP.
      `UPDATE \`categorygroup\` SET \`type\` = CASE
         WHEN lower(trim(\`name\`)) IN ('income','entrate') THEN 'INCOME'
         WHEN lower(trim(\`name\`)) IN ('expense','spese') THEN 'EXPENSE'
         WHEN lower(trim(\`name\`)) IN ('saving','savings','risparmi') THEN 'SAVING'
         WHEN lower(trim(\`name\`)) IN ('investment','investments','investimenti') THEN 'INVESTMENT'
         WHEN \`id\` = 1 THEN 'INCOME'
         WHEN \`id\` = 2 THEN 'EXPENSE'
         WHEN \`id\` = 3 THEN 'SAVING'
         WHEN \`id\` = 4 THEN 'INVESTMENT'
         ELSE 'ANY' END`,
    ],
  },
  {
    version: 4,
    name: 'impostazioni applicazione e sessioni "Resta connesso"',
    statements: [
      // Chiave/valore per i marcatori interni (es. dati di default già caricati).
      'CREATE TABLE `app_settings` (`key` TEXT PRIMARY KEY, `value` TEXT, `updatedAt` TEXT DEFAULT CURRENT_TIMESTAMP)',
      // Sessioni ricordate: il token vero sta cifrato sul computer, qui solo il suo hash SHA-256.
      `CREATE TABLE \`auth_session\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`userID\` INTEGER NOT NULL REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
        \`tokenHash\` TEXT NOT NULL UNIQUE,
        \`createdAt\` TEXT DEFAULT CURRENT_TIMESTAMP,
        \`lastUsedAt\` TEXT DEFAULT CURRENT_TIMESTAMP
      )`,
      'CREATE INDEX `idx_auth_session_user` ON `auth_session`(`userID`)',
    ],
  },
  {
    version: 5,
    name: 'ETF per utente, prezzi con ticker opzionale, eliminata etf_prices',
    statements: [
      // Le operazioni ETF diventano per-utente. Se esistono operazioni ma nessun utente (database importato
      // senza utenti) si crea l'account segnaposto «utente3», reclamabile come per le versioni precedenti.
      `INSERT INTO \`user\` (\`id\`, \`username\`, \`fullname\`, \`email\`, \`password\`, \`role\`)
       SELECT 3, 'utente3', 'Utente locale', 'utente3@localhost', '', 'admin'
       WHERE NOT EXISTS (SELECT 1 FROM \`user\`) AND EXISTS (SELECT 1 FROM \`etf\`)`,
      `CREATE TABLE \`etf_new\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`userID\` INTEGER NOT NULL REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
        \`data_operazione\` TEXT NOT NULL,
        \`operazione\` TEXT NOT NULL CHECK (\`operazione\` IN ('ACQUISTO','VENDITA')),
        \`broker\` TEXT NOT NULL DEFAULT 'DEGIRO',
        \`titolo\` TEXT NOT NULL,
        \`isin\` TEXT NOT NULL,
        \`prezzo\` REAL NOT NULL,
        \`quantita\` REAL NOT NULL,
        \`sub_totale\` REAL NOT NULL,
        \`cambio\` REAL,
        \`commissione\` REAL DEFAULT 0,
        \`totale\` REAL NOT NULL,
        \`tags\` TEXT
      )`,
      // Le operazioni esistenti vanno all'utente 3 se c'è, altrimenti al primo amministratore, altrimenti al primo utente.
      `INSERT INTO \`etf_new\` (\`id\`,\`userID\`,\`data_operazione\`,\`operazione\`,\`broker\`,\`titolo\`,\`isin\`,\`prezzo\`,\`quantita\`,\`sub_totale\`,\`cambio\`,\`commissione\`,\`totale\`,\`tags\`)
       SELECT \`id\`,
         COALESCE(
           (SELECT \`id\` FROM \`user\` WHERE \`id\` = 3),
           (SELECT \`id\` FROM \`user\` WHERE lower(trim(\`role\`)) = 'admin' ORDER BY \`id\` LIMIT 1),
           (SELECT MIN(\`id\`) FROM \`user\`)
         ),
         \`data_operazione\`,\`operazione\`,\`broker\`,\`titolo\`,\`isin\`,\`prezzo\`,\`quantita\`,\`sub_totale\`,\`cambio\`,\`commissione\`,\`totale\`,\`tags\`
       FROM \`etf\``,
      'DROP TABLE `etf`',
      'ALTER TABLE `etf_new` RENAME TO `etf`',
      'CREATE INDEX `idx_etf_isin` ON `etf`(`isin`)',
      'CREATE INDEX `idx_etf_user_date` ON `etf`(`userID`, `data_operazione`)',
      // Prezzi: `price` e `price_date` diventano facoltativi, così il ticker (`symbol`) si può salvare prima della prima quotazione.
      `CREATE TABLE \`etf_price_new\` (
        \`isin\` TEXT PRIMARY KEY,
        \`price\` REAL,
        \`price_date\` TEXT,
        \`currency\` TEXT,
        \`symbol\` TEXT,
        \`exchange\` TEXT,
        \`updated_at\` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      'INSERT INTO `etf_price_new` (`isin`,`price`,`price_date`,`currency`,`symbol`,`exchange`,`updated_at`) SELECT `isin`,`price`,`price_date`,`currency`,`symbol`,`exchange`,`updated_at` FROM `etf_price`',
      'DROP TABLE `etf_price`',
      'ALTER TABLE `etf_price_new` RENAME TO `etf_price`',
      // Tabella duplicata di etf_price: eliminata.
      'DROP TABLE IF EXISTS `etf_prices`',
    ],
  },
  {
    version: 6,
    name: 'conti predefiniti (entrate/spese) e sezione Crypto',
    statements: [
      // Conto predefinito per i nuovi inserimenti: uno per tipo e per utente (indici parziali univoci).
      'ALTER TABLE `account` ADD COLUMN `isDefaultIncome` INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE `account` ADD COLUMN `isDefaultExpense` INTEGER NOT NULL DEFAULT 0',
      'CREATE UNIQUE INDEX `idx_account_default_income` ON `account`(`userID`) WHERE `isDefaultIncome` = 1',
      'CREATE UNIQUE INDEX `idx_account_default_expense` ON `account`(`userID`) WHERE `isDefaultExpense` = 1',
      // Operazioni crypto (per utente). Nomi in inglese; importi in euro.
      `CREATE TABLE \`crypto\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`userID\` INTEGER NOT NULL REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
        \`date\` TEXT NOT NULL,
        \`operation\` TEXT NOT NULL CHECK (\`operation\` IN ('BUY','SELL')),
        \`platform\` TEXT NOT NULL DEFAULT '',
        \`name\` TEXT NOT NULL,
        \`symbol\` TEXT NOT NULL,
        \`price\` REAL NOT NULL,
        \`quantity\` REAL NOT NULL,
        \`subtotal\` REAL NOT NULL,
        \`fee\` REAL NOT NULL DEFAULT 0,
        \`total\` REAL NOT NULL,
        \`tags\` TEXT
      )`,
      'CREATE INDEX `idx_crypto_user_date` ON `crypto`(`userID`, `date`)',
      'CREATE INDEX `idx_crypto_symbol` ON `crypto`(`symbol`)',
      // Prezzi comuni a tutti gli utenti, uno per simbolo (es. BTC); `ticker` è il codice Yahoo (es. BTC-EUR).
      `CREATE TABLE \`crypto_price\` (
        \`symbol\` TEXT PRIMARY KEY,
        \`price\` REAL,
        \`price_date\` TEXT,
        \`currency\` TEXT,
        \`ticker\` TEXT,
        \`exchange\` TEXT,
        \`updated_at\` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
    ],
  },
  {
    version: 7,
    name: 'conti predefiniti per risparmi e investimenti',
    statements: [
      'ALTER TABLE `account` ADD COLUMN `isDefaultSaving` INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE `account` ADD COLUMN `isDefaultInvestment` INTEGER NOT NULL DEFAULT 0',
      'CREATE UNIQUE INDEX `idx_account_default_saving` ON `account`(`userID`) WHERE `isDefaultSaving` = 1',
      'CREATE UNIQUE INDEX `idx_account_default_investment` ON `account`(`userID`) WHERE `isDefaultInvestment` = 1',
    ],
  },
  {
    version: 8,
    name: 'tipologie dei conti e query salvate (Analisi)',
    statements: [
      // Per quali voci si può usare il conto (i conti esistenti restano utilizzabili per tutte).
      'ALTER TABLE `account` ADD COLUMN `useForIncome` INTEGER NOT NULL DEFAULT 1',
      'ALTER TABLE `account` ADD COLUMN `useForExpense` INTEGER NOT NULL DEFAULT 1',
      'ALTER TABLE `account` ADD COLUMN `useForSaving` INTEGER NOT NULL DEFAULT 1',
      'ALTER TABLE `account` ADD COLUMN `useForInvestment` INTEGER NOT NULL DEFAULT 1',
      // Query SQL salvate dalla sezione Analisi (per utente, nome univoco per utente).
      `CREATE TABLE \`saved_query\` (
        \`id\` INTEGER PRIMARY KEY AUTOINCREMENT,
        \`userID\` INTEGER NOT NULL REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
        \`name\` TEXT NOT NULL,
        \`sql\` TEXT NOT NULL,
        \`updatedAt\` TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (\`userID\`, \`name\`)
      )`,
    ],
  },
  {
    version: 9,
    name: 'rimozione di transaction e transactionentry; colonne nascoste di default',
    statements: [
      // Mai usate dall'app (nessun codice le legge o le scrive): si eliminano, prima la tabella figlia.
      'DROP TABLE IF EXISTS `transactionentry`',
      'DROP TABLE IF EXISTS `transaction`',
      // Colonne nascoste di default per sezione (elenco JSON di chiavi): valgono finché l'utente non sceglie.
      "INSERT OR IGNORE INTO `app_settings` (`key`, `value`) VALUES ('columns.default:expense', '[]')",
      "INSERT OR IGNORE INTO `app_settings` (`key`, `value`) VALUES ('columns.default:income', '[\"notes\",\"tags\"]')",
      "INSERT OR IGNORE INTO `app_settings` (`key`, `value`) VALUES ('columns.default:saving', '[]')",
      "INSERT OR IGNORE INTO `app_settings` (`key`, `value`) VALUES ('columns.default:investment', '[]')",
      "INSERT OR IGNORE INTO `app_settings` (`key`, `value`) VALUES ('columns.default:etf', '[]')",
      "INSERT OR IGNORE INTO `app_settings` (`key`, `value`) VALUES ('columns.default:crypto', '[]')",
      "INSERT OR IGNORE INTO `app_settings` (`key`, `value`) VALUES ('columns.default:account', '[]')",
    ],
  },
];

export type ColumnKind = 'int' | 'real' | 'text' | 'date' | 'datetime';

export interface ImportColumn {
  name: string;
  kind: ColumnKind;
  /** Colonna che può mancare nel file/nella sorgente (aggiunta dopo; viene dedotta o ha un default). */
  optional?: boolean;
}

export interface ImportTable {
  table: string;
  columns: ImportColumn[];
}

const KINDS: Record<string, ColumnKind> = { i: 'int', r: 'real', d: 'date', t: 'datetime' };

/**
 * Notazione compatta delle colonne: "nome" = testo, "nome:i" intero, ":r" decimale,
 * ":d" data, ":t" data e ora; un "?" finale rende la colonna facoltativa.
 */
function cols(spec: string): ImportColumn[] {
  return spec.trim().split(/\s+/).map((token) => {
    const optional = token.endsWith('?');
    const [name, kind] = token.replace(/\?$/, '').split(':');
    return { name, kind: KINDS[kind] ?? 'text', ...(optional ? { optional } : {}) };
  });
}

/**
 * Tabelle importabili/esportabili come CSV e copiate dall'importazione MySQL,
 * in ordine di dipendenza (le tabelle "padre" prima delle "figlie"), con
 * l'elenco esplicito delle colonne e il loro tipo (usato per validare i CSV).
 */
export const IMPORT_TABLES: ImportTable[] = [
  { table: 'user', columns: cols('id:i username fullname email password role avatar createdAt:t modifiedAt:t') },
  { table: 'currency', columns: cols('code name symbol exchangeRateToBase:r exchangeRateDate:t createdAt:t modifiedAt:t') },
  { table: 'categorygroup', columns: cols('id:i name description icon color type? createdAt:t modifiedAt:t') },
  { table: 'category', columns: cols('id:i groupID:i name description icon priority:i keywords createdAt:t modifiedAt:t') },
  { table: 'account', columns: cols('id:i userID:i name description currency start_amount:r date:d bank iban BIC_SWIFT createdAt:t modifiedAt:t isDefaultIncome:i? isDefaultExpense:i? isDefaultSaving:i? isDefaultInvestment:i? useForIncome:i? useForExpense:i? useForSaving:i? useForInvestment:i?') },
  { table: 'payers', columns: cols('id:i userID:i name type email phone vatNumber address createdAt:t modifiedAt:t') },
  { table: 'accounttransfer', columns: cols('id:i userID:i fromAccountID:i toAccountID:i amount:r currency date:d description createdAt:t modifiedAt:t') },
  { table: 'expense', columns: cols('id:i userID:i categoryID:i accountID:i name description date:d amount:r currency createdAt:t modifiedAt:t tags isTaxDeductible:i') },
  { table: 'income', columns: cols('id:i userID:i accountID:i payerID:i categoryID:i name description notes tags date:d amount:r grossAmount:r withholdings:r currency source createdAt:t modifiedAt:t isTaxDeductible:i') },
  { table: 'saving', columns: cols('id:i userID:i accountID:i categoryID:i name description date:d targetAmount:r currentAmount:r currency targetDate:d createdAt:t modifiedAt:t') },
  { table: 'investment', columns: cols('id:i userID:i accountID:i categoryID:i name description type investedAmount:r currentFee:r currentValue:r currency startDate:d createdAt:t modifiedAt:t') },
  { table: 'wealth', columns: cols('userID:i year:i amount:r min_amount:r max_amount:r moved_money:r created_at:t updated_at:t') },
  { table: 'etf', columns: cols('id:i userID:i? data_operazione:d operazione broker titolo isin prezzo:r quantita:r sub_totale:r cambio:r commissione:r totale:r tags') },
  { table: 'etf_price', columns: cols('isin price:r price_date:d currency symbol exchange updated_at:t') },
  { table: 'crypto', columns: cols('id:i userID:i date:d operation platform name symbol price:r quantity:r subtotal:r fee:r total:r tags') },
  { table: 'crypto_price', columns: cols('symbol price:r price_date:d currency ticker exchange updated_at:t') },
  { table: 'saved_query', columns: cols('id:i userID:i name sql updatedAt:t') },
];

export const IMPORT_TABLE_NAMES = IMPORT_TABLES.map((t) => t.table);

/**
 * Tabelle i cui dati vengono ELIMINATI A CASCATA (ON DELETE CASCADE) quando si
 * eliminano le righe della tabella indicata. Sostituire una tabella senza
 * sostituire anche queste farebbe perdere dati non richiesti: l'importazione lo impedisce.
 */
export const CASCADE_DEPENDENTS: Record<string, string[]> = {
  user: ['account', 'accounttransfer', 'expense', 'income', 'saving', 'investment', 'etf', 'crypto', 'saved_query'],
  categorygroup: ['category'],
};
