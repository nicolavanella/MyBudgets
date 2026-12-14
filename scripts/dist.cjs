#!/usr/bin/env node
/**
 * Costruisce gli installer con electron-builder.
 *
 *   npm run dist:win     -> installer NSIS (.exe)               [da Windows; da Linux serve Wine]
 *   npm run dist:mac     -> immagine disco (.dmg) x64 e arm64    [solo da macOS]
 *   npm run dist:linux   -> AppImage e .deb (x64)                [da Linux]
 *   npm run dist         -> per il sistema su cui si sta lavorando
 *
 * I file finiscono in `release/`. Senza certificati i pacchetti NON sono firmati:
 * lo script disattiva il rilevamento automatico delle identità di firma, così la
 * compilazione non si ferma. Per firmare imposta le variabili d'ambiente di
 * electron-builder (CSC_LINK, CSC_KEY_PASSWORD; su Mac anche APPLE_ID,
 * APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID) e avvia con SIGN=1.
 */
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const target = process.argv[2] ?? 'current';
const platformFlag = { win: '--win', mac: '--mac', linux: '--linux' };
const current = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
const which = target === 'current' ? current : target;

if (!platformFlag[which]) {
  console.error(`Piattaforma sconosciuta «${target}». Usa: win, mac, linux, current.`);
  process.exit(1);
}
if (which === 'mac' && process.platform !== 'darwin') {
  console.error('Il pacchetto per macOS (.dmg) si può costruire solo su un Mac (o su un runner macOS della CI).');
  process.exit(1);
}

const run = (command, args, env = {}) => {
  const res = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } });
  if (res.status !== 0) process.exit(res.status ?? 1);
};

// 1. compila l'app
run('npm', ['run', 'build']);

// 2. impacchetta
const builder = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder');
if (!existsSync(builder)) {
  console.error('electron-builder non è installato: esegui prima `npm install`.');
  process.exit(1);
}
const env = process.env.SIGN === '1' ? {} : { CSC_IDENTITY_AUTO_DISCOVERY: 'false' };
run(builder, [platformFlag[which], '--publish', 'never'], env);
console.log('\nPacchetti pronti nella cartella «release».');
