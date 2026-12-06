import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, access, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const root = new URL('../', import.meta.url);
const read = async name => readFile(new URL(name, root), 'utf8');
const require = createRequire(import.meta.url);
const project = require('../src/model/project.cjs');
const hydraulics = require('../src/engineering/hydraulics.cjs');
const createScene = require('../src/view/scene.cjs');

function readPngDimensions(buf) {
  assert.ok(buf.byteLength > 24, 'PNG demasiado pequeño');
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'firma PNG inválida');
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20)
  };
}

test('manifest.webmanifest define metadatos PWA válidos e iconos existentes con dimensiones reales', async () => {
  const raw = await read('manifest.webmanifest');
  const manifest = JSON.parse(raw);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.orientation, 'any');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 4);

  const byPurpose = new Map(manifest.icons.map(icon => [`${icon.sizes}:${icon.purpose}`, icon]));
  assert.ok(byPurpose.has('192x192:any'));
  assert.ok(byPurpose.has('512x512:any'));
  assert.ok(byPurpose.has('512x512:maskable'));
  assert.ok(byPurpose.has('any:any'));

  const expectedSizes = {
    'src/assets/icons/icon-192.png': 192,
    'src/assets/icons/icon-512.png': 512,
    'src/assets/icons/icon-maskable-512.png': 512,
    'src/assets/icons/apple-touch-icon.png': 180
  };
  for (const [relPath, size] of Object.entries(expectedSizes)) {
    const buf = await readFile(new URL(relPath, root));
    const dims = readPngDimensions(buf);
    assert.deepEqual(dims, { width: size, height: size }, `${relPath} debe ser ${size}x${size}`);
  }
  const svg = await read('src/assets/icons/icon.svg');
  assert.match(svg, /<svg[^>]+viewBox="0 0 512 512"/);
});

test('sw.js es sintácticamente válido y precachea todos los recursos de index.html existentes en disco', async () => {
  const swSource = await read('sw.js');
  assert.doesNotThrow(() => new vm.Script(swSource, { filename: 'sw.js' }));
  assert.match(swSource, /new Request\(asset,\s*\{\s*cache:\s*'no-cache'\s*\}\)/);
  assert.match(swSource, /fetch\(request,\s*\{\s*cache:\s*'no-cache'\s*\}\)/);

  const appSource = await read('src/app.js');
  assert.match(appSource, /updateViaCache\s*:\s*'none'/);
  assert.match(appSource, /controllerchange/);
  assert.match(appSource, /reg\.update\(\)/);

  const match = swSource.match(/const\s+PRECACHE_ASSETS\s*=\s*(\[[\s\S]*?\]);/);
  assert.ok(match, 'sw.js debe declarar PRECACHE_ASSETS');
  const assets = vm.runInNewContext(match[1]);
  assert.ok(Array.isArray(assets) && assets.length >= 15);

  for (const asset of assets) {
    const diskPath = asset === './' ? 'index.html' : asset.replace(/^\.\//, '');
    await access(new URL(diskPath, root));
  }

  const html = await read('index.html');
  const scriptSrcs = Array.from(html.matchAll(/<script\s+src="(\.\/[^"]+)"/g), m => m[1]);
  for (const src of ['./', './index.html', './manifest.webmanifest', './src/styles.css', ...scriptSrcs]) {
    assert.ok(assets.includes(src), `falta ${src} en PRECACHE_ASSETS de sw.js`);
  }
});

test('index.html incluye etiquetas PWA, botón de instalación, visor expandible, UX smartphone e inputmode táctiles', async () => {
  const html = await read('index.html');
  const css = await read('src/styles.css');
  assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest" crossorigin="use-credentials"/);
  assert.match(html, /<link rel="apple-touch-icon" href="\.\/src\/assets\/icons\/apple-touch-icon\.png"/);
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes"/);
  assert.match(html, /id="installAppBtn"/);
  assert.match(html, /id="networkStatus"/);
  assert.match(html, /id="toggleViewerExpand"/);
  assert.match(html, /id="mobileActionsMenu"/);
  assert.match(html, /id="newProjectBtn"/);
  assert.match(html, /id="openProjectsBtn"/);
  assert.match(html, /id="saveProjectBtn"/);
  assert.match(html, /id="projectsModal"/);
  assert.match(html, /id="savedProjectsList"/);
  assert.match(html, /id="sceneLabels"/);
  assert.match(html, /src="\.\/src\/vendor\/three\.min\.js"/);
  assert.match(html, /src="\.\/src\/view\/scene-three\.cjs"/);
  assert.match(html, /id="addVentSectorBtn"/);
  assert.match(html, /id="ventSectorsList"/);
  assert.match(html, /☰ Menú/);
  assert.match(html, /id="toggleModelLabels"[^>]*aria-pressed="true"/);
  assert.match(html, /id="mobileWorkspaceTabs"/);
  assert.match(html, /id="mobileEditTab"/);
  assert.match(html, /data-mobile-pane="tramos"/);
  assert.match(html, /data-mobile-pane="editar"/);
  assert.match(html, /data-mobile-pane="mas"/);
  assert.match(html, /inputmode="decimal"/);
  assert.match(html, /inputmode="numeric"/);
  assert.match(css, /\.mobile-subtabs/);
  assert.match(css, /\.mobile-menu-panel/);
  assert.match(css, /\[data-mobile-tab="editar"\]/);
  assert.match(css, /#toggleModelLabels::before/);
  assert.match(css, /#toggleSourceCylinders::before/);
  assert.match(css, /#resetCamera::before/);
  assert.match(css, /#toggleViewerExpand::before/);
  assert.match(css, /\.btn-primary\.is-muted/);
  assert.match(css, /\.model-panel:not\(\.viewer-expanded\)\s*#scene\s*\{\s*touch-action:\s*pan-y/);
  assert.match(css, /\.model-panel:not\(\.viewer-expanded\)\s*\.viewer-tools\s*\{\s*display:\s*none/);
  const appSource = await read('src/app.js');
  assert.doesNotMatch(appSource, /\$\('addBtn'\)\.disabled\s*=\s*full/);
  assert.match(appSource, /addBtn\.setAttribute\('aria-disabled'/);
  assert.match(appSource, /id="addFromEditorBtn"/);
  assert.match(appSource, /splitSegmentForBranch/);
  assert.match(appSource, /isNavigationLocked\s*:\s*isMobileViewerLocked/);
});

test('el visor 3D soporta pan y pinch-to-zoom de dos dedos sin seleccionar accidentalmente', () => {
  const projectData = project.createDefaultProject();
  const events = new Map();
  let selectedCalls = 0;
  const context = { measureText: t => ({ width: String(t).length * 6 }), roundRect() {} };
  for (const m of ['arc', 'beginPath', 'clearRect', 'closePath', 'ellipse', 'fill', 'fillRect', 'fillText', 'lineTo', 'moveTo', 'rect', 'restore', 'save', 'setLineDash', 'setTransform', 'stroke']) {
    context[m] = () => {};
  }
  const canvas = {
    width: 0, height: 0,
    getBoundingClientRect: () => ({ width: 390, height: 320, left: 0, top: 0 }),
    getContext: () => context,
    addEventListener(name, handler) { events.set(name, handler); },
    setPointerCapture() {}
  };
  const elements = new Map([
    ['scene', canvas], ['toggleSourceCylinders', {}], ['toggleModelLabels', {}], ['resetCamera', {}], ['zoomIn', {}], ['zoomOut', {}]
  ]);
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  globalThis.document = { getElementById: id => elements.get(id) };
  globalThis.window = { devicePixelRatio: 1 };
  try {
    const scene = createScene({
      getProject: () => projectData,
      getSimulation: () => hydraulics.simulate(projectData),
      getSelected: () => 'T-AB',
      getSelectedSubsegment: () => null,
      getPage: () => 'modelo',
      onSelect() { selectedCalls++; },
      pressureStatus: hydraulics.pressureStatus,
      applianceName: project.applianceName,
      diaLabel: mm => project.diaOptions.find(([, v]) => v === Number(mm))?.[0] || '?'
    });
    scene.drawScene();
    const initial = scene.getCameraState();
    assert.equal(initial.zoom, 1);

    // Gesto de 2 dedos: separación + desplazamiento simultáneo
    events.get('pointerdown')({ pointerId: 1, pointerType: 'touch', clientX: 150, clientY: 160 });
    events.get('pointerdown')({ pointerId: 2, pointerType: 'touch', clientX: 250, clientY: 160 });
    events.get('pointermove')({ pointerId: 1, pointerType: 'touch', clientX: 140, clientY: 140 });
    events.get('pointermove')({ pointerId: 2, pointerType: 'touch', clientX: 290, clientY: 140 });
    events.get('pointerup')({ pointerId: 2, pointerType: 'touch', clientX: 290, clientY: 140 });
    events.get('pointerup')({ pointerId: 1, pointerType: 'touch', clientX: 140, clientY: 140 });

    const after = scene.getCameraState();
    assert.ok(after.zoom > initial.zoom, `pinch debe acercar el zoom (${after.zoom} > ${initial.zoom})`);
    assert.ok(after.target && after.target.some(v => Math.abs(v) > 1e-4), 'pan de dos dedos debe desplazar camera.target');
    assert.equal(selectedCalls, 0, 'el gesto de dos dedos no debe disparar onSelect');
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test('el visor 3D queda estático en móvil sin ampliar y vuelve a moverse al ampliar', () => {
  const projectData = project.createDefaultProject();
  const events = new Map();
  let locked = true;
  const context = { measureText: t => ({ width: String(t).length * 6 }), roundRect() {} };
  for (const m of ['arc', 'beginPath', 'clearRect', 'closePath', 'ellipse', 'fill', 'fillRect', 'fillText', 'lineTo', 'moveTo', 'rect', 'restore', 'save', 'setLineDash', 'setTransform', 'stroke']) {
    context[m] = () => {};
  }
  const canvas = {
    width: 0, height: 0,
    getBoundingClientRect: () => ({ width: 390, height: 280, left: 0, top: 0 }),
    getContext: () => context,
    addEventListener(name, handler) { events.set(name, handler); },
    setPointerCapture() {}
  };
  const zoomInBtn = {}, zoomOutBtn = {}, resetBtn = {};
  const elements = new Map([
    ['scene', canvas], ['toggleSourceCylinders', {}], ['toggleModelLabels', {}], ['resetCamera', resetBtn], ['zoomIn', zoomInBtn], ['zoomOut', zoomOutBtn]
  ]);
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  globalThis.document = { getElementById: id => elements.get(id) };
  globalThis.window = { devicePixelRatio: 1 };
  try {
    const scene = createScene({
      getProject: () => projectData,
      getSimulation: () => hydraulics.simulate(projectData),
      getSelected: () => 'T-AB',
      getSelectedSubsegment: () => null,
      getPage: () => 'modelo',
      onSelect() {},
      pressureStatus: hydraulics.pressureStatus,
      applianceName: project.applianceName,
      diaLabel: mm => project.diaOptions.find(([, v]) => v === Number(mm))?.[0] || '?',
      isNavigationLocked: () => locked
    });
    scene.drawScene();
    const initial = scene.getCameraState();

    // Intentos con vista bloqueada (no ampliada): 1 dedo, 2 dedos, rueda, doble clic y botones + / -
    events.get('pointerdown')({ pointerId: 1, pointerType: 'touch', clientX: 120, clientY: 140 });
    events.get('pointermove')({ pointerId: 1, pointerType: 'touch', clientX: 220, clientY: 190 });
    events.get('pointerup')({ pointerId: 1, pointerType: 'touch', clientX: 220, clientY: 190 });

    events.get('pointerdown')({ pointerId: 1, pointerType: 'touch', clientX: 140, clientY: 140 });
    events.get('pointerdown')({ pointerId: 2, pointerType: 'touch', clientX: 220, clientY: 140 });
    events.get('pointermove')({ pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });
    events.get('pointermove')({ pointerId: 2, pointerType: 'touch', clientX: 280, clientY: 140 });
    events.get('pointerup')({ pointerId: 2, pointerType: 'touch', clientX: 280, clientY: 140 });
    events.get('pointerup')({ pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 100 });

    events.get('wheel')({ deltaY: -100, clientX: 180, clientY: 140, preventDefault() {} });
    events.get('dblclick')({ clientX: 180, clientY: 140 });
    zoomInBtn.onclick();
    zoomOutBtn.onclick();

    assert.deepEqual(scene.getCameraState(), initial, 'la cámara no debe cambiar mientras está bloqueada');

    // Al ampliar (locked = false), vuelve a permitir girar y acercar
    locked = false;
    events.get('pointerdown')({ pointerId: 1, pointerType: 'touch', clientX: 120, clientY: 140 });
    events.get('pointermove')({ pointerId: 1, pointerType: 'touch', clientX: 180, clientY: 165 });
    events.get('pointerup')({ pointerId: 1, pointerType: 'touch', clientX: 180, clientY: 165 });
    zoomInBtn.onclick();
    const expanded = scene.getCameraState();
    assert.notEqual(expanded.yaw, initial.yaw, 'al ampliar debe permitir rotar');
    assert.ok(expanded.zoom > initial.zoom, 'al ampliar debe permitir hacer zoom');

    // Al salir de ampliar y redibujar, vuelve a encuadrar automáticamente toda la red
    locked = true;
    scene.drawScene();
    assert.deepEqual(scene.getCameraState(), initial, 'al volver a modo estático debe reencuadrar la red');
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

async function walkFiles(dir) {
  const results = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...await walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

test('netlify.toml y build-web empaquetan solo la PWA pública sin archivos privados ni splats inválidos', async () => {
  const toml = await read('netlify.toml');
  const firstLine = toml.split(/\r?\n/)[0].trim();
  assert.equal(firstLine, '"$schema" = "https://open-api.netlify.com/netlify.schema.json"');
  assert.match(toml, /command\s*=\s*"npm run build:web"/);
  assert.match(toml, /publish\s*=\s*"dist\/web"/);
  assert.doesNotMatch(toml, /\/\*\.cjs/, 'Netlify no permite asterisco mid-path como /*.cjs');

  for (const seg of ['/src/model/*', '/src/engineering/*', '/src/view/*', '/src/vendor/*', '/src/export/*']) {
    const escaped = seg.replaceAll('/', '\\/').replaceAll('*', '\\*');
    assert.match(
      toml,
      new RegExp(`for\\s*=\\s*"${escaped}"[\\s\\S]*?Content-Type\\s*=\\s*"text\\/javascript; charset=utf-8"`),
      `falta cabecera text/javascript para ${seg}`
    );
  }
  assert.match(
    toml,
    /for\s*=\s*"\/manifest\.webmanifest"[\s\S]*?Content-Type\s*=\s*"application\/manifest\+json; charset=utf-8"/
  );
  assert.match(
    toml,
    /for\s*=\s*"\/sw\.js"[\s\S]*?Cache-Control\s*=\s*"no-cache"/
  );

  const gitignore = await read('.gitignore');
  assert.match(gitignore, /^\.netlify\/?$/m, '.gitignore debe incluir .netlify');

  const rootDir = fileURLToPath(root);
  execFileSync(process.execPath, [path.join(rootDir, 'scripts', 'build-web.mjs')], { cwd: rootDir });

  const distWeb = path.join(rootDir, 'dist', 'web');
  for (const reqFile of ['index.html', 'manifest.webmanifest', 'sw.js', '_headers', '.nojekyll']) {
    await access(path.join(distWeb, reqFile));
  }

  const distHtml = await readFile(path.join(distWeb, 'index.html'), 'utf8');
  assert.doesNotMatch(distHtml, /\.cjs"/, 'dist/web/index.html no debe referenciar archivos .cjs');
  assert.match(distHtml, /\.\/src\/model\/project\.js"/);
  assert.match(distHtml, /\.\/src\/vendor\/three\.min\.js"/);
  assert.match(distHtml, /\.\/src\/view\/scene-three\.js"/);

  const workflow = await read('.github/workflows/deploy-pages.yml');
  assert.match(workflow, /npm run build:web/);
  assert.match(workflow, /path:\s*dist\/web/);

  const swSource = await readFile(path.join(distWeb, 'sw.js'), 'utf8');
  assert.doesNotThrow(() => new vm.Script(swSource, { filename: 'dist/web/sw.js' }));
  assert.match(swSource, /const\s+CACHE_NAME\s*=\s*'gasplan3d-v0\.3\.8-[0-9a-f]{8}';/);
  const precacheMatch = swSource.match(/const\s+PRECACHE_ASSETS\s*=\s*(\[[\s\S]*?\]);/);
  assert.ok(precacheMatch);
  const assets = vm.runInNewContext(precacheMatch[1]);
  for (const asset of assets) {
    const rel = asset === './' ? 'index.html' : asset.replace(/^\.\//, '');
    await access(path.join(distWeb, rel));
  }

  for (const forbidden of ['reference', 'standalone', 'tests', 'docs', 'scripts']) {
    await assert.rejects(access(path.join(distWeb, forbidden)), `dist/web no debe incluir ${forbidden}`);
  }

  const allFiles = await walkFiles(distWeb);
  assert.ok(
    !allFiles.some(file => file.toLowerCase().endsWith('.pdf')),
    'dist/web no debe contener ningún archivo .pdf'
  );
  assert.ok(
    !allFiles.some(file => file.toLowerCase().endsWith('.cjs')),
    'dist/web no debe contener archivos .cjs para ser 100 % compatible con GitHub Pages'
  );
});
