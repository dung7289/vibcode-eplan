import type { PartGraphic } from '../types';
import { LineFace, PaintFace, scaled, seq, type Ctx, type Face, type Fill } from './frontDraw';
import type { AbbDrive } from './abbParts';

/**
 * Front views of the ABB ACS580-01 (IP21, R1 … R9), from the photos of the maker's catalogues,
 * positions in mm from the top-left corner, y down. Described once on a Face and drawn as lines or
 * shaded ("Thực tế"). One look in all sizes: white housing, the keypad in a strip at the right with a
 * grey field below it, the lower cover stepping around that field; from R5 on with a cable box below.
 */

const WHITE: Fill = [[0, '#f6f7f7'], [0.5, '#e9ebec'], [1, '#d9dcde']];
const COVER: Fill = [[0, '#f1f2f3'], [1, '#dfe2e4']];
const GREY: Fill = [[0, '#63676a'], [1, '#54585b']];
const ZINC: Fill = [[0, '#cfd3d6'], [1, '#aab0b4']];
const EDGE = '#9aa0a4';
const SEAM = '#a9afb3';
const HOLE = '#15181a';
const RED = '#e3001b';
const INK = '#23282b';

/** Assistant control panel, 72 × 112, its corner at (0, 0). */
function panel(f: Face) {
  // Light lower half, its bottom edge drawn to a point.
  f.poly([0, 54, 72, 54, 72, 90, 51, 104, 46, 104, 40, 111, 32, 111, 26, 104, 21, 104, 0, 90], [[0, '#f8f9f9'], [1, '#e3e6e8']], EDGE);
  f.clear(0, 0, 72, 57);
  f.rect(0, 0, 72, 57, [[0, '#4c5053'], [1, '#5f6366']], { r: 6, edge: '#33373a' });
  f.rect(7, 8, 65, 43, [[0, '#f3f5f1'], [1, '#dde1db']], { r: 1, edge: '#2c3033' });
  f.text({ x: 9, y: 12.6, s: 'Local', h: 3.2 }, INK);
  f.text({ x: 63, y: 12.6, s: '0.0 Hz', h: 3.2, a: 'r' }, INK);
  f.line(INK, 0.3, 8, 14, 64, 14);
  [['Output frequency', '0.00', 'Hz'], ['Motor current', '0.00', 'A'], ['Motor torque', '0.0', '%']].forEach(([name, value, unit], i) => {
    const y = 14 + i * 8;
    f.text({ x: 9, y: y + 3.4, s: name, h: 2.6 }, INK);
    f.text({ x: 9, y: y + 6.8, s: unit, h: 2.6 }, INK);
    f.text({ x: 63, y: y + 7, s: value, h: 6.4, a: 'r', bold: true }, INK);
    f.line(INK, 0.3, 8, y + 8, 64, y + 8);
  });
  f.text({ x: 9, y: 41.6, s: 'Options', h: 2.8 }, INK);
  f.text({ x: 63, y: 41.6, s: 'Menu', h: 2.8, a: 'r' }, INK);
  // Keys of the lower line of the display.
  f.poly([8, 46.4, 27, 46.4, 31, 52.6, 12, 52.6], '#8d9296', '#3c4043');
  f.poly([64, 46.4, 45, 46.4, 41, 52.6, 60, 52.6], '#8d9296', '#3c4043');

  f.disc(9, 62, 1.5, '#2fbf5c', '#1b6d35');
  f.rect(57, 60, 67, 69, '#eceeef', { r: 1.6, edge: EDGE });
  f.text({ x: 62, y: 66.6, s: '?', h: 5.4, a: 'c' }, '#5f6669');
  const c = [36, 74];
  f.poly([24, 62, 48, 62, 56, 74, 48, 86, 24, 86, 16, 74], '#f6f7f7', '#b5babd');
  for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    const [x, y] = [c[0] + dx * 11, c[1] + dy * 7.6];
    const s = 1.9;
    f.poly([x + dx * s, y + dy * s, x - dx * s - dy * s, y - dy * s - dx * s, x - dx * s + dy * s, y - dy * s + dx * s], INK, INK);
  }
  f.rect(8, 84, 21, 95, '#f6f7f7', { r: 1.6, edge: EDGE });
  f.disc(14.5, 88, 2.5, RED, '#8f0012');
  f.text({ x: 14.5, y: 93.6, s: 'Stop', h: 2.6, a: 'c' }, INK);
  f.rect(51, 84, 64, 95, '#f6f7f7', { r: 1.6, edge: EDGE });
  f.disc(57.5, 88, 2.5, '#2f8f4f', '#1b5a31');
  f.text({ x: 57.5, y: 93.6, s: 'Start', h: 2.6, a: 'c' }, INK);
  f.rect(27, 90.4, 45, 96, '#f6f7f7', { r: 1.4, edge: EDGE });
  f.text({ x: 36, y: 94.3, s: 'Loc/Rem', h: 2.9, a: 'c' }, INK);
  f.line('#8f969a', 0.6, 36, 101, 36, 107);
}

/** Yellow warning triangle with the lightning, its middle at (x, y). */
function hazard(f: Face, x: number, y: number, k: number) {
  const at = (p: number[]) => p.map((v, i) => (i % 2 ? y : x) + v * k);
  f.poly(at([0, -9.4, 10.6, 8.6, -10.6, 8.6]), '#f4cf14', '#1d2022');
  f.line('#1d2022', 0.9 * k, ...at([0, -8, 9.2, 7.8, -9.2, 7.8, 0, -8]));
  f.poly(at([1.4, -4.4, -2.6, 2.2, 0, 2.2, -1.6, 6.4, 2.8, 0.6, 0.2, 0.6]), '#1d2022', '#1d2022');
}

function draw(f: Face, d: AbbDrive) {
  const { w, h } = d;
  const size = Number(d.frame[1]);
  const [across] = d.fix;
  const r = d.screw / 2 + 0.6;
  // Steel ears above the housing.
  const ear = size <= 2 ? 16 : size <= 5 ? 19 : 24;
  const ew = (w - across) / 2;
  f.poly([0.4, ear + 2, 0.4, 1.5, 1.6, 0.3, w - 1.6, 0.3, w - 0.4, 1.5, w - 0.4, ear + 2, w - ew * 1.9, ear + 2, w - ew * 1.9, ear * 0.62, ew * 1.9, ear * 0.62, ew * 1.9, ear + 2], ZINC, '#7c8286');
  for (const x of [ew, w - ew]) {
    f.disc(x, r + 2.2, r, HOLE, '#6c7276');
    f.disc(x, r * 3.1 + 2.2, r * 1.5, HOLE, '#6c7276');
  }

  const y1 = ear;
  const y2 = h - 0.4;
  f.clear(0.4, y1, w - 0.4, y2);
  f.rect(0.4, y1, w - 0.4, y2, WHITE, { r: 3, edge: EDGE });
  // Rounded edges of the front.
  f.line(SEAM, 0.3, 4.4, y1 + 3, 4.4, y2 - 3);
  f.line(SEAM, 0.3, w - 4.4, y1 + 3, w - 4.4, y2 - 3);
  // Cable box: from R6 on below the part that hangs on the wall.
  const box = size === 5 ? y2 - 106 : size >= 6 ? Math.min(y2 - 90, 8 + d.fix[1] + 22) : 0;
  const front = box || y2;

  const k = size <= 2 ? 0.96 : 1.08;
  const right = w - 6;
  const left = right - 76 * k;
  const ky = y1 + (size <= 2 ? 15 : 20);
  const low = ky + 112 * k;
  // Grey field below the keypad, stepping to the right.
  const room = front - low;
  const step = low + room * 0.2;
  const end = low + Math.min(room * 0.52, 190);
  const neck = left + 76 * k * 0.48;
  f.clear(left, ky, right, end);
  f.poly([left, ky + 90 * k, right, ky + 90 * k, right, end, neck, end, neck, step + 5, left, step], GREY, '#3c4043');
  // Lower cover around it.
  f.line(SEAM, 0.7, 0.6, step - (left - 0.6) * 0.1, left, step, neck, step + 5, neck, end, right, end);
  f.tint(1, step + 7, neck - 1, front - 2, COVER);
  for (const i of seq(3)) f.rect(neck + 2, end + 4 + i * 5.4, right - 1, end + 7.6 + i * 5.4, '#e4e7e8', { r: 1, edge: '#c3c8cb' });
  hazard(f, (neck + right) / 2, end - 15 * k, 0.95 * k);

  f.clear(left - 1, ky - 3, right, ky + 90 * k);
  f.rect(left - 1, ky - 3, right, ky + 4, '#3c4043', { r: 1, edge: '#2c3033' });
  panel(scaled(f, left + 1.6 * k, ky, k));

  const logo = Math.min(13, (left - 9) / 2.35);
  f.text({ x: Math.max(7, left - 5 - logo * 2.3), y: ky + logo * 0.9, s: 'ABB', h: logo, bold: true }, RED);
  const note = size <= 2 ? 3.6 : 5;
  f.text({ x: 9, y: step + (size <= 2 ? 24 : 34), s: 'ACS580', h: note * 1.7, bold: true }, '#5f6669');
  f.text({ x: 9, y: step + (size <= 2 ? 31 : 43), s: d.order, h: size <= 2 ? 3.2 : note }, '#5f6669');

  // The large ones with seams across the cover.
  if (size >= 5) for (const v of size >= 7 ? [0.36, 0.68] : [0.5]) f.line(SEAM, 0.5, 0.6, y1 + v * (front - y1) + 30, v < 0.5 ? left - 1 : w - 0.6, y1 + v * (front - y1) + 30);
  if (box) {
    f.line('#7f868a', 0.9, 0.6, box, w - 0.6, box);
    for (const x of [12, w - 12]) f.screw(x, (box + y2) / 2, 3, 4);
  }
  f.screw(w / 2, y2 - (size <= 2 ? 6 : 8), size <= 2 ? 2.4 : 3, size <= 2 ? 3.4 : 4.2);
}

/** Line drawing of the drive's front. */
export function abbGraphic(d: AbbDrive): PartGraphic {
  const f = new LineFace();
  draw(f, d);
  const { lines, arcs, texts } = f.pen;
  return { w: d.w, h: d.h, src: 'builtin', lines, arcs, texts };
}

/** Shaded front on a canvas scaled to mm; texts under `minSize` mm are left out. */
export function paintAbb(c: Ctx, d: AbbDrive, minSize: number): void {
  draw(new PaintFace(c, minSize), d);
}
