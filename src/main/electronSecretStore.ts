import { safeStorage } from 'electron';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SecretStore } from './auth/secretStore';

/**
 * Conserva il token di «Resta connesso» cifrato con `safeStorage` di Electron,
 * che si appoggia al sistema operativo (Windows DPAPI, Keychain su Mac,
 * il portachiavi su Linux). Il file è utilizzabile solo dallo stesso utente del sistema.
 *
 * Usa le API asincrone (`isAsyncEncryptionAvailable`, `encryptStringAsync`,
 * `decryptStringAsync`): quelle sincrone sono deprecate da Electron.
 */
export class ElectronSecretStore implements SecretStore {
  private readonly file: string;

  constructor(userDataDir: string) {
    this.file = join(userDataDir, 'session.bin');
  }

  async isAvailable(): Promise<boolean> {
    try {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return false;
      // Su Linux senza portachiavi Electron ripiega su una cifratura «finta» (basic_text): non la riteniamo sicura.
      return safeStorage.getSelectedStorageBackend?.() !== 'basic_text';
    } catch {
      return false;
    }
  }

  async save(secret: string): Promise<void> {
    writeFileSync(this.file, await safeStorage.encryptStringAsync(secret), { mode: 0o600 });
  }

  async load(): Promise<string | null> {
    try {
      if (!existsSync(this.file) || !(await this.isAvailable())) return null;
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(readFileSync(this.file));
      // Il sistema chiede di ricifrare (es. chiave ruotata): si risalva il segreto con la chiave nuova.
      if (shouldReEncrypt) await this.save(result);
      return result;
    } catch {
      return null; // file illeggibile o di un altro utente: si chiede di nuovo il login
    }
  }

  async clear(): Promise<void> {
    rmSync(this.file, { force: true });
  }
}
