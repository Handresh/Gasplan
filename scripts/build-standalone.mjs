import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = f => readFile(path.join(root, f), 'utf8');
let html = await read('index.html');
const css = (await read('src/styles.css')).trimEnd();
const js = (await read('src/app.js')).trimEnd();
const modelScripts = ['src/model/network.cjs','src/model/project.cjs','src/model/draft.cjs'];
const cssLink = '  <link rel="stylesheet" href="./src/styles.css" />';
const jsLink = '<script src="./src/app.js"></script>';
if (!html.includes(cssLink) || !html.includes(jsLink)) {
  throw new Error('No se encontraron las referencias a CSS/JS en index.html');
}
html = html.replace(cssLink, `  <style>\n${css}\n  </style>`)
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
