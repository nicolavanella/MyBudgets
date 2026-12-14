import { contextBridge, ipcRenderer } from 'electron';

/**
 * Ponte sicuro tra interfaccia e processo principale (contextIsolation attivo).
 * L'interfaccia non ha accesso a Node né al database: può solo chiamare i
 * metodi dell'API per nome.
 */
interface Envelope {
  ok: boolean;
  data?: unknown;
  error?: { code: string; message: string };
}

contextBridge.exposeInMainWorld('mybudgets', {
  invoke: async (method: string, args: unknown[]): Promise<unknown> => {
    const res = (await ipcRenderer.invoke('api', method, args)) as Envelope;
    if (!res.ok) throw new Error(res.error?.message ?? 'Errore sconosciuto');
    return res.data;
  },
  saveTextFile: (suggestedName: string, content: string): Promise<boolean> =>
    ipcRenderer.invoke('dialog:saveText', suggestedName, content),
  openTextFile: (): Promise<string | null> => ipcRenderer.invoke('dialog:openText'),
  saveFiles: (files: { name: string; content: string }[]): Promise<{ dir: string; count: number } | null> =>
    ipcRenderer.invoke('dialog:saveFiles', files),
  openFolder: (): Promise<{ dir: string; files: { name: string; content: string }[] } | null> =>
    ipcRenderer.invoke('dialog:openFolder'),
  chooseFolder: (): Promise<string | null> => ipcRenderer.invoke('dialog:chooseFolder'),
});
