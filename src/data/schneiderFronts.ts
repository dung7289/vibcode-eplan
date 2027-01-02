import type { PartGraphic } from '../types';
import { digits, fit, LineFace, PaintFace, scaled, seq, type Ctx, type Face, type Fill } from './frontDraw';
import type { SchneiderDrive } from './schneiderParts';

/**
 * Front views of the Schneider ATV630, ATV610 and ATV212H, from the outline drawings and the photos
 * of the maker's manuals and catalogues, positions in mm from the top-left corner, y down.
 * Each front is described once on a Face and drawn as lines or shaded ("Thực tế").
 * ATV630 and ATV610: one grey housing in six sizes, the ATV630 with the graphic keypad, the ATV610
 * with the small one in a green frame. ATV212H: plastic (≤ 22 kW S), sheet steel (22 … 75 kW).
 */

const BODY: Fill = [[0, '#6a6f73'], [0.4, '#5a5f63'], [1, '#4b5054']];
const HOOD: Fill = [[0, '#7b8084'], [1, '#63686c']];
const PANEL: Fill = [[0, '#656a6e'], [1, '#54595d']];
const EDGE = '#24272a';
const GROOVE = '#33373a';
const GLOSS = '#868c90';
const ZINC: Fill = [[0, '#c9cdd0'], [1, '#a4aaae']];
const HOLE = '#15181a';
const PALE = '#d5dadd';
const GREEN = '#2fa84f';
const RED = '#e0402f';

/** Points of an ellipse around (x, y). */
const ellipse = (x: number, y: number, rx: number, ry: number) => seq(32).flatMap((i) => [x + rx * Math.cos((i * Math.PI) / 16), y + ry * Math.sin((i * Math.PI) / 16)]);

/** Horizontal groove pressed into a cover. */
function groove(f: Face, x1: number, x2: number, y: number) {
  f.line(GROOVE, 1.3, x1, y, x2, y);
  f.line(GLOSS, 0.5, x1, y + 1.1, x2, y + 1.1);
}

/** The maker's lettering in two lines, its middle at x. */
function brand(f: Face, x: number, y: number, h: number, color: string) {
  f.text({ x, y, s: 'Schneider', h, a: 'c', bold: true }, color);
  f.text({ x: x + h * 0.6, y: y + h * 0.72, s: 'Electric', h: h * 0.72, a: 'c' }, color);
}

/** Round touch wheel with OK in its middle. */
function wheel(f: Face, x: number, y: number, r: number) {
  f.disc(x, y, r, '#26292c', '#565b5f');
  for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    const [px, py] = [x + dx * r * 0.74, y + dy * r * 0.74];
    const s = r * 0.1;
    f.line(PALE, r * 0.05, px - dy * s - dx * s, py - dx * s - dy * s, px + dx * s, py + dy * s, px + dy * s - dx * s, py + dx * s - dy * s);
  }
  f.disc(x, y, r * 0.42, '#34383b', '#6a6f73');
  f.text({ x, y: y + r * 0.14, s: 'OK', h: r * 0.38, a: 'c', bold: true }, PALE);
}

/** Graphic keypad of the ATV630, 74 × 112, its corner at (0, 0). */
function graphicKeypad(f: Face) {
  f.rect(0, 0, 74, 112, [[0, '#2a2d30'], [1, '#141618']], { r: 5, edge: '#0c0d0e' });
  f.rect(6, 6, 68, 55, '#101214', { r: 2, edge: '#3c4044' });
  f.rect(10, 9, 64, 50, [[0, '#f0f3f1'], [1, '#d9dfdc']], { r: 0.8, edge: '#6a6f73' });
  const ink = '#1d2224';
  f.text({ x: 12, y: 14, s: 'RDY', h: 3.2 }, ink);
  f.text({ x: 37, y: 14, s: '0.0 Hz', h: 3.2, a: 'c' }, ink);
  f.text({ x: 62, y: 14, s: '0.0 A', h: 3.2, a: 'r' }, ink);
  f.line(ink, 0.3, 11.5, 16, 62.5, 16);
  f.text({ x: 37, y: 23, s: 'Motor Frequency', h: 4, a: 'c' }, ink);
  f.text({ x: 37, y: 36, s: '0.0 Hz', h: 9.5, a: 'c', bold: true }, ink);
  f.line(ink, 0.3, 11.5, 43.6, 62.5, 43.6);
  f.text({ x: 13, y: 48.2, s: 'Code', h: 3 }, ink);
  f.text({ x: 61, y: 48.2, s: 'Quick', h: 3, a: 'r' }, ink);
  ['F1', 'F2', 'F3', 'F4'].forEach((s, i) => {
    const x = 15.5 + i * 14.4;
    f.rect(x - 4.6, 60, x + 4.6, 67, '#2c3033', { r: 1.2, edge: '#5c6165' });
    f.text({ x, y: 64.9, s, h: 3.4, a: 'c' }, PALE);
  });
  wheel(f, 37, 89, 15.5);
  const key = (x: number, y: number, s: string, fill: string) => {
    f.rect(x - 5.6, y - 4, x + 5.6, y + 4, fill, { r: 1.4, edge: '#5c6165' });
    f.text({ x, y: y + 1, s, h: fit(s, 9.4, 3), a: 'c', bold: true }, '#f2f5f6');
  };
  key(11, 77.5, 'ESC', '#2c3033');
  key(63, 77.5, 'HOME', '#2c3033');
  key(11, 89, 'i', '#2c3033');
  key(63, 89, 'L/R', '#2c3033');
  key(11, 100.5, 'STOP', RED);
  key(63, 100.5, 'RUN', GREEN);
}

/** Keypad of the ATV610 in its green frame, 66 × 84, its corner at (0, 0). */
function plainKeypad(f: Face) {
  f.rect(0, 0, 66, 84, [[0, '#1f7a3f'], [1, '#14582c']], { r: 7, edge: '#0c3a1d' });
  f.rect(4.4, 4.4, 61.6, 79.6, [[0, '#303539'], [1, '#1d2023']], { r: 4, edge: '#0c0d0e' });
  f.text({ x: 33, y: 11, s: 'Schneider Electric', h: 3.6, a: 'c', bold: true }, PALE);
  f.rect(13, 15, 53, 35, '#0a0c10', { r: 1, edge: '#4a4f53' });
  f.text({ x: 33, y: 23.4, s: '0.0 Hz', h: 6, a: 'c' }, '#eef4f8');
  f.text({ x: 33, y: 31.4, s: 'rdY', h: 5, a: 'c' }, '#eef4f8');
  wheel(f, 33, 56.5, 13.6);
  f.rect(8, 41, 17, 47, '#2c3033', { r: 1.2, edge: '#5c6165' });
  f.text({ x: 12.5, y: 45, s: 'ESC', h: 2.8, a: 'c' }, PALE);
  f.rect(49, 41, 58, 47, '#2c3033', { r: 1.2, edge: '#5c6165' });
  f.poly([51.4, 44.1, 53.5, 42.2, 55.6, 44.1, 55.6, 45.9, 51.4, 45.9], '#2c3033', PALE);
  f.rect(8.4, 67, 19, 75.6, RED, { r: 1.2, edge: '#7c1f16' });
  f.text({ x: 13.7, y: 70.8, s: 'STOP', h: 2.9, a: 'c', bold: true }, '#ffffff');
  f.text({ x: 13.7, y: 74, s: 'RESET', h: 2.5, a: 'c', bold: true }, '#ffffff');
  f.rect(47, 67, 57.6, 75.6, GREEN, { r: 1.2, edge: '#125c28' });
  f.text({ x: 52.3, y: 72.6, s: 'RUN', h: 3.2, a: 'c', bold: true }, '#ffffff');
}

/** Lamps beside the keypad, 9 × 34. */
function lampStrip(f: Face) {
  f.rect(0, 0, 9, 34, '#17191b', { r: 1.6, edge: '#0c0d0e' });
  ['STATUS', '!', 'COM', 'NET 1', 'NET 2'].forEach((s, i) => {
    const y = 3.6 + i * 6.4;
    f.rect(2.9, y - 0.9, 6.1, y + 0.9, i ? '#3b4044' : '#39d065', { r: 0.5, edge: '#5c6165' });
    f.text({ x: 4.5, y: y + 3.6, s, h: fit(s, 7, 2.1), a: 'c' }, PALE);
  });
}

/** White label with a QR code, 14 × 19. */
function qrLabel(f: Face, x: number, y: number, k: number) {
  const g = scaled(f, x, y, k);
  g.rect(0, 0, 14, 19, '#eef0f1', { r: 0.8, edge: '#8f969a' });
  g.tint(1.4, 1.2, 12.6, 3.4, '#9fa6aa');
  for (const [cx, cy] of [[2.2, 6], [8.4, 6], [2.2, 12.4]]) g.rect(cx, cy, cx + 3.4, cy + 3.4, '#1d2022', { edge: '#1d2022' });
  for (const [cx, cy] of [[6.4, 7], [7, 10.4], [9.6, 11], [8, 13], [10.6, 14], [6.6, 15], [4.4, 10.6]]) g.tint(cx, cy, cx + 1.3, cy + 1.3, '#1d2022');
}

/** The green square with the name of the series, its middle at (x, y). */
function badge(f: Face, d: SchneiderDrive, x: number, y: number, s: number) {
  f.clear(x - s / 2, y - s / 2, x + s / 2, y + s / 2);
  f.rect(x - s / 2, y - s / 2, x + s / 2, y + s / 2, [[0, '#e9f3ea'], [0.45, '#dcecdf'], [0.46, GREEN], [1, '#238a41']], { r: s * 0.16, edge: '#3a8a52' });
  f.text({ x, y: y - s * 0.12, s: d.series === 'ATV630' ? 'Altivar' : 'Easy', h: s * 0.22, a: 'c', bold: true }, '#1f7a3f');
  f.text({ x, y: y + s * 0.3, s: d.series === 'ATV630' ? 'Process' : 'Altivar', h: s * 0.2, a: 'c', bold: true }, '#ffffff');
}

interface Cabinet {
  /** Sides of the body (mm from the edge), its top and bottom; the last in parts of the height, as all below. */
  side: number;
  top: number;
  bottom: number;
  /** Zone with the keypad, and the part of the width left of it. */
  zone: [number, number];
  left: number;
  /** Full grooves; grooves interrupted in the middle. */
  grooves: number[];
  split: number[];
  /** Joints across the front. */
  joints?: number[];
  badge?: [number, number];
  label?: number;
  /** Two plain labels side by side. */
  plates?: number;
  brand?: number;
  /** Screws in both edges. */
  screws: number[];
  /** Vent slots at the top: from, to. */
  vent?: [number, number];
}

const range = (from: number, to: number, n: number) => seq(n).map((i) => from + ((to - from) * i) / (n - 1));

const CABINET: Record<string, Cabinet> = {
  '630-1': { side: 7, top: 0.06, bottom: 0.965, zone: [0.06, 0.475], left: 0, grooves: range(0.535, 0.885, 7), split: [], brand: 0.935, screws: [0.505, 0.94] },
  '630-2': { side: 8, top: 0.07, bottom: 0.985, zone: [0.07, 0.43], left: 0.19, grooves: [0.525, 0.59, 0.73, 0.785, 0.845], split: [0.665, 0.905], badge: [0.5, 0.665], plates: 0.487, brand: 0.95, screws: [0.455, 0.955] },
  '630-3': { side: 8, top: 0.04, bottom: 0.985, zone: [0.04, 0.315], left: 0.42, grooves: range(0.35, 0.9, 14), split: [], brand: 0.945, screws: [0.335, 0.96] },
  '630-4': { side: 8, top: 0.055, bottom: 0.965, zone: [0.055, 0.27], left: 0.385, grooves: [0.4, 0.46, 0.515, 0.635, 0.69, 0.75, 0.93], split: [0.575, 0.81], joints: [0.872, 0.885], badge: [0.5, 0.575], brand: 0.845, screws: [0.285, 0.855, 0.93] },
  '630-5': { side: 12.5, top: 0.05, bottom: 0.975, zone: [0.05, 0.2], left: 0.52, grooves: [0.39, 0.5, 0.61, 0.84, 0.94], split: [0.72], joints: [0.55, 0.8], badge: [0.26, 0.125], plates: 0.29, brand: 0.727, screws: [0.25, 0.42, 0.58, 0.76, 0.9] },
  '630-6': { side: 0.6, top: 0.06, bottom: 0.998, zone: [0.365, 0.53], left: 0.66, grooves: [0.63, 0.7, 0.84], split: [0.77, 0.94], joints: [0.53], badge: [0.5, 0.77], label: 0.56, brand: 0.945, screws: [0.12, 0.33, 0.5, 0.6, 0.79, 0.97], vent: [0.1, 0.26] },
  '610-1': { side: 5, top: 0.1, bottom: 0.995, zone: [0.1, 0.64], left: 0, grooves: [0.79], split: [0.865, 0.945], badge: [0.5, 0.865], label: 0.665, brand: 0.945, screws: [0.665] },
  '610-2': { side: 6, top: 0.09, bottom: 0.995, zone: [0.09, 0.54], left: 0.16, grooves: [0.67, 0.735, 0.865], split: [0.8, 0.935], badge: [0.5, 0.8], label: 0.565, brand: 0.935, screws: [0.565, 0.965] },
  '610-3': { side: 7, top: 0.07, bottom: 0.995, zone: [0.07, 0.42], left: 0.34, grooves: [0.525, 0.61, 0.695, 0.855], split: [0.775, 0.935], badge: [0.5, 0.775], label: 0.44, brand: 0.935, screws: [0.445, 0.97] },
  '610-4': { side: 8, top: 0.055, bottom: 0.995, zone: [0.1, 0.345], left: 0.42, grooves: [0.5, 0.565, 0.63, 0.755, 0.82, 0.88], split: [0.695, 0.945], badge: [0.5, 0.695], label: 0.37, brand: 0.945, screws: [0.36, 0.97] },
  '610-5': { side: 12.5, top: 0.06, bottom: 0.99, zone: [0.1, 0.305], left: 0.52, grooves: [0.515, 0.645, 0.775], split: [0.9], badge: [0.26, 0.2], label: 0.395, brand: 0.9, screws: [0.42, 0.66, 0.88] },
  '610-6': { side: 0.6, top: 0.06, bottom: 0.998, zone: [0.42, 0.6], left: 0.62, grooves: [0.69, 0.79, 0.875], split: [0.95], joints: [0.6], badge: [0.5, 0.74], label: 0.615, brand: 0.95, screws: [0.15, 0.36, 0.57, 0.64, 0.8, 0.97], vent: [0.18, 0.34] },
};

/** Top of the back plate: two ears with keyholes, `across` apart. */
function ears(f: Face, w: number, x1: number, y2: number, across: number, y: number, r: number) {
  f.poly([x1, y2, x1, 1.6, x1 + 1.3, 0.3, w - x1 - 1.3, 0.3, w - x1, 1.6, w - x1, y2], ZINC, '#6c7276');
  for (const x of [(w - across) / 2, (w + across) / 2]) {
    f.disc(x, y, r, HOLE, '#5c6266');
    f.disc(x, y + r * 2, r * 1.5, HOLE, '#5c6266');
  }
}

function cabinet(f: Face, d: SchneiderDrive) {
  const { w, h } = d;
  const g = CABINET[d.fig];
  const [x1, x2] = [g.side, w - g.side];
  const [y1, y2] = [g.top * h, g.bottom * h];
  const bw = x2 - x1;
  const X = (v: number) => x1 + v * bw;
  const easy = d.series === 'ATV610';
  const steel = d.fig.endsWith('-6');
  const across = d.fix?.[0] ?? bw * 0.78;

  // The ears show above the housing; the IP21 hood of the ATV630 hides them.
  if (easy || steel) ears(f, w, x1, y1 + 4, across, steel ? 9 : 5, steel ? 5.2 : 3);
  if (y2 < h - 3 && !easy && !steel) {
    // Cable glands below.
    for (const [a, b] of [[0.14, 0.38], [0.44, 0.58], [0.64, 0.88]]) f.rect(X(a), y2 - 2, X(b), h - 0.3, '#3a3e41', { r: 1.5, edge: EDGE });
  }
  f.clear(x1, y1, x2, y2);
  if (steel) {
    // Corners cut above the vents.
    const cut = w * 0.1;
    f.poly([x1 + cut, y1, x2 - cut, y1, x2 - cut, y1 + 8, x2, y1 + 8 + cut, x2, y2, x1, y2, x1, y1 + 8 + cut, x1 + cut, y1 + 8], BODY, EDGE);
  } else {
    f.rect(x1, y1, x2, y2, BODY, { r: 3, edge: EDGE });
  }

  // Keypad zone: blank panel at the left, recess with lamps and keypad at the right.
  const [z1, z2] = [g.zone[0] * h, g.zone[1] * h];
  const zx = X(g.left);
  const upper = d.fig === '630-5' || d.fig === '610-5';
  if (g.left > 0 && !steel) f.rect(x1 + 0.5, z1 + 0.5, zx - 0.6, z2 - 0.6, PANEL, { r: upper ? 1 : 4, edge: EDGE });
  f.rect(zx + 0.4, z1 + 0.5, x2 - 0.5, z2 - 0.6, PANEL, { r: 4, edge: EDGE });
  const [kw, kh] = easy ? [66, 84] : [74, 112];
  const [rw, rh] = [x2 - zx, z2 - z1];
  const k = Math.min(1, (rw - 20) / kw, (rh - 9) / kh);
  const kx = zx + 13 * Math.min(1, k * 1.1) + (rw - 13 * Math.min(1, k * 1.1) - kw * k) / 2 - 1;
  const ky = z1 + (rh - kh * k) / 2;
  lampStrip(scaled(f, kx - 11 * k, ky + 1, k));
  f.rect(kx - 1.6, ky - 1.6, kx + kw * k + 1.6, ky + kh * k + 1.6, '#3d4144', { r: 5 * k, edge: EDGE });
  (easy ? plainKeypad : graphicKeypad)(scaled(f, kx, ky, k));

  // Cover with its grooves.
  if (!steel) {
    f.line(EDGE, 0.8, x1 + 0.4, z2, x2 - 0.4, z2);
    f.line(GLOSS, 0.4, x1 + 0.8, z2 + 0.8, x2 - 0.8, z2 + 0.8);
  }
  for (const y of g.joints ?? []) {
    f.line(EDGE, 0.7, x1 + 0.4, y * h, steel && y === g.zone[1] ? zx : x2 - 0.4, y * h);
    f.line(GLOSS, 0.3, x1 + 0.8, y * h + 0.8, steel && y === g.zone[1] ? zx : x2 - 0.8, y * h + 0.8);
  }
  const in1 = X(0.12);
  const in2 = X(0.88);
  const size = Math.min(26, bw * 0.15);
  for (const y of g.grooves) groove(f, in1, in2, y * h);
  for (const y of g.split) {
    const gap = g.brand !== undefined && Math.abs(g.brand - y) < 0.02 ? bw * 0.18 : size * 0.8;
    groove(f, in1, X(0.5) - gap, y * h);
    groove(f, X(0.5) + gap, in2, y * h);
  }
  if (g.vent) {
    const [a, b] = [g.vent[0] * h, g.vent[1] * h];
    for (const r of seq(11)) {
      for (const c of seq(4)) {
        const x = X(0.16) + (c * bw * 0.68) / 4;
        const y = a + ((b - a) * r) / 10;
        f.rect(x + 1.5, y - 2, x + (bw * 0.68) / 4 - 1.5, y + 2, '#1b1e20', { r: 2, edge: '#3a3f42' });
      }
    }
  }
  if (g.plates) {
    for (const x of [X(0.5) - size * 0.9, X(0.5) + 1]) f.rect(x, g.plates * h - size * 0.5, x + size * 0.9 - 1, g.plates * h + size * 0.5, '#e6e9ea', { r: 0.8, edge: '#8f969a' });
  }
  if (g.label) qrLabel(f, X(0.4), g.label * h, Math.min(1.3, bw / 150));
  if (g.badge) badge(f, d, X(g.badge[0]), g.badge[1] * h, size);
  if (g.brand) brand(f, X(0.5), g.brand * h + bw * 0.008, bw * 0.05, PALE);
  for (const y of g.screws) {
    const r = Math.min(3, bw / 75);
    for (const x of [x1 + r * 2, x2 - r * 2]) f.screw(x, y * h, r, r * 1.35);
  }
  if (g.screws.length) f.text({ x: X(0.04) + 2, y: y2 - h * 0.012, s: d.order, h: Math.min(4, bw / 42) }, PALE);

  // Hood, raised in the middle, its lugs over both sides.
  if (steel) return;
  const [hy, hang] = easy ? [y1 * 0.45, 9] : [y1 * 0.34, 12];
  const low = y1 + 1.5;
  const lug = Math.max(2.4, g.side * 0.55);
  f.clear(0.3, hy, w - 0.3, low);
  f.poly([0.3, low + hang, 0.3, hy + 5, 4, hy + 2, w * 0.13, hy + 2, w * 0.16, easy ? hy : 0.3, w * 0.84, easy ? hy : 0.3, w * 0.87, hy + 2, w - 4, hy + 2, w - 0.3, hy + 5, w - 0.3, low + hang, w - lug, low + hang, w - lug - 1, low, lug + 1, low, lug, low + hang], HOOD, EDGE);
  f.line(EDGE, 0.4, w * 0.13, hy + 2, w * 0.87, hy + 2);
}

// ---- ATV212 -------------------------------------------------------------------------------

const BLACK: Fill = [[0, '#3f4245'], [0.5, '#333639'], [1, '#26292b']];
const CREAM: Fill = [[0, '#f3f0e2'], [1, '#e2decb']];

/** Oval keypad of the ATV212, 50 × 68, its corner at (0, 0). */
function ovalKeypad(f: Face) {
  f.clear(3, 8, 47, 60);
  f.poly(ellipse(25, 34, 24.8, 33.8), [[0, '#dfe3e2'], [1, '#bcc3c3']], '#6c7276');
  f.text({ x: 25, y: 8.6, s: 'Schneider', h: 3.2, a: 'c', bold: true }, GREEN);
  f.rect(11, 11.4, 39, 23.6, '#aeb8a6', { r: 1.4, edge: '#5c6266' });
  digits(f, '50.0', 15.4, 13.8, 0.85, 7, '#1c2320');
  f.text({ x: 37.6, y: 21.4, s: 'Hz', h: 2.6, a: 'r' }, '#1c2320');
  const key = (x: number, y: number, s: string) => {
    f.disc(x, y, 4, '#f4f6f6', '#6c7276');
    f.text({ x, y: y + 0.9, s, h: fit(s, 6.6, 2.4), a: 'c', bold: true }, '#2b3036');
  };
  const arrow = (y: number, dir: number) => {
    f.disc(25, y, 4, '#f4f6f6', '#6c7276');
    f.line('#2b3036', 0.8, 23, y + dir, 25, y - dir, 27, y + dir);
  };
  key(10, 32, 'LOC');
  arrow(30.4, 1);
  key(40, 32, 'MODE');
  key(11, 42.4, 'PRG');
  arrow(40.8, -1);
  key(39, 42.4, 'ENT');
  f.disc(17.6, 53, 5.6, GREEN, '#125c28');
  f.text({ x: 17.6, y: 54, s: 'RUN', h: 3, a: 'c', bold: true }, '#ffffff');
  f.disc(32.4, 53, 5.6, RED, '#7c1f16');
  f.text({ x: 32.4, y: 54, s: 'STOP', h: 2.9, a: 'c', bold: true }, '#ffffff');
}

/** Lamp and label of the charged DC link. */
function charge(f: Face, x: number, y: number) {
  f.disc(x, y, 1.7, '#e0402f', '#5c1a13');
  f.text({ x, y: y + 5, s: 'CHARGE', h: 2, a: 'c' }, PALE);
}

function altivar212(f: Face, d: SchneiderDrive) {
  const { w, h } = d;
  const [across, down] = d.fix!;
  const top = d.top!;
  const r = d.hole! / 2;
  const hx = [(w - across) / 2, (w + across) / 2];
  const sheet = d.fig === '212-4' || d.fig === '212-5';

  if (!sheet) {
    // Plastic housing, its earth plate below; the holes lie in the four corners.
    const y2 = 2 * top + down;
    f.rect(w * 0.22, y2 - 2, w * 0.82, h - 0.3, ZINC, { r: 0.8, edge: '#6c7276' });
    for (const x of [w * 0.34, w * 0.7]) f.screw(x, (y2 + h) / 2, Math.min(2.6, (h - y2) * 0.28));
    f.rect(0.3, 0.3, w - 0.3, y2, BLACK, { r: 2.5, edge: '#101214' });
    for (const x of hx) for (const y of [top, top + down]) f.disc(x, y, r, '#0b0d0e', '#6c7276');
    // Two of the housings have a joint across the front; the keypad ends above it.
    const joint = y2 * (d.fig === '212-2' ? 0.39 : 0.275);
    const k = d.fig === '212-1' ? w / 107 * 0.94 : Math.min(1.3, w / 170, (joint - 6) / 68);
    const right = w * 0.93;
    ovalKeypad(scaled(f, right - 50 * k, 3.4, k));
    const room = right - 50 * k - 6;
    f.text({ x: w * 0.07, y: y2 * 0.17, s: 'Altivar 212', h: fit('Altivar 212', room - w * 0.05, 9), bold: true }, '#eef1f2');
    f.text({ x: w * 0.07, y: y2 * (d.fig === '212-3' ? 0.245 : 0.27), s: 'HVAC', h: Math.min(6, w * 0.05), bold: true }, GREEN);
    f.text({ x: w * 0.07, y: y2 * 0.36, s: d.order, h: fit(d.order, room - w * 0.03, 4) }, PALE);
    charge(f, w * 0.12, y2 * 0.45);
    if (d.fig !== '212-1') {
      f.clear(0.4, joint, w * 0.1, joint + 1);
      f.line('#0b0d0e', 0.8, 0.4, joint, w - 0.4, joint);
      f.line('#64696d', 0.3, 0.4, joint + 0.9, w - 0.4, joint + 0.9);
    }
    warning(f, w * 0.1, y2 * 0.62, Math.min(1.5, w / 130));
    f.screw(w - 5, y2 * (d.fig === '212-1' ? 0.4 : 0.62), Math.min(3, w / 45), Math.min(4, w / 34));
    brand(f, w * 0.72, y2 * 0.9, w * 0.065, GREEN);
    return;
  }

  // Galvanised plate with slots above and below the steel housing.
  const low = top + down;
  const [y1, y2] = [top + r + 4, low - r - 4];
  f.rect(0.3, 0.3, w - 0.3, h - 0.3, ZINC, { r: 1, edge: '#6c7276' });
  for (const x of hx) {
    f.disc(x, top, r, HOLE, '#5c6266');
    // Open slot below.
    f.rect(x - r, low - r, x + r, h - 0.3, HOLE, { r: r * 0.9, edge: '#5c6266' });
  }
  f.clear(0.3, y1, w - 0.3, y2);
  f.rect(0.4, y1, w - 0.4, y2, BLACK, { r: 1, edge: '#101214' });
  const H = y2 - y1;
  const Y = (v: number) => y1 + v * H;
  const X = (v: number) => v * w;
  const wide = d.fig === '212-5';
  const [pl, pr] = wide ? [X(0.44), X(0.96)] : [X(0.39), X(0.965)];
  const joint = wide ? [Y(0.375), Y(0.51)] : [];
  for (const y of joint) {
    f.line('#0b0d0e', 0.8, 0.5, y, w - 0.5, y);
    f.line('#64696d', 0.3, 0.5, y + 0.9, w - 0.5, y + 0.9);
  }
  // Lower cover with its notch.
  const c1 = wide ? Y(0.52) : Y(0.52);
  const c2 = wide ? Y(0.82) : Y(0.8);
  const [n1, n2] = [c1 + (c2 - c1) * 0.28, c1 + (c2 - c1) * 0.55];
  const notch = (pr - pl) * 0.08;
  f.poly([pl, c1, pr, c1, pr, c2, pl, c2, pl, n2, pl + notch, n2, pl + notch, n1, pl, n1], [[0, '#3a3d40'], [1, '#2c2f31']], '#0b0d0e');
  f.screw((pl + pr) / 2, c2 - 6, 2.4, 3.4);
  // Ivory panel with the keypad and the labels.
  const p1 = Y(0.04);
  const p2 = c1 - 1;
  f.clear(pl, p1, pr, p2);
  f.rect(pl, p1, pr, p2, CREAM, { r: 2.5, edge: '#7c7a6c' });
  f.line('#a9a694', 0.5, pl + 0.5, Y(0.34), pr - 0.5, Y(0.34));
  const k = Math.min(1.35, (Y(0.34) - p1 - 8) / 68);
  ovalKeypad(scaled(f, pl + (pr - pl) * 0.56 - 25 * k, p1 + 4, k));
  f.text({ x: pl + 4, y: p1 + 10, s: 'HVAC', h: 7, bold: true }, GREEN);
  warning(f, pl + 9, Y(0.37), Math.min(1.5, (c1 - Y(0.37) - 6) / 34));
  const tx = pr - 36;
  const ty = Y(0.37);
  const th = Math.min(40, c1 - ty - 8);
  f.rect(tx, ty, pr - 6, ty + th, '#f7f8f8', { edge: '#8f969a' });
  for (const i of seq(6)) f.line('#9aa1a5', 0.3, tx, ty + (th * (i + 1)) / 7, pr - 6, ty + (th * (i + 1)) / 7);
  f.line('#9aa1a5', 0.3, tx + 12, ty, tx + 12, ty + th);
  charge(f, pl - 12, Y(0.06));
  const rows = wide ? [0.05, 0.24, 0.55, 0.76, 0.97] : [0.03, 0.27, 0.54, 0.76, 0.97];
  for (const y of rows) for (const x of [7, w - 6]) if (x < pl || Y(y) < p1 - 3 || Y(y) > p2) f.screw(x, Y(y), 2.4, 3.3);
  f.text({ x: 14, y: Y(0.955), s: d.order, h: 6 }, PALE);
  brand(f, w * 0.76, Y(0.93), w * 0.06, GREEN);
}

/** White warning label with a red bar, 26 × 30. */
function warning(f: Face, x: number, y: number, k: number) {
  const g = scaled(f, x, y, k);
  g.rect(0, 0, 26, 30, '#f5f6f6', { r: 0.6, edge: '#8f969a' });
  g.rect(1, 9, 25, 14.4, '#d8392b', { edge: '#8a1f16' });
  g.text({ x: 13, y: 13.1, s: 'DANGER', h: 3.9, a: 'c', bold: true }, '#ffffff');
  for (const i of seq(3)) g.line('#8f969a', 0.5, 2.5, 2.6 + i * 2.1, i === 2 ? 15 : 23.5, 2.6 + i * 2.1);
  for (const i of seq(6)) g.line('#8f969a', 0.5, 2.5, 17 + i * 2.1, i === 5 ? 17 : 23.5, 17 + i * 2.1);
}

const draw = (f: Face, d: SchneiderDrive) => (d.series === 'ATV212' ? altivar212(f, d) : cabinet(f, d));

/** Line drawing of the drive's front. */
export function schneiderGraphic(d: SchneiderDrive): PartGraphic {
  const f = new LineFace();
  draw(f, d);
  const { lines, arcs, texts } = f.pen;
  return { w: d.w, h: d.h, src: 'builtin', lines, arcs, texts };
}

/** Shaded front on a canvas scaled to mm; texts under `minSize` mm are left out. */
export function paintSchneider(c: Ctx, d: SchneiderDrive, minSize: number): void {
  draw(new PaintFace(c, minSize), d);
}
