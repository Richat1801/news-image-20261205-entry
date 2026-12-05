// news-image-20261205-entry
// A procedural newspaper front page summing up Saturday 5 December 2026.
// Node 22, standard library only. No network, no randomness, no dates:
// the same bytes come out of every run.
//
// The program draws a 1024x1024 poster into a float framebuffer with its own
// primitives (rects, circles, lines, triangles), sets the text with a small
// 5x7 bitmap font defined below, and writes a PNG with its own encoder
// (node:zlib for DEFLATE, CRC32 table built at runtime).

import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';

// ---------------------------------------------------------------- constants

const W = 1024;
const H = 1024;

type RGB = [number, number, number];

const PAPER: RGB = [247, 243, 234]; // warm newsprint
const INK: RGB = [22, 26, 38]; // near-black navy
const NAVY: RGB = [20, 33, 61]; // masthead
const CREAM: RGB = [245, 239, 224];
const GOLD: RGB = [198, 154, 66];
const GREY: RGB = [90, 92, 102];
const CARD: RGB = [255, 255, 255];
const RULE: RGB = [210, 205, 192];

// ------------------------------------------------------------- framebuffer

const fb = new Uint8Array(W * H * 3);

function fill(c: RGB): void {
  for (let i = 0; i < W * H; i++) {
    fb[i * 3] = c[0];
    fb[i * 3 + 1] = c[1];
    fb[i * 3 + 2] = c[2];
  }
}

function px(x: number, y: number, c: RGB): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
  const o = (iy * W + ix) * 3;
  fb[o] = c[0];
  fb[o + 1] = c[1];
  fb[o + 2] = c[2];
}

function rect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W, Math.ceil(x + w));
  const y1 = Math.min(H, Math.ceil(y + h));
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const o = (yy * W + xx) * 3;
      fb[o] = c[0];
      fb[o + 1] = c[1];
      fb[o + 2] = c[2];
    }
  }
}

function hline(x0: number, x1: number, y: number, c: RGB, t = 1): void {
  rect(x0, y, x1 - x0, t, c);
}

function vline(x: number, y0: number, y1: number, c: RGB, t = 1): void {
  rect(x, y0, t, y1 - y0, c);
}

// Bresenham line, thickness t (square brush).
function line(x0: number, y0: number, x1: number, y1: number, c: RGB, t = 1): void {
  let ax = Math.round(x0);
  let ay = Math.round(y0);
  const bx = Math.round(x1);
  const by = Math.round(y1);
  const dx = Math.abs(bx - ax);
  const dy = -Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1;
  const sy = ay < by ? 1 : -1;
  let err = dx + dy;
  const r = Math.floor(t / 2);
  for (;;) {
    rect(ax - r, ay - r, t, t, c);
    if (ax === bx && ay === by) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      ax += sx;
    }
    if (e2 <= dx) {
      err += dx;
      ay += sy;
    }
  }
}

function circle(cx: number, cy: number, r: number, c: RGB): void {
  const rr = Math.round(r);
  for (let y = -rr; y <= rr; y++) {
    for (let x = -rr; x <= rr; x++) {
      if (x * x + y * y <= rr * rr) px(cx + x, cy + y, c);
    }
  }
}

function ring(cx: number, cy: number, r: number, c: RGB, t = 3): void {
  const rr = Math.round(r);
  for (let y = -rr - 1; y <= rr + 1; y++) {
    for (let x = -rr - 1; x <= rr + 1; x++) {
      const d = Math.sqrt(x * x + y * y);
      if (Math.abs(d - rr) <= t / 2) px(cx + x, cy + y, c);
    }
  }
}

function triangle(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB): void {
  const minX = Math.floor(Math.min(x0, x1, x2));
  const maxX = Math.ceil(Math.max(x0, x1, x2));
  const minY = Math.floor(Math.min(y0, y1, y2));
  const maxY = Math.ceil(Math.max(y0, y1, y2));
  const d = (x0 - x2) * (y1 - y2) - (y0 - y2) * (x1 - x2);
  if (d === 0) return;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const a = ((x - x2) * (y1 - y2) - (y - y2) * (x1 - x2)) / d;
      const b = ((x0 - x2) * (y - y2) - (y0 - y2) * (x - x2)) / d;
      const g = 1 - a - b;
      if (a >= 0 && b >= 0 && g >= 0) px(x, y, c);
    }
  }
}

// ------------------------------------------------------------------- font
// A 5x7 bitmap font, uppercase + digits + punctuation, drawn from '#' rows.
// Each glyph is 7 strings of 5 cells; '#' is ink, '.' is blank.

const GLYPHS: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ',': ['00000', '00000', '00000', '00000', '01100', '00100', '01000'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  ';': ['00000', '01100', '01100', '00000', '01100', '00100', '01000'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '?': ['01110', '10001', '00001', '00110', '00100', '00000', '00100'],
  '-': ['00000', '00000', '00000', '01110', '00000', '00000', '00000'],
  "'": ['00100', '00100', '01000', '00000', '00000', '00000', '00000'],
  '"': ['01010', '01010', '00000', '00000', '00000', '00000', '00000'],
  $: ['00100', '01111', '10100', '01110', '00101', '11110', '00100'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  '·': ['00000', '00000', '01100', '01100', '00000', '00000', '00000'],
};

function glyph(ch: string): string[] {
  return GLYPHS[ch] ?? GLYPHS['?']!;
}

function textWidth(s: string, scale: number): number {
  if (s.length === 0) return 0;
  return s.length * 6 * scale - scale;
}

function drawText(s: string, x: number, y: number, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of s) {
    const g = glyph(ch);
    for (let row = 0; row < 7; row++) {
      const bits = g[row]!;
      for (let col = 0; col < 5; col++) {
        if (bits[col] === '1') rect(cx + col * scale, y + row * scale, scale, scale, c);
      }
    }
    cx += 6 * scale;
  }
}

function drawTextCentered(s: string, cx: number, y: number, scale: number, c: RGB): void {
  drawText(s, Math.round(cx - textWidth(s, scale) / 2), y, scale, c);
}

// Greedy word wrap; returns lines that fit maxW pixels at the given scale.
function wrap(s: string, maxW: number, scale: number): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur === '' ? w : cur + ' ' + w;
    if (textWidth(next, scale) <= maxW || cur === '') {
      cur = next;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur !== '') lines.push(cur);
  return lines;
}

// ------------------------------------------------------------------ stories

type Story = {
  num: string;
  kicker: string;
  headline: string;
  summary: string;
  accent: RGB;
  icon: 'target' | 'scales' | 'chip' | 'flame' | 'boat' | 'crown';
};

const STORIES: Story[] = [
  {
    num: '01',
    kicker: 'USA · JUSTICE',
    headline: 'FIRING SQUAD AT FORT HOOD',
    summary:
      "SUPREME COURT CLEARS THE WAY FOR THE ARMY'S FIRST EXECUTION IN 65 YEARS, SET FOR 1 PM TODAY.",
    accent: [179, 32, 44],
    icon: 'target',
  },
  {
    num: '02',
    kicker: 'USA · POLITICS',
    headline: 'BOLTON JAILED FOR 6 MONTHS',
    summary:
      'EX-TRUMP ADVISER GETS PRISON AND A $2.25M FINE FOR SHARING CLASSIFIED NOTES WITH FAMILY.',
    accent: [31, 78, 121],
    icon: 'scales',
  },
  {
    num: '03',
    kicker: 'USA · BUSINESS',
    headline: 'TSMC BETS $100BN ON AMERICA',
    summary:
      "CHIP GIANT ADDS $100BN AT ITS ARIZONA GROUNDBREAKING WITH TRUMP; TOTAL U.S. PLAN NOW $365BN.",
    accent: [14, 124, 102],
    icon: 'chip',
  },
  {
    num: '04',
    kicker: 'INDONESIA · UNREST',
    headline: 'PAPUA UNREST: 62 DEAD',
    summary:
      'POLICE SAY 62 KILLED, 69 HURT AND 11,000 DISPLACED AFTER RIOTS FOLLOWING THE DEC. 1 ANNIVERSARY.',
    accent: [198, 122, 18],
    icon: 'flame',
  },
  {
    num: '05',
    kicker: 'TUNISIA · MIGRATION',
    headline: '23 MIGRANTS DIE OFF TUNISIA',
    summary:
      'BOAT SINKS OFF MAHDIA ON THE CROSSING TO EUROPE; FOUR CHILDREN AMONG THE DEAD, 14 RESCUED.',
    accent: [91, 75, 138],
    icon: 'boat',
  },
  {
    num: '06',
    kicker: 'BRITAIN · TECHNOLOGY',
    headline: "A KING'S CHARTER FOR AI",
    summary:
      'CHARLES III AND TECH CHIEFS UNVEIL 10 DUMFRIES HOUSE PRINCIPLES TO KEEP AI SAFE AND HUMAN-LED.',
    accent: [46, 110, 78],
    icon: 'crown',
  },
];

// --------------------------------------------------------------- pictograms
// Small geometric icons drawn in a 60x60 box (x, y = top-left).

function drawIcon(kind: Story['icon'], x: number, y: number, c: RGB): void {
  const cx = x + 30;
  const cy = y + 30;
  if (kind === 'target') {
    ring(cx, cy, 24, c, 5);
    ring(cx, cy, 14, c, 5);
    circle(cx, cy, 5, c);
    line(cx - 30, cy, cx - 26, cy, c, 4);
    line(cx + 26, cy, cx + 30, cy, c, 4);
    line(cx, cy - 30, cx, cy - 26, c, 4);
    line(cx, cy + 26, cx, cy + 30, c, 4);
  } else if (kind === 'scales') {
    // Post, beam, two pans, base.
    vline(cx, cy - 22, cy + 20, c, 4);
    hline(cx - 22, cx + 22, cy - 20, c, 4);
    line(cx - 22, cy - 20, cx - 22, cy - 2, c, 3);
    line(cx + 22, cy - 20, cx + 22, cy - 2, c, 3);
    triangle(cx - 30, cy - 2, cx - 14, cy - 2, cx - 22, cy + 10, c);
    triangle(cx + 14, cy - 2, cx + 30, cy - 2, cx + 22, cy + 10, c);
    hline(cx - 14, cx + 14, cy + 20, c, 4);
    circle(cx, cy - 22, 4, c);
  } else if (kind === 'chip') {
    rect(cx - 18, cy - 18, 36, 36, c);
    rect(cx - 9, cy - 9, 18, 18, PAPER);
    rect(cx - 4, cy - 4, 8, 8, c);
    for (let i = -1; i <= 1; i++) {
      rect(cx + i * 12 - 2, cy - 28, 4, 10, c);
      rect(cx + i * 12 - 2, cy + 18, 4, 10, c);
      rect(cx - 28, cy + i * 12 - 2, 10, 4, c);
      rect(cx + 18, cy + i * 12 - 2, 10, 4, c);
    }
  } else if (kind === 'flame') {
    // Island ridge + a larger flame teardrop above it.
    triangle(cx - 28, cy + 22, cx - 6, cy + 2, cx + 4, cy + 22, c);
    triangle(cx - 8, cy + 22, cx + 12, cy - 2, cx + 28, cy + 22, c);
    circle(cx, cy - 14, 9, c);
    triangle(cx - 8, cy - 12, cx + 8, cy - 12, cx, cy - 30, c);
    circle(cx, cy - 8, 4, PAPER);
  } else if (kind === 'boat') {
    // Hull, tall mast, full triangular sail, waves.
    vline(cx - 2, cy - 26, cy + 2, c, 4);
    triangle(cx + 1, cy - 24, cx + 1, cy, cx + 22, cy, c);
    triangle(cx - 24, cy + 2, cx + 24, cy + 2, cx, cy + 18, c);
    hline(cx - 28, cx - 14, cy + 26, c, 3);
    hline(cx - 6, cx + 10, cy + 26, c, 3);
    hline(cx + 18, cx + 28, cy + 26, c, 3);
  } else {
    // Crown: band + three points + jewels.
    rect(cx - 24, cy - 2, 48, 16, c);
    triangle(cx - 24, cy - 2, cx - 12, cy - 2, cx - 22, cy - 22, c);
    triangle(cx - 10, cy - 2, cx + 10, cy - 2, cx, cy - 26, c);
    triangle(cx + 12, cy - 2, cx + 24, cy - 2, cx + 22, cy - 22, c);
    circle(cx - 22, cy - 24, 4, c);
    circle(cx, cy - 28, 4, c);
    circle(cx + 22, cy - 24, 4, c);
    rect(cx - 14, cy + 4, 6, 5, PAPER);
    rect(cx - 3, cy + 4, 6, 5, PAPER);
    rect(cx + 8, cy + 4, 6, 5, PAPER);
  }
}

// ------------------------------------------------------------------- layout

function drawMasthead(): void {
  rect(0, 0, W, 156, NAVY);
  rect(0, 152, W, 4, GOLD);
  drawTextCentered('THE WORLD IN ONE DAY', W / 2, 20, 2, GOLD);
  drawTextCentered('SATURDAY 5 DECEMBER 2026', W / 2, 50, 5, CREAM);
  drawTextCentered('SIX STORIES THAT DEFINED THE DAY', W / 2, 108, 2, CREAM);
  // Small diamonds flanking the kicker.
  const kw = textWidth('THE WORLD IN ONE DAY', 2);
  const kx = (W - kw) / 2;
  rect(kx - 26, 24, 6, 6, GOLD);
  rect(kx + kw + 20, 24, 6, 6, GOLD);
}

function drawCard(s: Story, x: number, y: number): void {
  const w = 490;
  const h = 260;
  rect(x, y, w, h, CARD);
  // Border.
  rect(x, y, w, 2, INK);
  rect(x, y + h - 2, w, 2, INK);
  rect(x, y, 2, h, INK);
  rect(x + w - 2, y, 2, h, INK);
  // Accent bar.
  rect(x + 2, y + 2, w - 4, 8, s.accent);
  // Kicker.
  drawText(`${s.num} · ${s.kicker}`, x + 16, y + 24, 2, s.accent);
  // Pictogram, top right.
  drawIcon(s.icon, x + w - 76, y + 16, s.accent);
  // Headline.
  const headLines = wrap(s.headline, w - 32, 4);
  let hy = y + 82;
  for (const ln of headLines.slice(0, 3)) {
    drawText(ln, x + 16, hy, 4, INK);
    hy += 34;
  }
  // Divider under the headline block.
  hline(x + 16, x + w - 16, y + 156, RULE, 2);
  // Summary.
  const sumLines = wrap(s.summary, w - 32, 2);
  let sy = y + 170;
  for (const ln of sumLines.slice(0, 4)) {
    drawText(ln, x + 16, sy, 2, GREY);
    sy += 18;
  }
}

function drawFooter(): void {
  drawTextCentered(
    'NEWS REPORTED 5 DECEMBER 2026 · SOURCES: REUTERS · AP · CNN · BBC · THE TIMES',
    W / 2,
    992,
    2,
    GREY,
  );
}

function draw(): void {
  fill(PAPER);
  drawMasthead();
  const gx = 16;
  const gy = 168;
  const gw = 490;
  const gh = 260;
  const gut = 12;
  for (let i = 0; i < STORIES.length; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    drawCard(STORIES[i]!, gx + col * (gw + gut), gy + row * (gh + 10),);
  }
  drawFooter();
}

// ---------------------------------------------------------------- PNG encode

const CRC_TABLE: number[] = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  const crc = crc32(Buffer.concat([Buffer.from(type, 'ascii'), data]));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

function encodePNG(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    const o = y * (1 + W * 3);
    raw[o] = 0; // filter: none
    raw.set(fb.subarray(y * W * 3, (y + 1) * W * 3), o + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------- main

draw();
const png = encodePNG();
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'entry.png'), png);
console.error(`wrote entry.png: ${png.length} bytes, ${W}x${H}`);
