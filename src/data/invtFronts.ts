import type { PartGraphic } from '../types';
import { digits, fit, LineFace, PaintFace, scaled, seq, type Ctx, type Face, type Fill } from './frontDraw';
import type { InvtDrive } from './invtParts';

/**
 * Front views of the INVT Goodrive200A, Goodrive20 and Goodrive270, from the outline drawings and
 * the photos of the maker's catalogues and manuals, positions in mm from the top-left corner, y down.
 * Each front is described once on a Face and drawn as lines or shaded ("Thực tế").
 * GD200A: plastic with a fixed keypad (≤ 15 kW), with a removable one (18.5 … 30 kW), sheet steel (≥ 37 kW).
 * GD20: slim plastic (≤ 2.2 kW), plastic with cut corners (4 … 37 kW), on a back plate (≥ 45 kW).
 * GD270: slim (≤ 7.5 kW), keypad in a strip at the right (11 … 45 kW), the same on a back plate (55 kW).
 */

const BODY: Fill = [[0, '#4a4d50'], [0.45, '#3c3f42'], [1, '#2c2e31']];
const WING: Fill = [[0, '#54575a'], [0.5, '#434649'], [1, '#2f3134']];
const COVER: Fill = [[0, '#35373a'], [1, '#232527']];
const EDGE = '#0f1011';
const GLOSS = '#6b6f73';
const HOLE = '#08090a';
const SILVER = '#d3d7da';
const PALE = '#c6ccd1';
const GREEN = '#1f9a4a';
const RED = '#d8323a';
const LED = '#ff3b30';
const BLUE = '#2487cf';

/** Points of a flat arc from (x1, y) to (x2, y) with its middle at `mid`. */
function arc(x1: number, x2: number, y: number, mid: number): number[] {
  return seq(13).flatMap((i) => {
    const t = i / 6 - 1;
    return [x1 + ((x2 - x1) * i) / 12, mid + (y - mid) * t * t];
  });
}

/** The maker's lettering, its middle at x. */
function brand(f: Face, x: number, y: number, h: number) {
  f.text({ x, y, s: 'invt', h, a: 'c', bold: true }, SILVER);
}

/** "DANGER 5 min" between two warning triangles. */
function danger(f: Face, x: number, y: number, k = 1) {
  for (const cx of [x - 15 * k, x + 15 * k]) {
    f.poly([cx, y - 4 * k, cx + 4.4 * k, y + 3.6 * k, cx - 4.4 * k, y + 3.6 * k], '#e8c21a', '#6b5a10');
    f.line('#1c1c1c', 0.8 * k, cx, y - 1.4 * k, cx, y + 1.3 * k);
    f.line('#1c1c1c', 0.8 * k, cx, y + 2 * k, cx, y + 2.7 * k);
  }
  f.text({ x, y: y - 0.4 * k, s: 'DANGER', h: 3.6 * k, a: 'c', bold: true }, PALE);
  f.text({ x, y: y + 3.6 * k, s: '5 min', h: 3.6 * k, a: 'c' }, PALE);
}

/** Two short lines of a key's name. */
function name(f: Face, x: number, y: number, a: string, b: string, h = 2.6) {
  f.text({ x, y: y - 0.4, s: a, h, a: 'c', bold: true }, PALE);
  f.text({ x, y: y + h - 0.1, s: b, h, a: 'c', bold: true }, PALE);
}

/** Lamps above the display and the units right of it. */
function lamps(f: Face, x: number, y: number, width: number, h = 1.7) {
  ['RUN/TUNE', 'FWD/REV', 'LOCAL/REMOT', 'TRIP'].forEach((s, i) => {
    const cx = x + ((i + 0.5) * width) / 4;
    f.text({ x: cx, y, s, h: fit(s, width / 4 - 1, h), a: 'c' }, PALE);
    f.rect(cx - 0.9, y + 0.9, cx + 0.9, y + 2.1, i ? '#3a2a2a' : '#ff6a5a', { edge: '#5a5e62' });
  });
}
function units(f: Face, x: number, y: number, step: number, h = 2.2) {
  ['Hz', 'A', 'V'].forEach((s, i) => {
    f.rect(x, y + i * step - 0.7, x + 1.6, y + i * step + 0.7, i ? '#3a2a2a' : '#ff6a5a', { edge: '#5a5e62' });
    f.text({ x: x + 2.6, y: y + i * step + h * 0.36, s, h }, PALE);
  });
}

const up = (f: Face, x: number, y: number, s: number, color: string) => f.line(color, s * 0.6, x - s, y + s * 0.6, x, y - s * 0.6, x + s, y + s * 0.6);

/** Fixed keypad of the small drives, 71.3 × 79.5, its corner at (x, y). */
function fixedKeypad(f: Face, x: number, y: number) {
  const right = x + 71.3;
  f.clear(x, y, right, y + 79.5);
  f.poly([x, y, right, y, right, y + 68, x + 68.5, y + 74, ...arc(x + 66, x + 5.3, y + 75.4, y + 79.5), x + 2.8, y + 74, x, y + 68], '#0a0b0c', '#26282b');
  lamps(f, x + 6, y + 4.6, 58);
  f.rect(x + 8.5, y + 9.2, x + 57.7, y + 23.4, '#120607', { r: 0.8, edge: '#2c2f32' });
  digits(f, '50.00', x + 19.5, y + 11.2, 1.18, 9, LED);
  units(f, x + 60.2, y + 11, 5.2);

  f.rect(x + 29.6, y + 27.6, x + 41.7, y + 62.5, '#0d0e10', { r: 6, edge: '#3b3f43' });
  up(f, x + 35.65, y + 34.4, 2.9, '#e6ebee');
  up(f, x + 35.65, y + 55.4, -2.9, '#e6ebee');
  for (const [bx, by, a, b] of [[15.4, 33.4, 'PRG', 'ESC'], [55.9, 33.4, 'DATA', 'ENT'], [15.4, 49, 'QUICK', 'JOG'], [55.9, 49, '»', 'SHIFT']] as const) {
    f.rect(x + bx - 6, y + by - 5.4, x + bx + 6, y + by + 5.4, '#0d0e10', { r: 1, edge: '#303337' });
    name(f, x + bx, y + by, a, b);
  }
  // RUN and STOP follow the rounded edge below them.
  const m = (p: number[]) => p.map((v, i) => (i % 2 ? y + v : right - v));
  f.poly([x + 5.7, y + 59.6, x + 27, y + 63, x + 26, y + 73.4, x + 8.2, y + 70.4], GREEN, '#0b4a22');
  f.poly(m([5.7, 59.6, 27, 63, 26, 73.4, 8.2, 70.4]), RED, '#6b1015');
  f.text({ x: x + 12.8, y: y + 67.6, s: 'RUN', h: 3.4, a: 'c', bold: true }, '#ffffff');
  f.poly([x + 21.2, y + 64.2, x + 23.8, y + 67.4, x + 21.2, y + 70.6, x + 18.6, y + 67.4], GREEN, '#ffffff');
  f.disc(x + 50, y + 67.4, 2.5, RED, '#ffffff');
  f.text({ x: x + 58.8, y: y + 66, s: 'STOP', h: 2.7, a: 'c', bold: true }, '#ffffff');
  f.text({ x: x + 58.8, y: y + 69, s: 'RST', h: 2.7, a: 'c', bold: true }, '#ffffff');
}

/** Potentiometer of the keypad, its dots around it. */
function knob(f: Face, x: number, y: number, r: number, dots = 0) {
  f.disc(x, y, r, '#191b1d', '#4a4e52');
  if (dots) for (const i of seq(dots)) f.disc(x + r * 0.82 * Math.sin((i * 2 * Math.PI) / dots), y - r * 0.82 * Math.cos((i * 2 * Math.PI) / dots), r * 0.075, '#0a0b0c', '#5b6064');
  f.disc(x, y, r * 0.62, '#232629', '#3a3e42');
  f.line('#e6ebee', r * 0.09, x + r * 0.2, y - r * 0.24, x + r * 0.42, y - r * 0.5);
}

interface Small {
  /** Middle of the front, and top of the keypad. */
  cx: number;
  key: number;
  /** Body between the side wings, y of the wings. */
  body: [number, number];
  wings: [number, number];
  /** Joint of the two covers, top of the arch in it. */
  joint: [number, number];
  /** Heights of the warning, the name and the screw. */
  marks: [number, number, number];
}
const SMALL: Record<'A' | 'B' | 'C', Small> = {
  A: { cx: 63, key: 0.8, body: [13.2, 113.6], wings: [13.5, 171.5], joint: [116.5, 108.3], marks: [160, 173, 180.8] },
  B: { cx: 73, key: 20, body: [15, 131], wings: [16, 240], joint: [143.5, 133.5], marks: [226, 238, 247] },
  C: { cx: 85, key: 22.3, body: [17, 153.5], wings: [18, 303], joint: [147.2, 136.5], marks: [277, 292, 304] },
};

function small(f: Face, d: InvtDrive, fig: 'A' | 'B' | 'C') {
  const { w, h } = d;
  const g = SMALL[fig];
  const [b1, b2] = g.body;
  const [w1, w2] = g.wings;
  const [cx, r] = [g.cx, d.hole / 2];
  const mx = (w - d.fix[0]) / 2;
  const top = (h - d.fix[1]) / 2;
  // Ears with the fixing slots, open to the outside edges.
  for (const [x, dir] of [[mx, 1], [w - mx, -1]] as const) {
    const [e1, e2] = dir > 0 ? [0.4, b1 + 2] : [b2 - 2, w - 0.4];
    f.rect(e1, 0.6, e2, w1 + 2, '#1d1f21', { r: 1, edge: EDGE });
    f.rect(e1, w2 - 2, e2, h - 0.6, '#1d1f21', { r: 1, edge: EDGE });
    f.rect(x - r, 0.6, x + r, top + r, HOLE, { r: r * 0.95, edge: GLOSS });
    f.rect(x - r, h - top - r, x + r, h - 0.6, HOLE, { r: r * 0.95, edge: GLOSS });
  }
  f.rect(0.2, w1, w - 0.2, w2, WING, { r: 2.4, edge: EDGE });
  for (const x of [b1 - 3.4, b2 + 3.4]) f.line('#26282a', 0.4, x, w1 + 0.4, x, w2 - 0.4);
  f.rect(b1, 0.2, b2, h - 0.2, BODY, { r: 2.6, edge: EDGE });
  for (const x of [b1 + 1.4, b2 - 1.4]) f.line(x < cx ? GLOSS : '#1c1e20', 0.3, x, 3, x, h - 3);
  // The middle strip; its lower half is the terminal cover, with the arch to pull it by.
  const [s1, s2] = [cx - 36.3, cx + 36.3];
  const [joint, peak] = g.joint;
  for (const x of [s1, s2]) f.line('#232527', 0.35, x, 0.4, x, joint - 2);
  f.clear(s1, peak, s2, h - 0.4);
  f.poly([s1, joint, ...arc(s1 + 3, s2 - 3, joint - 2, peak - (joint - peak) * 0.1), s2, joint, s2, h - 0.4, s1, h - 0.4], COVER, EDGE);
  f.poly([...arc(s1 + 3, s2 - 3, joint - 2, peak - (joint - peak) * 0.1), ...arc(s2 - 4, s1 + 4, joint - 0.6, peak + 3.4)], '#0b0c0d', '#0b0c0d');
  for (const [a, b] of [[0.2, s1], [s2, w - 0.2]]) {
    f.line(EDGE, 0.55, a, joint, b, joint);
    f.line(GLOSS, 0.2, a, joint + 0.6, b, joint + 0.6);
  }

  fixedKeypad(f, cx - 35.65, g.key);
  // Row below: cover of the RJ45 port, lettering, potentiometer.
  const y = g.key + 95;
  f.rect(cx - 43, y - 10.6, cx - 18, y + 10.6, COVER, { r: 1.4, edge: EDGE });
  f.poly([cx - 41.6, y - 9.4, cx - 26, y - 9.4, ...seq(7).flatMap((i) => [cx - 26 + 7.4 * Math.sin((i * Math.PI) / 6), y - 9.4 * Math.cos((i * Math.PI) / 6)]), cx - 41.6, y + 9.4], [[0, '#303235'], [1, '#26282b']], '#54585c');
  f.rect(cx - 35, y - 2.2, cx - 29, y + 2.2, '#1b1d1f', { edge: '#4f5357' });
  f.rect(cx + 18, y - 10.6, cx + 44, y + 10.6, '#1b1d1f', { r: 1.4, edge: EDGE });
  f.line('#8c9195', 0.5, ...seq(7).flatMap((i) => [cx + 29 + 12.4 * Math.cos(((i - 3) * Math.PI) / 11), y + 12.4 * Math.sin(((i - 3) * Math.PI) / 11)]));
  knob(f, cx + 29, y, 10.2, 18);
  brand(f, cx, y + 4, 12);

  const [warn, plate, screw] = g.marks;
  danger(f, cx, warn);
  f.rect(cx - 21, plate - 3, cx + 21, plate + 3, '#0c0d0e', { r: 1, edge: '#33373a' });
  f.text({ x: cx, y: plate + 1.4, s: 'Goodrive200A', h: 4, a: 'c', bold: true }, SILVER);
  f.disc(cx, screw, fig === 'A' ? 3.4 : 5, '#17181a', EDGE);
  f.screw(cx, screw, fig === 'A' ? 2.2 : 3.2);
}

/** Finger wells beside a removable keypad with its corner at (x, y): left lower, right higher. */
function wells(f: Face, x: number, y: number) {
  const half = (cx: number, cy: number, dir: number) => seq(9).flatMap((i) => [cx + dir * 15 * Math.sin((i * Math.PI) / 8), cy - 19 * Math.cos((i * Math.PI) / 8)]);
  f.poly(half(x + 1, y + 63, -1), '#050606', '#3a3e42');
  f.poly(half(x + 71.5, y + 51, 1), '#050606', '#3a3e42');
}

/** Removable keypad of the larger drives, 72.5 × 110.6, its corner at (x, y). */
function looseKeypad(f: Face, x: number, y: number) {
  f.rect(x, y, x + 72.5, y + 110.6, '#0c0d0e', { r: 2.4, edge: '#33373a' });
  f.rect(x + 4, y + 3.2, x + 68, y + 107.6, '#08090a', { r: 2, edge: '#2a2d30' });
  lamps(f, x + 7, y + 10, 58, 1.9);
  f.rect(x + 9, y + 15.6, x + 57, y + 31.4, '#1b0a0b', { r: 0.8, edge: '#34383b' });
  digits(f, '50.00', x + 19.5, y + 18.6, 1.15, 8.8, LED);
  units(f, x + 59.4, y + 18, 5.4);
  // Light plate with the keys; its upper edge climbs to the potentiometer.
  f.poly([x + 5.2, y + 51, x + 29, y + 50, x + 34, y + 48, x + 40, y + 43.4, x + 44, y + 42, x + 66.8, y + 42, x + 66.8, y + 104, x + 65, y + 106.4, x + 7, y + 106.4, x + 5.2, y + 104], [[0, '#d9dcde'], [1, '#b9bdc0']], '#6b7074');
  f.disc(x + 55, y + 49.8, 9.6, '#101112', '#4a4e52');
  knob(f, x + 55, y + 49.8, 8.6);
  const key = (kx: number, ky: number, half: number, fill: string) => f.rect(x + kx - half, y + ky - 5.3, x + kx + half, y + ky + 5.3, fill, { r: 1.2, edge: '#17191b' });
  for (const [kx, ky, a, b] of [[16.2, 66.8, 'PRG', 'ESC'], [55, 66.8, 'DATA', 'ENT'], [16.2, 82.6, 'QUICK', 'JOG'], [55, 82.6, '»', 'SHIFT']] as const) {
    key(kx, ky, 7.8, '#2b2e31');
    name(f, x + kx, y + ky, a, b, 3);
  }
  key(35.6, 66.8, 7.8, '#2b2e31');
  key(35.6, 82.6, 7.8, '#2b2e31');
  up(f, x + 35.6, y + 66.8, 2.6, '#f2f4f5');
  up(f, x + 35.6, y + 82.6, -2.6, '#f2f4f5');
  key(18.2, 98, 9.8, GREEN);
  f.text({ x: x + 15.4, y: y + 99.2, s: 'RUN', h: 3.6, a: 'c', bold: true }, '#ffffff');
  f.poly([x + 23.6, y + 95, x + 26, y + 98, x + 23.6, y + 101, x + 21.2, y + 98], GREEN, '#ffffff');
  key(53, 98, 9.8, RED);
  f.disc(x + 47.6, y + 98, 2.6, RED, '#ffffff');
  f.text({ x: x + 56.6, y: y + 97.4, s: 'STOP', h: 3, a: 'c', bold: true }, '#ffffff');
  f.text({ x: x + 56.6, y: y + 100.8, s: 'RST', h: 3, a: 'c', bold: true }, '#ffffff');
}

/** 18.5 … 30 kW: curved panel narrowing to the bottom, air holes along its lower edge. */
const CURVED: Record<'D' | 'E', { key: number; joint: number; brand: number; warn: number }> = {
  D: { key: 37, joint: 161, brand: 21, warn: 183 },
  E: { key: 66.6, joint: 191, brand: 40, warn: 213 },
};
function curved(f: Face, d: InvtDrive, fig: 'D' | 'E') {
  const { w, h } = d;
  const g = CURVED[fig];
  // The outline drawing is 394 × 629 units.
  const X = (v: number) => (v * w) / 394;
  const Y = (v: number) => (v * h) / 629;
  const cx = w / 2;
  f.rect(0.2, Y(10), w - 0.2, h - 0.2, WING, { r: 3, edge: EDGE });
  f.rect(2.6, Y(10) + 2.4, w - 2.6, h - 2.6, BODY, { r: 2.4, edge: '#222427' });
  // Groove around the panel, closed by an arc at the bottom.
  f.poly([X(27), Y(43), w - X(27), Y(43), ...arc(w - X(27), X(27), Y(568), Y(612))], [[0, '#3a3d40'], [1, '#26282b']], EDGE);
  f.poly([X(31), Y(46), w - X(31), Y(46), ...arc(w - X(31), X(31), Y(565), Y(608))], BODY, GLOSS);
  const [top, low] = [X(50), X(62)];
  // Edge of the panel at the joint of the covers.
  const side = top + (low - top) * (g.joint / Y(533));
  for (const [a, b] of [[0.2, side], [w - side, w - 0.2]]) {
    f.line(EDGE, 0.5, a, g.joint, b, g.joint);
    f.line(GLOSS, 0.2, a, g.joint + 0.6, b, g.joint + 0.6);
  }
  for (const i of seq(15)) {
    const x = X(56 + (i * 282) / 14);
    const t = i / 7 - 1;
    f.disc(x, Y(598 - 37 * t * t), X(5.4), HOLE, '#5b6064');
  }
  const panel = (inset: number) => [...arc(top + inset, w - top - inset, Y(6) + inset, Y(0) + inset + 0.2), w - low - inset, Y(533) - inset * 0.6, ...arc(w - low - inset - 4, low + inset + 4, Y(540) - inset, Y(566) - inset), low + inset, Y(533) - inset * 0.6];
  // Lines of the frame behind the panel.
  f.clear(side, 0, w - side, Y(530));
  f.clear(top, 0, w - top, Y(48));
  f.poly(panel(0), [[0, '#4c4f53'], [0.5, '#35383b'], [1, '#232527']], EDGE);
  f.poly(panel(1.6), [[0, '#46494d'], [0.45, '#333639'], [1, '#26282b']], '#54585c');
  f.line(EDGE, 0.5, side, g.joint, w - side, g.joint);

  brand(f, cx, g.brand, 14);
  const [kx, ky] = [cx - 36.25, g.key];
  wells(f, kx, ky);
  f.rect(kx - 6.8, ky - 6.2, kx + 79.3, ky + 119, '#1a1c1e', { r: 4, edge: EDGE });
  looseKeypad(f, kx, ky);
  danger(f, cx, g.warn, 1.1);
  f.rect(cx - 20, Y(534) - 3.6, cx + 20, Y(534) + 3.6, '#0c0d0e', { r: 1, edge: '#33373a' });
  f.text({ x: cx, y: Y(534) + 1.5, s: 'Goodrive200A', h: 4.4, a: 'c', bold: true }, SILVER);
  f.screw(cx, Y(616), 2.6, 3.8);
}

/** 37 … 55 kW: box of sheet steel on a back plate with keyholes. */
function box(f: Face, d: InvtDrive) {
  const { w, h } = d;
  const [y1, y2] = [27, h - 11];
  const mx = (w - d.fix[0]) / 2;
  const r = d.hole / 2;
  f.poly([24, 0.3, w - 24, 0.3, w - 5, 16, w - 5, y1, 5, y1, 5, 16], [[0, '#2c2e31'], [1, '#1b1d1f']], EDGE);
  f.poly([5, y2, w - 5, y2, w - 5, h - 4, w - 10, h - 0.3, 10, h - 0.3, 5, h - 4], '#1f2123', EDGE);
  for (const x of [mx, w - mx]) {
    f.disc(x, 15, r * 1.9, '#e9ecee', '#0a0b0c');
    f.rect(x - r, 5, x + r, 13, '#e9ecee', { r, edge: '#0a0b0c' });
    f.rect(x - r, h - 9, x + r, h - 0.4, '#e9ecee', { r: r * 0.9, edge: '#0a0b0c' });
  }
  f.rect(0.2, y1, w - 0.2, y2, [[0, '#505357'], [0.35, '#3f4245'], [1, '#1f2123']], { r: 1, edge: EDGE });
  f.line(GLOSS, 0.4, 1.4, y1 + 1.4, w - 1.4, y1 + 1.4);
  f.line('#2a2c2f', 0.4, w - 3, y1 + 0.4, w - 3, y2 - 0.4);
  brand(f, 44, y1 + 35, 24);
  // Dark plate the keypad and the finger wells lie in.
  const [kx, ky] = [140.7, y1 + 68];
  f.rect(kx - 16.5, ky - 13, kx + 89, ky + 123.6, '#1c1e20', { r: 9, edge: EDGE });
  wells(f, kx, ky);
  looseKeypad(f, kx, ky);
  danger(f, kx + 36.25, y1 + 225, 1.4);
  f.rect(w / 2 - 25, y2 - 46, w / 2 + 25, y2 - 38, '#0c0d0e', { r: 1, edge: '#3a3e42' });
  f.text({ x: w / 2, y: y2 - 40.2, s: 'Goodrive200A', h: 5.4, a: 'c', bold: true }, SILVER);
}

/** Label with the name of the series. */
function plate(f: Face, d: InvtDrive, x: number, y: number, half: number, h: number) {
  f.rect(x - half, y - h * 0.75, x + half, y + h * 0.75, '#0c0d0e', { r: 0.8, edge: '#33373a' });
  f.text({ x, y: y + h * 0.36, s: `Goodrive${d.series.slice(2)}`, h, a: 'c', bold: true }, SILVER);
}

/** Pattern of six dots pointing down to the cover's catch. */
function dots(f: Face, x: number, y: number, step: number) {
  for (const [i, j] of [[-1, 0], [0, 0], [1, 0], [-0.5, 1], [0.5, 1], [0, 2]]) f.disc(x + i * step, y + j * step * 0.9, step * 0.2, HOLE, '#5b6064');
}

/** Middles of the fixing holes: x at the top, x at the bottom, y. */
function holes(d: InvtDrive) {
  const [m, n, y] = [(d.w - d.fix[0]) / 2, (d.w - (d.low ?? d.fix[0])) / 2, (d.h - d.fix[1]) / 2];
  return { top: [m, d.w - m], bottom: [n, d.w - n], y1: y, y2: d.h - y, r: d.hole / 2 };
}
/** Keyhole in a plate that goes on behind the housing below it, and slot open to the lower edge. */
function keyhole(f: Face, x: number, y: number, r: number) {
  f.disc(x, y + r * 1.9, r * 1.8, '#e9ecee', '#0a0b0c');
  f.rect(x - r, y - r, x + r, y + r * 1.4, '#e9ecee', { r, edge: '#0a0b0c' });
}
const slot = (f: Face, x: number, y: number, r: number, end: number) => f.rect(x - r, y - r, x + r, end, '#e9ecee', { r: r * 0.95, edge: '#0a0b0c' });

/** GD20 ≤ 2.2 kW, 80 × 185. */
function slim20(f: Face, d: InvtDrive) {
  const { w, h } = d;
  const cx = w / 2;
  const at = holes(d);
  f.rect(0.2, 0.2, w - 0.2, 14, '#1d1f21', { r: 2, edge: EDGE });
  f.rect(cx - 5, 4.4, cx + 5, 7.4, HOLE, { edge: GLOSS });
  for (const x of at.top) keyhole(f, x, at.y1, at.r);
  f.rect(0.2, h - 12, w - 0.2, h - 0.2, '#1d1f21', { r: 2, edge: EDGE });
  for (const x of at.bottom) slot(f, x, at.y2, at.r, h - 0.2);
  f.disc(cx - 19, h - 7.6, 1.2, HOLE, GLOSS);
  f.rect(0.2, 10, w - 0.2, h - 10, WING, { r: 1.6, edge: EDGE });
  f.rect(4.4, 10.2, w - 4.4, h - 10.2, BODY, { r: 1.4, edge: '#1a1c1e' });
  // Terminal cover with the arch to pull it by.
  f.clear(0.3, 108, w - 0.3, h - 10.4);
  f.poly([0.4, 116, 4.4, 114, ...arc(6, w - 6, 113.4, 107.6), w - 4.4, 114, w - 0.4, 116, w - 0.4, h - 10.4, 0.4, h - 10.4], COVER, EDGE);
  f.poly([...arc(6, w - 6, 113.4, 107.6), ...arc(w - 6, 6, 114.4, 110.4)], '#0b0c0d', '#0b0c0d');
  for (const x of [4.4, w - 4.4]) f.line('#1a1c1e', 0.3, x, 116, x, h - 10.6);

  fixedKeypad(scaled(f, 5, 11, 70 / 71.3, 0.868), 0, 0);
  f.line('#9aa0a5', 0.8, ...arc(9, w - 9, 77.4, 81));
  const y = 94;
  f.poly([4.6, y - 9.8, 19, y - 9.8, ...seq(7).flatMap((i) => [19 + 9.6 * Math.sin((i * Math.PI) / 6), y - 9.8 * Math.cos((i * Math.PI) / 6)]), 4.6, y + 9.8], [[0, '#303235'], [1, '#26282b']], '#54585c');
  f.rect(12.4, y - 2.4, 19, y + 2.4, '#1b1d1f', { edge: '#4f5357' });
  f.line('#8c9195', 0.5, ...seq(7).flatMap((i) => [61 + 12.2 * Math.cos(((i - 3) * Math.PI) / 11), y + 12.2 * Math.sin(((i - 3) * Math.PI) / 11)]));
  knob(f, 61, y, 10.2, 18);
  brand(f, cx - 0.2, y + 3, 8.4);
  dots(f, cx, 119, 3);
  danger(f, cx, 150, 0.9);
  plate(f, d, cx, h - 15.6, 11, 3);
}

/** Housing with cut corners, the fixing ears in them (GD20 4 … 37 kW, GD270 11 … 45 kW). */
function cornered(f: Face, d: InvtDrive, open: boolean) {
  const { w, h } = d;
  const at = holes(d);
  const [ex, ey] = [at.top[0] + at.r + 4, at.y1 + at.r + 5];
  for (const [x1, x2] of [[0.3, ex + 3], [w - ex - 3, w - 0.3]]) {
    f.rect(x1, 0.4, x2, ey + 3, '#1d1f21', { r: 1.4, edge: EDGE });
    f.rect(x1, h - ey - 3, x2, h - 0.4, '#1d1f21', { r: 1.4, edge: EDGE });
  }
  for (const x of at.top) {
    if (open) {
      f.rect(x - at.r, 0.4, x + at.r, at.y1 + at.r, '#e9ecee', { r: at.r * 0.95, edge: '#0a0b0c' });
      slot(f, x, at.y2, at.r, h - 0.4);
    } else for (const y of [at.y1, at.y2]) f.disc(x, y, at.r, '#e9ecee', '#0a0b0c');
  }
  f.clear(0.3, ey, w - 0.3, h - ey);
  f.clear(ex, 0.3, w - ex, h - 0.3);
  const c = 2.6;
  f.poly([ex + c, 0.2, w - ex - c, 0.2, w - ex, c, w - ex, ey - c, w - ex + c, ey, w - c, ey, w - 0.2, ey + c, w - 0.2, h - ey - c, w - c, h - ey, w - ex + c, h - ey, w - ex, h - ey + c, w - ex, h - c, w - ex - c, h - 0.2, ex + c, h - 0.2, ex, h - c, ex, h - ey + c, ex - c, h - ey, c, h - ey, 0.2, h - ey - c, 0.2, ey + c, c, ey, ex - c, ey, ex, ey - c, ex, c], WING, EDGE);
  return { ex, ey, r: at.r, y: at.y1 };
}

/** GD20 4 … 37 kW. */
function cut20(f: Face, d: InvtDrive) {
  const { w, h } = d;
  const cx = w / 2;
  cornered(f, d, true);
  const [x1, x2] = [w * 0.15, w * 0.85];
  f.rect(x1, 0.8, x2, h - 0.8, BODY, { r: 4, edge: '#17181a' });
  f.line(GLOSS, 0.3, x1 + 1.2, 5, x1 + 1.2, h - 5);
  const joint = h * 0.565;
  f.line(EDGE, 0.5, 0.3, joint, w - 0.3, joint);
  f.line(GLOSS, 0.2, 0.3, joint + 0.6, w - 0.3, joint + 0.6);

  const [kx, ky] = [cx - 33, h * 0.121];
  brand(f, cx, ky - 8, Math.min(16, ky * 0.4));
  f.rect(kx - 14, ky + 54, kx + 80, ky + 89, '#0a0b0c', { r: 5, edge: '#3a3e42' });
  f.rect(kx - 1.6, ky - 1.6, kx + 67.6, ky + 106.6, '#1a1c1e', { r: 3, edge: EDGE });
  looseKeypad(scaled(f, kx, ky, 66 / 72.5, 105 / 110.6), 0, 0);
  danger(f, cx, joint + h * 0.05, 1);
  plate(f, d, cx, h * 0.84, 24, 4.4);
  f.rect(cx - 8, h * 0.93 - 9, cx + 8, h - 0.9, '#17181a', { r: 6, edge: EDGE });
  f.screw(cx, h * 0.93, 3, 4.6);
}

/** Back plate of the largest sizes, with keyholes above and slots below the box; the box from y1 to y2. */
function onPlate(f: Face, d: InvtDrive): [number, number] {
  const { w, h } = d;
  const at = holes(d);
  const [y1, y2] = [26, h - 15];
  f.rect(2, 0.3, w - 2, y1 + 2, '#2a2c2f', { r: 1, edge: EDGE });
  for (const x of at.top) keyhole(f, x, at.y1, at.r);
  for (const [x, dir] of [[at.bottom[0], 1], [at.bottom[1], -1]]) {
    const edge = dir > 0 ? 2 : w - 2;
    f.poly([edge, y2, x + dir * 27, y2, x + dir * 13, h - 0.3, edge, h - 0.3], '#2a2c2f', EDGE);
    slot(f, x, at.y2, at.r, h - 0.3);
  }
  f.rect(0.2, y1, w - 0.2, y2, [[0, '#4e5154'], [0.4, '#3e4144'], [1, '#2a2c2f']], { r: 5, edge: EDGE });
  return [y1, y2];
}

/** GD20 45 … 55 kW. */
function plate20(f: Face, d: InvtDrive) {
  const { w } = d;
  const cx = w / 2;
  const [y1, y2] = onPlate(f, d);
  f.rect(40, y1 + 0.4, w - 40, y2 - 0.4, BODY, { r: 3, edge: '#17181a' });
  const joint = 275;
  f.line(EDGE, 0.6, 0.4, joint, w - 0.4, joint);
  f.line(GLOSS, 0.25, 0.4, joint + 0.8, w - 0.4, joint + 0.8);
  brand(f, cx, 92, 24);
  const [kx, ky] = [cx - 31, 168];
  f.rect(kx - 14, ky + 46, kx + 76, ky + 78, '#0a0b0c', { r: 5, edge: '#3a3e42' });
  f.rect(kx - 1.8, ky - 1.8, kx + 63.8, ky + 96.6, '#1a1c1e', { r: 3, edge: EDGE });
  looseKeypad(scaled(f, kx, ky, 62 / 72.5), 0, 0);
  danger(f, cx, 302, 1.4);
  plate(f, d, cx, 515, 27, 5.4);
  f.screw(cx, 533, 3.2, 5);
}

/** Keypad of the GD270 with its blue keys, 71 × 91, its corner at (0, 0). */
function blueKeypad(f: Face) {
  f.rect(0, 0, 71, 91, '#08090a', { r: 1.6, edge: '#33373a' });
  lamps(f, 6, 5.6, 56, 1.7);
  f.rect(8, 10.6, 60.6, 27, '#160809', { r: 0.8, edge: '#34383b' });
  digits(f, '50.00', 19, 13.4, 1.24, 9.6, LED);
  units(f, 62.6, 13.4, 5.2);
  knob(f, 55.4, 38, 6);
  const key = (x: number, y: number, half: number, fill: string) => f.rect(x - half, y - 5.2, x + half, y + 5.2, fill, { r: 1.2, edge: '#0b0c0d' });
  for (const [x, y, a, b] of [[15.6, 53, 'PRG', 'ESC'], [55.4, 53, 'DATA', 'ENT'], [15.6, 66.4, 'QUICK', 'JOG'], [55.4, 66.4, '»', 'SHIFT']] as const) {
    key(x, y, 7.4, BLUE);
    name(f, x, y, a, b, 2.8);
  }
  key(35.5, 53, 7.4, BLUE);
  key(35.5, 66.4, 7.4, BLUE);
  up(f, 35.5, 53, 2.5, '#ffffff');
  up(f, 35.5, 66.4, -2.5, '#ffffff');
  key(19.6, 80.6, 11.4, GREEN);
  f.text({ x: 15.8, y: 81.9, s: 'RUN', h: 3.6, a: 'c', bold: true }, '#ffffff');
  f.poly([25.6, 77.6, 28, 80.6, 25.6, 83.6, 23.2, 80.6], GREEN, '#ffffff');
  key(51.4, 80.6, 11.4, RED);
  f.disc(45.2, 80.6, 2.5, RED, '#ffffff');
  f.text({ x: 55, y: 80, s: 'STOP', h: 3, a: 'c', bold: true }, '#ffffff');
  f.text({ x: 55, y: 83.4, s: 'RST', h: 3, a: 'c', bold: true }, '#ffffff');
}

/** Glossy label with the maker's lettering. */
function badge(f: Face, x: number, y: number, k = 1) {
  f.rect(x - 14 * k, y - 6.6 * k, x + 14 * k, y + 6.6 * k, '#08090a', { r: 0.8, edge: '#4a4e52' });
  brand(f, x, y + 3 * k, 8.6 * k);
}

/** Warnings below each other: hot surface, 5 minutes to wait; the square code last. */
function warnings(f: Face, x: number, y: number, k: number, code: boolean) {
  for (const [dy, s] of [[0, 'DANGER'], [14, '5 min']] as const) {
    const t = y + dy * k;
    f.poly([x, t - 4 * k, x + 4.4 * k, t + 3.6 * k, x - 4.4 * k, t + 3.6 * k], '#e8c21a', '#6b5a10');
    f.line('#1c1c1c', 0.8 * k, x, t - 1.4 * k, x, t + 1.3 * k);
    f.line('#1c1c1c', 0.8 * k, x, t + 2 * k, x, t + 2.7 * k);
    f.text({ x, y: t + 7.6 * k, s, h: 2.8 * k, a: 'c' }, PALE);
  }
  if (code) f.rect(x - 4 * k, y + 25 * k, x + 4 * k, y + 33 * k, '#b9bec2', { edge: '#55595d' });
}

/** Curve from one height (or place) to another, level at both ends; t = 0 … 1. */
const ease = (t: number) => t * t * (3 - 2 * t);

/** GD270 1.5 … 7.5 kW, 89 wide. */
function slim270(f: Face, d: InvtDrive) {
  const { w, h } = d;
  const cx = w / 2;
  const at = holes(d);
  const [y1, y2] = [13.4, h - 10];
  // Two ears above, the cooler's plate below with slots and earth screws.
  f.poly([0.3, y1 + 3, 0.3, 0.3, 15.6, 0.3, 22.4, y1, 22.4, y1 + 3], '#7d8286', EDGE);
  f.poly([w - 0.3, y1 + 3, w - 0.3, 0.3, w - 15.6, 0.3, w - 22.4, y1, w - 22.4, y1 + 3], '#7d8286', EDGE);
  for (const x of at.top) keyhole(f, x, at.y1, at.r);
  f.rect(0.3, y2 - 2, w - 0.3, h - 0.3, '#7d8286', { r: 1, edge: EDGE });
  for (const x of at.bottom) slot(f, x, at.y2, at.r, h - 0.3);
  for (const x of [30.6, 58.4]) {
    f.rect(x - 5, y2, x + 5, h - 0.6, '#9aa0a4', { r: 1, edge: EDGE });
    f.screw(x, y2 + 4.8, 3.2);
  }
  f.clear(0.3, y1, w - 0.3, y2);
  f.rect(0.2, y1, w - 0.2, y2, WING, { r: 1.4, edge: EDGE });
  f.rect(5.6, y1 + 0.2, w - 5.6, y2 - 0.2, BODY, { r: 1.2, edge: '#1a1c1e' });
  badge(f, cx, 26);
  // Black panel, its lower edge curved.
  f.poly([8, 38, w - 8, 38, w - 8, 131, ...arc(w - 10, 10, 134, 140), 8, 131], '#0b0c0d', '#3a3e42');
  blueKeypad(scaled(f, 9, 39, 1));
  // Terminal cover under a curve falling to the right.
  const curve = seq(17).flatMap((i) => [5.8 + ((w - 11.6) * i) / 16, 146 + 14 * ease(i / 16)]);
  f.clear(5.7, 160, w - 5.7, y2 - 0.4);
  f.poly([...curve, w - 5.8, y2 - 0.4, 5.8, y2 - 0.4], [[0, '#54575b'], [0.35, '#3c3f42'], [1, '#2a2c2f']], EDGE);
  f.line(GLOSS, 0.3, ...curve.map((v, i) => (i % 2 ? v + 0.8 : v)));
  dots(f, cx, 143.4, 2.6);
  for (const [a, b] of [[0.3, 5.6], [w - 5.6, w - 0.3]]) f.line(EDGE, 0.4, a, 131, b, 131);
  const room = y2 - 160;
  warnings(f, cx, 160 + room * 0.24, 0.9, false);
  plate(f, d, cx, y2 - 7.6, 13, 3.4);
}

interface Strip {
  /** Top and bottom of the front, left edge and middle of the strip with the keypad. */
  y1: number;
  y2: number;
  left: number;
  cx: number;
  /** Groove left of it: x above and below the bend, y where the bend starts and ends. */
  groove: [number, number, number, number];
  /** Top of the keypad and its height; a removable one has a finger well at its left. */
  key: [number, number];
  loose: boolean;
  joint: number;
  warn: [number, number];
}

/** Front of the GD270 from 11 kW: broad cover at the left, the keypad in a strip at the right. */
function strip270(f: Face, d: InvtDrive, right: number, g: Strip) {
  const { y1, y2, left, cx } = g;
  const [a, b, from, to] = g.groove;
  const bend = (dx: number) => [a + dx, y1 + 0.4, ...seq(13).flatMap((i) => [a + dx + (b - a) * ease(i / 12), from + ((to - from) * i) / 12]), b + dx, y2 - 0.4];
  // Between groove and strip the front falls back; the strip stands out again.
  f.poly([...bend(0), left, y2 - 0.4, left, y1 + 0.4], [[0, '#2c2e31'], [1, '#232527']], '#17181a');
  f.line(EDGE, 0.8, ...bend(0));
  f.line(GLOSS, 0.3, ...bend(0.9));
  f.rect(left, y1 + 0.4, right, y2 - 0.4, [[0, '#46494c'], [0.5, '#55585b'], [1, '#303235']], { edge: '#17181a' });
  const [ky, kh] = g.key;
  const low = ky + kh;
  f.line(EDGE, 0.6, 0.4, g.joint, b, g.joint);
  f.line(GLOSS, 0.25, 0.4, g.joint + 0.8, b, g.joint + 0.8);
  badge(f, cx, (y1 + ky) / 2 - 0.4, Math.min(1.1, (ky - y1) / 24));
  if (g.loose) f.poly(seq(9).flatMap((i) => [cx - 36 - 11 * Math.sin((i * Math.PI) / 8), ky + kh * 0.55 - 16 * Math.cos((i * Math.PI) / 8)]), '#050606', '#3a3e42');
  f.clear(cx - 36.8, ky - 1.4, cx + 36.8, low + 1);
  f.poly([cx - 36.8, ky - 1.4, cx + 36.8, ky - 1.4, cx + 36.8, low + 1, ...arc(cx + 35, cx - 35, low + 2.4, low + 7), cx - 36.8, low + 1], '#0b0c0d', '#3a3e42');
  blueKeypad(scaled(f, cx - 35.5, ky, 1, kh / 91));
  warnings(f, cx, g.warn[0], g.warn[1], true);
  plate(f, d, cx, y2 - 14, 17, 4.2);
}

function draw270(f: Face, d: InvtDrive) {
  const { w, h } = d;
  if (d.fig === '270L') {
    const [y1, y2] = onPlate(f, d);
    const cx = 243;
    f.line('#1a1c1e', 0.4, 13, y1 + 0.4, 13, y2 - 0.4);
    strip270(f, d, w - 0.6, { y1, y2, left: 205, cx, groove: [170, 194, 125, 178], key: [57, 110], loose: true, joint: 272, warn: [400, 1.4] });
    f.line(EDGE, 0.4, 205, 232, w - 0.6, 232);
    f.line(EDGE, 0.5, ...arc(205, w - 0.6, 274, 280));
    f.screw(140, 533, 3, 4.6);
    return;
  }
  const { ex, ey, r, y } = cornered(f, d, false);
  // The strip ends at the ear, as wide as the keypad.
  const grow = (w - 145) / 105;
  const right = w - 1.4 - grow * 8;
  const left = right - 76;
  const loose = d.kw >= 30;
  const ky = 41 + (h - 280) * 0.16;
  const kh = loose ? 108 : 91 + (h - 280) * 0.1;
  strip270(f, d, right, {
    y1: 0.4,
    y2: h - 0.4,
    left,
    cx: (left + right) / 2,
    groove: [left - 35 - grow * 22, left - 11 - grow * 6, h * 0.32, h * 0.48],
    key: [ky, kh],
    loose,
    joint: h * 0.52,
    warn: [h * 0.66, 1 + grow * 0.3],
  });
  // The ears at the right cut the corners of the strip.
  const x = w - (w - d.fix[0]) / 2;
  for (const [end, dir] of [[0.4, 1], [h - 0.4, -1]]) {
    const inner = end + dir * ey;
    f.clear(w - ex, Math.min(end, inner), w - 0.2, Math.max(end, inner));
    f.poly([w - ex, end, w - 0.3, end, w - 0.3, inner, w - ex + 2.6, inner, w - ex, inner - dir * 2.6], '#1d1f21', EDGE);
    f.disc(x, end + dir * (y - 0.4), r, '#e9ecee', '#0a0b0c');
  }
}

function draw(f: Face, d: InvtDrive) {
  switch (d.fig) {
    case 'A':
    case 'B':
    case 'C':
      return small(f, d, d.fig);
    case 'D':
    case 'E':
      return curved(f, d, d.fig);
    case 'F':
      return box(f, d);
    case '20S':
      return slim20(f, d);
    case '20M':
      return cut20(f, d);
    case '20L':
      return plate20(f, d);
    case '270S':
      return slim270(f, d);
    default:
      return draw270(f, d);
  }
}

/** Line drawing of the drive's front. */
export function invtGraphic(d: InvtDrive): PartGraphic {
  const f = new LineFace();
  draw(f, d);
  const { lines, arcs, texts } = f.pen;
  return { w: d.w, h: d.h, src: 'builtin', lines, arcs, texts };
}

/** Shaded front on a canvas scaled to mm; texts under `minSize` mm are left out. */
export function paintInvt(c: Ctx, d: InvtDrive, minSize: number): void {
  draw(new PaintFace(c, minSize), d);
}
