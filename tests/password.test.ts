import { describe, expect, it } from 'vitest';
import { getDummyHash, hashPassword, hashToken, isHashFormat, newToken, verifyPassword } from '../src/main/auth/password';

describe('password (scrypt)', () => {
  it('hash nel formato previsto, diverso a ogni chiamata (sale casuale)', async () => {
    const a = await hashPassword('Segreta123');
    const b = await hashPassword('Segreta123');
    expect(a).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain('Segreta123');
    expect(isHashFormat(a)).toBe(true);
  });

  it('verifica corretta e rifiuto di password sbagliate', async () => {
    const h = await hashPassword('Segreta123');
    expect(await verifyPassword('Segreta123', h)).toBe(true);
    expect(await verifyPassword('segreta123', h)).toBe(false);
    expect(await verifyPassword('', h)).toBe(false);
  });

  it('gli spazi contano; caratteri Unicode equivalenti (NFC/NFD) sono accettati allo stesso modo', async () => {
    const h = await hashPassword(' con spazi 9 ');
    expect(await verifyPassword('con spazi 9', h)).toBe(false);
    expect(await verifyPassword(' con spazi 9 ', h)).toBe(true);
    const accented = await hashPassword('perché9ok');
    expect(await verifyPassword('perche\u0301' + '9ok', accented)).toBe(true);
  });

  it('valori salvati non riconosciuti non verificano mai (vuoto, testo semplice, bcrypt di altre app)', async () => {
    for (const stored of ['', 'password123', '$2y$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234', 'scrypt$x$y$z$a$b']) {
      expect(isHashFormat(stored)).toBe(false);
      expect(await verifyPassword('password123', stored)).toBe(false);
    }
    expect(isHashFormat(null)).toBe(false);
    expect(isHashFormat(undefined)).toBe(false);
  });

  it('un hash manomesso non verifica e non solleva errori', async () => {
    const h = await hashPassword('Segreta123');
    const parts = h.split('$');
    parts[5] = Buffer.from('x'.repeat(64)).toString('base64');
    expect(await verifyPassword('Segreta123', parts.join('$'))).toBe(false);
  });

  it('hash fittizio e token', async () => {
    expect(isHashFormat(await getDummyHash())).toBe(true);
    const t = newToken();
    expect(t.length).toBeGreaterThanOrEqual(40);
    expect(newToken()).not.toBe(t);
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).toBe(hashToken(t));
  });
});
