import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, 'public');
const BUILD_DIR = path.join(ROOT, 'build');

fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.mkdirSync(BUILD_DIR, { recursive: true });

// Crisp 8-ray Sutemi flash polygon normalized to 36x36 viewBox (matches SutemiFlashLogo)
const STAR_POLY = [
  [18, 2],
  [20.7, 12.2],
  [29.5, 6.2],
  [23.5, 15],
  [34, 17.5],
  [23.8, 20.6],
  [30.2, 29],
  [20.8, 23.4],
  [18.2, 34],
  [15.4, 23.5],
  [6.5, 29.8],
  [12.4, 20.8],
  [2, 18],
  [12.4, 15.1],
  [6.2, 6.5],
  [15.2, 12.4],
];

function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function roundedSquareAlpha(x, y, size, radius) {
  const half = size / 2;
  const dx = Math.max(Math.abs(x - half) - (half - radius), 0);
  const dy = Math.max(Math.abs(y - half) - (half - radius), 0);
  const dist = Math.hypot(dx, dy) - radius;
  if (dist <= -0.75) return 1;
  if (dist >= 0.75) return 0;
  return 0.5 - dist / 1.5;
}

function renderIconRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const cornerRadius = size * 0.22;
  const starScale = 0.66;
  const starOffset = (1 - starScale) * 0.5;

  // 3x3 supersampling for crisp anti-aliased edges on star and squircle
  const samples = [-0.33, 0, 0.33];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;

      for (const sy of samples) {
        for (const sx of samples) {
          const px = x + 0.5 + sx;
          const py = y + 0.5 + sy;
          const nx = px / size;
          const ny = py / size;

          const maskA = roundedSquareAlpha(px, py, size, cornerRadius);
          if (maskA <= 0) continue;

          // Base dark obsidian #0B0B0F with subtle neon-violet & amber glow
          let r = 11;
          let g = 11;
          let b = 15;

          const distPurple = Math.hypot(nx - 0.36, ny - 0.36);
          const purpleGlow = Math.max(0, 1 - distPurple / 0.68);
          const pFactor = purpleGlow * purpleGlow * 0.55;
          r += 124 * pFactor;
          g += 58 * pFactor;
          b += 237 * pFactor;

          const distAmber = Math.hypot(nx - 0.62, ny - 0.62);
          const amberGlow = Math.max(0, 1 - distAmber / 0.58);
          const aFactor = amberGlow * amberGlow * 0.22;
          r += 255 * aFactor;
          g += 200 * aFactor;
          b += 30 * aFactor;

          // Star halo
          const distCenter = Math.hypot(nx - 0.5, ny - 0.5);
          const centerHalo = Math.max(0, 1 - distCenter / 0.42);
          r += 255 * centerHalo * centerHalo * 0.14;
          g += 224 * centerHalo * centerHalo * 0.14;

          // Sutemi golden-yellow flash star #FFE000
          const vx = ((nx - starOffset) / starScale) * 36;
          const vy = ((ny - starOffset) / starScale) * 36;
          if (vx >= 0 && vx <= 36 && vy >= 0 && vy <= 36 && pointInPolygon(vx, vy, STAR_POLY)) {
            r = 255;
            g = 224;
            b = 0;
          }

          // Subtle inner border highlight on rounded squircle
          const borderDist = Math.abs(
            Math.hypot(
              Math.max(Math.abs(px - size / 2) - (size / 2 - cornerRadius), 0),
              Math.max(Math.abs(py - size / 2) - (size / 2 - cornerRadius), 0)
            ) - cornerRadius
          );
          if (borderDist < size * 0.015) {
            const rim = (1 - borderDist / (size * 0.015)) * 0.16;
            r = r * (1 - rim) + 255 * rim;
            g = g * (1 - rim) + 255 * rim;
            b = b * (1 - rim) + 255 * rim;
          }

          rAcc += Math.min(255, r) * maskA;
          gAcc += Math.min(255, g) * maskA;
          bAcc += Math.min(255, b) * maskA;
          aAcc += 255 * maskA;
        }
      }

      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(rAcc / 9);
      buf[idx + 1] = Math.round(gAcc / 9);
      buf[idx + 2] = Math.round(bAcc / 9);
      buf[idx + 3] = Math.round(aAcc / 9);
    }
  }
  return buf;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIco(pngBuffersWithSize) {
  const count = pngBuffersWithSize.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (ICO)
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const { size, png } of pngBuffersWithSize) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size; // width (0 = 256)
    entry[1] = size >= 256 ? 0 : size; // height (0 = 256)
    entry[2] = 0; // palette colors
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngBuffersWithSize.map((x) => x.png)]);
}

const svgContent = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <defs>
    <radialGradient id="purpleGlow" cx="35%" cy="35%" r="65%">
      <stop offset="0%" stop-color="#7C3AED" stop-opacity="0.58" />
      <stop offset="100%" stop-color="#0B0B0F" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="amberGlow" cx="65%" cy="65%" r="60%">
      <stop offset="0%" stop-color="#FFE000" stop-opacity="0.28" />
      <stop offset="100%" stop-color="#0B0B0F" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="flashGold" x1="120" y1="80" x2="390" y2="430" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFF066" />
      <stop offset="50%" stop-color="#FFE000" />
      <stop offset="100%" stop-color="#F59E0B" />
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="#0B0B0F" />
  <rect width="512" height="512" rx="112" fill="url(#purpleGlow)" />
  <rect width="512" height="512" rx="112" fill="url(#amberGlow)" />
  <rect x="3" y="3" width="506" height="506" rx="109" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="6" />
  <g transform="translate(87 87) scale(9.388)">
    <path d="M18 2L20.7 12.2L29.5 6.2L23.5 15L34 17.5L23.8 20.6L30.2 29L20.8 23.4L18.2 34L15.4 23.5L6.5 29.8L12.4 20.8L2 18L12.4 15.1L6.2 6.5L15.2 12.4L18 2Z" fill="url(#flashGold)" />
  </g>
</svg>
`;

fs.writeFileSync(path.join(PUBLIC_DIR, 'favicon.svg'), svgContent, 'utf8');

const png16 = encodePng(16, 16, renderIconRgba(16));
const png32 = encodePng(32, 32, renderIconRgba(32));
const png48 = encodePng(48, 48, renderIconRgba(48));
const png256 = encodePng(256, 256, renderIconRgba(256));
const png512 = encodePng(512, 512, renderIconRgba(512));

fs.writeFileSync(path.join(PUBLIC_DIR, 'icon.png'), png256);
fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), png512);
fs.writeFileSync(
  path.join(BUILD_DIR, 'icon.ico'),
  encodeIco([
    { size: 16, png: png16 },
    { size: 32, png: png32 },
    { size: 48, png: png48 },
    { size: 256, png: png256 },
  ])
);

console.log('Generated custom Sutemi Music icons: public/favicon.svg, public/icon.png, build/icon.png, build/icon.ico');
