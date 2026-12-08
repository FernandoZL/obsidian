'use strict';
// Acceso a notas de la bóveda para clientes MCP: listar, leer, añadir al final y ajustar frontmatter.
// Nunca sobrescribe el cuerpo de una nota y no toca "09 - Memoria IA" (eso es de memory_remember).
const fs = require('node:fs/promises');
const path = require('node:path');
const { redact } = require('./memory/redact');
const { ROOT, atomicWrite, withLock } = require('./memory/store');

const HIDDEN = /^[.]|^node_modules$/;
const KEY = /^[\p{L}\p{N}_][\p{L}\p{N}_ -]{0,63}$/u;

function cleanRelative(relative, { allowEmpty = false } = {}) {
  const text = String(relative ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').trim();
  if (!text) { if (allowEmpty) return ''; throw new Error('Ruta requerida'); }
  if (/^[a-z]:/i.test(text) || text.includes('\0')) throw new Error('Usa una ruta relativa a la bóveda');
  const pieces = text.split('/');
  if (pieces.some(p => !p || p === '.' || p === '..')) throw new Error('Ruta inválida');
  if (pieces.some(p => HIDDEN.test(p))) throw new Error('Carpeta no permitida');
  return pieces.join('/');
}
async function inside(vault, target) {
  const root = await fs.realpath(vault);
  const resolved = await fs.realpath(target);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) throw new Error('Ruta fuera de la bóveda');
  return resolved;
}
function notePath(relative) {
  const clean = cleanRelative(relative);
  if (!clean.toLowerCase().endsWith('.md')) throw new Error('Solo notas .md');
  return clean;
}
function writable(clean) {
  if (clean === ROOT || clean.startsWith(ROOT + '/')) throw new Error(`"${ROOT}" se escribe con memory_remember`);
}

async function listNotes(vault, { folder = '', query = '', limit = 200 } = {}) {
  const base = cleanRelative(folder, { allowEmpty: true });
  const start = await inside(vault, path.join(vault, base));
  const needle = String(query).toLowerCase();
  const found = []; let more = false;
  async function walk(directory, prefix) {
    const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
    entries.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    for (const entry of entries) {
      if (HIDDEN.test(entry.name)) continue;
      const relative = prefix ? prefix + '/' + entry.name : entry.name;
      if (entry.isDirectory()) await walk(path.join(directory, entry.name), relative);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md') && (!needle || relative.toLowerCase().includes(needle))) {
        if (found.length >= limit) { more = true; return; }
        found.push(relative);
      }
      if (more) return;
    }
  }
  await walk(start, base);
  return { notes: found, more };
}

async function readNote(vault, relative, { maxChars = 20000 } = {}) {
  const clean = notePath(relative);
  const file = await inside(vault, path.join(vault, clean));
  const text = redact(await fs.readFile(file, 'utf8'));
  const cut = text.length > maxChars;
  return { path: clean, chars: text.length, truncated: cut, text: cut ? text.slice(0, maxChars) : text };
}

async function appendNote(vault, relative, content, { create = false } = {}) {
  const clean = notePath(relative); writable(clean);
  const addition = redact(String(content)).trim();
  if (!addition) throw new Error('Contenido requerido');
  const target = path.join(vault, clean);
  return withLock(target, async () => {
    let original = null;
    try { original = await fs.readFile(await inside(vault, target), 'utf8'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (original === null) {
      if (!create) throw new Error('La nota no existe (usa create: true para crearla)');
      let ancestor = path.dirname(target);
      while (!(await fs.stat(ancestor).catch(() => null))) ancestor = path.dirname(ancestor);
      await inside(vault, ancestor);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await inside(vault, path.dirname(target));
      await atomicWrite(target, addition + '\n');
      return { path: clean, created: true };
    }
    const body = original.replace(/\s+$/, '');
    await atomicWrite(target, (body ? body + '\n\n' : '') + addition + '\n');
    return { path: clean, created: false };
  });
}

// Frontmatter: solo cambia las claves pedidas; el resto de líneas se conserva tal cual.
function splitFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(text);
  if (!match) return { lines: [], rest: text, eol: text.includes('\r\n') ? '\r\n' : '\n' };
  return { lines: match[1].split(/\r?\n/), rest: text.slice(match[0].length), eol: match[0].includes('\r\n') ? '\r\n' : '\n' };
}
function blocks(lines) {
  const out = [];
  for (const line of lines) {
    const key = /^([^\s#:-][^:]*?):(?:\s|$)/.exec(line);
    if (key || !out.length) out.push({ key: key ? key[1].trim() : null, lines: [line] });
    else out[out.length - 1].lines.push(line);
  }
  return out;
}
function scalar(value) {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(redact(String(value)));
}
function render(key, value) {
  if (Array.isArray(value)) return value.length ? [key + ':', ...value.map(v => '  - ' + scalar(v))] : [key + ': []'];
  return [key + ': ' + scalar(value)];
}
function checkValue(value) {
  const ok = v => ['string', 'number', 'boolean'].includes(typeof v) && (typeof v !== 'number' || Number.isFinite(v));
  if (Array.isArray(value) ? !value.every(ok) : !ok(value)) throw new Error('Valor de frontmatter inválido (texto, número, sí/no o lista de textos)');
}

async function updateFrontmatter(vault, relative, { set = {}, remove = [] } = {}) {
  const clean = notePath(relative); writable(clean);
  if (typeof set !== 'object' || set === null || Array.isArray(set) || !Array.isArray(remove)) throw new Error('Formato inválido');
  const keys = [...Object.keys(set), ...remove];
  if (!keys.length) throw new Error('Nada que cambiar');
  for (const key of keys) if (typeof key !== 'string' || !KEY.test(key)) throw new Error('Clave inválida: ' + key);
  for (const value of Object.values(set)) checkValue(value);
  const target = path.join(vault, clean);
  return withLock(target, async () => {
    const file = await inside(vault, target);
    const text = await fs.readFile(file, 'utf8');
    const { lines, rest, eol } = splitFrontmatter(text);
    const parts = blocks(lines).filter(b => !remove.includes(b.key));
    for (const [key, value] of Object.entries(set)) {
      const existing = parts.find(b => b.key === key);
      if (existing) existing.lines = render(key, value); else parts.push({ key, lines: render(key, value) });
    }
    const front = parts.flatMap(b => b.lines);
    const next = front.length ? ['---', ...front, '---'].join(eol) + eol + rest : rest;
    if (next !== text) await atomicWrite(file, next);
    return { path: clean, changed: next !== text, keys };
  });
}

module.exports = { listNotes, readNote, appendNote, updateFrontmatter };
