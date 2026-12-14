import { describe, expect, it } from 'vitest';
import {
  validateEmail, validateFullname, validatePassword, validatePasswordPair, validateRegistration, validateUsername,
} from '../src/shared/authValidation';

describe('validazione registrazione (F20)', () => {
  it('nome utente: 3-50 caratteri, solo lettere, numeri, punto, trattino, underscore', () => {
    expect(validateUsername('mario.rossi-1_x')).toBeNull();
    expect(validateUsername('  ab ')).toMatch(/da 3 a 50/);
    expect(validateUsername('x'.repeat(51))).toMatch(/da 3 a 50/);
    expect(validateUsername('mario rossi')).toMatch(/solo lettere/);
    expect(validateUsername('mario@rossi')).toMatch(/solo lettere/);
    expect(validateUsername('marìo')).toMatch(/solo lettere/);
  });

  it('nome completo', () => {
    expect(validateFullname('Mario Rossi')).toBeNull();
    expect(validateFullname(' a ')).toMatch(/nome completo/);
    expect(validateFullname('x'.repeat(101))).toMatch(/100/);
  });

  it('email', () => {
    expect(validateEmail('mario@esempio.it')).toBeNull();
    expect(validateEmail(' mario@esempio.it ')).toBeNull();
    for (const bad of ['', 'mario', 'mario@', '@esempio.it', 'mario@esempio', 'ma rio@esempio.it', 'a@b.c']) {
      expect(validateEmail(bad), bad).not.toBeNull();
    }
  });

  it('password: lunghezza, lettera e numero, diversa dal nome utente', () => {
    expect(validatePassword('Segreta123')).toBeNull();
    expect(validatePassword('corta1')).toMatch(/almeno 8/);
    expect(validatePassword('x1'.repeat(65))).toMatch(/al massimo 128/);
    expect(validatePassword('soloLettere')).toMatch(/lettera e un numero/);
    expect(validatePassword('12345678')).toMatch(/lettera e un numero/);
    expect(validatePassword('Mario1234', 'mario1234')).toMatch(/coincidere/);
    expect(validatePassword('  spazi 12  ')).toBeNull(); // gli spazi contano e non si tolgono
  });

  it('coppia password/conferma', () => {
    expect(validatePasswordPair('Segreta123', 'Segreta123')).toEqual([]);
    expect(validatePasswordPair('Segreta123', 'Segreta124')).toEqual([{ field: 'confirmPassword', message: 'Le due password non coincidono' }]);
    expect(validatePasswordPair('corta', 'corta')[0].field).toBe('password');
  });

  it('registrazione: restituisce tutti gli errori con il campo', () => {
    const errors = validateRegistration({ username: 'a', fullname: '', email: 'x', password: 'corta', confirmPassword: 'altra' });
    expect(errors.map((e) => e.field)).toEqual(['username', 'fullname', 'email', 'password']);
    expect(validateRegistration({ username: 'mario', fullname: 'Mario R', email: 'm@e.it', password: 'Segreta123', confirmPassword: 'Segreta123' })).toEqual([]);
  });
});
