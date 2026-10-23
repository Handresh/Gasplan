import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = new URL('../', import.meta.url);
const read = async name => readFile(new URL(name, root), 'utf8');
const require = createRequire(import.meta.url);
const network = require('../src/model/network.cjs');
const project = require('../src/model/project.cjs');
const draft = require('../src/model/draft.cjs');

test('la interfaz referencia los archivos editables', async () => {
  const html = await read('index.html');
  assert.match(html, /src\/styles\.css/);
  assert.match(html, /src\/app\.js/);
  for (const id of ['scene', 'exportPdfBtn', 'editor', 'segmentList']) {
    // El contrato concreto se verifica por presencia de ID o por el evento implementado.
    assert.ok(html.includes(id), `Falta identificador o control ${id}`);
  }
});

test('diámetros nominales en orden y artefactos adicionales', async () => {
  const model = await read('src/model/project.cjs');
  assert.match(model, /\['3\/8',9\.525\],\['1\/2',12\.7\],\['3\/4',19\.05\],\['1',25\.4\],\['2',50\.8\],\['3',76\.2\]/);
  assert.match(model, /'Baño maría'/);
  assert.match(model, /'Anafre'/);
});

test('existen las rutas para PDF, SVG y los dos exportadores DXF', async () => {
  const js = await read('src/app.js');
  for (const name of ['downloadIsoPdf', 'downloadIsoSvg', 'downloadIsoDxf', 'downloadTextDxf', 'svgA2ToEditableTextDxf']) {
    assert.ok(js.includes('function '+name+'('), `Falta ${name}`);
  }
  assert.match(js, /NO descarga DWG nativo/);
});

test('ejemplo JSON contiene red ramificada válida a nivel de esquema', async () => {
  const data = JSON.parse(await read('examples/proyecto-demostrativo.json'));
  assert.equal(data.format, 'GasPlan3D-demo');
  assert.deepEqual(data.segments.filter(s => s.startNode === 'B').map(s => s.id), ['T-BC','T-BD']);
  assert.ok(data.segments.every(s => s.id === `T-${s.startNode}${s.endNode}`));
});

test('normaliza el proyecto de ejemplo sin perder ramales y conserva sus datos', async () => {
  const original = JSON.parse(await read('examples/proyecto-demostrativo.json'));
  const normalized = project.normalizeProject(original);
  assert.deepEqual(normalized.segments.map(s => s.id), ['T-AB','T-BC','T-BD','T-CE','T-DF']);
  assert.equal(normalized.sheet.code, 'GP-ISO-001');
  assert.equal(normalized.vent.name, 'Cocina');
  network.validateNetwork(normalized.segments);
  assert.deepEqual(JSON.parse(project.exportProject(normalized)), normalized);
  assert.deepEqual(original.segments.map(s => s.id), ['T-AB','T-BC','T-BD','T-CE','T-DF']);
});

test('rechaza cruces y archivos inválidos sin mutar el proyecto recibido', async () => {
  const original = JSON.parse(await read('examples/proyecto-demostrativo.json'));
  const snapshot = structuredClone(original);
  original.segments.find(s => s.id === 'T-BD').dir = '+X';
  const invalidSnapshot = structuredClone(original);
  assert.throws(() => project.normalizeProject(original), /Cruce o solapamiento/);
  assert.deepEqual(original, invalidSnapshot);
  assert.throws(() => project.normalizeProject({...snapshot,vent:{...snapshot.vent,width:'ancho'}}), /numérico/);
  assert.throws(() => project.normalizeProject({...snapshot,format:'otro'}), /Formato no reconocido/);
});

test('migración conserva una cadena de un proyecto anterior sin nodos explícitos', () => {
  const base = project.createDefaultProject();
  const legacy = {
    format:'GasPlan3D-demo', gas:'GN',
    segments:base.segments.slice(0,2).map(({startNode,endNode,...segment}) => segment)
  };
  const normalized = project.normalizeProject(legacy);
  assert.deepEqual(normalized.segments.map(s => [s.id,s.startNode,s.endNode,s.from]), [
    ['T-AB','A','B','ROOT'],['T-BC','B','C','T-AB']
  ]);
  assert.equal(normalized.gas, 'GN');
});

test('borrador local se guarda y restaura con una marca temporal', () => {
  const values = new Map();
  const storage = {getItem:key => values.get(key) ?? null, setItem:(key,value) => values.set(key,value)};
  const input = project.createDefaultProject();
  input.name = 'Proyecto recuperable';
  const savedAt = '2026-10-23T10:00:00.000Z';
  assert.equal(draft.saveDraft(input, storage, savedAt), savedAt);
  const restored = draft.loadDraft(storage);
  assert.equal(restored.savedAt, savedAt);
  assert.equal(restored.project.name, 'Proyecto recuperable');
  assert.equal(restored.project.segments.length, input.segments.length);
});
