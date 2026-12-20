/**
 * Generates apps/mobile/assets/icon.png — a 1024×1024 brand placeholder:
 * navy field (design token navy.900 #0F2140), green ball (green.500
 * #339460) with a white seam. Pure Node (zlib), no image dependencies.
 *
 * Run: node scripts/generate-app-icon.js
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SIZE = 1024;
const NAVY = [0x0f, 0x21, 0x40];
const GREEN = [0x33, 0x94, 0x60];
const WHITE = [0xff, 0xff, 0xff];
const BALL_CX = SIZE / 2;
const BALL_CY = SIZE / 2;
const BALL_R = 300;
const SEAM_HALF = 14;

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

// --- pixels -------------------------------------------------------------
const raw = Buffer.alloc((SIZE * 3 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) {
  const rowStart = y * (SIZE * 3 + 1);
  raw[rowStart] = 0; // filter: none
  for (let x = 0; x < SIZE; x++) {
    const dx = x - BALL_CX;
    const dy = y - BALL_CY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    let color = NAVY;
    if (dist <= BALL_R) {
      // Cricket-ball seam: vertical white band through the ball.
      color = Math.abs(dx) <= SEAM_HALF ? WHITE : GREEN;
    }
    const o = rowStart + 1 + x * 3;
    raw[o] = color[0];
    raw[o + 1] = color[1];
    raw[o + 2] = color[2];
  }
}

// --- PNG ---------------------------------------------------------------
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 2; // color type: truecolor
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const out = path.join(__dirname, '..', 'apps', 'mobile', 'assets', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log(`wrote ${out} (${png.length} bytes)`);
