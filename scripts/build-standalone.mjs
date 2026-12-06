import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = f => readFile(path.join(root, f), 'utf8');
let html = await read('index.html');
const css = (await read('src/styles.css')).trimEnd();
const js = (await read('src/app.js')).trimEnd();
const iconSvg = await read('src/assets/icons/icon.svg');
const iconDataUri = `data:image/svg+xml;base64,${Buffer.from(iconSvg, 'utf8').toString('base64')}`;

const modelScripts = ['src/model/fitting-catalog.cjs','src/model/network.cjs','src/model/source-assembly.cjs','src/model/fittings.cjs','src/model/project.cjs','src/model/draft.cjs','src/model/history.cjs','src/engineering/pipe-catalog.cjs','src/engineering/hydraulics.cjs','src/assets/regulador-45kg-data.js','src/vendor/three.min.js','src/view/regulator-model.cjs','src/view/scene.cjs','src/view/scene-three.cjs','src/export/sheet-svg.cjs','src/export/cad-dxf.cjs','src/export/pdf.cjs'];
const cssLink = '  <link rel="stylesheet" href="./src/styles.css" />';
const jsLink = '<script src="./src/app.js"></script>';
if (!html.includes(cssLink) || !html.includes(jsLink)) {
  throw new Error('No se encontraron las referencias a CSS/JS en index.html');
}
html = html
  .replace(/\s*<link rel="manifest" href="\.\/manifest\.webmanifest"(?:\s+crossorigin="use-credentials")?\s*\/>/g, '')
  .replace(/\s*<link rel="apple-touch-icon" href="\.\/src\/assets\/icons\/apple-touch-icon\.png" \/>/g, '')
  .replace('href="./src/assets/icons/icon.svg"', `href="${iconDataUri}"`)
  .replace(cssLink, `  <style>\n${css}\n  </style>`)
  .replace(jsLink, `<script>\n${js}\n</script>`);

for (const source of modelScripts) {
  const scriptLink = `<script src="./${source.replaceAll('\\','/')}"></script>`;
  if (!html.includes(scriptLink)) throw new Error(`No se encontró la referencia a ${source} en index.html`);
  html = html.replace(scriptLink, `<script>\n${(await read(source)).trimEnd()}\n</script>`);
}
await mkdir(path.join(root, 'dist'), {recursive: true});
const dest = path.join(root, 'dist', 'GasPlan_3D.html');
await writeFile(dest, html, 'utf8');
console.log(`Archivo único generado: ${dest}`);
