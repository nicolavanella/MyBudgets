import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { runMigrations } from '../src/main/db/migrate';
import { SQLITE_MIGRATIONS } from '../src/main/db/schema';
import type { Database } from '../src/main/db/database';

export interface Fixture {
  db: SqliteDatabase;
  userId: number;
  otherUserId: number;
  groupId: number;
  /** categoria con priorità 0 (principale) */
  catEssential: number;
  /** categoria con priorità 1 (extra) */
  catExtra: number;
  /** categoria per le entrate */
  catSalary: number;
  accountA: number;
  accountB: number;
  /** conto dell'altro utente */
  otherAccount: number;
}

/** Crea un database SQLite in memoria, migrato, con dati di base per due utenti. */
export async function createFixture(): Promise<Fixture> {
  const db = SqliteDatabase.open(':memory:');
  await runMigrations(db, SQLITE_MIGRATIONS);

  const user = async (id: number, name: string) =>
    db.execute(
      'INSERT INTO `user` (`id`,`username`,`fullname`,`email`,`password`,`role`) VALUES (?,?,?,?,?,?)',
      [id, name, name, `${name}@test.it`, 'x', 'user'],
    );
  await user(3, 'mario');
  await user(4, 'luigi');

  const group = await db.execute('INSERT INTO `categorygroup` (`name`) VALUES (?)', ['Casa']);
  const cat = async (name: string, priority: number) =>
    (await db.execute('INSERT INTO `category` (`groupID`,`name`,`priority`) VALUES (?,?,?)', [group.lastInsertId, name, priority])).lastInsertId;
  const catEssential = await cat('Affitto', 0);
  const catExtra = await cat('Svago', 1);
  const catSalary = await cat('Stipendio', 0);

  const account = async (userId: number, name: string, start: number) =>
    (await db.execute('INSERT INTO `account` (`userID`,`name`,`currency`,`start_amount`) VALUES (?,?,?,?)', [userId, name, 'EUR', start])).lastInsertId;

  return {
    db,
    userId: 3,
    otherUserId: 4,
    groupId: group.lastInsertId,
    catEssential,
    catExtra,
    catSalary,
    accountA: await account(3, 'Conto A', 1000),
    accountB: await account(3, 'Conto B', 0),
    otherAccount: await account(4, 'Conto Luigi', 500),
  };
}

export async function insertExpense(
  db: Database, f: Pick<Fixture, 'userId' | 'accountA'>,
  o: { date: string; amount: number; categoryID: number; accountID?: number; userID?: number; name?: string },
) {
  return db.execute(
    'INSERT INTO `expense` (`userID`,`categoryID`,`accountID`,`name`,`date`,`amount`,`currency`) VALUES (?,?,?,?,?,?,?)',
    [o.userID ?? f.userId, o.categoryID, o.accountID ?? f.accountA, o.name ?? 'spesa', o.date, o.amount, 'EUR'],
  );
}

export async function insertIncome(
  db: Database, f: Pick<Fixture, 'userId' | 'accountA'>,
  o: { date: string; amount: number; categoryID: number; accountID?: number; userID?: number },
) {
  return db.execute(
    'INSERT INTO `income` (`userID`,`accountID`,`categoryID`,`name`,`date`,`amount`,`currency`) VALUES (?,?,?,?,?,?,?)',
    [o.userID ?? f.userId, o.accountID ?? f.accountA, o.categoryID, 'entrata', o.date, o.amount, 'EUR'],
  );
}
