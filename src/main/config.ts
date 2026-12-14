import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const DEFAULT_USER_ID = 3;

/**
 * Determina l'utente corrente da (in ordine di priorità):
 *  1. variabile d'ambiente MYBUDGETS_USER_ID;
 *  2. file `config.json` nella cartella dati dell'app ({ "currentUserId": 3 });
 *  3. valore di default (3, come nell'app PHP).
 */
export function readConfiguredUserId(
  userDataDir: string,
  env: Record<string, string | undefined> = process.env,
): number {
  const fromEnv = Number(env.MYBUDGETS_USER_ID);
  if (Number.isInteger(fromEnv) && fromEnv > 0) return fromEnv;

  const file = join(userDataDir, 'config.json');
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as { currentUserId?: unknown };
      if (Number.isInteger(parsed.currentUserId) && (parsed.currentUserId as number) > 0) {
        return parsed.currentUserId as number;
      }
    } catch {
      /* file illeggibile: si usa il default */
    }
  }
  return DEFAULT_USER_ID;
}
