/**
 * Regole di validazione di registrazione e password, condivise tra interfaccia
 * (feedback immediato) e processo principale (controllo vero, che non si può aggirare).
 */

export interface FieldError {
  field: 'username' | 'fullname' | 'email' | 'password' | 'confirmPassword';
  message: string;
}

export const USERNAME_RE = /^[A-Za-z0-9._-]{3,50}$/;
// Controllo volutamente semplice: una forma «qualcosa@dominio.tld» senza spazi.
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export function validateUsername(value: string): string | null {
  const v = value.trim();
  if (v.length < 3 || v.length > 50) return 'Il nome utente deve avere da 3 a 50 caratteri';
  if (!USERNAME_RE.test(v)) return 'Il nome utente può contenere solo lettere, numeri, punto, trattino e underscore';
  return null;
}

export function validateFullname(value: string): string | null {
  const v = value.trim();
  if (v.length < 2) return 'Inserisci il nome completo';
  if (v.length > 100) return 'Il nome completo può avere al massimo 100 caratteri';
  return null;
}

export function validateEmail(value: string): string | null {
  const v = value.trim();
  if (v.length === 0) return 'Inserisci l\'email';
  if (v.length > 100 || !EMAIL_RE.test(v)) return 'Email non valida';
  return null;
}

/** La password non viene mai «ripulita» (niente trim): gli spazi fanno parte della password. */
export function validatePassword(password: string, username?: string): string | null {
  if (password.length < PASSWORD_MIN) return `La password deve avere almeno ${PASSWORD_MIN} caratteri`;
  if (password.length > PASSWORD_MAX) return `La password può avere al massimo ${PASSWORD_MAX} caratteri`;
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'La password deve contenere almeno una lettera e un numero';
  if (username && password.toLowerCase() === username.trim().toLowerCase()) return 'La password non può coincidere con il nome utente';
  return null;
}

/** Controlla password e conferma (usato anche per «Imposta password»). */
export function validatePasswordPair(password: string, confirm: string, username?: string): FieldError[] {
  const errors: FieldError[] = [];
  const problem = validatePassword(password, username);
  if (problem) errors.push({ field: 'password', message: problem });
  else if (password !== confirm) errors.push({ field: 'confirmPassword', message: 'Le due password non coincidono' });
  return errors;
}

export function validateRegistration(input: {
  username: string; fullname: string; email: string; password: string; confirmPassword: string;
}): FieldError[] {
  const errors: FieldError[] = [];
  const add = (field: FieldError['field'], message: string | null) => { if (message) errors.push({ field, message }); };
  add('username', validateUsername(input.username));
  add('fullname', validateFullname(input.fullname));
  add('email', validateEmail(input.email));
  errors.push(...validatePasswordPair(input.password, input.confirmPassword, input.username));
  return errors;
}
