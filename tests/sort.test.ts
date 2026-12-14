import { describe, expect, it } from 'vitest';
import { nextSort, sortRows, type SortState } from '../src/renderer/lib/sort';

type R = { id: number; name: string | null; amount: number | null; date: string };
const rows: R[] = [
  { id: 1, name: 'Voce 10', amount: 5, date: '2026-03-01' },
  { id: 2, name: 'Voce 2', amount: null, date: '2026-01-15' },
  { id: 3, name: 'èra', amount: 20, date: '2026-02-10' },
  { id: 4, name: null, amount: 5, date: '2026-04-01' },
  { id: 5, name: 'Zeta', amount: 1, date: '2025-12-31' },
];
const get = (r: R, key: string) => r[key as keyof R];
const ids = (list: R[]) => list.map((r) => r.id);
const asc = (key: string): SortState => ({ key, direction: 'asc' });
const desc = (key: string): SortState => ({ key, direction: 'desc' });

describe('ordinamento colonne (F16)', () => {
  it('nextSort: crescente, poi decrescente, poi nessun ordine; cambiando colonna riparte da crescente', () => {
    let s = nextSort(null, 'a');
    expect(s).toEqual({ key: 'a', direction: 'asc' });
    s = nextSort(s, 'a');
    expect(s).toEqual({ key: 'a', direction: 'desc' });
    expect(nextSort(s, 'a')).toBeNull();
    expect(nextSort(desc('a'), 'b')).toEqual({ key: 'b', direction: 'asc' });
  });

  it('senza ordinamento restituisce l\'ordine originale (copia)', () => {
    const out = sortRows(rows, null, get);
    expect(ids(out)).toEqual([1, 2, 3, 4, 5]);
    expect(out).not.toBe(rows);
  });

  it('numeri: ordine numerico, valori mancanti sempre in fondo (anche in decrescente)', () => {
    expect(ids(sortRows(rows, asc('amount'), get))).toEqual([5, 1, 4, 3, 2]);
    expect(ids(sortRows(rows, desc('amount'), get))).toEqual([3, 1, 4, 5, 2]);
  });

  it('testo: ordine italiano senza distinzione di maiuscole/accenti e numeri "naturali"', () => {
    // "èra" vicino a "e", "Voce 2" prima di "Voce 10", null in fondo
    expect(ids(sortRows(rows, asc('name'), get))).toEqual([3, 2, 1, 5, 4]);
    expect(ids(sortRows(rows, desc('name'), get))).toEqual([5, 1, 2, 3, 4]);
  });

  it('date ISO: ordine cronologico', () => {
    expect(ids(sortRows(rows, asc('date'), get))).toEqual([5, 2, 3, 1, 4]);
    expect(ids(sortRows(rows, desc('date'), get))).toEqual([4, 1, 3, 2, 5]);
  });

  it('è stabile: a parità di valore resta l\'ordine originale', () => {
    // amount 5 compare per id 1 e id 4
    expect(ids(sortRows(rows, asc('amount'), get)).filter((i) => i === 1 || i === 4)).toEqual([1, 4]);
    expect(ids(sortRows(rows, desc('amount'), get)).filter((i) => i === 1 || i === 4)).toEqual([1, 4]);
  });

  it('non modifica l\'array di partenza', () => {
    const copy = [...rows];
    sortRows(rows, desc('name'), get);
    expect(rows).toEqual(copy);
  });
});
