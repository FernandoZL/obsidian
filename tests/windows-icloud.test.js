'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const script = path.join(__dirname, '..', 'scripts', 'windows', 'icloud-sync.js');
const { bisyncArgs } = require(script);

const rclone = process.env.NEURONAS_RCLONE || (spawnSync(process.platform === 'win32' ? 'where' : 'which', ['rclone'], { encoding: 'utf8' }).stdout || '').split(/\r?\n/)[0].trim();

test('servidor Windows: la primera unión prefiere iCloud y nunca guarda respaldos', () => {
  const settings = { vault: 'C:/v', remote: 'r:x', state: 'C:/s', filters: 'C:/f.txt' };
  const first = bisyncArgs(settings, { initialize: true });
  assert.deepEqual(first.slice(first.indexOf('--resync-mode'), first.indexOf('--resync-mode') + 2), ['--resync-mode', 'path2']);
  assert.ok(bisyncArgs(settings).includes('--check-access'));
  assert.ok(!bisyncArgs(settings).includes('--resync-mode'));
  assert.ok(!bisyncArgs(settings).some(a => /backup-dir/.test(a)));
});

test('servidor Windows: solo se sincroniza 09 - Memoria IA, en ambos sentidos', { skip: !rclone && 'rclone no está disponible' }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'neuronas servidor '));
  const cloud = path.join(root, 'nube', 'Obsidian'), vault = path.join(root, 'servidor'), appData = path.join(root, 'appdata');
  const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  write(path.join(cloud, '.obsidian', 'app.json'), '{}');
  write(path.join(cloud, '.neuronas-icloud-access'), 'x\n');
  write(path.join(cloud, '09 - Memoria IA', 'Decisiones', 'Decisión uno.md'), '# uno\n');
  write(path.join(cloud, '04 - Proyectos', 'Nota grande.md'), '# no baja\n');
  write(path.join(cloud, '07 - Recursos', 'video.mp4'), 'binario');
  const state = path.join(appData, 'ObsidianNeuronas', 'icloud'); fs.mkdirSync(state, { recursive: true });
  const conf = path.join(state, 'rclone.conf'), filters = path.join(state, 'icloud-filtros.txt');
  fs.copyFileSync(path.join(__dirname, '..', 'scripts', 'windows', 'icloud-filtros.txt'), filters);
  fs.writeFileSync(conf, `[nube]\ntype = alias\nremote = ${path.join(root, 'nube')}\n`);
  fs.writeFileSync(path.join(appData, 'ObsidianNeuronas', 'icloud.json'), JSON.stringify({
    vault, remote: 'nube:Obsidian', state, rclone, rcloneConfig: conf, passwordScript: path.join(state, 'no-se-usa.ps1'),
    filters
  }));
  const run = (...args) => {
    const result = spawnSync(process.execPath, [script, ...args], { env: { ...process.env, LOCALAPPDATA: appData }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr + (fs.existsSync(path.join(state, 'sync.log')) ? fs.readFileSync(path.join(state, 'sync.log'), 'utf8') : ''));
  };
  try {
    const refused = spawnSync(process.execPath, [script], { env: { ...process.env, LOCALAPPDATA: appData }, encoding: 'utf8' });
    assert.notEqual(refused.status, 0, 'sin inicializar no debe sincronizar');
    run('--initialize');
    assert.ok(fs.existsSync(path.join(vault, '09 - Memoria IA', 'Decisiones', 'Decisión uno.md')));
    assert.ok(!fs.existsSync(path.join(vault, '04 - Proyectos')), 'las notas fuera de la memoria no bajan');
    assert.ok(!fs.existsSync(path.join(vault, '07 - Recursos')), 'los adjuntos no bajan');
    write(path.join(vault, '09 - Memoria IA', 'Sesiones', 'Desde el servidor.md'), '# servidor\n');
    write(path.join(vault, 'Inicio.md'), '# local\n');
    write(path.join(vault, '.obsidian', 'app.json'), '{"local":true}');
    write(path.join(cloud, '09 - Memoria IA', 'Aprendizajes', 'Desde el celular.md'), '# celular\n');
    run('--quiet');
    assert.ok(fs.existsSync(path.join(cloud, '09 - Memoria IA', 'Sesiones', 'Desde el servidor.md')), 'sube la memoria nueva');
    assert.ok(fs.existsSync(path.join(vault, '09 - Memoria IA', 'Aprendizajes', 'Desde el celular.md')), 'baja la memoria nueva');
    assert.ok(!fs.existsSync(path.join(cloud, 'Inicio.md')), 'no sube notas fuera de la memoria');
    assert.equal(fs.readFileSync(path.join(cloud, '.obsidian', 'app.json'), 'utf8'), '{}', 'no toca la configuración de Obsidian');
    assert.ok(fs.existsSync(path.join(state, 'last-success.json')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
