'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const script = path.join(__dirname, '..', 'scripts', 'windows', 'icloud-sync.js');
const { uploadArgs, serverFolder, destination } = require(script);

const rclone = process.env.NEURONAS_RCLONE || (spawnSync(process.platform === 'win32' ? 'where' : 'which', ['rclone'], { encoding: 'utf8' }).stdout || '').split(/\r?\n/)[0].trim();

test('servidor Windows: envía solo a su propia carpeta y nunca descarga', () => {
  const settings = { vault: 'C:/v', remote: 'r:Obsidian', server: 'SRV-01', state: 'C:/s', filters: 'C:/f.txt' };
  assert.equal(destination(settings), 'r:Obsidian/09 - Memoria IA/Servidores/SRV-01');
  const args = uploadArgs(settings);
  assert.equal(args[0], 'sync');
  assert.equal(args[1], path.join('C:/v', '09 - Memoria IA'), 'el origen es siempre el servidor');
  assert.equal(args[2], destination(settings), 'el destino es siempre la carpeta del servidor');
  assert.ok(!args.includes('bisync') && !args.includes('--delete-excluded'));
  assert.equal(serverFolder('Servidor Ñandú/01'), 'Servidor-Nandu-01');
  assert.throws(() => serverFolder('../'));
});

test('servidor Windows: sube sus memorias, no baja las de la bóveda y no toca nada fuera de su carpeta', { skip: !rclone && 'rclone no está disponible' }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'neuronas servidor '));
  const cloud = path.join(root, 'nube', 'Obsidian'), vault = path.join(root, 'servidor'), appData = path.join(root, 'appdata');
  const mine = path.join(cloud, '09 - Memoria IA', 'Servidores', 'SRV-01');
  const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  write(path.join(cloud, '.obsidian', 'app.json'), '{}');
  write(path.join(cloud, '09 - Memoria IA', 'Decisiones', 'Privada de la PC.md'), '# privada\n');
  write(path.join(cloud, '09 - Memoria IA', 'Servidores', 'SRV-02', 'Sesiones', 'Otro servidor.md'), '# otro\n');
  const state = path.join(appData, 'ObsidianNeuronas', 'icloud'); fs.mkdirSync(state, { recursive: true });
  const conf = path.join(state, 'rclone.conf');
  fs.writeFileSync(conf, `[nube]\ntype = alias\nremote = ${path.join(root, 'nube')}\n`);
  fs.writeFileSync(path.join(appData, 'ObsidianNeuronas', 'icloud.json'), JSON.stringify({
    vault, remote: 'nube:Obsidian', server: 'SRV-01', state, rclone, rcloneConfig: conf, passwordScript: path.join(state, 'no-se-usa.ps1'),
    filters: path.join(__dirname, '..', 'scripts', 'windows', 'icloud-filtros.txt')
  }));
  const env = { ...process.env, LOCALAPPDATA: appData };
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8' });
  const ok = (...args) => { const r = run(...args); assert.equal(r.status, 0, r.stdout + r.stderr); };
  try {
    // Plantillas del instalador: no se envían ni cuentan como memorias.
    write(path.join(vault, '09 - Memoria IA', 'Memoria IA.md'), '# plantilla\n');
    write(path.join(vault, '09 - Memoria IA', 'Perfil', 'Perfil.md'), '# plantilla\n');
    write(path.join(vault, '09 - Memoria IA', 'Proyectos', 'Helpdesk.md'), '# proyecto\n');
    ok();
    assert.ok(!fs.existsSync(mine), 'sin memorias no se crea nada');

    write(path.join(vault, '09 - Memoria IA', 'Sesiones', 'Sesión del servidor.md'), '# sesión\n');
    write(path.join(vault, '09 - Memoria IA', 'Decisiones', 'Decisión del servidor.md'), '# decisión\n');
    write(path.join(vault, '09 - Memoria IA', 'Sesiones', 'temporal.md.123.tmp'), 'x');
    write(path.join(vault, 'Inicio.md'), '# local\n');
    ok('--quiet');
    assert.ok(fs.existsSync(path.join(mine, 'Sesiones', 'Sesión del servidor.md')), 'sube la sesión');
    assert.ok(fs.existsSync(path.join(mine, 'Decisiones', 'Decisión del servidor.md')), 'sube la decisión');
    assert.ok(!fs.existsSync(path.join(mine, 'Memoria IA.md')) && !fs.existsSync(path.join(mine, 'Perfil')) && !fs.existsSync(path.join(mine, 'Proyectos')), 'no sube plantillas ni proyectos');
    assert.ok(!fs.existsSync(path.join(mine, 'Sesiones', 'temporal.md.123.tmp')), 'no sube temporales');
    assert.ok(!fs.existsSync(path.join(vault, '09 - Memoria IA', 'Decisiones', 'Privada de la PC.md')), 'nunca baja memorias de la bóveda');
    assert.ok(!fs.existsSync(path.join(vault, '09 - Memoria IA', 'Servidores')), 'nunca baja memorias de otros servidores');

    // El servidor manda en su carpeta: lo borrado allá se quita aquí, y lo borrado aquí vuelve.
    fs.rmSync(path.join(vault, '09 - Memoria IA', 'Decisiones', 'Decisión del servidor.md'));
    fs.rmSync(path.join(mine, 'Sesiones', 'Sesión del servidor.md'));
    ok('--quiet');
    assert.ok(!fs.existsSync(path.join(mine, 'Decisiones', 'Decisión del servidor.md')));
    assert.ok(fs.existsSync(path.join(mine, 'Sesiones', 'Sesión del servidor.md')));
    assert.ok(fs.existsSync(path.join(cloud, '09 - Memoria IA', 'Decisiones', 'Privada de la PC.md')), 'no toca la bóveda');
    assert.ok(fs.existsSync(path.join(cloud, '09 - Memoria IA', 'Servidores', 'SRV-02', 'Sesiones', 'Otro servidor.md')), 'no toca otros servidores');

    // Si la carpeta local queda vacía (reinstalación), no se borra la copia de iCloud.
    fs.rmSync(path.join(vault, '09 - Memoria IA', 'Sesiones'), { recursive: true });
    const refused = run('--quiet');
    assert.notEqual(refused.status, 0, 'debe negarse a vaciar la carpeta del servidor');
    assert.ok(fs.existsSync(path.join(mine, 'Sesiones', 'Sesión del servidor.md')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
