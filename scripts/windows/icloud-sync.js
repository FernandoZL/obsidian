'use strict';
// Sincroniza las memorias de un servidor Windows con iCloud mediante rclone bisync.
// Las credenciales viven en un rclone.conf cifrado; la clave la entrega DPAPI.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SENTINEL = '.neuronas-icloud-access';

function settingsPath(env = process.env) {
  return path.join(env.LOCALAPPDATA || '', 'ObsidianNeuronas', 'icloud.json');
}

function rcloneEnv(settings, env = process.env) {
  return {
    ...env,
    RCLONE_CONFIG: settings.rcloneConfig,
    RCLONE_PASSWORD_COMMAND: `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${settings.passwordScript}"`
  };
}

function bisyncArgs(settings, { initialize = false, dryRun = false } = {}) {
  const args = ['bisync', settings.vault, settings.remote,
    '--workdir', path.join(settings.state, 'bisync'),
    '--filters-file', settings.filters,
    '--check-access', '--check-filename', SENTINEL,
    '--conflict-resolve', 'newer', '--conflict-loser', 'delete',
    '--resilient', '--recover',
    '--max-delete', '10', '--create-empty-src-dirs',
    '--ask-password=false',
    '--log-level', 'INFO', '--stats', '30s', '--stats-one-line',
    '--contimeout', '30s', '--timeout', '5m'];
  // Primera unión: si un archivo existe en ambos lados gana iCloud; lo nuevo del servidor se sube.
  if (initialize) args.push('--resync-mode', 'path2');
  if (dryRun) args.push('--dry-run');
  return args;
}

function acquireLock(file) {
  try {
    const fd = fs.openSync(file, 'wx'); fs.writeSync(fd, String(process.pid)); fs.closeSync(fd); return true;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const pid = Number(fs.readFileSync(file, 'utf8')) || 0;
    const age = Date.now() - fs.statSync(file).mtimeMs;
    let alive = false;
    try { if (pid) { process.kill(pid, 0); alive = true; } } catch { alive = false; }
    if (alive && age < 2 * 60 * 60 * 1000) return false;
    fs.rmSync(file, { force: true });
    return acquireLock(file);
  }
}

function log(state, text) {
  const file = path.join(state, 'sync.log');
  try { if (fs.statSync(file).size > 1024 * 1024) fs.renameSync(file, file + '.1'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  fs.appendFileSync(file, `[${new Date().toISOString()}] ${text.trimEnd()}\n`);
}

function run(settings, args, { capture = false } = {}) {
  const result = spawnSync(settings.rclone, args, { env: rcloneEnv(settings), encoding: 'utf8', stdio: capture ? 'pipe' : ['ignore', 'pipe', 'pipe'], windowsHide: true });
  if (result.error) throw result.error;
  const output = (result.stdout || '') + (result.stderr || '');
  if (result.status !== 0) throw new Error(`rclone ${args[0]} terminó con código ${result.status}\n${output.slice(-4000)}`);
  return output;
}

function sync({ initialize = false, dryRun = false, quiet = false } = {}) {
  const settings = JSON.parse(fs.readFileSync(settingsPath(), 'utf8').replace(/^﻿/, ''));
  fs.mkdirSync(settings.state, { recursive: true });
  const lock = path.join(settings.state, 'sync.lock');
  if (!acquireLock(lock)) { if (!quiet) console.log('Ya hay una sincronización en curso.'); return; }
  try {
    const initialized = path.join(settings.state, 'initialized.json');
    if (!fs.existsSync(initialized) && !initialize) throw new Error('Primero ejecuta INSTALAR-SERVIDOR.bat para conectar iCloud.');
    if (fs.existsSync(initialized) && initialize) throw new Error('La sincronización ya está inicializada; no se reinicia automáticamente.');
    if (fs.existsSync(initialized)) {
      const prior = JSON.parse(fs.readFileSync(initialized, 'utf8'));
      if (prior.vault !== settings.vault || prior.remote !== settings.remote) throw new Error('Las rutas cambiaron. Revisa icloud.json antes de sincronizar.');
    }
    // Solo lectura: confirma que el destino sigue siendo la bóveda antes de tocar nada.
    run(settings, ['lsjson', settings.remote + '/.obsidian/app.json', '--stat', '--ask-password=false', '--log-level', 'ERROR']);
    if (initialize && !dryRun) {
      fs.mkdirSync(settings.vault, { recursive: true });
      fs.writeFileSync(path.join(settings.vault, SENTINEL), 'Neuronas: control de acceso de sincronización.\n');
      run(settings, ['copyto', path.join(settings.vault, SENTINEL), settings.remote + '/' + SENTINEL, '--ask-password=false']);
    }
    const output = run(settings, bisyncArgs(settings, { initialize, dryRun }));
    log(settings.state, (dryRun ? 'Simulación correcta.\n' : 'Sincronización correcta.\n') + output.split('\n').filter(l => /NOTICE|ERROR|Bisync successful|Transferred/.test(l)).slice(-15).join('\n'));
    if (!dryRun) {
      const stamp = { vault: settings.vault, remote: settings.remote };
      fs.writeFileSync(initialized, JSON.stringify(stamp) + '\n');
      fs.writeFileSync(path.join(settings.state, 'last-success.json'), JSON.stringify({ date: new Date().toISOString(), ...stamp }) + '\n');
      fs.rmSync(path.join(settings.state, 'last-error.json'), { force: true });
    }
    if (!quiet) console.log(dryRun ? 'Simulación terminada.' : 'Sincronización terminada correctamente.');
  } catch (error) {
    log(settings.state, 'ERROR: ' + error.message);
    fs.writeFileSync(path.join(settings.state, 'last-error.json'), JSON.stringify({ date: new Date().toISOString(), message: error.message.slice(0, 2000) }, null, 2) + '\n');
    throw error;
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  try { sync({ initialize: argv.includes('--initialize'), dryRun: argv.includes('--dry-run'), quiet: argv.includes('--quiet') }); }
  catch (error) { console.error('No se completó la sincronización: ' + error.message); process.exitCode = 1; }
}

module.exports = { SENTINEL, settingsPath, rcloneEnv, bisyncArgs, acquireLock, sync };
