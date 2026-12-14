import type { Lookups } from '../../shared/types';
import type { Database } from '../db/database';

/** Anagrafiche usate dai menu a tendina dell'interfaccia. */
export class LookupRepository {
  constructor(private readonly db: Database) {}

  async getAll(userId: number): Promise<Lookups> {
    const [accounts, categories, categoryGroups, payers, currencies] = await Promise.all([
      this.db.query<Lookups['accounts'][number]>(
        'SELECT `id`, `name`, `currency`, `isDefaultIncome`, `isDefaultExpense`, `isDefaultSaving`, `isDefaultInvestment`, `useForIncome`, `useForExpense`, `useForSaving`, `useForInvestment` FROM `account` WHERE `userID` = ? ORDER BY `name`',
        [userId],
      ),
      this.db.query<Lookups['categories'][number]>(
        `SELECT c.\`id\`, c.\`name\`, c.\`groupID\`, g.\`name\` AS groupName, g.\`type\` AS groupType, g.\`color\` AS groupColor, c.\`priority\`
         FROM \`category\` c JOIN \`categorygroup\` g ON g.\`id\` = c.\`groupID\`
         ORDER BY c.\`id\``,
      ),
      this.db.query<Lookups['categoryGroups'][number]>('SELECT `id`, `name`, `type`, `color` FROM `categorygroup` ORDER BY `id`'),
      this.db.query<Lookups['payers'][number]>(
        'SELECT `id`, `name` FROM `payers` WHERE `userID` = ? ORDER BY `name`',
        [userId],
      ),
      this.db.query<Lookups['currencies'][number]>('SELECT `code`, `name`, `symbol` FROM `currency` ORDER BY `code`'),
    ]);
    return { accounts, categories, categoryGroups, payers, currencies };
  }
}
