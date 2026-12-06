(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.GasPlan3D ??= {};
    root.GasPlan3D.exporters ??= {};
    root.GasPlan3D.exporters.pdf = api;
  }
})(globalThis, function () {
  'use strict';

  const PAGE_W = 1683.78;
  const PAGE_H = 1190.55;
  const DEFAULT_VB = [0, 0, 1684, 1191];

  const CP1252_MAP = {
    0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85,
    0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a,
    0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92,
    0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
    0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c,
    0x017e: 0x9e, 0x0178: 0x9f
  };

  // Anchos aproximados en unidades/1000 em para Helvetica (ASCII 32..126)
  const HELVETICA_WIDTHS = {
    ' ':278,'!':278,'"':355,'#':556,'$':556,'%':889,'&':667,"'":191,'(':333,')':333,'*':389,'+':584,',':278,'-':333,'.':278,'/':278,
    '0':556,'1':556,'2':556,'3':556,'4':556,'5':556,'6':556,'7':556,'8':556,'9':556,':':278,';':278,'<':584,'=':584,'>':584,'?':556,'@':1015,
    'A':667,'B':667,'C':722,'D':722,'E':667,'F':611,'G':778,'H':722,'I':278,'J':500,'K':667,'L':556,'M':833,'N':722,'O':778,'P':667,'Q':778,'R':722,'S':667,'T':611,'U':722,'V':667,'W':944,'X':667,'Y':667,'Z':611,
    '[':278,'\\':278,']':278,'^':469,'_':556,'`':333,
    'a':556,'b':556,'c':500,'d':556,'e':556,'f':278,'g':556,'h':556,'i':222,'j':222,'k':500,'l':222,'m':833,'n':556,'o':556,'p':556,'q':556,'r':333,'s':500,'t':278,'u':556,'v':500,'w':722,'x':500,'y':500,'z':500,
    '{':334,'|':260,'}':334,'~':584,
    'Á':667,'É':667,'Í':278,'Ó':778,'Ú':722,'Ñ':722,'Ü':722,
    'á':556,'é':556,'í':222,'ó':556,'ú':556,'ñ':556,'ü':556,
    'Ø':778,'ø':611,'·':278,'×':584,'°':400,'²':333,'³':333,'–':556,'—':1000,'…':1000,'•':350,'«':556,'»':556
  };

  function normalizeTextForPdf(text) {
    return String(text ?? '')
      .replace(/→/g, '->')
      .replace(/−/g, '-')
      .replace(/≥/g, '>=')
      .replace(/≤/g, '<=');
  }

  function measureHelveticaWidth(text, fontSize, bold) {
    const clean = normalizeTextForPdf(text);
    let total = 0;
    for (const ch of clean) {
      total += HELVETICA_WIDTHS[ch] ?? (ch >= 'A' && ch <= 'Z' ? 667 : 556);
    }
    return (total / 1000) * fontSize * (bold ? 1.05 : 1);
  }

  function encodePdfWinAnsi(text) {
    const clean = normalizeTextForPdf(text);
    let out = '';
    for (let i = 0; i < clean.length; i++) {
      const code = clean.charCodeAt(i);
      if (code === 0x5c) out += '\\\\';
      else if (code === 0x28) out += '\\(';
      else if (code === 0x29) out += '\\)';
      else if (code >= 0x20 && code <= 0x7e) out += clean[i];
      else if (code >= 0xa0 && code <= 0xff) out += '\\' + code.toString(8).padStart(3, '0');
      else if (CP1252_MAP[code] !== undefined) out += '\\' + CP1252_MAP[code].toString(8).padStart(3, '0');
      else out += '?';
    }
    return out;
  }

  function decodeXmlEntities(str) {
    return String(str ?? '')
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&gt;/g, '>')
      .replace(/&lt;/g, '<')
      .replace(/&amp;/g, '&');
  }

  function parseAttributes(attrText) {
    const attrs = {};
    const regex = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let match;
    while ((match = regex.exec(attrText))) {
      attrs[match[1]] = decodeXmlEntities(match[2] ?? match[3] ?? '');
    }
    return attrs;
  }

  function parseColor(value) {
    if (!value) return null;
    const v = String(value).trim().toLowerCase();
    if (v === 'none' || v === 'transparent') return 'none';
    if (v === 'white') return [1, 1, 1];
    if (v === 'black') return [0, 0, 0];
    if (v.startsWith('url(#gas-cylinder-body)')) return [0.95, 0.80, 0.30];
    if (v.startsWith('url(')) return [0.90, 0.85, 0.60];
    if (/^#[0-9a-f]{3}$/.test(v)) {
      return [
        parseInt(v[1] + v[1], 16) / 255,
        parseInt(v[2] + v[2], 16) / 255,
        parseInt(v[3] + v[3], 16) / 255
      ];
    }
    if (/^#[0-9a-f]{6}$/.test(v)) {
      return [
        parseInt(v.slice(1, 3), 16) / 255,
        parseInt(v.slice(3, 5), 16) / 255,
        parseInt(v.slice(5, 7), 16) / 255
      ];
    }
    return null;
  }

  const fmt = n => Number(n).toFixed(3).replace(/0+$/, '').replace(/\.$/, '') || '0';
  const colorCmd = (rgb, op) => `${fmt(rgb[0])} ${fmt(rgb[1])} ${fmt(rgb[2])} ${op}`;

  function resolveStyle(attrs, tagName) {
    const classes = String(attrs.class || '').split(/\s+/).filter(Boolean);
    let fill = tagName === 'text' ? [0.067, 0.067, 0.067] : [0, 0, 0];
    let stroke = 'none';
    let strokeWidth = 1;
    let bold = false;
    let italic = attrs['font-style'] === 'italic';

    for (const cls of classes) {
      if (cls === 'b') bold = true;
      else if (cls === 'sm') fill = [0.294, 0.294, 0.294];
      else if (cls === 'no') fill = [0.467, 0.467, 0.467];
      else if (cls === 'line') { stroke = [0.067, 0.067, 0.067]; fill = 'none'; }
      else if (cls === 'm') { stroke = [0.4, 0.4, 0.4]; fill = 'none'; }
    }
    if (attrs['font-weight'] === 'bold' || Number(attrs['font-weight']) >= 600) bold = true;
    if (attrs.fill !== undefined) {
      const parsed = parseColor(attrs.fill);
      if (parsed) fill = parsed;
    }
    if (attrs.stroke !== undefined) {
      const parsed = parseColor(attrs.stroke);
      if (parsed) stroke = parsed;
    }
    if (attrs['stroke-width'] !== undefined) {
      const sw = Number(attrs['stroke-width']);
      if (Number.isFinite(sw) && sw >= 0) strokeWidth = sw;
    }
    return {
      fill,
      stroke,
      strokeWidth,
      lineCap: attrs['stroke-linecap'] || 'butt',
      bold,
      italic
    };
  }

  function svgToPdfStream(svg) {
    const source = String(svg ?? '').replace(/<defs\b[\s\S]*?<\/defs>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '');
    const svgMatch = source.match(/<svg\b([^>]*)>/i);
    const svgAttrs = svgMatch ? parseAttributes(svgMatch[1]) : {};
    const vbParts = String(svgAttrs.viewBox || '').trim().split(/[\s,]+/).map(Number);
    const [vbX, vbY, vbW, vbH] = vbParts.length === 4 && vbParts.every(Number.isFinite) && vbParts[2] > 0 && vbParts[3] > 0
      ? vbParts
      : DEFAULT_VB;
    const sx = PAGE_W / vbW;
    const sy = PAGE_H / vbH;
    const scaleStroke = (sx + sy) / 2;
    const toX = x => (Number(x) - vbX) * sx;
    const toY = y => PAGE_H - (Number(y) - vbY) * sy;

    const cmds = [];
    const paintOp = (hasFill, hasStroke) => hasFill && hasStroke ? 'B' : hasFill ? 'f' : 'S';

    function applyStrokeStyle(style) {
      cmds.push(colorCmd(style.stroke, 'RG'));
      cmds.push(`${fmt(Math.max(0.1, style.strokeWidth * scaleStroke))} w`);
      cmds.push(style.lineCap === 'round' ? '1 J 1 j' : '0 J 0 j');
    }

    function emitShape(style, drawPath) {
      const hasFill = style.fill && style.fill !== 'none';
      const hasStroke = style.stroke && style.stroke !== 'none';
      if (!hasFill && !hasStroke) return;
      cmds.push('q');
      if (hasFill) cmds.push(colorCmd(style.fill, 'rg'));
      if (hasStroke) applyStrokeStyle(style);
      drawPath();
      cmds.push(paintOp(hasFill, hasStroke));
      cmds.push('Q');
    }

    const tokenRegex = /<(rect|line|circle|polyline|polygon)\b([^>]*?)\s*\/?>|<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
    let match;
    while ((match = tokenRegex.exec(source))) {
      if (match[1]) {
        const tag = match[1].toLowerCase();
        const attrs = parseAttributes(match[2]);
        const style = resolveStyle(attrs, tag);

        if (tag === 'rect') {
          const x = Number(attrs.x || 0), y = Number(attrs.y || 0);
          const w = Number(attrs.width || 0), h = Number(attrs.height || 0);
          if (!(w > 0 && h > 0)) continue;
          emitShape(style, () => {
            cmds.push(`${fmt(toX(x))} ${fmt(toY(y + h))} ${fmt(w * sx)} ${fmt(h * sy)} re`);
          });
        } else if (tag === 'line') {
          if (!style.stroke || style.stroke === 'none') continue;
          const x1 = Number(attrs.x1 || 0), y1 = Number(attrs.y1 || 0);
          const x2 = Number(attrs.x2 || 0), y2 = Number(attrs.y2 || 0);
          cmds.push('q');
          applyStrokeStyle(style);
          cmds.push(`${fmt(toX(x1))} ${fmt(toY(y1))} m ${fmt(toX(x2))} ${fmt(toY(y2))} l S`);
          cmds.push('Q');
        } else if (tag === 'circle') {
          const cx = toX(attrs.cx || 0), cy = toY(attrs.cy || 0);
          const rx = Number(attrs.r || 0) * sx, ry = Number(attrs.r || 0) * sy;
          if (!(rx > 0 && ry > 0)) continue;
          const kx = rx * 0.55228475, ky = ry * 0.55228475;
          emitShape(style, () => {
            cmds.push(`${fmt(cx + rx)} ${fmt(cy)} m`);
            cmds.push(`${fmt(cx + rx)} ${fmt(cy + ky)} ${fmt(cx + kx)} ${fmt(cy + ry)} ${fmt(cx)} ${fmt(cy + ry)} c`);
            cmds.push(`${fmt(cx - kx)} ${fmt(cy + ry)} ${fmt(cx - rx)} ${fmt(cy + ky)} ${fmt(cx - rx)} ${fmt(cy)} c`);
            cmds.push(`${fmt(cx - rx)} ${fmt(cy - ky)} ${fmt(cx - kx)} ${fmt(cy - ry)} ${fmt(cx)} ${fmt(cy - ry)} c`);
            cmds.push(`${fmt(cx + kx)} ${fmt(cy - ry)} ${fmt(cx + rx)} ${fmt(cy - ky)} ${fmt(cx + rx)} ${fmt(cy)} c h`);
          });
        } else if (tag === 'polyline' || tag === 'polygon') {
          const nums = (attrs.points || '').match(/[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?/g) || [];
          const pts = [];
          for (let i = 0; i + 1 < nums.length; i += 2) pts.push([Number(nums[i]), Number(nums[i + 1])]);
          if (pts.length < 2) continue;
          const effectiveStyle = tag === 'polyline' && attrs.fill === undefined ? { ...style, fill: 'none' } : style;
          emitShape(effectiveStyle, () => {
            cmds.push(`${fmt(toX(pts[0][0]))} ${fmt(toY(pts[0][1]))} m`);
            for (let i = 1; i < pts.length; i++) {
              cmds.push(`${fmt(toX(pts[i][0]))} ${fmt(toY(pts[i][1]))} l`);
            }
            if (tag === 'polygon') cmds.push('h');
          });
        }
      } else {
        const attrs = parseAttributes(match[3]);
        const inner = match[4] || '';
        const style = resolveStyle(attrs, 'text');
        if (!style.fill || style.fill === 'none') continue;
        const baseX = Number(attrs.x || 0), baseY = Number(attrs.y || 0);
        const fontSizeSvg = Number(attrs['font-size']) || 12;
        const fontSizePdf = fontSizeSvg * scaleStroke;
        const fontName = style.bold ? (style.italic ? '/F4' : '/F2') : (style.italic ? '/F3' : '/F1');
        const anchor = attrs['text-anchor'] || 'start';

        let rotDeg = 0, rotCx = baseX, rotCy = baseY;
        const rotMatch = String(attrs.transform || '').match(/rotate\(\s*([-+]?\d*\.?\d+)(?:[\s,]+([-+]?\d*\.?\d+)[\s,]+([-+]?\d*\.?\d+))?\s*\)/i);
        if (rotMatch) {
          rotDeg = Number(rotMatch[1]) || 0;
          rotCx = rotMatch[2] !== undefined ? Number(rotMatch[2]) : 0;
          rotCy = rotMatch[3] !== undefined ? Number(rotMatch[3]) : 0;
        }
        const rotRadSvg = rotDeg * Math.PI / 180;
        const rotRadPdf = -rotRadSvg;
        const cosPdf = Math.cos(rotRadPdf), sinPdf = Math.sin(rotRadPdf);
        const cosSvg = Math.cos(rotRadSvg), sinSvg = Math.sin(rotRadSvg);

        const tspans = [];
        const tspanRegex = /<tspan\b([^>]*)>([\s\S]*?)<\/tspan>/gi;
        let tspanMatch;
        let curY = baseY;
        while ((tspanMatch = tspanRegex.exec(inner))) {
          const tAttrs = parseAttributes(tspanMatch[1]);
          const ownY = tAttrs.y !== undefined ? Number(tAttrs.y) : null;
          const dy = Number(tAttrs.dy || 0);
          curY = ownY !== null ? ownY : curY + dy;
          const tx = tAttrs.x !== undefined ? Number(tAttrs.x) : baseX;
          const textVal = decodeXmlEntities(tspanMatch[2].replace(/<[^>]+>/g, ''));
          if (textVal.trim()) tspans.push({ x: tx, y: curY, text: textVal });
        }
        if (!tspans.length) {
          const flat = decodeXmlEntities(inner.replace(/<[^>]+>/g, ''));
          if (flat.trim()) tspans.push({ x: baseX, y: baseY, text: flat });
        }
        if (!tspans.length) continue;

        cmds.push('q');
        cmds.push(colorCmd(style.fill, 'rg'));
        for (const lineItem of tspans) {
          const widthSvg = measureHelveticaWidth(lineItem.text, fontSizeSvg, style.bold);
          const alignDx = anchor === 'middle' ? -widthSvg / 2 : anchor === 'end' ? -widthSvg : 0;
          const lx = lineItem.x + alignDx;
          const ly = lineItem.y;
          let ax = lx, ay = ly;
          if (rotDeg !== 0) {
            const dx = lx - rotCx, dy = ly - rotCy;
            ax = rotCx + dx * cosSvg - dy * sinSvg;
            ay = rotCy + dx * sinSvg + dy * cosSvg;
          }
          const pdfTx = toX(ax), pdfTy = toY(ay);
          const encoded = encodePdfWinAnsi(lineItem.text);
          cmds.push('BT');
          cmds.push(`${fontName} ${fmt(fontSizePdf)} Tf`);
          cmds.push(`${cosPdf.toFixed(6)} ${sinPdf.toFixed(6)} ${(-sinPdf).toFixed(6)} ${cosPdf.toFixed(6)} ${fmt(pdfTx)} ${fmt(pdfTy)} Tm`);
          cmds.push(`(${encoded}) Tj`);
          cmds.push('ET');
        }
        cmds.push('Q');
      }
    }
    return cmds.join('\n') + '\n';
  }

  function makePdfFromVectorSvgs(svgs, options = {}) {
    const pageList = Array.isArray(svgs) ? svgs : [svgs];
    const enc = new (options.TextEncoder || TextEncoder)();
    const parts = [];
    const offsets = [];
    let length = 0;

    const add = x => {
      const b = typeof x === 'string' ? enc.encode(x) : x;
      parts.push(b);
      length += b.byteLength;
    };
    const obj = (n, txt) => {
      offsets[n] = length;
      add(`${n} 0 obj\n${txt}\nendobj\n`);
    };

    add('%PDF-1.4\n%GASPLAN\n');
    const N = pageList.length;
    const firstPageObj = 7;
    const pageIds = [];
    for (let i = 0; i < N; i++) pageIds.push(firstPageObj + i * 2);

    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${pageIds.map(i => i + ' 0 R').join(' ')}] /Count ${N} >>`);
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    obj(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');
    obj(6, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-BoldOblique /Encoding /WinAnsiEncoding >>');

    const fontResources = '/Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >>';
    pageList.forEach((svg, i) => {
      const p = firstPageObj + i * 2;
      const c = p + 1;
      const stream = svgToPdfStream(svg);
      const streamLen = enc.encode(stream).byteLength;
      obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << ${fontResources} >> /Contents ${c} 0 R >>`);
      offsets[c] = length;
      add(`${c} 0 obj\n<< /Length ${streamLen} >>\nstream\n${stream}endstream\nendobj\n`);
    });

    const xref = length;
    const total = firstPageObj + 2 * N;
    add(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let i = 1; i < total; i++) {
      add(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    }
    add(`trailer\n<< /Root 1 0 R /Size ${total} >>\nstartxref\n${xref}\n%%EOF`);
    return new (options.Blob || Blob)(parts, { type: 'application/pdf' });
  }

  // Cada SVG se rasteriza a JPEG y se agrega como una página independiente cuando se inyecta rasterizeSvg.
  function makePdfFromJpegs(jpegs, options = {}) {
    const enc = new (options.TextEncoder || TextEncoder)(), parts = [], offsets = [], pageW = PAGE_W, pageH = PAGE_H;
    let length = 0;
    const add = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); length += b.byteLength };
    add('%PDF-1.4\n%GASPLAN\n');
    const N = jpegs.length, ids = [], obj = (n, txt) => { offsets[n] = length; add(`${n} 0 obj\n${txt}\nendobj\n`) };
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    for (let i = 0; i < N; i++) ids.push(3 + i * 3);
    obj(2, `<< /Type /Pages /Kids [${ids.map(i => i + ' 0 R').join(' ')}] /Count ${N} >>`);
    jpegs.forEach((im, i) => {
      const p = 3 + i * 3, c = p + 1, n = p + 2;
      obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 ${n} 0 R >> >> /Contents ${c} 0 R >>`);
      const commands = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
      offsets[c] = length; add(`${c} 0 obj\n<< /Length ${enc.encode(commands).length} >>\nstream\n${commands}endstream\nendobj\n`);
      offsets[n] = length; add(`${n} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${im.W} /Height ${im.H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.byteLength} >>\nstream\n`); add(im.bytes); add('\nendstream\nendobj\n');
    });
    const xref = length, total = 3 + 3 * N;
    add(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let i = 1; i < total; i++) add(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
    add(`trailer\n<< /Root 1 0 R /Size ${total} >>\nstartxref\n${xref}\n%%EOF`);
    return new (options.Blob || Blob)(parts, { type: 'application/pdf' });
  }

  async function jpegFromSvg(svg, options = {}) {
    const urlApi = options.URL || URL, BlobCtor = options.Blob || Blob, ImageCtor = options.Image || Image, documentRef = options.document || document, decodeBase64 = options.atob || atob;
    const url = urlApi.createObjectURL(new BlobCtor([svg], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const img = new ImageCtor();
      await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(Error('Falló renderización SVG')); img.src = url });
      const c = documentRef.createElement('canvas'); c.width = 3200; c.height = 2263;
      const cx = c.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(img, 0, 0, c.width, c.height);
      const b64 = c.toDataURL('image/jpeg', .95).split(',')[1], raw = decodeBase64(b64), bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      return { bytes, W: c.width, H: c.height };
    } finally { urlApi.revokeObjectURL(url) }
  }

  async function createPdfFromSvgs(svgs, options = {}) {
    if (typeof options.rasterizeSvg === 'function') {
      const images = [];
      for (const svg of svgs) images.push(await options.rasterizeSvg(svg));
      return makePdfFromJpegs(images, options);
    }
    return makePdfFromVectorSvgs(svgs, options);
  }

  return { createPdfFromSvgs, makePdfFromJpegs, makePdfFromVectorSvgs };
});
