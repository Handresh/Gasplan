import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = async name => readFile(new URL(name, root), 'utf8');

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
  const js = await read('src/app.js');
  assert.match(js, /\['3\/8',9\.525\],\['1\/2',12\.7\],\['3\/4',19\.05\],\['1',25\.4\],\['2',50\.8\],\['3',76\.2\]/);
  assert.match(js, /'Baño maría'/);
  assert.match(js, /'Anafre'/);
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
