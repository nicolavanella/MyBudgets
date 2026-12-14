import { safeStorage } from 'electron';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SecretStore } from './auth/secretStore';

/**
 * Conserva il token di «Resta connesso» cifrato con `safeStorage` di Electron,
 * che si appoggia al sistema operativo (Windows DPAPI, Keychain su Mac,
 * il portachiavi su Linux). Il file è utilizzabile solo dallo stesso utente del sistema.
 */
export class ElectronSecretStore implements SecretStore {
  private readonly file: string;

  constructor(userDataDir: string) {
    this.file = join(userDataDir, 'session.bin');
  }

  isAvailable(): boolean {
    try {
      if (!safeStorage.isEncryptionAvailable()) return false;
      // Su Linux senza portachiavi Electron ripiega su una cifratura «finta» (basic_text): non la riteniamo sicura.
      const backend = (safeStorage as unknown as { getSelectedStorageBackend?: () => string }).getSelectedStorageBackend?.();
      return backend !== 'basic_text';
    } catch {
      return false;
    }
  }

  save(secret: string): void {
    writeFileSync(this.file, safeStorage.encryptString(secret), { mode: 0o600 });
  }

  load(): string | null {
    try {
      if (!existsSync(this.file) || !this.isAvailable()) return null;
      return safeStorage.decryptString(readFileSync(this.file));
    } catch {
      return null; // file illeggibile o di un altro utente: si chiede di nuovo il login
    }
  }

  clear(): void {
    rmSync(this.file, { force: true });
  }
}
