import type { Database } from './db/database';

/**
 * Fornisce l'utente corrente.
 *
 * Oggi l'app non ha login: l'utente è fisso (default 3, come nell'app PHP).
 * Quando si introdurrà l'autenticazione basterà una nuova implementazione di
 * questa interfaccia (es. `SessionUserContext`): nessun altro codice cambia,
 * perché nessuno legge `userID` da altre parti.
 */
export interface UserContext {
  getCurrentUserId(): number;
}

export class FixedUserContext implements UserContext {
  constructor(private readonly userId: number) {}
  getCurrentUserId(): number {
    return this.userId;
  }
}

/**
 * Crea un utente segnaposto se l'utente corrente non esiste (database vuoto).
 * Le chiavi esterne richiedono che `user.id` esista prima di inserire dati.
 */
export async function ensureUserExists(db: Database, userId: number): Promise<void> {
  const found = await db.queryOne('SELECT `id` FROM `user` WHERE `id` = ?', [userId]);
  if (found) return;
  await db.execute(
    'INSERT INTO `user` (`id`, `username`, `fullname`, `email`, `password`, `role`) VALUES (?,?,?,?,?,?)',
    [userId, `utente${userId}`, 'Utente locale', `utente${userId}@localhost`, '', 'admin'],
  );
}
