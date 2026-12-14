import { describe, expect, it } from 'vitest';
import { parseCsv, stringifyCsv } from '../src/main/services/csv';

describe('parseCsv', () => {
  it('legge righe semplici con CRLF e LF', () => {
    expect(parseCsv('a,b\r\nc,d\ne,f')).toEqual([['a', 'b'], ['c', 'd'], ['e', 'f']]);
  });
  it('gestisce virgole, virgolette e a-capo dentro i campi', () => {
    expect(parseCsv('"a,b","dice ""ciao""","x\ny"\n')).toEqual([['a,b', 'dice "ciao"', 'x\ny']]);
  });
  it('rimuove il BOM UTF-8', () => {
    expect(parseCsv('\uFEFFId,name\n1,x')[0][0]).toBe('Id');
  });
  it('mantiene i campi vuoti e ignora le righe vuote', () => {
    expect(parseCsv('a,,c\n\n,,\n')).toEqual([['a', '', 'c'], ['', '', '']]);
  });
  it('segnala virgolette non chiuse', () => {
    expect(() => parseCsv('"abc,def')).toThrow(/virgolette/);
  });
});

describe('stringifyCsv', () => {
  it('quota solo quando serve e gestisce null', () => {
    expect(stringifyCsv([['a', 'b,c', null, 'd"e']])).toBe('a,"b,c",,"d""e"\r\n');
  });
  it('round-trip con parseCsv', () => {
    const rows = [['id', 'nota'], ['1', 'riga1\nriga2'], ['2', 'con "virgolette", e virgola']];
    expect(parseCsv(stringifyCsv(rows))).toEqual(rows);
  });
});
