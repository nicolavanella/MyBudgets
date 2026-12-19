/** Arrotonda a 2 decimali (importi in euro). `Number.EPSILON` evita errori come 1.005 → 1. */
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Arrotonda a 8 decimali (quantità e prezzi delle crypto: 1 satoshi = 0,00000001 BTC). */
export const round8 = (n: number) => Math.round((n + Number.EPSILON) * 100_000_000) / 100_000_000;
