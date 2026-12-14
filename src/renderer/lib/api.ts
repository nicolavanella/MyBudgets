import { AUTH_REQUIRED_MESSAGE, type AppApi } from '../../shared/api';

declare global {
  interface Window {
    mybudgets: {
      invoke(method: string, args: unknown[]): Promise<unknown>;
      saveTextFile(suggestedName: string, content: string): Promise<boolean>;
      openTextFile(): Promise<string | null>;
      saveFiles(files: { name: string; content: string }[]): Promise<{ dir: string; count: number } | null>;
      openFolder(): Promise<{ dir: string; files: { name: string; content: string }[] } | null>;
      chooseFolder(): Promise<string | null>;
    };
  }
}

/**
 * Client dell'API: ogni metodo di `ApiContract` diventa una chiamata IPC al
 * processo principale. Il Proxy evita di scrivere a mano un wrapper per metodo.
 */
export const AUTH_REQUIRED_EVENT = 'mybudgets:auth-required';

export const api = new Proxy({} as AppApi, {
  get:
    (_target, method: string) =>
    (...args: unknown[]) =>
      window.mybudgets.invoke(method, args).catch((err: unknown) => {
        // Sessione scaduta o disconnessa: l'App torna alla pagina di accesso.
        if (err instanceof Error && err.message === AUTH_REQUIRED_MESSAGE) window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT));
        throw err;
      }),
});

export const files = {
  save: (name: string, content: string) => window.mybudgets.saveTextFile(name, content),
  open: () => window.mybudgets.openTextFile(),
  saveFolder: (list: { name: string; content: string }[]) => window.mybudgets.saveFiles(list),
  openFolder: () => window.mybudgets.openFolder(),
  chooseFolder: () => window.mybudgets.chooseFolder(),
};

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
