/**
 * Dove si conserva il segreto di «Resta connesso» (un token casuale).
 * In produzione è cifrato con la protezione del sistema operativo (vedi
 * `electronSecretStore.ts`); nei test si usa quello in memoria.
 */
export interface SecretStore {
  /** False se il sistema non permette di cifrare: «Resta connesso» viene allora disattivato. */
  isAvailable(): boolean;
  save(secret: string): void;
  load(): string | null;
  clear(): void;
}

export class MemorySecretStore implements SecretStore {
  private value: string | null = null;
  constructor(private readonly available = true) {}
  isAvailable() { return this.available; }
  save(secret: string) { this.value = secret; }
  load() { return this.value; }
  clear() { this.value = null; }
}

/** Per i sistemi senza cifratura disponibile. */
export class UnavailableSecretStore implements SecretStore {
  isAvailable() { return false; }
  save() { /* non disponibile */ }
  load() { return null; }
  clear() { /* niente da cancellare */ }
}
