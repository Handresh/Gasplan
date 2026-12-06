import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const modelPath = path.join(root, 'src/assets/regulador-45kg.glb');
const dataPath = path.join(root, 'src/assets/regulador-45kg-data.js');
const base64 = (await readFile(modelPath)).toString('base64');
const source = `// Generado desde src/assets/regulador-45kg.glb por scripts/embed-regulator-model.mjs.\n` +
  `(function(root){root.GasPlan3D??={};root.GasPlan3D.regulatorGlbBase64='${base64}';})(globalThis);\n`;

await writeFile(dataPath, source, 'utf8');
console.log(`Modelo GLB integrado: ${dataPath}`);
