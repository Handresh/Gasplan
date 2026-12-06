import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const modelPath = path.join(root, 'src/assets/regulador-45kg.glb');

const COMPONENT_TYPES = {
  5120: { bytes: 1, read: (v, o) => v.getInt8(o), normalized: true },
  5121: { bytes: 1, read: (v, o) => v.getUint8(o), normalized: true },
  5122: { bytes: 2, read: (v, o) => v.getInt16(o, true), normalized: true },
  5123: { bytes: 2, read: (v, o) => v.getUint16(o, true), normalized: true },
  5125: { bytes: 4, read: (v, o) => v.getUint32(o, true), normalized: true },
  5126: { bytes: 4, read: (v, o) => v.getFloat32(o, true), normalized: false }
};
const COMPONENT_COUNTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

function multiplyMat4(a, b) {
  const result = new Array(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      for (let k = 0; k < 4; k++) {
        result[col * 4 + row] += a[k * 4 + row] * b[col * 4 + k];
      }
    }
  }
  return result;
}

function localMatrix(node) {
  if (node.matrix) return node.matrix;
  const [x, y, z, w] = node.rotation || [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale || [1, 1, 1];
  const [tx, ty, tz] = node.translation || [0, 0, 0];
  return [
    (1 - 2 * y * y - 2 * z * z) * sx, (2 * x * y + 2 * w * z) * sx, (2 * x * z - 2 * w * y) * sx, 0,
    (2 * x * y - 2 * w * z) * sy, (1 - 2 * x * x - 2 * z * z) * sy, (2 * y * z + 2 * w * x) * sy, 0,
    (2 * x * z + 2 * w * y) * sz, (2 * y * z - 2 * w * x) * sz, (1 - 2 * x * x - 2 * y * y) * sz, 0,
    tx, ty, tz, 1
  ];
}

function transformPoint(matrix, x, y, z) {
  const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15] || 1;
  return [
    (matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / w,
    (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / w,
    (matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14]) / w
  ];
}

function parseGlbPieces(bytes) {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || header.getUint32(0, true) !== 0x46546c67) {
    throw new Error('Cabecera GLB inválida');
  }
  let offset = 12;
  let json = null;
  let binary = null;
  while (offset + 8 <= bytes.byteLength) {
    const len = header.getUint32(offset, true);
    const type = header.getUint32(offset + 4, true);
    const start = offset + 8;
    const end = start + len;
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(bytes.subarray(start, end)).trim());
    else if (type === 0x004e4942) binary = bytes.subarray(start, end);
    offset = end;
  }
  const binaryView = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);

  function readAccessor(index) {
    const item = json.accessors[index];
    const view = json.bufferViews[item.bufferView];
    const type = COMPONENT_TYPES[item.componentType];
    const width = COMPONENT_COUNTS[item.type];
    const stride = view.byteStride || type.bytes * width;
    const base = (view.byteOffset || 0) + (item.byteOffset || 0);
    const values = new Float32Array(item.count * width);
    for (let row = 0; row < item.count; row++) {
      for (let col = 0; col < width; col++) {
        let val = type.read(binaryView, base + row * stride + col * type.bytes);
        if (item.normalized && type.normalized) {
          if (item.componentType === 5120) val = Math.max(val / 127, -1);
          else if (item.componentType === 5122) val = Math.max(val / 32767, -1);
          else if (item.componentType === 5121) val /= 255;
          else if (item.componentType === 5123) val /= 65535;
          else if (item.componentType === 5125) val /= 4294967295;
        }
        values[row * width + col] = val;
      }
    }
    return { values, width, count: item.count };
  }

  const pieces = [];
  let globalMinY = Infinity;
  let globalMaxY = -Infinity;
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const scene = json.scenes?.[json.scene || 0];
  const roots = scene?.nodes || json.nodes?.map((_, i) => i).filter(i => !json.nodes.some(n => n.children?.includes(i))) || [];

  function visit(nodeIndex, parentMatrix, visited = new Set()) {
    if (visited.has(nodeIndex)) return;
    visited.add(nodeIndex);
    const node = json.nodes[nodeIndex];
    if (!node) return;
    const world = multiplyMat4(parentMatrix, localMatrix(node));
    if (node.mesh != null) {
      const mesh = json.meshes[node.mesh];
      const meshName = mesh?.name || node.name || '';
      for (const primitive of mesh?.primitives || []) {
        if (primitive.mode != null && primitive.mode !== 4) continue;
        const posAcc = readAccessor(primitive.attributes.POSITION);
        const colAcc = primitive.attributes.COLOR_0 == null ? null : readAccessor(primitive.attributes.COLOR_0);
        const idxAcc = primitive.indices == null ? null : readAccessor(primitive.indices);
        const material = json.materials?.[primitive.material]?.pbrMetallicRoughness?.baseColorFactor || [0.72, 0.75, 0.77, 1];
        const count = idxAcc ? idxAcc.count : posAcc.count;
        const vertexCount = posAcc.count;
        const positions = new Float32Array(vertexCount * 3);
        const colors = new Float32Array(vertexCount * 3);

        for (let v = 0; v < vertexCount; v++) {
          const [wx, wy, wz] = transformPoint(
            world,
            posAcc.values[v * 3],
            posAcc.values[v * 3 + 1],
            posAcc.values[v * 3 + 2]
          );
          positions[v * 3] = wx;
          positions[v * 3 + 1] = wy;
          positions[v * 3 + 2] = wz;
          if (wy < globalMinY) globalMinY = wy;
          if (wy > globalMaxY) globalMaxY = wy;
          if (colAcc) {
            for (let c = 0; c < 3; c++) {
              let cv = colAcc.values[v * colAcc.width + c] ?? 1;
              if (cv > 1) cv /= 255;
              colors[v * 3 + c] = Math.max(0, Math.min(1, cv));
            }
          } else {
            for (let c = 0; c < 3; c++) {
              colors[v * 3 + c] = Math.max(0, Math.min(1, material[c] ?? 1));
            }
          }
        }

        const indices = new Uint32Array(count);
        for (let i = 0; i < count; i++) {
          indices[i] = idxAcc ? idxAcc.values[i] : i;
        }
        pieces.push({ name: meshName, positions, colors, indices });
      }
    }
    for (const child of node.children || []) visit(child, world, visited);
  }

  const visited = new Set();
  for (const rootIdx of roots) visit(rootIdx, identity, visited);
  return { pieces, globalMinY, globalMaxY };
}

function clusterPiece(piece, cellSize, globalMinY, globalMaxY) {
  const cellMap = new Map();
  const vertices = [];
  const vertexToCluster = new Int32Array(piece.positions.length / 3);
  const invCell = 1 / cellSize;

  for (let v = 0; v < vertexToCluster.length; v++) {
    const x = piece.positions[v * 3];
    const y = piece.positions[v * 3 + 1];
    const z = piece.positions[v * 3 + 2];
    const r = piece.colors[v * 3];
    const g = piece.colors[v * 3 + 1];
    const b = piece.colors[v * 3 + 2];
    const cx = Math.round(x * invCell);
    const cy = Math.round(y * invCell);
    const cz = Math.round(z * invCell);
    const key = `${cx}|${cy}|${cz}`;
    let clusterIndex = cellMap.get(key);
    if (clusterIndex === undefined) {
      clusterIndex = vertices.length;
      cellMap.set(key, clusterIndex);
      vertices.push({
        sx: 0, sy: 0, sz: 0,
        sr: 0, sg: 0, sb: 0,
        count: 0,
        hasGlobalMinY: false,
        hasGlobalMaxY: false
      });
    }
    const cell = vertices[clusterIndex];
    cell.sx += x;
    cell.sy += y;
    cell.sz += z;
    cell.sr += r;
    cell.sg += g;
    cell.sb += b;
    cell.count++;
    if (Math.abs(y - globalMinY) < 1e-4) cell.hasGlobalMinY = true;
    if (Math.abs(y - globalMaxY) < 1e-4) cell.hasGlobalMaxY = true;
    vertexToCluster[v] = clusterIndex;
  }

  const rawTris = [];
  const seenTris = new Set();
  for (let i = 0; i + 2 < piece.indices.length; i += 3) {
    const a = vertexToCluster[piece.indices[i]];
    const b = vertexToCluster[piece.indices[i + 1]];
    const c = vertexToCluster[piece.indices[i + 2]];
    if (a === b || b === c || a === c) continue;
    // Evitar duplicados exactos de triángulos colapsados en una misma orientación
    const min = Math.min(a, b, c);
    let key;
    if (min === a) key = `${a},${b},${c}`;
    else if (min === b) key = `${b},${c},${a}`;
    else key = `${c},${a},${b}`;
    if (seenTris.has(key)) continue;
    seenTris.add(key);
    rawTris.push(a, b, c);
  }

  if (rawTris.length === 0) return null;

  // Compactar solo vértices referenciados
  const usedMap = new Int32Array(vertices.length).fill(-1);
  const outPositions = [];
  const outColors = [];
  const outIndices = [];
  let nextVert = 0;

  for (let i = 0; i < rawTris.length; i++) {
    const oldIdx = rawTris[i];
    let mapped = usedMap[oldIdx];
    if (mapped === -1) {
      mapped = nextVert++;
      usedMap[oldIdx] = mapped;
      const cell = vertices[oldIdx];
      const n = cell.count;
      let y = cell.sy / n;
      if (cell.hasGlobalMinY) y = globalMinY;
      else if (cell.hasGlobalMaxY) y = globalMaxY;
      outPositions.push(cell.sx / n, y, cell.sz / n);
      outColors.push(cell.sr / n, cell.sg / n, cell.sb / n);
    }
    outIndices.push(mapped);
  }

  return {
    positions: new Float32Array(outPositions),
    colors: new Float32Array(outColors),
    indices: new Uint32Array(outIndices)
  };
}

function simplifyWithCellSize(pieces, cellSize, globalMinY, globalMaxY) {
  const simplified = [];
  let totalVertices = 0;
  let totalTriangles = 0;
  for (const piece of pieces) {
    let result = clusterPiece(piece, cellSize, globalMinY, globalMaxY);
    if (!result) result = clusterPiece(piece, cellSize * 0.5, globalMinY, globalMaxY);
    if (!result) result = clusterPiece(piece, cellSize * 0.25, globalMinY, globalMaxY);
    if (!result) {
      result = {
        positions: piece.positions,
        colors: piece.colors,
        indices: piece.indices
      };
    }
    simplified.push(result);
    totalVertices += result.positions.length / 3;
    totalTriangles += result.indices.length / 3;
  }
  return { simplified, totalVertices, totalTriangles };
}

function buildCompactGlb(simplified) {
  let totalVertices = 0;
  let totalIndices = 0;
  for (const part of simplified) {
    totalVertices += part.positions.length / 3;
    totalIndices += part.indices.length;
  }
  if (totalVertices >= 65535) {
    throw new Error(`Demasiados vértices (${totalVertices}) para índices Uint16`);
  }

  const posBytesLen = totalVertices * 12; // 3 * Float32
  const colBytesLen = totalVertices * 4;  // RGB + 1 byte padding (byteStride = 4)
  const idxBytesLen = totalIndices * 2;   // Uint16
  const idxPad = (4 - (idxBytesLen % 4)) % 4;
  const binLen = posBytesLen + colBytesLen + idxBytesLen + idxPad;

  const binBuffer = new ArrayBuffer(binLen);
  const binBytes = new Uint8Array(binBuffer);
  const posFloat = new Float32Array(binBuffer, 0, totalVertices * 3);
  const colView = new Uint8Array(binBuffer, posBytesLen, colBytesLen);
  const idxView = new Uint16Array(binBuffer, posBytesLen + colBytesLen, totalIndices);

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let vOffset = 0;
  let iOffset = 0;

  for (const part of simplified) {
    const vCount = part.positions.length / 3;
    for (let v = 0; v < vCount; v++) {
      const dst = (vOffset + v) * 3;
      const x = part.positions[v * 3];
      const y = part.positions[v * 3 + 1];
      const z = part.positions[v * 3 + 2];
      posFloat[dst] = x;
      posFloat[dst + 1] = y;
      posFloat[dst + 2] = z;
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;

      const cDst = (vOffset + v) * 4;
      colView[cDst] = Math.max(0, Math.min(255, Math.round(part.colors[v * 3] * 255)));
      colView[cDst + 1] = Math.max(0, Math.min(255, Math.round(part.colors[v * 3 + 1] * 255)));
      colView[cDst + 2] = Math.max(0, Math.min(255, Math.round(part.colors[v * 3 + 2] * 255)));
      colView[cDst + 3] = 255;
    }
    for (let i = 0; i < part.indices.length; i++) {
      idxView[iOffset + i] = vOffset + part.indices[i];
    }
    vOffset += vCount;
    iOffset += part.indices.length;
  }

  const gltf = {
    asset: { version: '2.0', generator: 'GasPlan3D-optimize-regulator-glb' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{
      name: 'Regulador45kg',
      primitives: [{
        attributes: { POSITION: 0, COLOR_0: 1 },
        indices: 2,
        mode: 4
      }]
    }],
    buffers: [{ byteLength: binLen }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytesLen, byteStride: 12, target: 34962 },
      { buffer: 0, byteOffset: posBytesLen, byteLength: colBytesLen, byteStride: 4, target: 34962 },
      { buffer: 0, byteOffset: posBytesLen + colBytesLen, byteLength: idxBytesLen, target: 34963 }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: totalVertices, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5121, normalized: true, count: totalVertices, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: totalIndices, type: 'SCALAR' }
    ]
  };

  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonLen = jsonRaw.length + jsonPad;
  const totalLen = 12 + 8 + jsonLen + 8 + binLen;

  const out = Buffer.alloc(totalLen);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);

  out.writeUInt32LE(jsonLen, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonRaw.copy(out, 20);
  for (let i = 0; i < jsonPad; i++) out[20 + jsonRaw.length + i] = 0x20;

  const binHeaderOffset = 20 + jsonLen;
  out.writeUInt32LE(binLen, binHeaderOffset);
  out.writeUInt32LE(0x004e4942, binHeaderOffset + 4);
  Buffer.from(binBytes).copy(out, binHeaderOffset + 8);

  return out;
}

const inputBytes = await readFile(modelPath);
const { pieces, globalMinY, globalMaxY } = parseGlbPieces(inputBytes);
const filteredPieces = pieces.filter(piece => !/rosca helicoidal interior/i.test(piece.name));

let chosen = null;
let chosenCell = null;
const candidates = [0.04, 0.05, 0.06, 0.075, 0.09, 0.11, 0.13, 0.16, 0.2];
for (const cellSize of candidates) {
  const attempt = simplifyWithCellSize(filteredPieces, cellSize, globalMinY, globalMaxY);
  chosen = attempt;
  chosenCell = cellSize;
  if (attempt.totalTriangles >= 1200 && attempt.totalTriangles <= 3500) break;
}
if (chosen.totalTriangles > 3500) {
  for (let cellSize = 0.22; cellSize <= 0.6; cellSize += 0.04) {
    const attempt = simplifyWithCellSize(filteredPieces, cellSize, globalMinY, globalMaxY);
    chosen = attempt;
    chosenCell = cellSize;
    if (attempt.totalTriangles <= 3500) break;
  }
}

const outputGlb = buildCompactGlb(chosen.simplified);
await writeFile(modelPath, outputGlb);

console.log(JSON.stringify({
  originalBytes: inputBytes.byteLength,
  optimizedBytes: outputGlb.byteLength,
  cellSize: chosenCell,
  piecesOriginal: pieces.length,
  piecesKept: filteredPieces.length,
  vertices: chosen.totalVertices,
  triangles: chosen.totalTriangles,
  globalMinY,
  globalMaxY
}));
