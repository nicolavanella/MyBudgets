import { describe, expect, it } from 'vitest';
import { round2, round8 } from '../src/shared/math';

describe('arrotondamenti condivisi', () => {
  it('round2: 2 decimali, anche nei casi in cui il binario sbaglia (1.005, 1.255)', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(1.255)).toBe(1.26);
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(round2(-2.675)).toBe(-2.67);
    expect(round2(1234.5)).toBe(1234.5);
    expect(round2(0)).toBe(0);
  });

  it('round8: 8 decimali, conserva il satoshi', () => {
    expect(round8(0.000000019)).toBe(0.00000002);
    expect(round8(0.1 + 0.2)).toBe(0.3);
    expect(round8(1.123456785)).toBe(1.12345679);
    expect(round8(41000.25)).toBe(41000.25);
  });
});
