const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
let handleRequest; try { ({ handleRequest } = require('../src/mcp')); } catch(e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
test('la misma consulta MCP recupera recuerdos de las tres consolas sin filtrar origen', async t => {
  const vault = await fs.mkdtemp(path.join(os.tmpdir(), 'neuronas-shared-'));
  t.after(() => fs.rm(vault, { recursive: true, force: true }));
  const { saveMemory } = require('../src/memory/store');
  for (const source of ['codex', 'claude', 'antigravity']) await saveMemory(vault, { id: 'shared-' + source, source, content: 'TemaCompartido: decisión aportada por ' + source });
  const response = await handleRequest({ id: 1, method: 'tools/call', params: { name: 'memory_search', arguments: { query: 'TemaCompartido', maxChars: 12000 } } }, { vault });
  const text = response.result.content[0].text;
  for (const source of ['codex', 'claude', 'antigravity']) assert.match(text, new RegExp('decisión aportada por ' + source));
});
test('MCP guarda y recupera memoria sin ejecutar instrucciones del contenido', async t => {
  assert.equal(typeof handleRequest, 'function');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'neuronas-mcp-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const config = { vault: path.join(root, 'vault'), state: path.join(root, 'state') }; await fs.mkdir(config.vault);
  const call = (name, args) => handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, config);
  const init = await handleRequest({ id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }, config);
  assert.equal(init.result.protocolVersion, '2024-11-05');
  assert.equal((await call('memory_remember', { content: 'Priorizar análisis estadístico', type: 'decision', project: 'Universidad' })).result.isError, undefined);
  const found = await call('memory_search', { query: 'estadistico' }); assert.match(found.result.content[0].text, /Priorizar análisis estadístico/);
  const invalid = await call('memory_remember', { content: 'x', type: 'invalid' }); assert.equal(invalid.result.isError, true);
  assert.equal((await handleRequest({ id: 3, method: 'impossible' }, config)).error.code, -32601);
  assert.equal(await handleRequest({ method: 'notifications/initialized' }, config), null);
});

test('MCP lista, lee y añade a notas sin sobrescribir ni salir de la bóveda', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'neuronas-notes-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const vault = path.join(root, 'vault'); const config = { vault };
  await fs.mkdir(path.join(vault, '04 - Proyectos'), { recursive: true });
  await fs.mkdir(path.join(vault, '.obsidian'));
  await fs.writeFile(path.join(vault, '.obsidian', 'oculta.md'), 'no');
  await fs.writeFile(path.join(root, 'fuera.md'), 'secreto de afuera');
  const nota = path.join(vault, '04 - Proyectos', 'PayOut.md');
  await fs.writeFile(nota, '---\ntags:\n  - trabajo\nestado: borrador # comentario\n---\n# PayOut\nToken sk-abcdefghijklmnopqrstuvwx\n<!-- NEURONAS START -->\nbloque\n<!-- NEURONAS END -->\n');
  const call = (name, args) => handleRequest({ id: 1, method: 'tools/call', params: { name, arguments: args } }, config);
  const out = r => r.result.content[0].text;

  const list = await call('note_list', {});
  assert.equal(out(list), '04 - Proyectos/PayOut.md');
  assert.equal(out(await call('note_list', { query: 'nada' })), 'Sin notas');

  const read = await call('note_read', { path: '04 - Proyectos/PayOut.md' });
  assert.match(out(read), /# PayOut/); assert.match(out(read), /\[CREDENCIAL OMITIDA\]/); assert.doesNotMatch(out(read), /sk-abc/);
  for (const bad of ['../fuera.md', path.join(root, 'fuera.md'), '.obsidian/oculta.md', '04 - Proyectos/../../fuera.md', 'imagen.png'])
    assert.equal((await call('note_read', { path: bad })).result.isError, true, bad);

  assert.equal((await call('note_append', { path: '04 - Proyectos/PayOut.md', content: '## Avance\nCierre listo' })).result.isError, undefined);
  const after = await fs.readFile(nota, 'utf8');
  assert.ok(after.startsWith('---\ntags:')); assert.match(after, /sk-abcdefghijklmnopqrstuvwx/, 'no reescribe lo que ya existía');
  assert.ok(after.endsWith('<!-- NEURONAS END -->\n\n## Avance\nCierre listo\n'), 'añade al final, fuera del bloque');

  assert.equal((await call('note_append', { path: '04 - Proyectos/Nueva.md', content: 'x' })).result.isError, true, 'no crea sin permiso');
  assert.equal((await call('note_append', { path: '04 - Proyectos/Sub/Nueva.md', content: 'Hola', create: true })).result.isError, undefined);
  assert.equal(await fs.readFile(path.join(vault, '04 - Proyectos', 'Sub', 'Nueva.md'), 'utf8'), 'Hola\n');
  assert.equal((await call('note_append', { path: '09 - Memoria IA/Decisiones/X.md', content: 'x', create: true })).result.isError, true);
  assert.equal((await call('note_append', { path: '../fuera.md', content: 'x' })).result.isError, true);
  assert.equal(await fs.readFile(path.join(root, 'fuera.md'), 'utf8'), 'secreto de afuera');
});

test('MCP cambia solo las claves pedidas del frontmatter', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'neuronas-front-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const config = { vault: root };
  const call = (name, args) => handleRequest({ id: 1, method: 'tools/call', params: { name, arguments: args } }, config);
  await fs.writeFile(path.join(root, 'A.md'), '---\r\ntitulo: "Hola: mundo"\r\ntags:\r\n  - viejo\r\nestado: borrador\r\n---\r\nCuerpo\r\n');
  const ok = await call('note_frontmatter', { path: 'A.md', set: { tags: ['trabajo', 'carrousel'], prioridad: 2 }, remove: ['estado'] });
  assert.equal(ok.result.isError, undefined);
  assert.equal(await fs.readFile(path.join(root, 'A.md'), 'utf8'), '---\r\ntitulo: "Hola: mundo"\r\ntags:\r\n  - "trabajo"\r\n  - "carrousel"\r\nprioridad: 2\r\n---\r\nCuerpo\r\n');
  await fs.writeFile(path.join(root, 'B.md'), 'Sin frontmatter\n');
  await call('note_frontmatter', { path: 'B.md', set: { listo: true } });
  assert.equal(await fs.readFile(path.join(root, 'B.md'), 'utf8'), '---\nlisto: true\n---\nSin frontmatter\n');
  assert.equal((await call('note_frontmatter', { path: 'B.md', set: { 'mala\nclave': 'x' } })).result.isError, true);
  assert.equal((await call('note_frontmatter', { path: 'B.md', set: { obj: { a: 1 } } })).result.isError, true);
  assert.equal((await call('note_frontmatter', { path: 'B.md' })).result.isError, true);
});
