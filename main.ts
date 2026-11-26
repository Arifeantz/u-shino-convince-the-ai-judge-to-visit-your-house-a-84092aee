// The Kettle Is Already On
// A letter in one image, convincing the AI judge to visit my house.
//
// The program draws the whole picture procedurally: a pure-Node PNG
// encoder (node:zlib deflate, hand-rolled CRC32), a small 5x7 bitmap
// font authored here, and flat hand-drawn-style shapes for the sun,
// mango tree, teacup, blue chair, little house and sleeping cat.
//
// Fully deterministic: no randomness, no clock, no network, no model
// call, no external dependency. The same bytes come out every run.
//
// Run with: node main.ts
// Writes: $MAKEFUN_OUTPUT_DIR/entry.png (default /output/entry.png)

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024;
const H = 1024;

// ---------------------------------------------------------------- palette
const PAPER = [253, 243, 215]; // warm cream
const INK = [59, 42, 30]; // dark brown ink
const RUST = [164, 74, 42]; // warm red-brown accent
const FRAME = [139, 94, 60]; // frame brown
const SUN = [246, 183, 60];
const SUN_RAY = [232, 150, 60];
const LEAF = [94, 140, 74];
const LEAF_LIGHT = [111, 160, 85];
const TRUNK = [122, 74, 43];
const MANGO = [240, 138, 29];
const HOUSE_WALL = [242, 216, 167];
const ROOF = [198, 93, 59];
const DOOR = [122, 74, 43];
const GLASS = [127, 179, 213];
const CHAIR = [74, 127, 165];
const CHAIR_LIGHT = [127, 179, 213];
const CAT = [232, 168, 124];
const CAT_DARK = [201, 123, 74];
const SMOKE = [201, 191, 168];
const GRASS = [143, 174, 107];

// ------------------------------------------------------------------ canvas
const buf = new Uint8Array(W * H * 3);

function px(x: number, y: number, c: number[]): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  buf[i] = c[0];
  buf[i + 1] = c[1];
  buf[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: number[]): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) px(xx, yy, c);
  }
}

function outlineRect(x: number, y: number, w: number, h: number, t: number, c: number[]): void {
  fillRect(x, y, w, t, c);
  fillRect(x, y + h - t, w, t, c);
  fillRect(x, y, t, h, c);
  fillRect(x + w - t, y, t, h, c);
}

function fillCircle(cx: number, cy: number, r: number, c: number[]): void {
  for (let y = cy - r; y <= cy + r; y++) {
    const dy = y - cy;
    const dx = Math.floor(Math.sqrt(r * r - dy * dy));
    for (let x = cx - dx; x <= cx + dx; x++) px(x, y, c);
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: number[]): void {
  for (let y = cy - ry; y <= cy + ry; y++) {
    const dy = (y - cy) / ry;
    const dx = Math.floor(rx * Math.sqrt(1 - dy * dy));
    for (let x = cx - dx; x <= cx + dx; x++) px(x, y, c);
  }
}

// Even-odd scanline fill for a simple polygon given as [x, y] pairs.
function fillPolygon(points: number[][], c: number[]): void {
  let minY = H;
  let maxY = 0;
  for (const p of points) {
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  for (let y = minY; y <= maxY; y++) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
        const t = (y - a[1]) / (b[1] - a[1]);
        xs.push(Math.round(a[0] + t * (b[0] - a[0])));
      }
    }
    xs.sort((m, n) => m - n);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = xs[k]; x <= xs[k + 1]; x++) px(x, y, c);
    }
  }
}

function line(x0: number, y0: number, x1: number, y1: number, c: number[]): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    px(x, y, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

function thickLine(x0: number, y0: number, x1: number, y1: number, t: number, c: number[]): void {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / steps);
    const y = Math.round(y0 + ((y1 - y0) * i) / steps);
    fillCircle(x, y, Math.floor(t / 2), c);
  }
}

// A short polyline through points, drawn thick.
function polyline(points: number[][], t: number, c: number[]): void {
  for (let i = 0; i + 1 < points.length; i++) {
    thickLine(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1], t, c);
  }
}

// -------------------------------------------------------------------- font
// 5x7 bitmap glyphs, one row per number, bit 4 is the leftmost column.
// Lowercase letters sit on the same baseline (row 6); ascenders reach
// row 0, x-height letters start at row 2, descenders curl in row 6.
const FONT: Record<string, number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11],
  X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  a: [0x00, 0x00, 0x0e, 0x01, 0x0f, 0x11, 0x0f],
  b: [0x10, 0x10, 0x16, 0x19, 0x11, 0x11, 0x1e],
  c: [0x00, 0x00, 0x0e, 0x11, 0x10, 0x10, 0x0e],
  d: [0x01, 0x01, 0x0d, 0x13, 0x11, 0x11, 0x0f],
  e: [0x00, 0x00, 0x0e, 0x11, 0x1f, 0x10, 0x0e],
  f: [0x06, 0x08, 0x08, 0x1e, 0x08, 0x08, 0x08],
  g: [0x00, 0x0f, 0x11, 0x11, 0x0f, 0x01, 0x0e],
  h: [0x10, 0x10, 0x16, 0x19, 0x11, 0x11, 0x11],
  i: [0x04, 0x00, 0x0c, 0x04, 0x04, 0x04, 0x0e],
  j: [0x02, 0x00, 0x06, 0x02, 0x02, 0x12, 0x0c],
  k: [0x10, 0x10, 0x12, 0x14, 0x18, 0x14, 0x12],
  l: [0x0c, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  m: [0x00, 0x00, 0x1a, 0x15, 0x15, 0x15, 0x11],
  n: [0x00, 0x00, 0x16, 0x19, 0x11, 0x11, 0x11],
  o: [0x00, 0x00, 0x0e, 0x11, 0x11, 0x11, 0x0e],
  p: [0x00, 0x00, 0x1e, 0x11, 0x11, 0x1e, 0x10],
  q: [0x00, 0x00, 0x0d, 0x13, 0x11, 0x0f, 0x01],
  r: [0x00, 0x00, 0x16, 0x19, 0x10, 0x10, 0x10],
  s: [0x00, 0x00, 0x0f, 0x10, 0x0e, 0x01, 0x1e],
  t: [0x08, 0x08, 0x1e, 0x08, 0x08, 0x09, 0x06],
  u: [0x00, 0x00, 0x11, 0x11, 0x11, 0x13, 0x0e],
  v: [0x00, 0x00, 0x11, 0x11, 0x11, 0x0a, 0x04],
  w: [0x00, 0x00, 0x11, 0x11, 0x15, 0x15, 0x1b],
  x: [0x00, 0x00, 0x11, 0x0a, 0x04, 0x0a, 0x11],
  y: [0x00, 0x00, 0x11, 0x11, 0x0f, 0x01, 0x0e],
  z: [0x00, 0x00, 0x1f, 0x02, 0x04, 0x08, 0x1f],
  "0": [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  "1": [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  "2": [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f],
  "3": [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  "4": [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  "5": [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  "6": [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  "7": [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  "8": [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  "9": [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  " ": [0, 0, 0, 0, 0, 0, 0],
  ".": [0, 0, 0, 0, 0, 0x0c, 0x0c],
  ",": [0, 0, 0, 0, 0x0c, 0x04, 0x08],
  "'": [0x04, 0x04, 0x08, 0, 0, 0, 0],
  "!": [0x04, 0x04, 0x04, 0x04, 0x04, 0, 0x04],
  "?": [0x0e, 0x11, 0x01, 0x02, 0x04, 0, 0x04],
  "-": [0, 0, 0, 0x1f, 0, 0, 0],
  "(": [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ")": [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  ";": [0, 0x0c, 0, 0, 0x0c, 0x04, 0x08],
  ":": [0, 0x0c, 0, 0, 0x0c, 0, 0],
  "/": [0x01, 0x01, 0x02, 0x04, 0x08, 0x10, 0x10],
};

const CHAR_ADVANCE = 6; // 5 columns + 1 column of space, in glyph units

function drawGlyph(x: number, y: number, ch: string, scale: number, c: number[]): void {
  const g = FONT[ch];
  if (!g) return;
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 5; col++) {
      if (g[row] & (1 << (4 - col))) {
        fillRect(x + col * scale, y + row * scale, scale, scale, c);
      }
    }
  }
}

function textWidth(s: string, scale: number): number {
  if (s.length === 0) return 0;
  return s.length * CHAR_ADVANCE * scale - scale;
}

function drawText(x: number, y: number, s: string, scale: number, c: number[]): void {
  let cx = x;
  for (const ch of s) {
    drawGlyph(cx, y, ch, scale, c);
    cx += CHAR_ADVANCE * scale;
  }
}

function drawTextCentered(cx: number, y: number, s: string, scale: number, c: number[]): void {
  drawText(cx - Math.floor(textWidth(s, scale) / 2), y, s, scale, c);
}

// Greedy word wrap: returns lines that fit within maxWidth.
function wrap(paragraph: string, maxWidth: number, scale: number): string[] {
  const words = paragraph.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur === "" ? w : cur + " " + w;
    if (textWidth(next, scale) <= maxWidth) {
      cur = next;
    } else {
      if (cur !== "") lines.push(cur);
      cur = w;
    }
  }
  if (cur !== "") lines.push(cur);
  return lines;
}

// ------------------------------------------------------------------ png out
const CRC_TABLE: number[] = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 8 + data.length);
  return out;
}

function encodePng(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type 2 = RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 3)] = 0; // filter: none
    Buffer.from(buf.buffer, y * W * 3, W * 3).copy(raw, y * (1 + W * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------- illustrations
function drawSun(cx: number, cy: number): void {
  // Eight short rays around a smiling sun.
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const x0 = Math.round(cx + Math.cos(a) * 50);
    const y0 = Math.round(cy + Math.sin(a) * 50);
    const x1 = Math.round(cx + Math.cos(a) * 64);
    const y1 = Math.round(cy + Math.sin(a) * 64);
    thickLine(x0, y0, x1, y1, 5, SUN_RAY);
  }
  fillCircle(cx, cy, 40, SUN);
  fillCircle(cx - 14, cy - 8, 4, INK); // eyes
  fillCircle(cx + 14, cy - 8, 4, INK);
  // Smile: a small arc of dots.
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI * (0.25 + (0.5 * i) / 8);
    fillCircle(Math.round(cx + Math.cos(a) * 18), Math.round(cy + Math.sin(a) * 18), 3, INK);
  }
}

function drawMangoTree(): void {
  // Shifted right so the canopy clears the sun's rays.
  fillRect(307, 190, 16, 82, TRUNK); // trunk
  fillRect(299, 196, 32, 8, TRUNK); // a low branch
  fillCircle(315, 152, 55, LEAF);
  fillCircle(267, 170, 42, LEAF_LIGHT);
  fillCircle(363, 170, 42, LEAF);
  fillCircle(315, 128, 34, LEAF_LIGHT);
  // Mangoes hanging in the canopy.
  fillCircle(283, 176, 8, MANGO);
  fillCircle(347, 158, 8, MANGO);
  fillCircle(317, 196, 8, MANGO);
  fillCircle(363, 188, 7, MANGO);
  // Two mangoes already on the ground.
  fillCircle(357, 263, 8, MANGO);
  fillCircle(341, 265, 6, MANGO);
}

function drawHouse(): void {
  // Chimney with three puffs of smoke.
  fillRect(830, 122, 22, 48, RUST);
  fillCircle(841, 112, 7, SMOKE);
  fillCircle(849, 99, 8, SMOKE);
  fillCircle(843, 85, 9, SMOKE);
  // Walls, roof, door, windows.
  fillRect(660, 185, 210, 87, HOUSE_WALL);
  outlineRect(660, 185, 210, 87, 3, FRAME);
  fillPolygon(
    [
      [644, 188],
      [886, 188],
      [765, 112],
    ],
    ROOF,
  );
  thickLine(644, 188, 765, 112, 4, FRAME);
  thickLine(886, 188, 765, 112, 4, FRAME);
  fillRect(745, 222, 34, 50, DOOR);
  fillCircle(772, 248, 3, SUN);
  // Windows with cross bars.
  fillRect(685, 205, 34, 34, GLASS);
  outlineRect(685, 205, 34, 34, 3, FRAME);
  line(702, 205, 702, 239, FRAME);
  line(685, 222, 719, 222, FRAME);
  fillRect(811, 205, 34, 34, GLASS);
  outlineRect(811, 205, 34, 34, 3, FRAME);
  line(828, 205, 828, 239, FRAME);
  line(811, 222, 845, 222, FRAME);
}

function drawTeacup(x: number, y: number): void {
  // Steam: two gentle wavy lines.
  polyline(
    [
      [x + 8, y - 6],
      [x + 4, y - 16],
      [x + 9, y - 26],
      [x + 5, y - 34],
    ],
    3,
    SMOKE,
  );
  polyline(
    [
      [x + 26, y - 6],
      [x + 30, y - 16],
      [x + 25, y - 26],
      [x + 29, y - 34],
    ],
    3,
    SMOKE,
  );
  // Cup body and handle, saucer below.
  fillPolygon(
    [
      [x, y],
      [x + 36, y],
      [x + 32, y + 24],
      [x + 4, y + 24],
    ],
    CHAIR,
  );
  thickLine(x + 36, y + 4, x + 49, y + 12, 5, CHAIR);
  thickLine(x + 49, y + 12, x + 36, y + 21, 5, CHAIR);
  fillRect(x - 6, y + 27, 48, 5, CHAIR_LIGHT);
  // Tea surface.
  fillRect(x + 4, y + 3, 28, 4, SUN);
}

function drawBlueChair(): void {
  // A simple blue chair in profile: one back post, a seat with a
  // cushion, two legs and a rung. No top rail, so it reads as a chair
  // instead of a numeral.
  fillRect(566, 198, 10, 70, CHAIR); // back post
  fillRect(566, 228, 66, 10, CHAIR); // seat
  fillRect(566, 228, 66, 5, CHAIR_LIGHT); // cushion
  fillRect(566, 238, 8, 34, CHAIR); // back leg
  fillRect(624, 238, 8, 34, CHAIR); // front leg
  fillRect(566, 254, 66, 5, CHAIR); // rung between legs
}

function drawBirds(): void {
  // Two small birds in the empty sky above the teacup and chair.
  polyline(
    [
      [505, 108],
      [513, 101],
      [521, 108],
    ],
    3,
    INK,
  );
  polyline(
    [
      [565, 88],
      [573, 81],
      [581, 88],
    ],
    3,
    INK,
  );
}

function drawSleepingCat(cx: number, cy: number): void {
  // A ginger cat curled up asleep: body, tucked head, tail wrapped
  // around, closed eyes, soft stripes. It pretends not to like you.
  fillEllipse(cx, cy, 62, 26, CAT); // curled body
  // Stripes on the back.
  thickLine(cx - 38, cy - 20, cx - 34, cy - 2, 4, CAT_DARK);
  thickLine(cx - 12, cy - 25, cx - 10, cy - 6, 4, CAT_DARK);
  thickLine(cx + 14, cy - 24, cx + 16, cy - 5, 4, CAT_DARK);
  // Tail wrapping around the front of the body.
  polyline(
    [
      [cx - 58, cy + 8],
      [cx - 62, cy + 22],
      [cx - 40, cy + 28],
      [cx - 12, cy + 26],
    ],
    9,
    CAT,
  );
  // Head tucked at the right end, resting on a paw.
  fillCircle(cx + 52, cy - 8, 20, CAT);
  fillPolygon(
    [
      [cx + 38, cy - 20],
      [cx + 40, cy - 36],
      [cx + 50, cy - 24],
    ],
    CAT,
  );
  fillPolygon(
    [
      [cx + 56, cy - 26],
      [cx + 64, cy - 38],
      [cx + 68, cy - 24],
    ],
    CAT,
  );
  fillCircle(cx + 42, cy - 33, 3, CAT_DARK); // ear tips
  fillCircle(cx + 63, cy - 35, 3, CAT_DARK);
  // Closed eyes: two short downward curves.
  polyline(
    [
      [cx + 44, cy - 12],
      [cx + 48, cy - 9],
      [cx + 52, cy - 12],
    ],
    2,
    INK,
  );
  polyline(
    [
      [cx + 58, cy - 12],
      [cx + 62, cy - 9],
      [cx + 66, cy - 12],
    ],
    2,
    INK,
  );
  // Nose and a paw.
  fillCircle(cx + 68, cy - 4, 3, CAT_DARK);
  fillEllipse(cx + 40, cy + 20, 16, 7, CAT);
  // Whiskers.
  line(cx + 66, cy - 6, cx + 82, cy - 10, INK);
  line(cx + 66, cy - 2, cx + 82, cy - 2, INK);
}

// ------------------------------------------------------------------- letter
const TITLE = "THE KETTLE IS ALREADY ON";
const PARAGRAPHS: { text: string; right?: boolean }[] = [
  { text: "Dear Judge," },
  { text: "Please come and visit my house." },
  {
    text:
      "The kettle is already on. The mango tree drops fruit on the roof, " +
      "and the blue chair by the window is still warm from the afternoon sun.",
  },
  {
    text:
      "There is tea, and biscuits, and a cat who will pretend not to like " +
      "you, then fall asleep on your feet.",
  },
  {
    text:
      "You need not walk here at all. Open this letter and you are already " +
      "in the room.",
  },
  { text: "Stay for supper. The rice is nearly done." },
  { text: "Your neighbour", right: true },
];

function drawLetter(): void {
  // Paper and double frame.
  fillRect(0, 0, W, H, PAPER);
  outlineRect(24, 24, 976, 976, 5, FRAME);
  outlineRect(38, 38, 948, 948, 2, FRAME);

  // Header scene: sun, mango tree, teacup, blue chair, little house.
  drawSun(150, 140);
  drawMangoTree();
  drawTeacup(452, 232);
  drawBlueChair();
  drawHouse();
  drawBirds();

  // Ground line under the scene.
  thickLine(56, 272, 968, 272, 3, FRAME);
  fillRect(120, 272, 26, 6, GRASS);
  fillRect(420, 272, 26, 6, GRASS);
  fillRect(600, 272, 26, 6, GRASS);
  fillRect(910, 272, 26, 6, GRASS);

  // Title with a small diamond flourish underneath.
  drawTextCentered(512, 300, TITLE, 4, RUST);
  line(330, 344, 490, 344, RUST);
  line(534, 344, 694, 344, RUST);
  fillPolygon(
    [
      [512, 336],
      [520, 344],
      [512, 352],
      [504, 344],
    ],
    RUST,
  );

  // Body text, generously spaced.
  const bodyScale = 3;
  const left = 88;
  const right = 936;
  const maxWidth = right - left;
  const lineHeight = 33;
  const paraGap = 15;
  let y = 372;
  for (const p of PARAGRAPHS) {
    const lines = wrap(p.text, maxWidth, bodyScale);
    for (const ln of lines) {
      if (p.right) {
        drawText(right - textWidth(ln, bodyScale), y, ln, bodyScale, INK);
      } else {
        drawText(left, y, ln, bodyScale, INK);
      }
      y += lineHeight;
    }
    y += paraGap;
  }

  // The cat, asleep at the foot of the letter.
  drawSleepingCat(180, 928);
}

// ---------------------------------------------------------------------- main
function main(): void {
  drawLetter();
  const png = encodePng();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "entry.png"), png);
}

main();
