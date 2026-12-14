import { validatePasswordPair, validateRegistration } from '../../shared/authValidation';
import type { AuthState, ClaimInput, LoginInput, PublicUser, RegisterInput } from '../../shared/types';
import { nowSql, type Database } from '../db/database';
import { DomainError, notFoundError, validationError } from '../errors';
import type { SessionUserContext } from '../userContext';
import { getDummyHash, hashPassword, hashToken, isHashFormat, newToken, verifyPassword } from './password';
import type { SecretStore } from './secretStore';

export interface AuthDependencies {
  db: Database;
  session: SessionUserContext;
  secrets: SecretStore;
  now?: () => Date;
  /** Per quanti giorni dall'ultimo uso una sessione «Resta connesso» resta valida. */
  rememberDays?: number;
}

interface UserRow {
  id: number;
  username: string;
  fullname: string;
  email: string;
  password: string;
  role: string;
}

const MAX_FAILURES = 5;
const BASE_LOCK_SECONDS = 30;
const MAX_LOCK_SECONDS = 15 * 60;

const GENERIC_LOGIN_ERROR = 'Nome utente o password non corretti';

/** Rallenta i tentativi ripetuti: dopo 5 errori di fila blocco di 30 s, che raddoppia a ogni errore successivo (max 15 min). */
class LoginThrottle {
  private readonly entries = new Map<string, { failures: number; lockedUntil: number }>();
  constructor(private readonly now: () => number) {}

  check(key: string): void {
    const e = this.entries.get(key);
    if (e && e.lockedUntil > this.now()) {
      const seconds = Math.ceil((e.lockedUntil - this.now()) / 1000);
      throw new DomainError('AUTH', `Troppi tentativi falliti. Riprova tra ${seconds} secondi.`);
    }
  }

  fail(key: string): void {
    const e = this.entries.get(key) ?? { failures: 0, lockedUntil: 0 };
    e.failures += 1;
    if (e.failures >= MAX_FAILURES) {
      const seconds = Math.min(BASE_LOCK_SECONDS * 2 ** (e.failures - MAX_FAILURES), MAX_LOCK_SECONDS);
      e.lockedUntil = this.now() + seconds * 1000;
    }
    this.entries.set(key, e);
  }

  success(key: string): void {
    this.entries.delete(key);
  }
}

const toPublic = (u: UserRow): PublicUser => ({
  id: u.id, username: u.username, fullname: u.fullname, email: u.email, role: u.role,
});

/**
 * Registrazione, accesso e sessione.
 *
 * Note di sicurezza (app desktop locale):
 *  - le password sono salvate con scrypt; mai in chiaro, mai restituite all'interfaccia;
 *  - l'errore di accesso è generico (non rivela se il nome utente esiste);
 *  - l'accesso dopo troppi errori viene rallentato;
 *  - il login protegge l'USO dell'app, ma il file del database non è cifrato.
 */
export class AuthService {
  private readonly db: Database;
  private readonly session: SessionUserContext;
  private readonly secrets: SecretStore;
  private readonly now: () => Date;
  private readonly rememberDays: number;
  private readonly throttle: LoginThrottle;

  constructor(deps: AuthDependencies) {
    this.db = deps.db;
    this.session = deps.session;
    this.secrets = deps.secrets;
    this.now = deps.now ?? (() => new Date());
    this.rememberDays = deps.rememberDays ?? 30;
    this.throttle = new LoginThrottle(() => this.now().getTime());
  }

  private async userById(id: number): Promise<UserRow | undefined> {
    return this.db.queryOne<UserRow>(
      'SELECT `id`,`username`,`fullname`,`email`,`password`,`role` FROM `user` WHERE `id` = ?',
      [id],
    );
  }

  async getState(): Promise<AuthState> {
    const users = await this.db.query<UserRow>('SELECT `id`,`username`,`fullname`,`email`,`password`,`role` FROM `user` ORDER BY `id`');
    const currentId = this.session.getUserIdOrNull();
    const current = currentId === null ? undefined : users.find((u) => u.id === currentId);
    return {
      authenticated: Boolean(current),
      user: current ? toPublic(current) : null,
      hasUsers: users.length > 0,
      claimable: users
        .filter((u) => !isHashFormat(u.password))
        .map((u) => ({ id: u.id, username: u.username, fullname: u.fullname })),
      rememberAvailable: this.secrets.isAvailable(),
    };
  }

  /** Crea un utente e lo connette. Il primo account «vero» del database diventa amministratore. */
  async register(input: RegisterInput): Promise<PublicUser> {
    if (this.session.getUserIdOrNull() !== null) throw new DomainError('AUTH', 'Sei già connesso: esci per registrare un altro utente');
    const username = String(input.username ?? '').trim();
    const fullname = String(input.fullname ?? '').trim();
    const email = String(input.email ?? '').trim();
    const password = String(input.password ?? '');

    const errors = validateRegistration({ username, fullname, email, password, confirmPassword: String(input.confirmPassword ?? '') });
    if (errors.length > 0) throw validationError(errors[0].message, errors[0].field);

    if (await this.db.queryOne('SELECT `id` FROM `user` WHERE lower(`username`) = lower(?)', [username])) {
      throw validationError('Nome utente già in uso', 'username');
    }
    if (await this.db.queryOne('SELECT `id` FROM `user` WHERE lower(`email`) = lower(?)', [email])) {
      throw validationError('Email già registrata', 'email');
    }

    const others = await this.db.query<{ password: string }>('SELECT `password` FROM `user`');
    const role = others.some((u) => isHashFormat(u.password)) ? 'user' : 'admin';

    const res = await this.db.execute(
      'INSERT INTO `user` (`username`,`fullname`,`email`,`password`,`role`) VALUES (?,?,?,?,?)',
      [username, fullname, email, await hashPassword(password), role],
    );
    const user = (await this.userById(res.lastInsertId)) as UserRow;
    this.session.setUser(user.id);
    return toPublic(user);
  }

  async login(input: LoginInput): Promise<PublicUser> {
    const identifier = String(input.identifier ?? '').trim();
    const password = String(input.password ?? '');
    if (!identifier || !password) throw validationError('Inserisci nome utente e password');

    const key = identifier.toLowerCase();
    this.throttle.check(key);

    const user = await this.db.queryOne<UserRow>(
      'SELECT `id`,`username`,`fullname`,`email`,`password`,`role` FROM `user` WHERE lower(`username`) = lower(?) OR lower(`email`) = lower(?) ORDER BY (lower(`username`) = lower(?)) DESC',
      [identifier, identifier, identifier],
    );

    if (!user) {
      await verifyPassword(password, await getDummyHash()); // stesso tempo di una verifica vera
      this.throttle.fail(key);
      throw new DomainError('AUTH', GENERIC_LOGIN_ERROR);
    }
    if (!isHashFormat(user.password)) {
      throw new DomainError('AUTH', 'Questo account non ha ancora una password: usa «Imposta password» nella pagina di accesso');
    }
    if (!(await verifyPassword(password, user.password))) {
      this.throttle.fail(key);
      throw new DomainError('AUTH', GENERIC_LOGIN_ERROR);
    }

    this.throttle.success(key);
    this.session.setUser(user.id);
    if (input.remember) await this.rememberCurrentUser(user.id);
    return toPublic(user);
  }

  /**
   * Imposta la password di un account senza password utilizzabile (database di versioni
   * precedenti o importato da MySQL) e lo connette. I dati dell'account restano suoi.
   */
  async claimAccount(input: ClaimInput): Promise<PublicUser> {
    const user = await this.userById(Number(input.userId));
    if (!user) throw notFoundError('Account non trovato');
    if (isHashFormat(user.password)) throw new DomainError('AUTH', 'Questo account è già protetto da una password');

    const errors = validatePasswordPair(String(input.password ?? ''), String(input.confirmPassword ?? ''), user.username);
    if (errors.length > 0) throw validationError(errors[0].message, errors[0].field);

    await this.db.execute('UPDATE `user` SET `password` = ?, `modifiedAt` = ? WHERE `id` = ?', [
      await hashPassword(String(input.password)), nowSql(this.now()), user.id,
    ]);
    this.session.setUser(user.id);
    if (input.remember) await this.rememberCurrentUser(user.id);
    return toPublic((await this.userById(user.id)) as UserRow);
  }

  async logout(): Promise<void> {
    await this.forgetRemembered();
    this.session.clear();
  }

  /** Connette direttamente un utente (accesso automatico di sviluppo/test). */
  async loginAs(userId: number): Promise<void> {
    if (!(await this.userById(userId))) throw notFoundError('Utente non trovato');
    this.session.setUser(userId);
  }

  /** All'avvio: se c'è una sessione «Resta connesso» ancora valida, connette l'utente. */
  async restoreSession(): Promise<PublicUser | null> {
    const token = this.secrets.load();
    if (!token) return null;
    const row = await this.db.queryOne<{ id: number; userID: number; lastUsedAt: string }>(
      'SELECT `id`,`userID`,`lastUsedAt` FROM `auth_session` WHERE `tokenHash` = ?',
      [hashToken(token)],
    );
    const user = row ? await this.userById(row.userID) : undefined;
    const lastUsed = row ? Date.parse(`${row.lastUsedAt.replace(' ', 'T')}Z`) : 0;
    const expired = this.now().getTime() - lastUsed > this.rememberDays * 86_400_000;
    if (!row || !user || expired || !isHashFormat(user.password)) {
      if (row) await this.db.execute('DELETE FROM `auth_session` WHERE `id` = ?', [row.id]);
      this.secrets.clear();
      return null;
    }
    await this.db.execute('UPDATE `auth_session` SET `lastUsedAt` = ? WHERE `id` = ?', [nowSql(this.now()), row.id]);
    this.session.setUser(user.id);
    return toPublic(user);
  }

  /** Dopo un'importazione che può aver sostituito gli utenti: se quello connesso non esiste più, si esce. */
  async revalidateSession(): Promise<void> {
    const id = this.session.getUserIdOrNull();
    if (id === null) return;
    if (!(await this.userById(id))) {
      await this.forgetRemembered();
      this.session.clear();
    }
  }

  private async rememberCurrentUser(userId: number): Promise<void> {
    if (!this.secrets.isAvailable()) return; // l'interfaccia disattiva già la casella in questo caso
    await this.forgetRemembered();
    const token = newToken();
    await this.db.execute('INSERT INTO `auth_session` (`userID`,`tokenHash`,`createdAt`,`lastUsedAt`) VALUES (?,?,?,?)', [
      userId, hashToken(token), nowSql(this.now()), nowSql(this.now()),
    ]);
    this.secrets.save(token);
  }

  private async forgetRemembered(): Promise<void> {
    const token = this.secrets.load();
    if (token) await this.db.execute('DELETE FROM `auth_session` WHERE `tokenHash` = ?', [hashToken(token)]);
    this.secrets.clear();
  }
}
