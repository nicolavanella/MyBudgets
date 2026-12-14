import type { Database } from './database';
import { nowSql } from './database';
import type { Migration } from './schema';

/**
 * Applica le migrazioni non ancora eseguite, ciascuna in una transazione.
 * Lo stato è tenuto nella tabella `schema_migrations`, quindi è sicuro
 * chiamare questa funzione a ogni avvio (è idempotente).
 *
 * @returns le versioni appena applicate
 */
export async function runMigrations(db: Database, migrations: Migration[]): Promise<number[]> {
  await db.execute(
    'CREATE TABLE IF NOT EXISTS `schema_migrations` (`version` INTEGER PRIMARY KEY, `name` TEXT NOT NULL, `appliedAt` TEXT NOT NULL)',
  );
  const done = new Set(
    (await db.query<{ version: number }>('SELECT `version` FROM `schema_migrations`')).map((r) => r.version),
  );
  const applied: number[] = [];

  for (const migration of [...migrations].sort((a, b) => a.version - b.version)) {
    if (done.has(migration.version)) continue;
    await db.transaction(async (tx) => {
      for (const statement of migration.statements) await tx.execute(statement);
      await tx.execute('INSERT INTO `schema_migrations` (`version`,`name`,`appliedAt`) VALUES (?,?,?)', [
        migration.version,
        migration.name,
        nowSql(),
      ]);
    });
    applied.push(migration.version);
  }
  return applied;
}
