import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../', import.meta.url));
const outDir = path.join(root, 'dist', 'web');

const DIRECT_FILES = [
  'manifest.webmanifest',
  'src/styles.css',
  'src/app.js',
  'src/vendor/three.min.js',
  'src/assets/regulador-45kg-data.js'
];

const CJS_DIRS = [
  'src/model',
  'src/engineering',
  'src/view',
  'src/export'
];

const HEADERS_CONTENT = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin

/src/model/*
  Content-Type: text/javascript; charset=utf-8

/src/engineering/*
  Content-Type: text/javascript; charset=utf-8

/src/view/*
  Content-Type: text/javascript; charset=utf-8

/src/vendor/*
  Content-Type: text/javascript; charset=utf-8

/src/export/*
  Content-Type: text/javascript; charset=utf-8

/manifest.webmanifest
  Content-Type: application/manifest+json; charset=utf-8

/sw.js
  Content-Type: text/javascript; charset=utf-8
  Cache-Control: no-cache
`;

async function copyFileRel(relPath) {
  const src = path.join(root, relPath);
  const dest = path.join(outDir, relPath);
  await mkdir(path.dirname(dest), { recursive: true });
  await cp(src, dest);
}

async function copyCjsDirAsJs(relDir) {
  const srcDir = path.join(root, relDir);
  const destDir = path.join(outDir, relDir);
  await mkdir(destDir, { recursive: true });
  const entries = await readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith('.cjs')) {
      const targetName = entry.name.replace(/\.cjs$/, '.js');
      await cp(path.join(srcDir, entry.name), path.join(destDir, targetName));
    }
  }
}

async function collectStats(dir) {
  let files = 0;
  let bytes = 0;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = await collectStats(full);
      files += sub.files;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += (await stat(full)).size;
    }
  }
  return { files, bytes };
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

for (const relPath of DIRECT_FILES) {
  await copyFileRel(relPath);
}

await cp(
  path.join(root, 'src', 'assets', 'icons'),
  path.join(outDir, 'src', 'assets', 'icons'),
  { recursive: true }
);

for (const relDir of CJS_DIRS) {
  await copyCjsDirAsJs(relDir);
}

// Reemitir index.html y sw.js apuntando a .js para compatibilidad directa con GitHub Pages
const indexHtml = await readFile(path.join(root, 'index.html'), 'utf8');
await writeFile(
  path.join(outDir, 'index.html'),
  indexHtml.replace(/\.cjs"><\/script>/g, '.js"></script>'),
  'utf8'
);

await writeFile(path.join(outDir, '.nojekyll'), '', 'utf8');
await writeFile(path.join(outDir, '_headers'), HEADERS_CONTENT, 'utf8');

const rawSwSource = await readFile(path.join(root, 'sw.js'), 'utf8');
const swWithJsAssets = rawSwSource.replace(/\.cjs'/g, ".js'");
const match = swWithJsAssets.match(/const\s+PRECACHE_ASSETS\s*=\s*(\[[\s\S]*?\]);/);
if (!match) {
  throw new Error('No se encontró PRECACHE_ASSETS en sw.js');
}
const precacheAssets = vm.runInNewContext(match[1]);
for (const asset of precacheAssets) {
  const relAsset = asset === './' ? 'index.html' : asset.replace(/^\.\//, '');
  const target = path.join(outDir, relAsset);
  try {
    const info = await stat(target);
    if (!info.isFile()) {
      throw new Error(`No es archivo: ${relAsset}`);
    }
  } catch {
    throw new Error(`Falta en dist/web el recurso precacheado en sw.js: ${relAsset}`);
  }
}

const uniqueAssets = [...new Set(
  precacheAssets.map(asset => (asset === './' ? 'index.html' : asset.replace(/^\.\//, '')))
)].sort();
const hasher = createHash('sha256');
for (const relAsset of uniqueAssets) {
  hasher.update(`${relAsset}\0`);
  hasher.update(await readFile(path.join(outDir, relAsset)));
  hasher.update('\0');
}
const shortHash = hasher.digest('hex').slice(0, 8);
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const cacheVersion = `gasplan3d-v${pkg.version}-${shortHash}`;
const updatedSw = swWithJsAssets.replace(
  /const\s+CACHE_NAME\s*=\s*'[^']+';/,
  `const CACHE_NAME = '${cacheVersion}';`
);
if (updatedSw === swWithJsAssets) {
  throw new Error('No se pudo actualizar CACHE_NAME en dist/web/sw.js');
}
await writeFile(path.join(outDir, 'sw.js'), updatedSw, 'utf8');

const summary = await collectStats(outDir);
console.log(
  `Paquete web PWA generado en: ${outDir} (${summary.files} archivos, ${(summary.bytes / 1024).toFixed(1)} KB, ${cacheVersion})`
);
