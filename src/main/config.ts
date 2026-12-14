/**
 * Accesso automatico per SVILUPPO e TEST: se la variabile d'ambiente
 * MYBUDGETS_USER_ID contiene un id valido, l'app si avvia già connessa con
 * quell'utente (creandolo se manca) e salta la pagina di accesso.
 * In uso normale la variabile non c'è e si passa dal login.
 * (Dalla 0.4.0 non si legge più `config.json`.)
 */
export function readAutologinUserId(env: Record<string, string | undefined> = process.env): number | null {
  const id = Number(env.MYBUDGETS_USER_ID);
  return Number.isInteger(id) && id > 0 ? id : null;
}
