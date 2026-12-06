import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const iconsDir = path.join(root, 'src', 'assets', 'icons');

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="GasPlan 3D">
  <rect width="512" height="512" rx="112" fill="#14634d"/>
  <g fill="none" stroke="#ffffff" stroke-width="24" stroke-linecap="round" stroke-linejoin="round">
    <path d="M256 102 396 184v150L256 416 116 334V184L256 102Zm0 164 140-82M256 266 116 184M256 266v150"/>
  </g>
</svg>
`;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function signedDistRoundedRect(px, py, size, radius) {
  const half = size / 2;
  const innerHalf = half - radius;
  const dx = Math.max(Math.abs(px - half) - innerHalf, 0);
  const dy = Math.max(Math.abs(py - half) - innerHalf, 0);
  return Math.hypot(dx, dy) - radius;
}

function renderIconPng(size, { maskable = false, opaque = false } = {}) {
  const rgba = Buffer.alloc(size * size * 4);
  const bg = [20, 99, 77]; // #14634d
  const fg = [255, 255, 255];
  const cornerRadius = (maskable || opaque) ? 0 : size * 0.21875;

  // Escala del cubo isométrico (en maskable reducimos al 66% para safe-zone >= 20%)
  const scale = (maskable ? 0.66 : 1) * (size / 512);
  const cx = size / 2;
  const cy = size / 2;
  const pt = (x, y) => [cx + (x - 256) * scale, cy + (y - 256) * scale];

  const top = pt(256, 102);
  const tr = pt(396, 184);
  const br = pt(396, 334);
  const bot = pt(256, 416);
  const bl = pt(116, 334);
  const tl = pt(116, 184);
  const mid = pt(256, 266);

  const segments = [
    [top, tr], [tr, br], [br, bot], [bot, bl], [bl, tl], [tl, top],
    [mid, tr], [mid, tl], [mid, bot]
  ];
  const strokeRadius = Math.max(1.5, 12 * scale);
  const sub = 4;
  const invSub = 1 / (sub * sub);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0, aAcc = 0;
      for (let sy = 0; sy < sub; sy++) {
        const py = y + (sy + 0.5) / sub;
        for (let sx = 0; sx < sub; sx++) {
          const px = x + (sx + 0.5) / sub;
          const inside = cornerRadius === 0 || signedDistRoundedRect(px, py, size, cornerRadius) <= 0;
          if (!inside) continue;

          let minDist = Infinity;
          for (const [a, b] of segments) {
            const d = distToSegment(px, py, a[0], a[1], b[0], b[1]);
            if (d < minDist) minDist = d;
          }
          const isFg = minDist <= strokeRadius;
          const col = isFg ? fg : bg;
          rAcc += col[0];
          gAcc += col[1];
          bAcc += col[2];
          aAcc += 255;
        }
      }
      const idx = (y * size + x) * 4;
      if (aAcc > 0) {
        const alphaNorm = aAcc * invSub / 255;
        rgba[idx] = Math.round((rAcc * invSub) / alphaNorm);
        rgba[idx + 1] = Math.round((gAcc * invSub) / alphaNorm);
        rgba[idx + 2] = Math.round((bAcc * invSub) / alphaNorm);
        rgba[idx + 3] = Math.round(aAcc * invSub);
      }
    }
  }
  return encodePng(size, size, rgba);
}

await mkdir(iconsDir, { recursive: true });
await writeFile(path.join(iconsDir, 'icon.svg'), ICON_SVG, 'utf8');
await writeFile(path.join(iconsDir, 'icon-192.png'), renderIconPng(192));
await writeFile(path.join(iconsDir, 'icon-512.png'), renderIconPng(512));
await writeFile(path.join(iconsDir, 'icon-maskable-512.png'), renderIconPng(512, { maskable: true, opaque: true }));
await writeFile(path.join(iconsDir, 'apple-touch-icon.png'), renderIconPng(180, { opaque: true }));
console.log('Iconos PWA generados en src/assets/icons/');
