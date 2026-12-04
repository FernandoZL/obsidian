'use strict';
// Envia las memorias de un servidor Windows a iCloud, en un solo sentido.
// El servidor nunca descarga la boveda: solo refleja su propia "09 - Memoria IA"
// en "09 - Memoria IA/Servidores/<servidor>". Esa carpeta pertenece al servidor.
// Las credenciales viven en un rclone.conf cifrado; la clave la entrega DPAPI.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const MEMORY = '09 - Memoria IA';
const MAX_DELETE = 50;

function settingsPath(env = process.env) {
  return path.join(env.LOCALAPPDATA || '', 'ObsidianNeuronas', 'icloud.json');
}

function serverFolder(name) {
  const clean = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  if (!clean) throw new Error('Falta el nombre del servidor.');
  return clean;
}

function destination(settings) {
  return `${settings.remote}/${MEMORY}/Servidores/${serverFolder(settings.server)}`;
}

function rcloneEnv(settings, env = process.env) {
  return {
    ...env,
    RCLONE_CONFIG: settings.rcloneConfig,
    RCLONE_PASSWORD_COMMAND: `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${settings.passwordScript}"`
  };
}

function uploadArgs(settings, { dryRun = false } = {}) {
  // sync en un solo sentido: el destino refleja el servidor, pero solo dentro de su carpeta.
  const args = ['sync', path.join(settings.vault, MEMORY), destination(settings),
    '--filter-from', settings.filters,
    '--max-delete', String(MAX_DELETE),
    '--ask-password=false',
    '--log-level', 'INFO', '--stats', '30s', '--stats-one-line',
    '--contimeout', '30s', '--timeout', '5m'];
  if (dryRun) args.push('--dry-run');
  return args;
}

// Plantillas que crea el instalador: no cuentan como memorias y nunca se envian.
const TEMPLATES = new Set(['Memoria IA.md', 'Perfil/Perfil.md']);

function localMemoryCount(settings) {
  let count = 0;
  const root = path.join(settings.vault, MEMORY);
  const walk = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name), relative = path.relative(root, file).replaceAll('\\', '/');
      if (entry.isDirectory()) { if (relative !== 'Proyectos') walk(file); }
      else if (entry.name.endsWith('.md') && !TEMPLATES.has(relative)) count++;
    }
  };
  if (fs.existsSync(root)) walk(root);
  return count;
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

function run(settings, args, { missingIsEmpty = false } = {}) {
  const result = spawnSync(settings.rclone, args, { env: rcloneEnv(settings), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  if (result.error) throw result.error;
  const output = (result.stdout || '') + (result.stderr || '');
  // Codigo 3 de rclone: el directorio no existe (por ejemplo, la carpeta del servidor antes del primer envio).
  if (missingIsEmpty && result.status === 3) return '';
  if (result.status !== 0) throw new Error(`rclone ${args[0]} terminó con código ${result.status}\n${output.slice(-4000)}`);
  return output;
}

function sync({ dryRun = false, quiet = false } = {}) {
  const settings = JSON.parse(fs.readFileSync(settingsPath(), 'utf8').replace(/^﻿/, ''));
  fs.mkdirSync(settings.state, { recursive: true });
  const lock = path.join(settings.state, 'sync.lock');
  if (!acquireLock(lock)) { if (!quiet) console.log('Ya hay una sincronización en curso.'); return; }
  try {
    // Solo lectura: confirma que el destino sigue siendo la boveda antes de escribir.
    run(settings, ['lsjson', settings.remote + '/.obsidian/app.json', '--stat', '--ask-password=false', '--log-level', 'ERROR']);
    if (localMemoryCount(settings) === 0) {
      // Una carpeta local vacia borraria la copia del servidor en iCloud: solo se permite si alla tambien esta vacia.
      const remote = run(settings, ['lsf', destination(settings), '--files-only', '--recursive', '--max-depth', '4', '--ask-password=false', '--log-level', 'ERROR'], { missingIsEmpty: true }).trim();
      if (remote) throw new Error('La carpeta local de memorias está vacía pero en iCloud hay memorias de este servidor. No se envía nada para no borrarlas.');
      if (!quiet) console.log('Todavía no hay memorias en este servidor.');
      return;
    }
    const output = run(settings, uploadArgs(settings, { dryRun }));
    log(settings.state, (dryRun ? 'Simulación correcta.\n' : 'Envío correcto.\n') + output.split('\n').filter(l => /NOTICE|ERROR|Transferred|Deleted/.test(l)).slice(-15).join('\n'));
    if (!dryRun) {
      fs.writeFileSync(path.join(settings.state, 'last-success.json'), JSON.stringify({ date: new Date().toISOString(), destination: destination(settings) }) + '\n');
      fs.rmSync(path.join(settings.state, 'last-error.json'), { force: true });
    }
    if (!quiet) console.log(dryRun ? 'Simulación terminada.' : 'Memorias enviadas a ' + destination(settings));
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
  try { sync({ dryRun: argv.includes('--dry-run'), quiet: argv.includes('--quiet') }); }
  catch (error) { console.error('No se completó el envío: ' + error.message); process.exitCode = 1; }
}

module.exports = { MEMORY, MAX_DELETE, settingsPath, serverFolder, destination, rcloneEnv, uploadArgs, localMemoryCount, acquireLock, sync };
