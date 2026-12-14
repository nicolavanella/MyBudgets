import { describe, expect, it } from 'vitest';
import { categoryAllowed, CATEGORY_TYPES, inferGroupType, isCategoryType } from '../src/shared/categoryTypes';
import { runMigrations } from '../src/main/db/migrate';
import { SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';

describe('tipo dei gruppi di categorie (F17)', () => {
  it('inferGroupType: prima il nome (anche in italiano), poi gli id 1-4, poi Generico', () => {
    expect(inferGroupType(9, 'Income')).toBe('INCOME');
    expect(inferGroupType(9, ' spese ')).toBe('EXPENSE');
    expect(inferGroupType(9, 'Savings')).toBe('SAVING');
    expect(inferGroupType(9, 'INVESTIMENTI')).toBe('INVESTMENT');
    expect(inferGroupType(1, 'Qualcosa')).toBe('INCOME');
    expect(inferGroupType(2, 'Qualcosa')).toBe('EXPENSE');
    expect(inferGroupType(3, 'Qualcosa')).toBe('SAVING');
    expect(inferGroupType(4, 'Qualcosa')).toBe('INVESTMENT');
    expect(inferGroupType(10, 'Qualcosa')).toBe('ANY');
    // il nome prevale sull'id
    expect(inferGroupType(1, 'Expense')).toBe('EXPENSE');
  });

  it('categoryAllowed: il tipo richiesto o Generico', () => {
    expect(categoryAllowed('EXPENSE', 'EXPENSE')).toBe(true);
    expect(categoryAllowed('EXPENSE', 'ANY')).toBe(true);
    expect(categoryAllowed('EXPENSE', 'INCOME')).toBe(false);
    expect(categoryAllowed(undefined, 'INCOME')).toBe(true);
  });

  it('isCategoryType riconosce i cinque valori', () => {
    CATEGORY_TYPES.forEach((t) => expect(isCategoryType(t)).toBe(true));
    expect(isCategoryType('expense')).toBe(false);
  });

  it('la migrazione SQL n. 3 classifica i gruppi esistenti come inferGroupType (regola unica)', async () => {
    const db = SqliteDatabase.open(':memory:');
    // database "vecchio": solo le migrazioni 1 e 2, con i gruppi dell'app PHP e qualche caso particolare
    await runMigrations(db, SQLITE_MIGRATIONS.filter((m) => m.version < 3));
    const groups: [number, string][] = [
      [1, 'Income'], [2, 'Expense'], [3, 'Saving'], [4, 'Investment'], [5, 'Altro'], [6, 'Spese'], [7, 'risparmi'], [8, '  Entrate '],
    ];
    for (const [id, name] of groups) await db.execute('INSERT INTO `categorygroup` (`id`,`name`) VALUES (?,?)', [id, name]);
    await runMigrations(db, SQLITE_MIGRATIONS);
    const rows = await db.query<{ id: number; name: string; type: string }>('SELECT id, name, type FROM categorygroup ORDER BY id');
    for (const r of rows) expect(r.type, `${r.id} ${r.name}`).toBe(inferGroupType(r.id, r.name));
    expect(rows.find((r) => r.id === 5)!.type).toBe('ANY');
    await db.close();
  });

  it('la colonna type rifiuta valori non ammessi', async () => {
    const db = SqliteDatabase.open(':memory:');
    await runMigrations(db, SQLITE_MIGRATIONS);
    await expect(db.execute("INSERT INTO `categorygroup` (`name`,`type`) VALUES ('X','BOH')")).rejects.toThrow(/CHECK/i);
    await db.close();
  });
});
