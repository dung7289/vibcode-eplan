import type { PartGraphic } from '../types';
import { digits, fit, LineFace, PaintFace, seq, type Ctx, type Face, type Fill } from './frontDraw';
import type { FujiDrive, FujiFig, FujiSeries } from './fujiParts';

/**
 * Front views of the Fuji FRENIC-eHVAC and FRENIC-Ace drives, from the outline drawings and the
 * photos of the maker's catalogues, positions in mm from the top-left corner, y down. Each front
 * is described once on a Face and drawn as lines or shaded ("Thực tế"). FRENIC-eHVAC and
 * FRENIC-Ace E2 come in the same housings, FRENIC-Ace E3 has its own; the colours and the
 * lettering are those of the series (Look).
 */

interface Look {
  body: Fill;
  /** Corners of the back plate, seen beside the housing. */
  flange: Fill;
  /** Lids, and the cover of the RJ45 port. */
  cover: Fill;
  port: Fill;
  /** Opening around the keypad and the wells of its latches. */
  recess: string;
  /** Frame of the option port. */
  window: string;
  head: Fill;
  edge: string;
  /** Edges of the front face, and the light along a groove or a lid. */
  bevel: string;
  gloss: string;
  rim: string;
  /** Label beside a screw: ground, edge, letters. */
  tag: [string, string, string];
  /** Printed label: ground, edge, heading. */
  print: [string, string, string];
  brand: (f: Face, x: number, y: number, width: number) => void;
}
const LOOKS: Record<FujiSeries, Look> = {
  eHVAC: {
    body: [[0, '#3b3e41'], [0.12, '#313437'], [0.7, '#2a2c2f'], [1, '#222426']],
    flange: [[0, '#2c2e31'], [1, '#1c1e20']],
    cover: [[0, '#37393c'], [1, '#2a2c2e']],
    port: [[0, '#3f4245'], [1, '#303235']],
    recess: '#1b1c1e',
    window: '#1f2123',
    head: [[0, '#2f3235'], [1, '#232527']],
    edge: '#101112',
    bevel: '#191b1d',
    gloss: '#55595d',
    rim: '#4a4e52',
    tag: ['#2c2e31', '#6d7276', '#a9aeb2'],
    print: ['#5b6064', '#7c8286', '#a4a9ad'],
    brand: brandHvac,
  },
  Ace: {
    body: [[0, '#657b95'], [0.12, '#5b718c'], [0.7, '#566b86'], [1, '#4e627b']],
    flange: [[0, '#586c85'], [1, '#475a71']],
    cover: [[0, '#5e748f'], [1, '#50657f']],
    port: [[0, '#2b3036'], [1, '#1d2125']],
    recess: '#27323f',
    window: '#4a5e76',
    head: [[0, '#5f7590'], [1, '#52677f']],
    edge: '#2c3947',
    bevel: '#465a71',
    gloss: '#7f94ac',
    rim: '#43566c',
    tag: ['#44586f', '#7f92a8', '#e3e8ed'],
    print: ['#4b5e74', '#8a9bad', '#e8763a'],
    brand: brandAce,
  },
  AceE3: {
    body: [[0, '#3a3c41'], [0.12, '#303237'], [0.7, '#292b2f'], [1, '#212327']],
    flange: [[0, '#2a2c30'], [1, '#1b1d20']],
    cover: [[0, '#34363b'], [1, '#26282c']],
    port: [[0, '#1b1c1f'], [1, '#101113']],
    recess: '#17181b',
    window: '#1f2124',
    head: [[0, '#2f3135'], [1, '#232529']],
    edge: '#0e0f11',
    bevel: '#17181b',
    gloss: '#565960',
    rim: '#4a4d53',
    tag: ['#2c2e31', '#6d7276', '#a9aeb2'],
    print: ['#303237', '#4f5258', '#a4a9ad'],
    brand: brandAceE3,
  },
};
/** Look of the drive being drawn. */
let look = LOOKS.eHVAC;

const STEEL: Fill = [[0, '#c9ced2'], [0.5, '#b4babf'], [1, '#9ba2a8']];
const HOLE = '#0b0c0d';
const PALE = '#d5d9dc';
const BLUE = '#0b6cb8';
const GREY = '#a7abae';

/** Points of a slot open to the bottom, from its right end to its left one. */
function slot(x: number, r: number, y: number, right: number, left: number): number[] {
  const arc = seq(9).flatMap((i) => [x + r * Math.cos((i * Math.PI) / 8), y - r * Math.sin((i * Math.PI) / 8)]);
  return [x + r, right, ...arc, x - r, left];
}

/** Back plate with a slot open to the bottom at each side: ends at `side` outside of them, at `end` between. */
function plate(f: Face, w: number, side: number, end: number, x: number, r: number, y: number, fill: Fill) {
  f.poly([0, 0, w, 0, w, side, ...slot(w - x, r, y, side, end), ...slot(x, r, y, end, side), 0, side], fill, look.edge);
}

/** Housing whose corners step back to leave the fixing holes free. */
function housing(f: Face, x1: number, y1: number, x2: number, y2: number, nx: number, ny: number) {
  const [a, b] = [nx * 0.45, ny * 0.35];
  f.poly(
    [
      x1 + nx, y1, x2 - nx, y1, x2 - nx, y1 + ny - b, x2 - nx + a, y1 + ny, x2, y1 + ny + 1,
      x2, y2 - ny - 1, x2 - nx + a, y2 - ny, x2 - nx, y2 - ny + b, x2 - nx, y2, x1 + nx, y2,
      x1 + nx, y2 - ny + b, x1 + nx - a, y2 - ny, x1, y2 - ny - 1, x1, y1 + ny + 1, x1 + nx - a, y1 + ny, x1 + nx, y1 + ny - b,
    ],
    look.body,
    look.edge,
  );
}

/** Groove down the whole cover, lit from the left. */
function groove(f: Face, x: number, y1: number, y2: number) {
  f.line(look.edge, 0.6, x, y1, x, y2);
  f.line(look.gloss, 0.3, x + 0.8, y1, x + 0.8, y2);
}

/** The keypad TP-E2, 66.8 × 41.4 with its corner at (x, y). */
function keypad(f: Face, x: number, y: number) {
  f.poly([x, y, x + 58.6, y, x + 58.6, y + 6, x + 60, y + 8, x + 66.8, y + 9.5, x + 66.8, y + 41.4, x, y + 41.4], '#17181a', '#050606');
  for (const [a, b] of [[0.6, 3.4], [62, 66]]) f.rect(x + a, y + 15.5, x + b, y + 32.5, '#2b2d30', { r: 0.6, edge: '#050606' });
  f.poly([x + 4.5, y + 1.3, x + 57, y + 1.3, x + 57, y + 7.5, x + 60.4, y + 10, x + 60.4, y + 40.2, x + 4.5, y + 40.2], [[0, '#26282b'], [0.3, '#17181a'], [1, '#101113']], '#3b3e42');
  // Display: 60.00 Hz.
  f.tint(x + 19, y + 2.6, x + 53, y + 14.6, '#0a0606', 0.6);
  digits(f, '60.00', x + 21, y + 4.3, 1, 7.6, '#ff4a32');
  for (const [dy, s] of [[8.9, 'KEYPAD'], [13.8, 'x10'], [19.8, 'Hz'], [24.3, 'A'], [28.7, 'kW']] as const) {
    f.rect(x + 7.4, y + dy - 0.6, x + 9.6, y + dy + 0.6, '#ffc98a', { edge: '#6a4a2a' });
    f.text({ x: x + 10.4, y: y + dy + 0.8, s, h: s === 'KEYPAD' ? 1.9 : 2.3, bold: true }, PALE);
  }
  const button = (bx: number, by: number, r: number, fill: string, ...names: string[]) => {
    f.disc(x + bx, y + by, r, fill, '#0a0b0c');
    names.forEach((s, i) => f.text({ x: x + bx, y: y + by + 0.75 + (names.length > 1 ? (i ? 1.3 : -1.1) : 0), s, h: names.length > 1 ? 1.9 : 2.4, a: 'c', bold: true }, fill === GREY ? '#1d2023' : '#ffffff'));
  };
  button(27.8, 20.3, 4.8, GREY, 'PRG', 'RESET');
  button(27.8, 32.3, 4.8, GREY, 'FUNC', 'DATA');
  button(39.9, 18.5, 3.4, GREY);
  button(35.9, 26.3, 3.4, GREY);
  button(39.9, 34.1, 3.4, GREY);
  button(51.7, 20.3, 4.8, '#1f9447', 'RUN');
  button(51.7, 32.3, 4.8, '#d5303a', 'STOP');
  f.line('#1d2023', 0.6, x + 38, y + 19.5, x + 39.9, y + 17.4, x + 41.8, y + 19.5);
  f.line('#1d2023', 0.6, x + 38, y + 33.1, x + 39.9, y + 35.2, x + 41.8, y + 33.1);
  for (const dx of [34.4, 36.2]) f.line('#1d2023', 0.5, x + dx, y + 24.6, x + dx + 1.5, y + 26.3, x + dx, y + 28);
  f.tint(x + 51, y + 25.4, x + 52.4, y + 26.8, '#f4f08a', 0.7);
  f.disc(x + 4.2, y + 37, 2.6, '#060707', '#3b3e42');
  f.disc(x + 4.2, y + 37, 1.5, '#1c1e20', '#3b3e42');
}

/** Edge of the opening the keypad at (x, y) sits in. */
function frame(f: Face, x: number, y: number) {
  f.clear(x - 1, y - 1.2, x + 60, y + 9);
  f.clear(x - 1, y + 8.4, x + 67.8, y + 42.2);
  f.poly([x - 1, y - 1.2, x + 60, y - 1.2, x + 60, y + 6.4, x + 61.4, y + 7.4, x + 67.8, y + 8.4, x + 67.8, y + 42.2, x - 1, y + 42.2], look.recess, look.edge);
}

/** Cover of the RJ45 port and of the option slot, with its tabs. */
function portCover(f: Face, x: number, y: number) {
  f.rect(x - 5, y + 6, x, y + 16, look.cover, { r: 0.6, edge: look.edge });
  f.rect(x + 23, y + 4.5, x + 30.5, y + 11.5, look.cover, { r: 0.6, edge: look.edge });
  f.rect(x, y, x + 23.5, y + 22, look.port, { r: 3, edge: look.edge });
  f.rect(x + 2, y + 1.6, x + 21.5, y + 20, look.port, { r: 2, edge: '#1b1d1f' });
}

/** Rail for the earth wires below a housing, a screw and a mark near each end. */
function earth(f: Face, x1: number, y1: number, x2: number, y2: number, screws: number[], marks: number[]) {
  f.rect(x1, y1, x2, y2, STEEL, { r: 0.8 });
  const cy = (y1 + y2) / 2;
  for (const x of screws) {
    f.rect(x - 5.2, y1 + 0.3, x + 5.2, y2 - 0.3, '#8f979d', { r: 0.6 });
    f.screw(x, cy, 3.9);
  }
  for (const x of marks) {
    f.rect(x - 4, cy - 2.6, x + 4, cy + 2.6, '#e6e8e9');
    f.disc(x - 1.7, cy, 1.7, '#e6e8e9', '#22262a');
    f.line('#22262a', 0.3, x - 1.7, cy - 1.2, x - 1.7, cy + 0.2);
    f.line('#22262a', 0.3, x - 2.8, cy + 0.2, x - 0.6, cy + 0.2);
    f.text({ x: x + 2, y: cy + 1.2, s: 'G', h: 3.4, a: 'c', bold: true }, '#22262a');
  }
}

/** Cover screw with its label left of it, or below. */
function open(f: Face, x: number, y: number, below = false) {
  f.disc(x, y, 3.6, '#1a1b1d', look.edge);
  f.screw(x, y, 2.3);
  const [lx, ly] = below ? [x - 1, y + 7] : [x - 11.5, y];
  const [ground, rim, ink] = look.tag;
  f.rect(lx - 5.6, ly - 2.4, lx + 5.6, ly + 2.4, ground, { edge: rim });
  f.text({ x: lx, y: ly + 1.2, s: 'OPEN', h: 3.3, a: 'c', bold: true }, ink);
}

/** Fuji mark and the name of the series over its blue line; (x, y): right end of that line. */
function brandHvac(f: Face, x: number, y: number, width: number) {
  const h = fit('FRENIC-eHVAC', width * 0.62, 12);
  const m = h * 2.5;
  f.rect(x - m, y - h * 2.2 - m, x, y - h * 2.2, BLUE, { edge: '#084f88' });
  f.text({ x: x - m / 2, y: y - h * 2.2 - m * 0.3, s: 'Fe', h: m * 0.62, a: 'c', bold: true }, '#ffffff');
  f.text({ x, y: y - h * 0.45, s: 'FRENIC-eHVAC', h, a: 'r' }, '#e3e6e8');
  f.line('#1f7fd0', h * 0.12, x - width, y, x, y);
}

/** Name of the maker over the orange one of the series; (x, y): right end of the lower line. */
function brandAce(f: Face, x: number, y: number, width: number) {
  const s = 'FRENIC-Ace';
  const h = fit(s, width, 40);
  f.text({ x, y, s, h, a: 'r', bold: true, italic: true }, '#f07a32');
  f.text({ x: x - width + h * 1.55, y: y - h * 1.35, s: 'Fuji Electric', h: h * 0.8 }, '#f1f4f6');
  f.text({ x: x - width, y: y - h * 1.35, s: 'Fe', h: h * 1.15, bold: true, italic: true }, '#f1f4f6');
}

/** Name of the series in light grey; (x, y): right end of its line. */
function brandAceE3(f: Face, x: number, y: number, width: number) {
  const s = 'FRENIC-Ace';
  f.text({ x, y, s, h: fit(s, width, 40), a: 'r', bold: true }, '#d3d7da');
}

/** Printed label: order number and rating, the warnings as grey lines. */
function label(f: Face, d: FujiDrive, x1: number, y1: number, x2: number, y2: number) {
  f.rect(x1, y1, x2, y2, look.print[0], { edge: look.print[1] });
  const w = x2 - x1 - 2;
  let y = y1 + 0.6;
  for (const [s, max, bold] of [[d.order, 7, true], [d.spec.replace(' ', '  '), 6, false], ['3AC 380-480V', 5, false]] as const) {
    const h = fit(s, w, Math.min(max, (y2 - y1) / 6));
    y += h * 1.15;
    f.text({ x: x1 + 1, y, s, h, bold }, '#eef0f1');
  }
  small(f, x1, y + 2.4, x2, y2);
}

/** Small print as grey lines. */
function small(f: Face, x1: number, y1: number, x2: number, y2: number) {
  const step = Math.max(1.7, (x2 - x1) * 0.045);
  for (let y = y1; y < y2 - step * 0.6; y += step) f.tint(x1 + 1, y, x2 - 1 - ((y * 7) % 5) * (x2 - x1 - 2) * 0.05, y + step * 0.42, '#a4a9ad');
}

/** Panel with the warnings in three languages, each under its orange heading. */
function warnings(f: Face, x1: number, y1: number, x2: number, y2: number) {
  f.rect(x1, y1, x2, y2, look.print[0], { edge: look.print[1] });
  const step = (y2 - y1) / 3;
  for (const i of seq(3)) {
    const y = y1 + i * step;
    f.tint(x1 + (x2 - x1) * 0.3, y + 3, x2 - (x2 - x1) * 0.3, y + 7, look.print[2], 0.5);
    small(f, x1 + 1, y + 11, x2 - 1, y + step);
  }
}

// ---- plastic housings A … D -------------------------------------------------------

interface Housed {
  /** Housing, and how far its corners step back. */
  body: [number, number, number, number];
  notch: [number, number];
  key: [number, number];
  /** Frame around the keypad's latch. */
  latch: [number, number];
  ridge: number;
  /** Where the upper cover ends. */
  split: number;
  port: [number, number];
  open: [number, number];
  /** The label of that screw is below it. */
  below?: boolean;
  /** Edges of the front face. */
  bevel: [number, number];
  /** Lettering; none on the small FRENIC-Ace. */
  brand?: [number, number, number];
  label: [number, number, number, number];
  /** Back plate: x of its holes and their radius, y of the hole, of the slot and of its end beside the slot. */
  mount?: [number, number, number, number, number];
  /** Steel plate with the EMC filter instead. */
  filter?: 'C' | 'D';
  /** Side cover of the option port: y1, x2, y2. */
  side?: [number, number, number];
  /** Earthing rail: x1, x2, its height, screws, marks. */
  earth: [number, number, number, number[], number[]];
}
type HousedFig = 'A' | 'B' | 'C' | 'D' | 'C0' | 'D0';
const HOUSED: Record<HousedFig, Housed> = {
  A: { body: [0, 0, 110, 130], notch: [11.5, 11.5], key: [40.1, 2], latch: [28, 40], ridge: 32, split: 45, port: [44, 44.6], open: [48.5, 84], below: true, bevel: [5, 108], brand: [104, 104, 48], label: [3, 88, 29.5, 116], mount: [7, 2.7, 6, 124, 128], earth: [13, 97, 10, [32.5, 77], [18.3, 91.5]] },
  B: { body: [0, 0, 140, 130], notch: [11.5, 11.5], key: [70.1, 2], latch: [58, 70], ridge: 62, split: 45.6, port: [73.6, 44.6], open: [78.5, 85], below: true, bevel: [5, 131.5], brand: [134, 104, 48], label: [8, 74, 54, 116], mount: [6, 2.7, 6, 124, 128], earth: [12.5, 127.5, 10, [32.5, 107.3], [18.2, 122]] },
  C: { body: [0, 25, 181.5, 245], notch: [16.5, 18], key: [12.45, 43.4], latch: [79, 91], ridge: 87, split: 87.2, port: [15.8, 86.4], open: [172.5, 155.5], bevel: [17.5, 170], brand: [166, 124, 72], label: [23, 168, 70, 226], filter: 'C', side: [121, 12, 197.5], earth: [18, 128, 10, [51, 95], [36.8, 111]] },
  D: { body: [0, 42, 220, 302], notch: [25, 25], key: [20.6, 70.1], latch: [87, 99], ridge: 95.5, split: 114, port: [24.3, 112.5], open: [211.5, 210], bevel: [26, 209.5], brand: [203, 155, 90], label: [32, 206, 86, 276], filter: 'D', side: [125, 20.3, 215], earth: [24, 196, 9.5, [69.5, 156.5], [50, 180]] },
  C0: { body: [0, 0, 180, 220], notch: [16.5, 18], key: [11.7, 18.4], latch: [78.3, 90.3], ridge: 86.5, split: 62, port: [15, 61.2], open: [171.6, 130], bevel: [17, 169], label: [25, 86, 69, 138], mount: [8, 3, 7, 212, 217], side: [62, 11.5, 172], earth: [17, 127, 10, [50, 94], [36, 110]] },
  D0: { body: [0, 0, 220, 260], notch: [25, 25], key: [20.6, 28.1], latch: [87, 99], ridge: 95.5, split: 71.8, port: [24.3, 70.4], open: [211.5, 168], bevel: [26, 209.5], label: [34, 96, 78, 148], mount: [12, 5, 11, 249, 255], side: [71.8, 20.3, 174], earth: [24, 196, 10, [63, 155.5], [40.5, 179]] },
};
/** The small FRENIC-Ace has no lettering, and its label on the cover. */
const ACE_LABEL: Partial<Record<FujiFig, Housed['label']>> = { A: [54, 68, 97, 121.5], B: [84, 68, 127, 121] };

/** Steel plate with the EMC filter behind the housing. */
function filterPlate(f: Face, d: FujiDrive, g: Housed) {
  const { w, h } = d;
  const [, y1, , y2] = g.body;
  const c = g.filter === 'C';
  const [x, r, y, side] = c ? [15.75, 3.25, 263.5, 273] : [20, 4.15, 312.5, 320.5];
  plate(f, w, side, h, x, r, y, STEEL);
  const [ky, kr] = c ? [7, 6] : [10, 7];
  for (const hx of [x, w - x]) {
    f.disc(hx, ky + kr * 1.45, kr, HOLE, '#5d646a');
    f.disc(hx, ky, r, HOLE, '#5d646a');
    f.tint(hx - r + 0.2, ky, hx + r - 0.2, ky + kr, HOLE);
  }
  // Mains terminals of the filter.
  const [tx, ty, tw, th] = c ? [72.3, 13, 12.3, 12] : [90.8, 22.3, 13.2, 19.7];
  for (const i of seq(3)) {
    f.rect(tx + i * tw, ty, tx + (i + 1) * tw, ty + th, '#3d4247', { r: 0.4 });
    f.screw(tx + (i + 0.5) * tw, ty + th / 2, 3.2);
  }
  const [nx, ny] = c ? [136.3, 13] : [164.7, 14.8];
  f.poly(seq(6).flatMap((i) => [nx + 5.6 * Math.cos((i * Math.PI) / 3), ny + 5.6 * Math.sin((i * Math.PI) / 3)]), '#dfe3e6');
  f.disc(nx, ny, 3, '#8f979d');
  f.disc(nx + (c ? 12.3 : 10.8), ny, 3, HOLE, '#5d646a');
  // Brackets at the bottom edge.
  for (const [a, b] of c ? [[21.3, 52], [133, 148]] : [[27, 55], [140.5, 180]]) f.rect(a, h - 13.8, b, h, '#a5acb2');
  for (const bx of c ? [140.5] : [145.5, 175]) f.disc(bx, h - 6.8, 3.4, '#8f979d');
  for (const hx of [8.5, w - 8.5]) {
    f.disc(hx, y1 + ky, 3.2, '#5d646a');
    f.disc(hx, y2 - ky, 3.2, '#5d646a');
  }
}

function housed(f: Face, d: FujiDrive, fig: HousedFig) {
  const g = HOUSED[fig];
  const { w, h } = d;
  const [x1, y1, x2, y2] = g.body;
  if (g.filter) filterPlate(f, d, g);
  if (g.mount) {
    const [x, r, top, slotY, side] = g.mount;
    plate(f, w, side, y2, x, r, slotY, look.flange);
    for (const hx of [x, w - x]) f.disc(hx, top, r, HOLE, look.gloss);
  }
  housing(f, x1, y1, x2, y2, ...g.notch);
  const [n, m] = g.notch;
  // The sides fall back from the front face.
  const [e1, e2] = g.bevel;
  f.line(look.bevel, 0.35, e1, y1 + (e1 < n ? m + 0.6 : 0), e1, y2 - (e1 < n ? m + 0.6 : 0));
  f.line(look.bevel, 0.35, e2, y1 + (e2 > w - n ? m + 0.6 : 0), e2, y2 - (e2 > w - n ? m + 0.6 : 0));
  f.tint(g.ridge + 1, y1 + 0.3, w - n - 0.3, y2 - 0.3, 'rgba(255,255,255,0.025)');
  groove(f, g.ridge, y1, y2);
  f.line(look.edge, 0.6, x1, g.split, x2, g.split);
  f.line(look.gloss, 0.25, x1, g.split + 0.6, x2, g.split + 0.6);
  if (g.side) f.rect(0.3, g.side[0], g.side[1], g.side[2], look.cover, { edge: look.edge });
  const [kx, ky] = g.key;
  f.rect(g.latch[0], ky + 11, g.latch[1], ky + 37, look.recess, { r: 1.6, edge: look.edge });
  if (fig === 'D' || fig === 'D0') f.rect(9, ky + 12, 21, ky + 37, look.recess, { r: 1.6, edge: look.edge });
  frame(f, kx, ky);
  portCover(f, ...g.port);
  keypad(f, kx, ky);
  open(f, ...g.open, g.below);
  const ace = d.series === 'Ace';
  if (g.brand && !ace) look.brand(f, ...g.brand);
  label(f, d, ...((ace && ACE_LABEL[fig]) || g.label));
  const [a, b, rail, screws, marks] = g.earth;
  earth(f, a, y2, b, y2 + rail, screws, marks);
  // Wires of the filter; they hang in a loop below the drive.
  for (const [cx, cy] of fig === 'C' ? [[29.5, 245], [44, 245], [59, 245]] : fig === 'D' ? [[18.8, 282], [39.4, 302], [60.8, 302]] : []) f.rect(cx - 2.8, cy, cx + 2.8, h, '#26282a', { edge: '#0b0c0d' });
}

// ---- 250 mm wide: E -----------------------------------------------------------------------------

/** Window of the option port. */
function optionWindow(f: Face, x1: number, y1: number, x2: number, y2: number) {
  f.rect(x1, y1, x2, y2, look.window, { r: 0.6, edge: look.edge });
  f.rect(x1 + 3, y1 + 4, x2 - 3.5, y2 - 4, look.cover, { r: 0.6, edge: look.rim });
  f.line(look.rim, 0.3, x2 - 7, y1 + 4, x2 - 7, y2 - 4);
}

function tall(f: Face, d: FujiDrive) {
  const { w, h } = d;
  plate(f, w, 396, h, 12, 5, 389, look.flange);
  for (const x of [12, w - 12]) f.disc(x, 11, 5, HOLE, look.gloss);
  housing(f, 0, 0, w, h, 26, 29);
  for (const x of [11, w - 11]) f.line(look.bevel, 0.4, x, 30, x, h - 30);
  for (const x of [25.5, 38, 94]) f.line(x === 38 ? look.gloss : look.bevel, 0.35, x, x < 26 ? 30 : 0, x, h - (x < 26 ? 30 : 0));
  f.tint(108, 0.3, w - 26.5, h - 0.3, 'rgba(255,255,255,0.025)');
  groove(f, 107, 0, h);
  f.rect(20, 19, 112, 45, look.recess, { r: 2, edge: look.edge });
  frame(f, 32.6, 8.3);
  keypad(f, 32.6, 8.3);
  optionWindow(f, 17, 182, 58.5, 240.5);
  look.brand(f, 218, d.series === 'Ace' ? 80 : 92, 98);
  label(f, d, 42, d.series === 'Ace' ? 307 : 296, 91, 373);
  open(f, 214.5, 385);
}

// ---- FRENIC-Ace E3 ------------------------------------------------------------------------------

/** The keypad of the E3, 66.8 × 41.4 with its corner at (x, y): USB port at the top left. */
function keypad3(f: Face, x: number, y: number) {
  f.poly([x, y, x + 58.6, y, x + 58.6, y + 6, x + 60, y + 8, x + 66.8, y + 9.5, x + 66.8, y + 41.4, x, y + 41.4], [[0, '#2b2d30'], [0.3, '#232528'], [1, '#191a1c']], '#050606');
  f.line('#44474c', 0.3, x + 63.4, y + 9.5, x + 63.4, y + 41);
  // Lid of the USB port.
  f.rect(x + 0.6, y + 0.6, x + 23.6, y + 14.2, [[0, '#1d1e21'], [1, '#121315']], { r: 1.2, edge: '#4a4d52' });
  f.line(PALE, 0.5, x + 6.5, y + 7.4, x + 16.5, y + 7.4);
  f.line(PALE, 0.4, x + 9, y + 7.4, x + 11, y + 5.2, x + 13, y + 5.2);
  f.line(PALE, 0.4, x + 10.5, y + 7.4, x + 12.5, y + 9.6, x + 14, y + 9.6);
  f.disc(x + 6.5, y + 7.4, 0.9, PALE, PALE);
  digits(f, '60.00', x + 25.6, y + 4.2, 0.95, 6.7, '#ff4a4a');
  f.rect(x + 6.4, y + 17.7, x + 15.7, y + 26.6, '#1c5fd6', { edge: '#123f92' });
  f.text({ x: x + 11, y: y + 23.9, s: 'Fe', h: 5.4, a: 'c', bold: true, italic: true }, '#ffffff');
  for (const [dx, dy, s] of [[7.3, 31.3, 'x10'], [7.3, 35.4, 'Hz'], [13.9, 35.4, 'A'], [19.6, 35.4, 'kW']] as const) {
    f.disc(x + dx, y + dy, 0.95, '#ef6a6a', '#6a2226');
    f.text({ x: x + dx + 1.4, y: y + dy + 0.8, s, h: 2.2 }, PALE);
  }
  f.disc(x + 13.9, y + 31.3, 0.95, '#2fe04a', '#14602a');
  for (const [dy, s] of [[30.9, 'KEYPAD'], [32.9, 'CONTROL']] as const) f.text({ x: x + 15.3, y: y + dy, s, h: 1.7 }, PALE);
  for (const [by, a, b] of [[20.5, 'PRG', 'RESET'], [32.6, 'FUNC', 'DATA']] as const) {
    f.disc(x + 29.4, y + by, 4.9, '#26282b', '#e8eaec');
    f.line('#e8eaec', 0.25, x + 25.4, y + by, x + 33.4, y + by);
    f.text({ x: x + 29.4, y: y + by - 0.7, s: a, h: 2.2, a: 'c' }, '#eef0f1');
    f.text({ x: x + 29.4, y: y + by + 2.3, s: b, h: 2.2, a: 'c' }, '#eef0f1');
  }
  for (const [bx, by] of [[44.1, 19.1], [39.6, 26.4], [44.1, 33.8]]) f.disc(x + bx, y + by, 3.5, '#c3c7ca', '#0a0b0c');
  const ink = '#1d2023';
  f.line(ink, 0.6, x + 42.5, y + 20, x + 44.1, y + 17.9, x + 45.7, y + 20, x + 42.5, y + 20);
  f.line(ink, 0.6, x + 42.5, y + 32.9, x + 44.1, y + 35, x + 45.7, y + 32.9, x + 42.5, y + 32.9);
  for (const dx of [37.9, 39.8]) f.line(ink, 0.6, x + dx, y + 25, x + dx + 1.7, y + 26.4, x + dx, y + 27.8, x + dx, y + 25);
  for (const [by, fill, s] of [[20.4, '#17a532', 'RUN'], [32.6, '#e8545a', 'STOP']] as const) {
    f.disc(x + 56.2, y + by, 4.9, fill, '#0a0b0c');
    f.text({ x: x + 56.2, y: y + by + 1, s, h: 2.7, a: 'c' }, '#ffffff');
  }
  f.disc(x + 56.2, y + 25.2, 1.3, '#3df05a', '#0c5a1e');
}

interface Housed3 {
  key: [number, number];
  /** Tab beside the keypad: x1, x2; well at its other side: x1, x2. */
  latch: [number, number];
  well?: [number, number];
  /** Where the upper cover ends. */
  split: number;
  /** Cover screws. */
  screws: [number, number][];
  /** Name of the series (x and y of its right end, width) and the label on the cover below the keypad. */
  brand: [number, number, number];
  label: [number, number, number, number];
  /** Housing of the older drives with the same back plate and earthing rail. */
  like?: 'A' | 'B' | 'C0' | 'D0';
}
const HOUSED3: Record<'E3B' | 'E3C' | 'E3D' | 'E3E' | 'E3F', Housed3> = {
  E3B: { key: [40.1, 2], latch: [21.8, 40.1], split: 44, screws: [[48.4, 85]], brand: [96, 86, 40], label: [56, 90, 102, 125], like: 'A' },
  E3C: { key: [70.1, 2], latch: [51.8, 69.6], split: 44, screws: [[78.4, 84.5]], brand: [126, 86, 40], label: [86, 90, 128, 125], like: 'B' },
  E3D: { key: [11.7, 18.4], latch: [79, 97], well: [0, 11.7], split: 60.4, screws: [[89.7, 145.4]], brand: [73, 124, 54], label: [18, 130, 73, 205], like: 'C0' },
  E3E: { key: [20.6, 28.3], latch: [87.4, 106], well: [0, 20], split: 70.3, screws: [[98.7, 165.5]], brand: [82, 142, 54], label: [27, 148, 82, 228], like: 'D0' },
  E3F: { key: [24.6, 147.9], latch: [92, 110], well: [0, 23.6], split: 158, screws: [[214, 383.7], [89, 148]], brand: [86, 262, 54], label: [31, 268, 86, 365] },
};

function housed3(f: Face, d: FujiDrive, fig: keyof typeof HOUSED3) {
  const g = HOUSED3[fig];
  const old = g.like && HOUSED[g.like];
  const { w, h } = d;
  const y2 = old ? old.body[3] : h;
  const [n, m] = old ? old.notch : [26, 29];
  const [hole, r, top, slotY, side] = old?.mount ?? [12, 5, 11, 389, 396];
  plate(f, w, side, y2, hole, r, slotY, look.flange);
  for (const x of [hole, w - hole]) f.disc(x, top, r, HOLE, look.gloss);
  housing(f, 0, 0, w, y2, n, m);
  for (const x of [n * 0.16, w - n * 0.16]) f.line(look.bevel, 0.35, x, m + 1, x, y2 - m - 1);
  f.line(look.edge, 0.6, 0, g.split, w, g.split);
  f.line(look.gloss, 0.25, 0, g.split + 0.6, w, g.split + 0.6);
  const [kx, ky] = g.key;
  // Cover below the keypad, with the recess to lift it.
  const c1 = ky + 42.9;
  f.rect(kx, c1, kx + 66.8, y2 - 0.3, look.cover, { edge: look.edge });
  f.line(look.gloss, 0.25, kx + 0.6, c1 + 0.6, kx + 66.2, c1 + 0.6);
  const ly = c1 + (y2 - c1) * (old && y2 < 200 ? 0.45 : 0.3);
  for (const x of [kx + 2.6, kx + 64.2]) f.line(look.bevel, 0.4, x, ly, x, y2 - 0.4);
  f.rect(kx + 11.7, ky + 44.6, kx + 54.5, ky + 72.5, look.head, { r: 0.8, edge: look.edge });
  f.line(look.gloss, 0.3, kx + 14, ky + 45, kx + 14, ky + 72);
  f.line(look.gloss, 0.3, kx + 52.2, ky + 45, kx + 52.2, ky + 72);
  for (const [a, b] of [g.latch, ...(g.well ? [g.well] : [])]) f.rect(a, ky + 16, b, ky + 36, look.head, { r: 0.8, edge: look.edge });
  frame(f, kx, ky);
  keypad3(f, kx, ky);
  for (const [x, y] of g.screws) {
    f.disc(x, y, 3.2, '#101113', look.rim);
    f.screw(x, y, 2.3);
  }
  look.brand(f, ...g.brand);
  label(f, d, ...g.label);
  if (old) {
    const [a, b, rail, screws, marks] = old.earth;
    earth(f, a, y2, b, y2 + rail, screws, marks);
  }
}

// ---- sheet steel: F, G -----------------------------------------------------------------

interface Sheet {
  /** Keypad; the plate it sits in lies around it. */
  key: [number, number];
  /** Rows of air slots: x of the first and the last, y1, y2. */
  vents: [number, number, number, number][];
  charge: [number, number];
  label: [number, number, number, number];
  warnings: [number, number, number, number];
}
const SHEET: Record<'F' | 'G', Sheet> = {
  F: { key: [61.3, 147.2], vents: [[23, 292, 31, 61], [31, 284, 74, 99.5]], charge: [246.2, 303.1], label: [237, 458, 300, 505], warnings: [42, 298, 149, 474] },
  G: { key: [60.9, 164.7], vents: [[40, 310.5, 31, 61], [40, 310.5, 77, 108]], charge: [308, 219.1], label: [272.5, 523, 335, 570], warnings: [40.6, 317, 148, 495] },
};

function sheet(f: Face, d: FujiDrive, fig: 'F' | 'G') {
  const { w, h } = d;
  const g = SHEET[fig];
  plate(f, w, h, h, 40, 5, h - 8, STEEL);
  for (const x of [40, w - 40]) f.disc(x, 12, 5, HOLE, '#5d646a');
  for (const x of [15, w - 15]) f.rect(x - 7, 8, x + 7, 17, '#4d545a', { r: 4 });
  for (const x of [w * 0.44, w * 0.56]) f.line('#7d858b', 0.4, x, 0.4, x, 25);
  // Head with the air outlet, front sheet, terminal space open at the bottom.
  f.rect(3, 25, w - 3, 68, look.head, { edge: look.edge });
  f.rect(0.4, 68, w - 0.4, h - 25, look.body, { r: 0.8, edge: look.edge });
  g.vents.forEach(([a, b, y1, y2]) => {
    const n = Math.round((b - a) / 8);
    // One slot is missing in the middle.
    for (const i of seq(n + 1)) if (i !== Math.round(n / 2)) f.rect(a + i * 8, y1, a + i * 8 + 4.4, y2, HOLE, { r: 0.5, edge: look.rim });
  });
  for (const [x, y] of [[13, 62], [w - 13, 62], [21, 77], [w - 21, 77], [21, h - 32], [w - 21, h - 32]]) f.screw(x, y, 4, 4.8);
  f.rect(54, h - 25, w - 54, h - 13, look.cover, { r: 1, edge: look.edge });
  f.rect(w / 2 - 40, h - 20, w / 2 + 40, h - 13, '#26282a', { edge: look.edge });

  const [kx, ky] = g.key;
  f.rect(43, ky - 34.4, 146.4, ky + 144.8, look.cover, { edge: look.edge });
  f.rect(44, ky - 10.4, 145.4, ky + 52, look.head, { edge: look.rim });
  f.rect(kx - 12, ky + 12, kx + 79, ky + 36, look.recess, { r: 1.6, edge: look.edge });
  frame(f, kx, ky);
  keypad(f, kx, ky);
  optionWindow(f, 44, ky + 94, 75.5, ky + 142);

  // Lamp of the charged DC link.
  const [ox, oy] = g.charge;
  f.disc(ox, oy, 5.6, '#17181a', look.edge);
  f.disc(ox, oy, 3, '#d5303a', '#5a1015');
  const [ground, rim, ink] = look.tag;
  f.rect(ox - 20, oy + 8, ox + 20, oy + 18, ground, { edge: rim });
  f.text({ x: ox, y: oy + 15.4, s: 'CHARGE', h: 6.5, a: 'c', bold: true }, ink);
  if (d.series === 'Ace') {
    look.brand(f, 287, ky + (fig === 'F' ? 37 : 39), 121);
    warnings(f, ...g.warnings);
  } else look.brand(f, w - 34, ky + (fig === 'F' ? 34 : 14), 118);
  label(f, d, ...g.label);
}

// ---- both looks -----------------------------------------------------------------------------

const DRAW: Record<FujiFig, (f: Face, d: FujiDrive) => void> = {
  A: (f, d) => housed(f, d, 'A'),
  B: (f, d) => housed(f, d, 'B'),
  C: (f, d) => housed(f, d, 'C'),
  D: (f, d) => housed(f, d, 'D'),
  C0: (f, d) => housed(f, d, 'C0'),
  D0: (f, d) => housed(f, d, 'D0'),
  E: tall,
  F: (f, d) => sheet(f, d, 'F'),
  G: (f, d) => sheet(f, d, 'G'),
  E3B: (f, d) => housed3(f, d, 'E3B'),
  E3C: (f, d) => housed3(f, d, 'E3C'),
  E3D: (f, d) => housed3(f, d, 'E3D'),
  E3E: (f, d) => housed3(f, d, 'E3E'),
  E3F: (f, d) => housed3(f, d, 'E3F'),
};

function draw(f: Face, d: FujiDrive) {
  look = LOOKS[d.series];
  DRAW[d.fig](f, d);
}

/** Line drawing of the drive's front. */
export function fujiGraphic(d: FujiDrive): PartGraphic {
  const f = new LineFace();
  draw(f, d);
  const { lines, arcs, texts } = f.pen;
  return { w: d.w, h: d.h, src: 'builtin', lines, arcs, texts };
}

/** Shaded front on a canvas scaled to mm; texts under `minSize` mm are left out. */
export function paintFuji(c: Ctx, d: FujiDrive, minSize: number): void {
  draw(new PaintFace(c, minSize), d);
}
