import type { Database } from '../db/database';
import { DomainError } from '../errors';

/**
 * Chi può usare le funzioni che riguardano l'INTERO database (esportazione e
 * importazione, importazione da MySQL, backup): gli amministratori.
 *
 * Per non bloccare nessuno: se nel database NON esiste alcun amministratore
 * (es. utenti importati da un altro sistema), la funzione è aperta a tutti gli
 * utenti connessi finché non ne esiste uno. Il primo account registrato e gli
 * account esistenti con ruolo «admin» (come l'utente 3 di versioni precedenti)
 * sono amministratori.
 */
export async function isAdmin(db: Database, userId: number): Promise<boolean> {
  const row = await db.queryOne<{ role: string }>('SELECT `role` FROM `user` WHERE `id` = ?', [userId]);
  if (row && String(row.role).trim().toLowerCase() === 'admin') return true;
  const admins = await db.queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM `user` WHERE lower(trim(`role`)) = 'admin'");
  return Number(admins?.n ?? 0) === 0;
}

export async function assertAdmin(db: Database, userId: number): Promise<void> {
  if (!(await isAdmin(db, userId))) {
    throw new DomainError('FORBIDDEN', 'Funzione riservata agli amministratori');
  }
}
