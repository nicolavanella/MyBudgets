/** Versioni delle librerie dell'interfaccia, inserite da Vite al momento della compilazione (vedi `vite.config.mts`). */
declare const __APP_DEPS__: Record<string, string>;

/** Importazione di un file come testo (Vite `?raw`), usata per il file LICENSE. */
declare module '*?raw' {
  const content: string;
  export default content;
}

declare module '*.png' {
  const url: string;
  export default url;
}
