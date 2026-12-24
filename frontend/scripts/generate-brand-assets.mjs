// Generates branded PNG assets (Open Graph image + app icons) with no external
// dependencies, using Node's built-in zlib for PNG compression.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(scriptDir, "../public");

const PRIMARY = [79, 124, 255];
const ACCENT = [167, 139, 250];
const WHITE = [255, 255, 255];

const FONT = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  0: ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  1: ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  2: ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  3: ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  4: ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  5: ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
  6: ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
  7: ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  8: ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  9: ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

function crc32(buf) {
  const table = crc32.table || (crc32.table = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })());
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function createCanvas(width, height) {
  const buf = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = (x / width + y / height) / 2;
      const i = (y * width + x) * 4;
      buf[i] = Math.round(7 + (15 - 7) * t);
      buf[i + 1] = Math.round(13 + (29 - 13) * t);
      buf[i + 2] = Math.round(26 + (58 - 26) * t);
      buf[i + 3] = 255;
    }
  }
  return buf;
}

function blendPixel(buf, width, height, x, y, color, alpha = 1) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const i = (y * width + x) * 4;
  buf[i] = Math.round(buf[i] * (1 - alpha) + color[0] * alpha);
  buf[i + 1] = Math.round(buf[i + 1] * (1 - alpha) + color[1] * alpha);
  buf[i + 2] = Math.round(buf[i + 2] * (1 - alpha) + color[2] * alpha);
  buf[i + 3] = 255;
}

function glow(buf, width, height, cx, cy, radius, color, strength) {
  for (let y = Math.max(0, cy - radius); y < Math.min(height, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x < Math.min(width, cx + radius); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d >= radius) continue;
      const alpha = Math.pow(1 - d / radius, 2) * strength;
      blendPixel(buf, width, height, x, y, color, alpha);
    }
  }
}

function inRoundedRect(px, py, x, y, w, h, r) {
  if (px < x || py < y || px >= x + w || py >= y + h) return false;
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= r * r;
}

function fillRoundedRect(buf, width, height, x, y, w, h, r, color) {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      if (inRoundedRect(px, py, x, y, w, h, r)) {
        blendPixel(buf, width, height, px, py, color, 1);
      }
    }
  }
}

function fillRect(buf, width, height, x, y, w, h, color, alpha = 1) {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      blendPixel(buf, width, height, px, py, color, alpha);
    }
  }
}

function inTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function drawLogo(buf, width, height, x, y, size) {
  fillRoundedRect(buf, width, height, x, y, size, size, Math.round(size * 0.22), PRIMARY);
  const ax = x + size * 0.38;
  const ay = y + size * 0.27;
  const bx = x + size * 0.38;
  const by = y + size * 0.73;
  const cx = x + size * 0.73;
  const cy = y + size * 0.5;
  for (let py = Math.floor(ay); py <= Math.ceil(by); py++) {
    for (let px = Math.floor(ax); px <= Math.ceil(cx); px++) {
      if (inTriangle(px + 0.5, py + 0.5, ax, ay, bx, by, cx, cy)) {
        blendPixel(buf, width, height, px, py, WHITE, 1);
      }
    }
  }
  const ox = x + size * 0.79;
  const oy = y + size * 0.21;
  const or = size * 0.125;
  for (let py = Math.floor(oy - or); py <= Math.ceil(oy + or); py++) {
    for (let px = Math.floor(ox - or); px <= Math.ceil(ox + or); px++) {
      if (Math.hypot(px + 0.5 - ox, py + 0.5 - oy) <= or) {
        blendPixel(buf, width, height, px, py, ACCENT, 1);
      }
    }
  }
}

function drawText(buf, width, height, text, x, y, scale, color) {
  let cursor = x;
  for (const char of text.toUpperCase()) {
    const glyph = FONT[char] || FONT[" "];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] === "1") {
          fillRect(buf, width, height, cursor + col * scale, y + row * scale, scale, scale, color, 1);
        }
      }
    }
    cursor += 6 * scale;
  }
  return cursor;
}

const MUTED = [148, 163, 184];
const LIGHT_BLUE = [147, 197, 253];
const SOFT_WHITE = [203, 213, 225];

function writePng(name, width, height, draw) {
  const buf = createCanvas(width, height);
  draw(buf, width, height);
  const png = encodePng(width, height, buf);
  mkdirSync(publicDir, { recursive: true });
  writeFileSync(resolve(publicDir, name), png);
  console.log(`[brand] wrote ${name} (${width}x${height}, ${png.length} bytes)`);
}

// Open Graph / social preview image
writePng("og-image.png", 1200, 630, (buf, w, h) => {
  glow(buf, w, h, 160, 80, 520, [79, 124, 255], 0.32);
  glow(buf, w, h, 1040, 560, 560, [167, 139, 250], 0.22);

  drawLogo(buf, w, h, 80, 84, 120);

  let cursor = drawText(buf, w, h, "TUBE", 240, 108, 13, WHITE);
  drawText(buf, w, h, "IQ", cursor, 108, 13, PRIMARY);

  drawText(buf, w, h, "AI YOUTUBE SEO & GROWTH TOOL", 240, 238, 5, LIGHT_BLUE);
  drawText(buf, w, h, "VIDIQ & TUBEBUDDY ALTERNATIVE", 240, 292, 4, SOFT_WHITE);

  fillRect(buf, w, h, 80, 372, 1040, 2, MUTED, 0.3);

  drawText(buf, w, h, "TITLES  DESCRIPTIONS  KEYWORDS  TAGS", 80, 414, 4, SOFT_WHITE);
  drawText(buf, w, h, "THUMBNAILS  ANALYTICS  COMPETITORS", 80, 466, 4, SOFT_WHITE);
  drawText(buf, w, h, "CONTENT IDEAS  CALENDAR  CHANNEL HEALTH", 80, 518, 4, SOFT_WHITE);

  fillRoundedRect(buf, w, h, 80, 574, 1040, 8, 4, PRIMARY);
});

function writeIcon(name, size) {
  writePng(name, size, size, (buf, w, h) => {
    const logoSize = Math.round(size * 0.58);
    const offset = Math.round((size - logoSize) / 2);
    glow(buf, w, h, size / 2, size / 2, size * 0.62, [79, 124, 255], 0.18);
    drawLogo(buf, w, h, offset, offset, logoSize);
  });
}

writeIcon("icon-192.png", 192);
writeIcon("icon-512.png", 512);
writeIcon("apple-touch-icon.png", 180);
