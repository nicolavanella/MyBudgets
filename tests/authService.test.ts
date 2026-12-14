import { beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../src/main/auth/authService';
import { hashPassword, isHashFormat } from '../src/main/auth/password';
import { MemorySecretStore, UnavailableSecretStore, type SecretStore } from '../src/main/auth/secretStore';
import { runMigrations } from '../src/main/db/migrate';
import { SQLITE_MIGRATIONS } from '../src/main/db/schema';
import { SqliteDatabase } from '../src/main/db/sqliteDatabase';
import { SessionUserContext } from '../src/main/userContext';

const NEW_USER = { username: 'mario', fullname: 'Mario Rossi', email: 'mario@esempio.it', password: 'Segreta123', confirmPassword: 'Segreta123' };

let db: SqliteDatabase;
let session: SessionUserContext;
let secrets: MemorySecretStore;
let clock: number;
let auth: AuthService;

const build = (store: SecretStore = secrets) =>
  new AuthService({ db, session, secrets: store, now: () => new Date(clock) });

beforeEach(async () => {
  db = SqliteDatabase.open(':memory:');
  await runMigrations(db, SQLITE_MIGRATIONS);
  session = new SessionUserContext();
  secrets = new MemorySecretStore();
  clock = Date.parse('2026-11-09T10:00:00Z');
  auth = build();
});

const addLegacy = async (id: number, username: string, password: string) =>
  db.execute('INSERT INTO `user` (`id`,`username`,`fullname`,`email`,`password`,`role`) VALUES (?,?,?,?,?,?)', [id, username, username, `${username}@localhost`, password, 'admin']);

describe('registrazione (F20)', () => {
  it('il primo account diventa amministratore, è connesso e la password è cifrata', async () => {
    const user = await auth.register(NEW_USER);
    expect(user).toMatchObject({ username: 'mario', fullname: 'Mario Rossi', email: 'mario@esempio.it', role: 'admin' });
    expect(user).not.toHaveProperty('password');
    expect(session.getCurrentUserId()).toBe(user.id);
    const row = await db.queryOne<{ password: string }>('SELECT password FROM user WHERE id = ?', [user.id]);
    expect(isHashFormat(row!.password)).toBe(true);
    expect(row!.password).not.toContain('Segreta123');
  });

  it('i successivi sono utenti normali (dopo il logout si può registrare un altro)', async () => {
    await auth.register(NEW_USER);
    await expect(auth.register({ ...NEW_USER, username: 'luigi', email: 'l@e.it' })).rejects.toThrow(/già connesso/);
    await auth.logout();
    const luigi = await auth.register({ ...NEW_USER, username: 'luigi', email: 'luigi@esempio.it' });
    expect(luigi.role).toBe('user');
  });

  it('con solo account senza password (legacy) il nuovo account diventa amministratore', async () => {
    await addLegacy(3, 'utente3', '');
    expect((await auth.register(NEW_USER)).role).toBe('admin');
  });

  it('rifiuta dati non validi indicando il campo', async () => {
    await expect(auth.register({ ...NEW_USER, username: 'a' })).rejects.toMatchObject({ code: 'VALIDATION', field: 'username' });
    await expect(auth.register({ ...NEW_USER, email: 'boh' })).rejects.toMatchObject({ field: 'email' });
    await expect(auth.register({ ...NEW_USER, password: 'corta', confirmPassword: 'corta' })).rejects.toMatchObject({ field: 'password' });
    await expect(auth.register({ ...NEW_USER, confirmPassword: 'Diversa123' })).rejects.toMatchObject({ field: 'confirmPassword' });
    expect(await db.query('SELECT * FROM user')).toHaveLength(0);
    expect(session.getUserIdOrNull()).toBeNull();
  });

  it('nome utente ed email sono univoci senza distinguere maiuscole/minuscole', async () => {
    await auth.register(NEW_USER);
    await auth.logout();
    await expect(auth.register({ ...NEW_USER, username: 'MARIO', email: 'altra@esempio.it' })).rejects.toMatchObject({ field: 'username', message: 'Nome utente già in uso' });
    await expect(auth.register({ ...NEW_USER, username: 'altro', email: 'MARIO@ESEMPIO.IT' })).rejects.toMatchObject({ field: 'email', message: 'Email già registrata' });
  });

  it('toglie gli spazi attorno a nome, email e nome utente ma non alla password', async () => {
    const u = await auth.register({ ...NEW_USER, username: ' mario ', fullname: ' Mario  ', email: ' mario@esempio.it ', password: ' Segreta123 ', confirmPassword: ' Segreta123 ' });
    expect(u).toMatchObject({ username: 'mario', fullname: 'Mario', email: 'mario@esempio.it' });
    await auth.logout();
    await expect(auth.login({ identifier: 'mario', password: 'Segreta123' })).rejects.toMatchObject({ code: 'AUTH' });
    await expect(auth.login({ identifier: 'mario', password: ' Segreta123 ' })).resolves.toBeDefined();
  });
});

describe('accesso e uscita (F20)', () => {
  beforeEach(async () => {
    await auth.register(NEW_USER);
    await auth.logout();
  });

  it('login con nome utente o con email (senza distinguere maiuscole)', async () => {
    expect((await auth.login({ identifier: 'mario', password: 'Segreta123' })).username).toBe('mario');
    await auth.logout();
    expect((await auth.login({ identifier: 'MARIO@Esempio.it', password: 'Segreta123' })).username).toBe('mario');
    expect(session.getCurrentUserId()).toBeGreaterThan(0);
  });

  it('credenziali sbagliate: errore generico identico per utente inesistente e password errata', async () => {
    const wrongPassword = await auth.login({ identifier: 'mario', password: 'Sbagliata1' }).catch((e) => e);
    const unknownUser = await auth.login({ identifier: 'nessuno', password: 'Sbagliata1' }).catch((e) => e);
    expect(wrongPassword).toMatchObject({ code: 'AUTH', message: 'Nome utente o password non corretti' });
    expect(unknownUser.message).toBe(wrongPassword.message);
    expect(session.getUserIdOrNull()).toBeNull();
  });

  it('campi vuoti', async () => {
    await expect(auth.login({ identifier: '', password: 'x' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(auth.login({ identifier: 'mario', password: '' })).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('logout: l\'utente non è più connesso e getState lo riflette', async () => {
    await auth.login({ identifier: 'mario', password: 'Segreta123' });
    expect((await auth.getState()).authenticated).toBe(true);
    await auth.logout();
    expect(session.getUserIdOrNull()).toBeNull();
    expect(await auth.getState()).toMatchObject({ authenticated: false, user: null, hasUsers: true });
  });

  it('dopo 5 errori di fila blocca per 30 s, poi raddoppia; il successo azzera', async () => {
    for (let i = 0; i < 5; i++) await auth.login({ identifier: 'mario', password: 'Sbagliata1' }).catch(() => undefined);
    // anche la password giusta è rifiutata durante il blocco
    await expect(auth.login({ identifier: 'mario', password: 'Segreta123' })).rejects.toThrow(/Riprova tra 30 secondi/);
    clock += 31_000;
    await expect(auth.login({ identifier: 'mario', password: 'Sbagliata1' })).rejects.toThrow(/non corretti/); // 6° errore
    await expect(auth.login({ identifier: 'mario', password: 'Segreta123' })).rejects.toThrow(/Riprova tra 60 secondi/);
    clock += 61_000;
    await expect(auth.login({ identifier: 'mario', password: 'Segreta123' })).resolves.toBeDefined();
    await auth.logout();
    // contatore azzerato: servono di nuovo 5 errori per bloccare
    for (let i = 0; i < 4; i++) await auth.login({ identifier: 'mario', password: 'Sbagliata1' }).catch(() => undefined);
    await expect(auth.login({ identifier: 'mario', password: 'Segreta123' })).resolves.toBeDefined();
  });

  it('il blocco riguarda solo l\'identificativo che ha sbagliato', async () => {
    await auth.register({ ...NEW_USER, username: 'luigi', email: 'luigi@esempio.it' });
    await auth.logout();
    for (let i = 0; i < 5; i++) await auth.login({ identifier: 'mario', password: 'Sbagliata1' }).catch(() => undefined);
    await expect(auth.login({ identifier: 'luigi', password: 'Segreta123' })).resolves.toBeDefined();
  });
});

describe('account esistenti senza password (database precedenti) (F20)', () => {
  it('sono elencati come «reclamabili» e il login spiega come procedere', async () => {
    await addLegacy(3, 'utente3', '');
    await addLegacy(4, 'vecchio', 'password-in-chiaro');
    await addLegacy(5, 'bcrypt', '$2y$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234');
    const state = await auth.getState();
    expect(state.claimable.map((c) => c.username)).toEqual(['utente3', 'vecchio', 'bcrypt']);
    expect(state.hasUsers).toBe(true);
    await expect(auth.login({ identifier: 'utente3', password: 'qualsiasi1' })).rejects.toThrow(/Imposta password/);
    // la password in chiaro salvata NON permette di entrare
    await expect(auth.login({ identifier: 'vecchio', password: 'password-in-chiaro' })).rejects.toThrow(/Imposta password/);
  });

  it('claimAccount imposta la password, connette l\'utente e i dati restano suoi', async () => {
    await addLegacy(3, 'utente3', '');
    await db.execute('INSERT INTO `account` (`userID`,`name`,`currency`) VALUES (3, ?, ?)', ['Conto storico', 'EUR']);
    const user = await auth.claimAccount({ userId: 3, password: 'Nuova1234', confirmPassword: 'Nuova1234' });
    expect(user).toMatchObject({ id: 3, username: 'utente3' });
    expect(session.getCurrentUserId()).toBe(3);
    expect((await auth.getState()).claimable).toEqual([]);
    expect(await db.query('SELECT name FROM account WHERE userID = 3')).toHaveLength(1);
    await auth.logout();
    await expect(auth.login({ identifier: 'utente3', password: 'Nuova1234' })).resolves.toMatchObject({ id: 3 });
  });

  it('claimAccount valida la password e rifiuta account già protetti o inesistenti', async () => {
    await addLegacy(3, 'utente3', '');
    await expect(auth.claimAccount({ userId: 3, password: 'corta', confirmPassword: 'corta' })).rejects.toMatchObject({ field: 'password' });
    await expect(auth.claimAccount({ userId: 3, password: 'Nuova1234', confirmPassword: 'Altra12345' })).rejects.toMatchObject({ field: 'confirmPassword' });
    await expect(auth.claimAccount({ userId: 3, password: 'utente3', confirmPassword: 'utente3' })).rejects.toMatchObject({ field: 'password' });
    await expect(auth.claimAccount({ userId: 99, password: 'Nuova1234', confirmPassword: 'Nuova1234' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await db.execute('UPDATE user SET password = ? WHERE id = 3', [await hashPassword('Gia1234567')]);
    await expect(auth.claimAccount({ userId: 3, password: 'Nuova1234', confirmPassword: 'Nuova1234' })).rejects.toThrow(/già protetto/);
    expect(session.getUserIdOrNull()).toBeNull();
  });
});

describe('«Resta connesso» (F20)', () => {
  beforeEach(async () => {
    await auth.register(NEW_USER);
    await auth.logout();
  });

  it('senza la casella non si ricorda nulla', async () => {
    await auth.login({ identifier: 'mario', password: 'Segreta123' });
    expect(await secrets.load()).toBeNull();
    expect(await build().restoreSession()).toBeNull();
  });

  it('con la casella il riavvio ripristina la sessione; il token non è nel database', async () => {
    await auth.login({ identifier: 'mario', password: 'Segreta123', remember: true });
    const token = (await secrets.load())!;
    expect(token).toBeTruthy();
    const rows = await db.query<{ tokenHash: string }>('SELECT tokenHash FROM auth_session');
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).not.toBe(token);

    // «riavvio»: nuova sessione e nuovo servizio, stesso database e stesso archivio segreto
    const session2 = new SessionUserContext();
    const auth2 = new AuthService({ db, session: session2, secrets, now: () => new Date(clock + 3600_000) });
    const restored = await auth2.restoreSession();
    expect(restored).toMatchObject({ username: 'mario' });
    expect(session2.getCurrentUserId()).toBe(restored!.id);
  });

  it('la sessione scade dopo 30 giorni dall\'ultimo uso e viene eliminata', async () => {
    await auth.login({ identifier: 'mario', password: 'Segreta123', remember: true });
    const session2 = new SessionUserContext();
    const late = new AuthService({ db, session: session2, secrets, now: () => new Date(clock + 31 * 86_400_000) });
    expect(await late.restoreSession()).toBeNull();
    expect(session2.getUserIdOrNull()).toBeNull();
    expect(await db.query('SELECT * FROM auth_session')).toHaveLength(0);
    expect(await secrets.load()).toBeNull();
  });

  it('l\'uso rinnova la scadenza', async () => {
    await auth.login({ identifier: 'mario', password: 'Segreta123', remember: true });
    const day = 86_400_000;
    const a2 = new AuthService({ db, session: new SessionUserContext(), secrets, now: () => new Date(clock + 20 * day) });
    expect(await a2.restoreSession()).not.toBeNull();
    const a3 = new AuthService({ db, session: new SessionUserContext(), secrets, now: () => new Date(clock + 40 * day) }); // 20 gg dopo l'ultimo uso
    expect(await a3.restoreSession()).not.toBeNull();
  });

  it('il logout cancella sessione e token', async () => {
    await auth.login({ identifier: 'mario', password: 'Segreta123', remember: true });
    await auth.logout();
    expect(await secrets.load()).toBeNull();
    expect(await db.query('SELECT * FROM auth_session')).toHaveLength(0);
    expect(await build().restoreSession()).toBeNull();
  });

  it('un nuovo «Resta connesso» sostituisce il precedente (una sola sessione per computer)', async () => {
    await auth.login({ identifier: 'mario', password: 'Segreta123', remember: true });
    await auth.logout();
    await auth.login({ identifier: 'mario', password: 'Segreta123', remember: true });
    expect(await db.query('SELECT * FROM auth_session')).toHaveLength(1);
  });

  it('un token sconosciuto o un utente eliminato non ripristinano nulla', async () => {
    await secrets.save('token-inventato');
    expect(await build().restoreSession()).toBeNull();
    expect(await secrets.load()).toBeNull();
  });

  it('con cifratura non disponibile «Resta connesso» è disattivato e ignorato', async () => {
    const noSecrets = build(new UnavailableSecretStore());
    expect((await noSecrets.getState()).rememberAvailable).toBe(false);
    await noSecrets.login({ identifier: 'mario', password: 'Segreta123', remember: true });
    expect(await db.query('SELECT * FROM auth_session')).toHaveLength(0);
    expect((await auth.getState()).rememberAvailable).toBe(true);
  });

  it('revalidateSession: se l\'utente connesso non esiste più (import) si esce e si dimentica la sessione', async () => {
    await auth.login({ identifier: 'mario', password: 'Segreta123', remember: true });
    await auth.revalidateSession();
    expect(session.getUserIdOrNull()).not.toBeNull(); // utente ancora presente: nulla cambia
    await db.execute('PRAGMA foreign_keys = OFF');
    await db.execute('DELETE FROM user');
    await auth.revalidateSession();
    expect(session.getUserIdOrNull()).toBeNull();
    expect(await secrets.load()).toBeNull();
    expect((await auth.getState()).authenticated).toBe(false);
  });

  it('loginAs (accesso automatico di sviluppo) richiede un utente esistente', async () => {
    await expect(auth.loginAs(999)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const id = (await db.queryOne<{ id: number }>('SELECT id FROM user'))!.id;
    await auth.loginAs(id);
    expect(session.getCurrentUserId()).toBe(id);
  });
});


describe('profilo utente (F24)', () => {
  beforeEach(async () => {
    await auth.register(NEW_USER); // mario, connesso
  });

  it('modifica nome utente, nome completo ed email (con spazi tolti) e restituisce l\'utente aggiornato', async () => {
    const u = await auth.updateProfile({ username: ' mario.rossi ', fullname: ' Mario Rossi Jr ', email: ' mr@esempio.it ' });
    expect(u).toMatchObject({ username: 'mario.rossi', fullname: 'Mario Rossi Jr', email: 'mr@esempio.it', role: 'admin' });
    expect(u).not.toHaveProperty('password');
    expect((await auth.getState()).user).toMatchObject({ username: 'mario.rossi' });
  });

  it('dopo il cambio si accede con il nuovo nome utente o con la nuova email, non più con i vecchi', async () => {
    await auth.updateProfile({ username: 'mrossi', fullname: 'Mario Rossi', email: 'nuova@esempio.it' });
    await auth.logout();
    await expect(auth.login({ identifier: 'mario', password: 'Segreta123' })).rejects.toMatchObject({ code: 'AUTH' });
    await expect(auth.login({ identifier: 'mario@esempio.it', password: 'Segreta123' })).rejects.toMatchObject({ code: 'AUTH' });
    expect((await auth.login({ identifier: 'mrossi', password: 'Segreta123' })).username).toBe('mrossi');
    await auth.logout();
    expect((await auth.login({ identifier: 'NUOVA@esempio.it', password: 'Segreta123' })).username).toBe('mrossi');
  });

  it('può cambiare solo le maiuscole del proprio nome utente o tenere la propria email', async () => {
    const u = await auth.updateProfile({ username: 'MARIO', fullname: 'Mario Rossi', email: 'MARIO@esempio.it' });
    expect(u).toMatchObject({ username: 'MARIO', email: 'MARIO@esempio.it' });
  });

  it('rifiuta nome utente o email già usati da ALTRI utenti (senza distinguere maiuscole)', async () => {
    await auth.logout();
    await auth.register({ ...NEW_USER, username: 'luigi', email: 'luigi@esempio.it' });
    await expect(auth.updateProfile({ username: 'MARIO', fullname: 'Luigi', email: 'luigi@esempio.it' })).rejects.toMatchObject({ field: 'username', message: 'Nome utente già in uso' });
    await expect(auth.updateProfile({ username: 'luigi', fullname: 'Luigi', email: 'Mario@Esempio.it' })).rejects.toMatchObject({ field: 'email', message: 'Email già registrata' });
    expect((await auth.getState()).user!.username).toBe('luigi'); // invariato
  });

  it('applica le stesse validazioni della registrazione, indicando il campo', async () => {
    await expect(auth.updateProfile({ username: 'a', fullname: 'Mario', email: 'm@e.it' })).rejects.toMatchObject({ code: 'VALIDATION', field: 'username' });
    await expect(auth.updateProfile({ username: 'mario', fullname: ' ', email: 'm@e.it' })).rejects.toMatchObject({ field: 'fullname' });
    await expect(auth.updateProfile({ username: 'mario', fullname: 'Mario', email: 'boh' })).rejects.toMatchObject({ field: 'email' });
  });

  it('richiede di essere connessi', async () => {
    await auth.logout();
    await expect(auth.updateProfile({ username: 'mario', fullname: 'Mario', email: 'm@e.it' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(auth.changePassword({ currentPassword: 'a', newPassword: 'b', confirmPassword: 'b' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});

describe('cambio password (F24)', () => {
  const change = (current: string, next: string, confirm = next) => auth.changePassword({ currentPassword: current, newPassword: next, confirmPassword: confirm });
  beforeEach(async () => {
    await auth.register(NEW_USER);
  });

  it('con la password attuale giusta cambia la password: la vecchia non vale più, la nuova sì', async () => {
    await change('Segreta123', 'Nuovissima456');
    expect(session.getUserIdOrNull()).not.toBeNull(); // la sessione corrente continua
    await auth.logout();
    await expect(auth.login({ identifier: 'mario', password: 'Segreta123' })).rejects.toMatchObject({ code: 'AUTH' });
    expect((await auth.login({ identifier: 'mario', password: 'Nuovissima456' })).username).toBe('mario');
    const row = await db.queryOne<{ password: string }>('SELECT password FROM user WHERE username = ?', ['mario']);
    expect(isHashFormat(row!.password)).toBe(true);
  });

  it('password attuale sbagliata: rifiutata, nulla cambia', async () => {
    await expect(change('Sbagliata1', 'Nuovissima456')).rejects.toMatchObject({ code: 'AUTH', message: 'La password attuale non è corretta' });
    await auth.logout();
    expect((await auth.login({ identifier: 'mario', password: 'Segreta123' })).username).toBe('mario');
  });

  it('i tentativi con la password attuale sbagliata vengono rallentati come al login', async () => {
    for (let i = 0; i < 5; i++) await change('Sbagliata1', 'Nuovissima456').catch(() => undefined);
    await expect(change('Segreta123', 'Nuovissima456')).rejects.toThrow(/Riprova tra 30 secondi/);
    clock += 31_000;
    await expect(change('Segreta123', 'Nuovissima456')).resolves.toBeUndefined();
  });

  it('valida la nuova password: regole, conferma, diversa dall\'attuale e dal nome utente', async () => {
    await expect(change('Segreta123', 'corta1')).rejects.toMatchObject({ field: 'password', message: expect.stringContaining('almeno 8') });
    await expect(change('Segreta123', 'soloLettere')).rejects.toMatchObject({ field: 'password' });
    await expect(change('Segreta123', 'Nuovissima456', 'Diversa4567')).rejects.toMatchObject({ field: 'confirmPassword' });
    await expect(change('Segreta123', 'Segreta123')).rejects.toMatchObject({ field: 'password', message: expect.stringContaining('diversa') });
    await expect(change('Segreta123', 'mario')).rejects.toMatchObject({ field: 'password' });
  });

  it('invalida le sessioni «Resta connesso» dell\'utente (e il token su questo computer), non quelle degli altri', async () => {
    await auth.logout();
    await auth.login({ identifier: 'mario', password: 'Segreta123', remember: true });
    await db.execute("INSERT INTO `user` (`id`,`username`,`fullname`,`email`,`password`,`role`) VALUES (50,'altro','Altro','a@e.it','x','user')");
    await db.execute("INSERT INTO `auth_session` (`userID`,`tokenHash`) VALUES (50, 'hash-di-un-altro')");
    expect(await secrets.load()).toBeTruthy();

    await change('Segreta123', 'Nuovissima456');
    expect(await secrets.load()).toBeNull();
    expect(await db.query('SELECT userID FROM auth_session')).toEqual([{ userID: 50 }]); // solo quella di un altro utente resta
    expect(await build().restoreSession()).toBeNull();
    expect(session.getUserIdOrNull()).not.toBeNull(); // la sessione in corso continua
  });

  it('non tocca il token salvato se appartiene a un altro utente', async () => {
    await db.execute("INSERT INTO `user` (`id`,`username`,`fullname`,`email`,`password`,`role`) VALUES (50,'altro','Altro','a@e.it','x','user')");
    // token ricordato per l'utente 50 (altro utente) sullo stesso computer
    const { hashToken } = await import('../src/main/auth/password');
    await db.execute("INSERT INTO `auth_session` (`userID`,`tokenHash`) VALUES (50, ?)", [hashToken('token-altro')]);
    await secrets.save('token-altro');
    await change('Segreta123', 'Nuovissima456');
    expect(await secrets.load()).toBe('token-altro');
  });
});

describe('amministratore nello stato di accesso (F25)', () => {
  it('il primo account è amministratore, i successivi no', async () => {
    expect((await auth.getState()).isAdmin).toBe(false); // nessuno connesso
    await auth.register(NEW_USER);
    expect((await auth.getState()).isAdmin).toBe(true);
    await auth.logout();
    await auth.register({ ...NEW_USER, username: 'luigi', email: 'luigi@esempio.it' });
    expect((await auth.getState()).isAdmin).toBe(false);
  });
});
