import { AUTH_REQUIRED_MESSAGE } from '../shared/api';
import type { Database } from './db/database';
import { DomainError } from './errors';

/**
 * Fornisce l'utente corrente.
 *
 * Oggi l'app non ha login: l'utente è fisso (default 3, come nell'app PHP).
 * Con l'autenticazione (0.4.0) l'implementazione usata dall'app è `SessionUserContext`;
 * `FixedUserContext` resta per test e per l'accesso automatico di sviluppo.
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
 * Utente corrente determinato dalla sessione (login). Senza utente connesso
 * `getCurrentUserId` solleva UNAUTHENTICATED: così ogni funzione dei dati,
 * che legge l'utente da qui, è automaticamente protetta.
 */
export class SessionUserContext implements UserContext {
  private userId: number | null = null;

  getCurrentUserId(): number {
    if (this.userId === null) throw new DomainError('UNAUTHENTICATED', AUTH_REQUIRED_MESSAGE);
    return this.userId;
  }

  getUserIdOrNull(): number | null {
    return this.userId;
  }

  setUser(id: number): void {
    this.userId = id;
  }

  clear(): void {
    this.userId = null;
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
