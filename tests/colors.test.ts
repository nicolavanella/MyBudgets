import { describe, expect, it } from 'vitest';
import {
  categoryBaseColor, darken, DEFAULT_TYPE_COLORS, isHexColor, NEUTRAL_COLOR, priorityColor, shadesOf, typeColors,
} from '../src/renderer/lib/colors';
import type { Lookups } from '../src/shared/types';

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('colori dei grafici (F27)', () => {
  it('riconosce solo i colori #RRGGBB', () => {
    for (const ok of ['#198754', '#AABBCC', '#aabbcc']) expect(isHexColor(ok)).toBe(true);
    for (const bad of ['198754', '#12345', '#1234567', 'red', '#GG0000', '', null, undefined, 5]) expect(isHexColor(bad), String(bad)).toBe(false);
  });

  it('colore di ogni tipo: quello del primo gruppo con un colore valido, altrimenti il predefinito', () => {
    const groups = [
      { type: 'INCOME', color: '#112233' },
      { type: 'INCOME', color: '#445566' }, // un secondo gruppo dello stesso tipo non conta
      { type: 'EXPENSE', color: null },
      { type: 'SAVING', color: 'blu' }, // non valido
      { type: 'INVESTMENT', color: '#ffc107' },
      { type: 'ANY', color: '#000000' }, // i gruppi generici non colorano nessuna serie
    ];
    expect(typeColors(groups)).toEqual({ INCOME: '#112233', EXPENSE: DEFAULT_TYPE_COLORS.EXPENSE, SAVING: DEFAULT_TYPE_COLORS.SAVING, INVESTMENT: '#ffc107' });
    expect(typeColors([])).toEqual(DEFAULT_TYPE_COLORS);
  });

  it('se il primo gruppo del tipo non ha colore si usa il successivo che ce l\'ha', () => {
    expect(typeColors([{ type: 'EXPENSE', color: null }, { type: 'EXPENSE', color: '#abcdef' }]).EXPENSE).toBe('#abcdef');
  });

  it('colore di una categoria: quello del suo gruppo, con ripiego sul tipo e poi sul grigio', () => {
    const lookups = {
      categories: [
        { id: 1, name: 'a', groupID: 1, groupName: 'G1', groupType: 'EXPENSE', groupColor: '#123456', priority: 0 },
        { id: 2, name: 'b', groupID: 2, groupName: 'G2', groupType: 'INCOME', groupColor: null, priority: 0 },
        { id: 3, name: 'c', groupID: 3, groupName: 'G3', groupType: 'ANY', groupColor: 'xx', priority: 0 },
      ],
    } as unknown as Lookups;
    expect(categoryBaseColor(lookups, 1)).toBe('#123456');
    expect(categoryBaseColor(lookups, 2)).toBe(DEFAULT_TYPE_COLORS.INCOME);
    expect(categoryBaseColor(lookups, 3)).toBe(NEUTRAL_COLOR);
    expect(categoryBaseColor(lookups, 99)).toBe(NEUTRAL_COLOR);
  });

  it('darken: stesso colore più scuro, mai sotto un minimo e sempre un #RRGGBB valido', () => {
    const base = '#dc3545';
    const darker = darken(base, 0.2);
    expect(isHexColor(darker)).toBe(true);
    expect(darker).not.toBe(base);
    expect(lum(darker)).toBeLessThan(lum(base));
    expect(darken('#000000', 0.5)).toBe(darken('#000000', 0.9)); // il minimo evita il nero puro
    expect(darken('#808080', 0)).toBe('#808080');
  });

  it('priorità: la 0 usa il colore del gruppo; le altre un rosso diverso e sempre più scuro', () => {
    const red = '#dc3545';
    expect(priorityColor(red, 0)).toBe(red);
    const p1 = priorityColor(red, 1);
    const p2 = priorityColor(red, 2);
    const p3 = priorityColor(red, 3);
    expect(new Set([red, p1, p2, p3]).size).toBe(4);
    expect(lum(p1)).toBeLessThan(lum(red));
    expect(lum(p2)).toBeLessThan(lum(p1));
    expect(lum(p3)).toBeLessThan(lum(p2));
    // resta «un rosso»: la tinta non cambia
    expect(parseInt(p1.slice(1, 3), 16)).toBeGreaterThan(parseInt(p1.slice(3, 5), 16));
    expect(priorityColor(red, -2)).toBe(red);
    expect(priorityColor(red, 1.9)).toBe(p1);
  });

  it('sfumature: una per categoria, tutte distinte, valide e della stessa tinta', () => {
    const green = '#198754';
    expect(shadesOf(green, 1)).toEqual([green]);
    expect(shadesOf(green, 0)).toEqual([green]);
    for (const n of [2, 3, 4, 8]) {
      const shades = shadesOf(green, n);
      expect(shades).toHaveLength(n);
      expect(new Set(shades).size).toBe(n);
      shades.forEach((c) => {
        expect(isHexColor(c)).toBe(true);
        // verde: il canale verde prevale sempre
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
        expect(g).toBeGreaterThanOrEqual(r);
        expect(g).toBeGreaterThanOrEqual(b);
      });
    }
    const four = shadesOf(green, 4);
    const lums = four.map(lum);
    expect([...lums].sort((a, b) => b - a)).toEqual(lums); // dalla più chiara alla più scura
  });
});
