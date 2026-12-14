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
];

/**
 * Tabelle copiate dall'importazione MySQL, in ordine di dipendenza
 * (le tabelle "padre" prima delle "figlie"), con l'elenco esplicito
 * delle colonne.
 */
export const IMPORT_TABLES: { table: string; columns: string[] }[] = [
  { table: 'user', columns: ['id', 'username', 'fullname', 'email', 'password', 'role', 'avatar', 'createdAt', 'modifiedAt'] },
  { table: 'currency', columns: ['code', 'name', 'symbol', 'exchangeRateToBase', 'exchangeRateDate', 'createdAt', 'modifiedAt'] },
  { table: 'categorygroup', columns: ['id', 'name', 'description', 'icon', 'color', 'createdAt', 'modifiedAt'] },
  { table: 'category', columns: ['id', 'groupID', 'name', 'description', 'icon', 'priority', 'keywords', 'createdAt', 'modifiedAt'] },
  { table: 'account', columns: ['id', 'userID', 'name', 'description', 'currency', 'start_amount', 'date', 'bank', 'iban', 'BIC_SWIFT', 'createdAt', 'modifiedAt'] },
  { table: 'payers', columns: ['id', 'userID', 'name', 'type', 'email', 'phone', 'vatNumber', 'address', 'createdAt', 'modifiedAt'] },
  { table: 'accounttransfer', columns: ['id', 'userID', 'fromAccountID', 'toAccountID', 'amount', 'currency', 'date', 'description', 'createdAt', 'modifiedAt'] },
  { table: 'expense', columns: ['id', 'userID', 'categoryID', 'accountID', 'name', 'description', 'date', 'amount', 'currency', 'createdAt', 'modifiedAt', 'tags', 'isTaxDeductible'] },
  { table: 'income', columns: ['id', 'userID', 'accountID', 'payerID', 'categoryID', 'name', 'description', 'notes', 'tags', 'date', 'amount', 'grossAmount', 'withholdings', 'currency', 'source', 'createdAt', 'modifiedAt', 'isTaxDeductible'] },
  { table: 'saving', columns: ['id', 'userID', 'accountID', 'categoryID', 'name', 'description', 'date', 'targetAmount', 'currentAmount', 'currency', 'targetDate', 'createdAt', 'modifiedAt'] },
  { table: 'investment', columns: ['id', 'userID', 'accountID', 'categoryID', 'name', 'description', 'type', 'investedAmount', 'currentFee', 'currentValue', 'currency', 'startDate', 'createdAt', 'modifiedAt'] },
  { table: 'wealth', columns: ['userID', 'year', 'amount', 'min_amount', 'max_amount', 'moved_money', 'created_at', 'updated_at'] },
  { table: 'transaction', columns: ['id', 'userID', 'type', 'categoryID', 'name', 'description', 'transactionDate', 'currency', 'referenceID', 'createdAt', 'modifiedAt'] },
  { table: 'transactionentry', columns: ['id', 'transactionID', 'accountID', 'amount', 'entryType', 'createdAt'] },
  { table: 'etf', columns: ['id', 'data_operazione', 'operazione', 'broker', 'titolo', 'isin', 'prezzo', 'quantita', 'sub_totale', 'cambio', 'commissione', 'totale', 'tags'] },
  { table: 'etf_price', columns: ['isin', 'price', 'price_date', 'currency', 'symbol', 'exchange', 'updated_at'] },
  { table: 'etf_prices', columns: ['isin', 'last_price', 'last_price_date'] },
];
