/**
 * Dove si conserva il segreto di «Resta connesso» (un token casuale).
 * In produzione è cifrato con la protezione del sistema operativo (vedi
 * `electronSecretStore.ts`); nei test si usa quello in memoria.
 * Le operazioni sono asincrone perché le API non deprecate di Electron
 * (`safeStorage.*Async`) lo sono.
 */
export interface SecretStore {
  /** False se il sistema non permette di cifrare: «Resta connesso» viene allora disattivato. */
  isAvailable(): Promise<boolean>;
  save(secret: string): Promise<void>;
  load(): Promise<string | null>;
  clear(): Promise<void>;
}

export class MemorySecretStore implements SecretStore {
  private value: string | null = null;
  constructor(private readonly available = true) {}
  async isAvailable() { return this.available; }
  async save(secret: string) { this.value = secret; }
  async load() { return this.value; }
  async clear() { this.value = null; }
}

/** Per i sistemi senza cifratura disponibile. */
export class UnavailableSecretStore implements SecretStore {
  async isAvailable() { return false; }
  async save() { /* non disponibile */ }
  async load() { return null; }
  async clear() { /* niente da cancellare */ }
}
