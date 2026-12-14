import type { ApiContract } from '../../shared/api';

declare global {
  interface Window {
    mybudgets: {
      invoke(method: string, args: unknown[]): Promise<unknown>;
      saveTextFile(suggestedName: string, content: string): Promise<boolean>;
      openTextFile(): Promise<string | null>;
      saveFiles(files: { name: string; content: string }[]): Promise<{ dir: string; count: number } | null>;
      openFolder(): Promise<{ dir: string; files: { name: string; content: string }[] } | null>;
    };
  }
}

/**
 * Client dell'API: ogni metodo di `ApiContract` diventa una chiamata IPC al
 * processo principale. Il Proxy evita di scrivere a mano un wrapper per metodo.
 */
export const api = new Proxy({} as ApiContract, {
  get:
    (_target, method: string) =>
    (...args: unknown[]) =>
      window.mybudgets.invoke(method, args),
});

export const files = {
  save: (name: string, content: string) => window.mybudgets.saveTextFile(name, content),
  open: () => window.mybudgets.openTextFile(),
  saveFolder: (list: { name: string; content: string }[]) => window.mybudgets.saveFiles(list),
  openFolder: () => window.mybudgets.openFolder(),
};

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
