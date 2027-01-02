import type { PartGraphic } from '../types';
import { fit, INK, LineFace, PaintFace, seq, textWidth, type Ctx, type Face, type Fill } from './frontDraw';
import type { LsDevice } from './lsParts';

/**
 * Front views of the LS switchgear, from the dimension drawings and photos of the maker's
 * catalogues (positions in mm from the top-left corner, y down). Each front is described
 * once on a Face and drawn two ways: as lines (technical look, PDF, DXF) or shaded ("Thực tế").
 */

const SOFT = '#6d757d';
const RED = '#d8232a';
const GRAPHITE: Fill = [[0, '#4a5057'], [0.5, '#3a4046'], [1, '#2c3136']];
const COVER: Fill = [[0, '#f0f1ef'], [0.5, '#e6e8e6'], [1, '#d3d6d5']];
const RAISED: Fill = [[0, '#f8f9f7'], [0.6, '#eceeec'], [1, '#dbdedd']];
const WHITE: Fill = [[0, '#f4f5f2'], [0.5, '#eceeea'], [1, '#dcdfdb']];

// ---- MCCB ---------------------------------------------------------------------------------

interface MccbFront {
  pitch: number;
  /** Terminal screws from the top and bottom edge. */
  row: number;
  /** Heights of the light cover, its raised band and of the handle's frame, all centred. */
  cover: number;
  band: number;
  bezel: [number, number];
  /** Trip button from the middle of the handle / of the breaker. */
  trip: [number, number];
}
function mccbFront(d: LsDevice): MccbFront {
  if (d.h === 96) return { pitch: 25, row: 8, cover: 64, band: 50, bezel: [d.poles === 3 ? 19.1 : 13, 34], trip: [d.poles === 3 ? 25 : 12.5, 14] };
  if (d.h === 165) return { pitch: 35, row: 10.5, cover: 102, band: 60, bezel: [22, 59.4], trip: [44.5, 19.6] };
  if (d.h === 155) return { pitch: 30, row: 10, cover: 100, band: 50, bezel: [22, 50], trip: [37, 16.5] };
  return { pitch: 25, row: 7.5, cover: 84, band: 50, bezel: [22, 50], trip: [14.6, 18] };
}

function mccb(f: Face, d: LsDevice) {
  const { w, h, poles } = d;
  const g = mccbFront(d);
  const small = h === 96;
  // 250AF: the 2-pole breaker is the 3-pole body without the middle pole.
  const xs = h === 165 && poles === 2 ? [17.5, 87.5] : seq(poles).map((i) => g.pitch * (i + 0.5));
  const cy = h / 2;
  const [c1, c2] = [cy - g.cover / 2, cy + g.cover / 2];
  f.rect(0, 0, w, h, small ? '#c9ccca' : GRAPHITE, { r: 1.5 });
  // Terminals in their wells.
  const half = g.pitch * 0.34;
  const r = g.pitch * 0.17;
  for (const x of xs) {
    f.rect(x - half, 0.6, x + half, c1 - 0.8, '#15181b', { r: 0.6 });
    f.rect(x - half, c2 + 0.8, x + half, h - 0.6, '#15181b', { r: 0.6 });
    f.tint(x - half * 0.75, 1.4, x + half * 0.75, g.row + r + 1.6, '#b9874b', 0.5);
    f.tint(x - half * 0.75, h - g.row - r - 1.6, x + half * 0.75, h - 1.4, '#b9874b', 0.5);
    f.screw(x, g.row, r);
    f.screw(x, h - g.row, r);
  }
  // Fixing holes between the poles.
  if (poles > 1) {
    for (const x of poles === 4 ? [g.pitch, 3 * g.pitch] : poles === 3 ? [g.pitch, 2 * g.pitch] : [w / 2]) {
      const y = h === 165 ? 19.5 : c1 - 2.6;
      f.disc(x, y, 1.6, '#0c0e10');
      f.disc(x, h - y, 1.6, '#0c0e10');
    }
  }
  f.rect(0.4, c1, w - 0.4, c2, small ? RAISED : COVER, { r: 1 });
  const [b1, b2] = [cy - g.band / 2, cy + g.band / 2];
  f.rect(0.4, b1, w - 0.4, b2, RAISED, { r: 0.8 });

  // Handle up: ON.
  const hx = small || h === 165 ? (poles === 4 ? 1.5 * g.pitch : w / 2) : poles === 2 ? xs[0] : xs[1];
  const [bw, bh] = g.bezel;
  const [z1, z2] = small ? [cy - 25, cy + 9] : [cy - bh / 2, cy + bh / 2];
  if (small) {
    f.tint(hx - bw / 2 - 3.4, z1, hx - bw / 2 - 0.4, z2, RED);
    f.tint(hx + bw / 2 + 0.4, z1, hx + bw / 2 + 3.4, z2, RED);
  }
  f.rect(hx - bw / 2, z1, hx + bw / 2, z2, small ? '#2b2f34' : '#59616a', { r: 1 });
  const ow = small ? bw * 0.72 : 14.5;
  const [o1, o2] = small ? [z1 + 2.5, z2 - 2.5] : [cy - 14.5, cy + 14.5];
  if (!small) {
    // Grip areas over and under the opening.
    for (let y = z1 + 2.5; y < o1 - 1.6; y += 1.8) f.line('#474e56', 0.35, hx - bw / 2 + 2, y, hx + bw / 2 - 2, y);
    for (let y = o2 + 2; y < z2 - 1.6; y += 1.8) f.line('#474e56', 0.35, hx - bw / 2 + 2, y, hx + bw / 2 - 2, y);
  }
  f.rect(hx - ow / 2, o1, hx + ow / 2, o2, '#0f1113', { r: 0.8 });
  const k = (o2 - o1) * 0.5;
  f.rect(hx - ow / 2 + 0.6, o1 + 0.6, hx + ow / 2 - 0.6, o1 + 0.6 + k, [[0, '#5a626a'], [0.3, '#2d3237'], [1, '#17191c']], { r: 1 });
  f.text({ x: hx, y: o1 + k * 0.72, s: 'I', h: small ? 4 : 4.5, a: 'c', bold: true }, '#f2f3f4');
  f.tint(hx - ow / 2 + 1, o1 + k + 1.6, hx + ow / 2 - 1, o1 + k + 5, RED, 0.4);
  f.text({ x: hx, y: o1 + k + 4.3, s: 'ON', h: 2.6, a: 'c', bold: true }, '#ffffff');
  f.text({ x: hx, y: o2 - 1.4, s: 'O', h: 2.8, a: 'c' }, '#cfd3d6');

  const [tx, ty] = [hx + g.trip[0], cy + g.trip[1]];
  f.disc(tx, ty, small ? 2.6 : 2, RED, '#7c1216');
  f.text({ x: tx, y: small ? ty + 5.2 : ty - 3, s: 'TRIP', h: 1.8, a: 'c' }, SOFT);

  // Rating plate on the wider side of the handle.
  const gap = small ? 4 : 1.2;
  const left = hx - bw / 2 - gap;
  const right = w - (hx + bw / 2 + gap);
  const [p1, p2] = left >= right ? [1.6, left] : [hx + bw / 2 + gap, w - 1.6];
  const room = p2 - p1 - 0.6;
  const line = (y: number, s: string, max: number, bold = false, color = INK) => f.text({ x: p1 + 0.4, y, s, h: fit(s, room, max), bold }, color);
  let y = b1 + 5;
  line(y, d.model, 5, true);
  line((y += 4.6), `${poles}P  Ue ${small ? 460 : 690}V~`, 2.3, false, SOFT);
  line((y += 6.4), d.rating, 6, true);
  line((y += 3.8), d.note ?? '', 2.3, false, SOFT);
  line((y += 3.2), 'IEC 60947-2', 2.1, false, SOFT);

  const names = ['1', '3', '5', 'N'];
  const low = ['2', '4', '6', 'N'];
  xs.forEach((x, i) => {
    f.text({ x, y: c1 + (small ? 4 : 4.8), s: names[i], h: 3, a: 'c' });
    f.text({ x, y: c2 - (small ? 2 : 2.4), s: low[i], h: 3, a: 'c' });
  });
  const mark = small ? 3 : h === 130 ? 3.4 : 4.4;
  if (!small) {
    f.text({ x: w - 2, y: b1 - 2, s: 'LINE', h: 2.2, a: 'r' }, SOFT);
    f.text({ x: 2, y: b2 + 4.2, s: 'LOAD', h: 2.2 }, SOFT);
  }
  f.text({ x: w - 2.4, y: b2 - 1.6, s: 'LS', h: mark, a: 'r', bold: true }, '#1c3f77');
}

// ---- MCB ----------------------------------------------------------------------------------

function mcb(f: Face, d: LsDevice) {
  const { w, h, poles } = d;
  const pw = w / poles;
  const big = d.model === 'BKH';
  const [c1, c2] = [(h - 45) / 2, (h + 45) / 2];
  const span = big ? 60 : d.model === 'BKN' ? 63 : 65;
  const [top, bottom] = [(h - span) / 2, (h + span) / 2];
  // Toggle opening.
  const ow = big ? 20 : 12.5;
  const [o1, o2] = [h / 2 - 0.2, h / 2 + 15.8];
  for (const i of seq(poles)) {
    const x0 = i * pw;
    const cx = x0 + pw / 2;
    f.rect(x0, 0, x0 + pw, h, [[0, '#e2e4e3'], [0.5, '#eff0ef'], [1, '#d2d5d4']], { r: 0.5 });
    const sx = big ? x0 + 9 : cx;
    for (const y of [top, bottom]) f.screw(sx, y, big ? 3.6 : 2.9, big ? 5 : 4.1);
    f.rect(x0 + 0.25, c1, x0 + pw - 0.25, c2, RAISED, { r: 0.4 });
    f.line(RED, 0.6, x0 + 0.6, c1 + 0.9, x0 + pw - 0.6, c1 + 0.9);
    f.rect(cx - ow / 2, o1, cx + ow / 2, o2, '#34393e', { r: 0.6 });
    const num = big ? x0 + 18 : x0 + pw - 2.6;
    f.text({ x: num, y: top + (big ? 1 : -4.4), s: String(2 * i + 1), h: 2.2, a: 'c' }, SOFT);
    f.text({ x: num, y: bottom + (big ? 1 : 6), s: String(2 * i + 2), h: 2.2, a: 'c' }, SOFT);
    // Contact window (red: on) of the bigger-breaking types.
    if (d.model !== 'BKN') f.rect(cx - 2.4, o2 + 1, cx + 2.4, o2 + 3, RED);
    f.text({ x: x0 + 1.6, y: c2 - 1, s: 'O', h: 1.9 }, SOFT);
  }
  // One toggle bar across all poles, up: ON.
  const [t1, t2] = [(pw - ow) / 2 + 0.5, w - (pw - ow) / 2 - 0.5];
  f.rect(t1, o1 + 0.5, t2, o1 + 8.6, [[0, '#ff7a55'], [0.35, '#e8472a'], [1, '#b32a16']], { r: 0.8, edge: '#8a1f10' });
  f.tint(t1 + 0.6, o1 + 1.2, t2 - 0.6, o1 + 2.1, 'rgba(255,255,255,0.45)', 0.4);
  for (const i of seq(poles)) f.text({ x: (i + 0.5) * pw, y: o1 + 6.8, s: 'I', h: 3.6, a: 'c', bold: true }, '#ffffff');

  // Print of the first pole.
  const room = pw - 3.2;
  const logo = big ? 5 : 4;
  f.rect(pw - 1.4 - logo, c1 + 2.2, pw - 1.4, c1 + 2.2 + logo, RED);
  f.text({ x: pw - 1.4 - logo / 2, y: c1 + 2.2 + logo * 0.72, s: 'LS', h: logo * 0.62, a: 'c', bold: true }, '#ffffff');
  f.text({ x: 1.6, y: c1 + 5, s: d.model, h: fit(d.model, room - logo - 0.6, 3.2), bold: true });
  f.text({ x: 1.6, y: c1 + 11.2, s: d.rating, h: fit(d.rating, room, big ? 6.5 : 5.4), bold: true });
  f.text({ x: 1.6, y: c1 + 15, s: poles === 1 ? '230/400V~' : '400V~', h: 2.1 }, SOFT);
  const ka = d.note ?? '';
  const bx = 1.6 + textWidth(ka, 2.1) + 1;
  f.rect(1.2, c1 + 16.4, bx, c1 + 19.4, '#fbfbfa');
  f.text({ x: 1.7, y: c1 + 18.7, s: ka, h: 2.1 });
  if (d.model === 'BKN') f.text({ x: pw / 2 + 0.8, y: o2 + 3, s: 'IEC 60898', h: 1.7, a: 'c' }, SOFT);
}

// ---- contactor ----------------------------------------------------------------------------

interface McFront {
  /** Width of the contactor without its side blocks. */
  body: number;
  /** Main terminals: x from the body's left edge, screw size, rows from the top edge. */
  mains: number[];
  r: number;
  rows: [number, number];
  coil: { x: number[]; y: number; r: number };
  /** Light front between the terminals of the coil. */
  front: [number, number];
  /** Inner panel between the main terminals. */
  panel: [number, number];
  window: [number, number, number, number];
  /** Two small screws that hold the arc chamber. */
  fixing?: [number, number][];
}
const MC: Record<number, McFront> = {
  18: { body: 45, mains: [7.5, 17.5, 27.5, 37.5], r: 3, rows: [13.6, 60.1], coil: { x: [16.7, 28.3], y: 5.5, r: 2.3 }, front: [8.6, 64.9], panel: [20.7, 53.4], window: [12.5, 25, 33, 49] },
  22: { body: 45, mains: [6.6, 17.5, 28.4], r: 3, rows: [14.3, 60.4], coil: { x: [11.7, 23.3], y: 5.6, r: 2.3 }, front: [9.2, 64.9], panel: [21.4, 53.6], window: [12.5, 25, 33, 49] },
  40: { body: 45, mains: [8, 22.5, 37], r: 3.9, rows: [16, 67], coil: { x: [11.5, 33.5], y: 5.5, r: 2.4 }, front: [8.6, 75], panel: [24.4, 58.8], window: [12.5, 29.5, 32.5, 53.5] },
  65: { body: 55, mains: [9.5, 27.5, 45.5], r: 4.3, rows: [16.5, 89.5], coil: { x: [16.6, 38.4], y: 6, r: 2.4 }, front: [10, 96], panel: [25, 81], window: [17.5, 39, 37.5, 65], fixing: [[36.5, 31], [18.5, 75]] },
  100: { body: 70, mains: [12.5, 35, 57.5], r: 5.6, rows: [18.5, 121.5], coil: { x: [21.8, 48.2], y: 6.2, r: 2.6 }, front: [10.4, 129.6], panel: [29, 111], window: [24, 54, 46, 84], fixing: [[47, 41], [23, 99]] },
  150: { body: 95, mains: [14, 47.5, 81], r: 6.6, rows: [22, 136], coil: { x: [33.8, 61.2], y: 6.4, r: 2.8 }, front: [11, 147], panel: [35, 123], window: [34, 62, 61, 94], fixing: [[63.5, 52], [31.5, 109]] },
};
const ORANGE: Fill = [[0, '#ffb04a'], [0.5, '#f58a1f'], [1, '#cf6a0c']];
const MAIN_TOP = ['1/L1', '3/L2', '5/L3'];
const MAIN_LOW = ['2/T1', '4/T2', '6/T3'];

/** Orange armature in its dark frame. */
function armature(f: Face, x1: number, y1: number, x2: number, y2: number, halves: boolean) {
  const [w, h] = [x2 - x1, y2 - y1];
  f.rect(x1, y1, x2, y2, '#4a5158', { r: 0.8 });
  const [i1, i2, j1, j2] = [x1 + w * 0.2, x2 - w * 0.2, y1 + h * 0.3, y1 + h * 0.72];
  f.rect(i1, j1, i2, j2, '#15181b');
  if (halves) {
    f.rect(i1 + 0.5, j1 + 0.6, i1 + w * 0.26, j2 - 0.6, ORANGE);
    f.rect(i2 - w * 0.26, j1 + 0.6, i2 - 0.5, j2 - 0.6, ORANGE);
    f.tint(i1 + w * 0.25, (j1 + j2) / 2 - 1, i2 - w * 0.25, (j1 + j2) / 2 + 1, '#e07d18');
  } else f.rect(i1 + 0.8, j1 + 0.8, i2 - 0.8, j2 - 0.8, ORANGE);
  f.rect(x1 + w * 0.36, y1 + h * 0.06, x2 - w * 0.36, y1 + h * 0.22, '#2a2f34');
}

/** Side-mounted 1NO+1NC block: numbers of its two top and two bottom terminals. */
function auxBlock(f: Face, x: number, w: number, y1: number, y2: number, top: string[], low: string[]) {
  f.rect(x, y1, x + w, y2, [[0, '#59616a'], [0.5, '#4a5158'], [1, '#3a4046']], { r: 0.8 });
  const cx = x + w / 2;
  [0, 1].forEach((i) => {
    f.screw(cx, y1 + 5 + 9.6 * i, 2.3, 3.2);
    f.text({ x: cx, y: y1 + 10.7 + 9.6 * i, s: top[i], h: 2, a: 'c' }, '#eef0f1');
    f.screw(cx, y2 - 14.6 + 9.6 * i, 2.3, 3.2);
    f.text({ x: cx, y: y2 - 18.6 + 9.6 * i, s: low[i], h: 2, a: 'c' }, '#eef0f1');
  });
  f.rect(cx - w * 0.22, (y1 + y2) / 2 - 3, cx + w * 0.22, (y1 + y2) / 2 + 3, ORANGE);
}

function contactor(f: Face, d: LsDevice) {
  if (d.frame === 225) return contactor225(f, d);
  const g = MC[d.frame!];
  const { h } = d;
  const x0 = (d.w - g.body) / 2;
  const small = d.frame! <= 22;
  if (x0 > 0) {
    const [y1, y2] = [h * 0.13, h * 0.87];
    auxBlock(f, 0, x0, y1, y2, ['13', '21'], ['14', '22']);
    auxBlock(f, d.w - x0, x0, y1, y2, ['31', '43'], ['32', '44']);
  }
  const X = (x: number) => x0 + x;
  // Base with the coil terminals at both ends.
  f.rect(X(0), 0, X(g.body), h, GRAPHITE, { r: 1.5 });
  g.coil.x.forEach((x, i) => {
    f.screw(X(x), g.coil.y, g.coil.r, g.coil.r + 0.7);
    f.screw(X(x), h - g.coil.y, g.coil.r, g.coil.r + 0.7);
    const at = i ? x + g.coil.r + 1 : x - g.coil.r - 1;
    for (const y of [g.coil.y + 0.7, h - g.coil.y + 0.7]) f.text({ x: X(at), y, s: i ? 'A2' : 'A1', h: 2.1, a: i ? 'l' : 'r' }, '#eef0f1');
  });
  // 22AF: the light front leaves the right column for the auxiliary terminals.
  const right = d.frame === 22 ? 33.6 : g.body;
  const [f1, f2] = g.front;
  f.rect(X(0.3), f1, X(right - 0.3), f2, WHITE, { r: 1 });
  if (d.frame === 22) f.rect(X(33.3), 18, X(44.7), h - 18, WHITE, { r: 0.6 });
  g.mains.forEach((x, i) => {
    for (const y of g.rows) f.screw(X(x), y, g.r, g.r + 0.9);
    const last = i === 3;
    const [a, b] = last ? (d.no[0] ?? d.nc[0]) : [MAIN_TOP[i], MAIN_LOW[i]];
    const size = small ? 1.9 : g.body < 60 ? 2.4 : 3;
    f.text({ x: X(x), y: g.rows[0] + g.r + 1.4 + size * 0.85, s: a, h: size, a: 'c' });
    f.text({ x: X(x), y: g.rows[1] - g.r - 1.5, s: b, h: size, a: 'c' });
  });
  if (d.frame === 22) {
    // Upper pair of each end lies back beside the main terminals.
    const [[no1, no2]] = d.no;
    const [[nc1, nc2]] = d.nc;
    for (const [y, s, up] of [[13.6, no1, true], [23.4, nc1, false], [51.4, nc2, true], [61.2, no2, false]] as const) {
      f.screw(X(39), y, 2.4, 3.2);
      const dark = y < 18 || y > h - 18;
      f.text({ x: X(39), y: up && y > 30 ? y - 3.9 : y < 18 ? y - 3.9 : y > h - 18 ? y + 5.5 : y + 5.4, s, h: 1.9, a: 'c' }, dark ? '#eef0f1' : INK);
    }
  }
  const [p1, p2] = g.panel;
  f.line('#a9aeac', 0.25, X(0.3), p1, X(right - 0.3), p1);
  f.line('#a9aeac', 0.25, X(0.3), p2, X(right - 0.3), p2);
  const [wx1, wy1, wx2, wy2] = g.window;
  // Ribs left and right of the window.
  const wx = d.frame === 22 ? [9, 27] : [wx1, wx2];
  for (let y = wy1 + 6; y < wy2 - 2; y += 1.7) {
    f.line('#c2c6c3', 0.25, X(1.6), y, X(wx[0] - 1.4), y);
    f.line('#c2c6c3', 0.25, X(wx[1] + 1.4), y, X(right - 1.6), y);
  }
  armature(f, X(wx[0]), wy1, X(wx[1]), wy2, small);
  for (const [x, y] of g.fixing ?? []) f.screw(X(x), y, 1.9, 2.5);
  const size = g.body < 50 ? 2.5 : g.body < 80 ? 3.4 : 4.4;
  const room = wx[0] - 2.4;
  f.text({ x: X(1.6), y: wy1 + 3.4, s: d.model, h: fit(d.model, room, size), bold: true });
  if (d.frame !== 22) f.text({ x: X(right - 1.6), y: wy1 + 3.4, s: 'Metasol', h: fit('Metasol', right - wx[1] - 2.8, size * 0.85), a: 'r' }, SOFT);
  f.text({ x: X(right - 1.8), y: wy2 + (small ? 3.6 : 4.4), s: 'LS', h: size * 1.1, a: 'r', bold: true }, '#1c3f77');
}

/** 185-225 A: lugs outside the cover, auxiliary blocks within the width. */
function contactor225(f: Face, d: LsDevice) {
  const { w, h } = d;
  f.rect(30, 4, w - 30, h - 4, GRAPHITE, { r: 2 });
  f.rect(12, 24, w - 12, h - 24, GRAPHITE, { r: 2 });
  for (const [i, x] of [22.5, 69, 115.5].entries()) {
    for (const top of [true, false]) {
      const y = (v: number) => (top ? v : h - v);
      const rect = (x1: number, a: number, x2: number, b: number, fill: Fill, r = 0) => f.rect(x1, Math.min(y(a), y(b)), x2, Math.max(y(a), y(b)), fill, { r });
      rect(x - 15.5, 2, x + 15.5, 40, '#33383e', 1);
      rect(x - 12.5, 6, x + 12.5, 38, [[0, '#d9dde0'], [0.5, '#b4bbc1'], [1, '#949ca3']], 0.6);
      f.screw(x, y(19.5), 7.6);
      f.text({ x, y: top ? 36 : h - 33, s: (top ? MAIN_TOP : MAIN_LOW)[i], h: 3.4, a: 'c', bold: true });
    }
  }
  for (const y of [9, h - 9]) {
    f.screw(45.75, y, 2.6, 3.4);
    f.screw(92.25, y, 2.6, 3.4);
    const label = y < 20 ? y + 7 : y - 4.6;
    f.text({ x: 45.75, y: label, s: 'A1', h: 2.6, a: 'c' }, '#eef0f1');
    f.text({ x: 92.25, y: label, s: 'A2', h: 2.6, a: 'c' }, '#eef0f1');
  }
  auxBlock(f, 1, 13, 48, h - 48, ['13', '21'], ['14', '22']);
  auxBlock(f, w - 14, 13, 48, h - 48, ['31', '43'], ['32', '44']);
  f.rect(15, 42, w - 15, h - 42, WHITE, { r: 2 });
  f.line('#a9aeac', 0.3, 15, 60, w - 15, 60);
  f.line('#a9aeac', 0.3, 15, h - 60, w - 15, h - 60);
  armature(f, 54, 82, 84, 120, false);
  f.screw(94, 72, 2.4, 3.2);
  f.screw(44, h - 72, 2.4, 3.2);
  f.text({ x: 20, y: 75, s: d.model, h: 5.5, bold: true });
  f.text({ x: w - 20, y: 82, s: 'Metasol', h: 4.4, a: 'r' }, SOFT);
  f.text({ x: w - 20, y: h - 66, s: 'LS', h: 6.5, a: 'r', bold: true }, '#1c3f77');
}

// ---- thermal relay --------------------------------------------------------------------------

interface MtFront {
  /** Conductors to the contactor: middle x of each, half their width, length above the body. */
  lugs: { x: number[]; half: number; y: number; fork?: number };
  /** Setting dial, test button and reset button. */
  dial: [number, number, number];
  test: [number, number, number];
  reset: [number, number, number];
  aux: { x: number[]; y: number; r: number };
  mains: { x: number[]; y: number; r: number };
  /** Where the darker terminal part starts. */
  low: number;
  /** Bottom of the housing (hooks reach further down). */
  end?: number;
}
const MT: Record<string, MtFront> = {
  'MT-12': { lugs: { x: [5, 15, 25, 35], half: 1.3, y: 13 }, dial: [10.5, 25.5, 6], test: [22.5, 30, 1.7], reset: [34.5, 28.5, 3.6], aux: { x: [7.5, 17.5, 27.5, 37.5], y: 43, r: 2.5 }, mains: { x: [6.8, 17.3, 27.8, 38.2], y: 62.5, r: 3.3 }, low: 38 },
  'MT-32': { lugs: { x: [4.5, 18.5, 33], half: 1.6, y: 17 }, dial: [11, 32, 6.4], test: [24, 34, 2.4], reset: [36, 35, 3.8], aux: { x: [7.5, 17.5, 27.5, 37.5], y: 47.5, r: 2.4 }, mains: { x: [8.5, 22.5, 36.5], y: 63.5, r: 3.9 }, low: 43 },
  'MT-63': { lugs: { x: [9.5, 27.5, 45.5], half: 7, y: 21, fork: 2.6 }, dial: [14.5, 38, 7], test: [29.5, 41, 2.6], reset: [42.5, 41, 4], aux: { x: [12.5, 22.5, 32.5, 42.5], y: 55, r: 2.4 }, mains: { x: [9.5, 27.5, 45.5], y: 71, r: 4.3 }, low: 50 },
  'MT-95': { lugs: { x: [12.5, 35, 57.5], half: 8.5, y: 26, fork: 3.2 }, dial: [21, 52, 7.4], test: [37, 53.5, 2.7], reset: [50.5, 54.5, 4.2], aux: { x: [20, 30, 40, 50], y: 68.5, r: 2.4 }, mains: { x: [12.5, 35, 57.5], y: 86, r: 5.2 }, low: 63.5 },
  'MT-150': { lugs: { x: [14, 47.5, 81], half: 9, y: 31, fork: 4.5 }, dial: [33, 52, 7.6], test: [49.5, 52, 2.8], reset: [63, 53, 4.4], aux: { x: [33, 43, 53, 63], y: 69, r: 2.4 }, mains: { x: [14, 47.5, 81], y: 95, r: 6 }, low: 63.5 },
};
const HOUSING: Fill = [[0, '#eceeed'], [0.5, '#dfe2e1'], [1, '#ccd0cf']];
const LOWER: Fill = [[0, '#737b83'], [0.4, '#626a72'], [1, '#4b5259']];
const METAL: Fill = [[0, '#e4e7e9'], [0.5, '#bfc5ca'], [1, '#9aa2a9']];
const COPPER: Fill = [[0, '#dca56d'], [0.5, '#b97b42'], [1, '#8f5a2c']];

/** Dial, buttons, auxiliary terminals of a relay whose corner is at (x, y). */
function relayPanel(f: Face, d: LsDevice, g: MtFront, ox: number, oy: number, right: number) {
  const [dx, dy, dr] = g.dial;
  f.disc(ox + dx, oy + dy, dr, '#efe6c8');
  f.disc(ox + dx, oy + dy, dr * 0.5, '#d9cda3');
  f.line('#6e6446', 0.7, ox + dx - dr * 0.32, oy + dy, ox + dx + dr * 0.32, oy + dy);
  f.line('#6e6446', 0.7, ox + dx, oy + dy - dr * 0.32, ox + dx, oy + dy + dr * 0.32);
  const [lo, hi] = d.rating.replace('A', '').split('-');
  f.text({ x: ox + dx - dr * 0.5, y: oy + dy + dr * 0.82, s: lo, h: 1.5, a: 'c' });
  f.text({ x: ox + dx + dr * 0.5, y: oy + dy + dr * 0.82, s: hi, h: 1.5, a: 'c' });
  f.disc(ox + g.test[0], oy + g.test[1], g.test[2], RED, '#7c1216');
  f.text({ x: ox + g.test[0], y: oy + g.test[1] - g.test[2] - 0.9, s: 'TEST', h: 1.6, a: 'c' }, SOFT);
  f.disc(ox + g.reset[0], oy + g.reset[1], g.reset[2], d.model === 'MT-12' ? '#ef7f1a' : '#2f9e4f');
  f.text({ x: ox + g.reset[0], y: oy + g.reset[1] - g.reset[2] - 0.9, s: 'RESET', h: 1.6, a: 'c' }, SOFT);
  g.aux.x.forEach((x, i) => {
    f.screw(ox + x, oy + g.aux.y, g.aux.r, g.aux.r + 0.6);
    f.text({ x: ox + x, y: oy + g.aux.y + g.aux.r + 2.9, s: ['95', '96', '97', '98'][i], h: 1.9, a: 'c' }, '#f2f3f4');
  });
  f.text({ x: right, y: oy + g.lugs.y + 3.8, s: 'LS', h: 3, a: 'r', bold: true }, '#1c3f77');
}

function thermal(f: Face, d: LsDevice) {
  if (d.model === 'MT-225') return thermal225(f, d);
  const g = MT[d.model];
  const { w, h } = d;
  const { x: xs, half, y: top, fork } = g.lugs;
  for (const x of xs) {
    f.rect(x - half, 0, x + half, top, fork ? METAL : COPPER, { r: fork ? 0.8 : 0.3 });
    if (fork) f.disc(x, half + 0.6, fork, '#23282c');
  }
  f.rect(0, top, w, h, HOUSING, { r: 1.2 });
  f.rect(0.4, g.low, w - 0.4, h - 0.4, LOWER, { r: 0.8 });
  relayPanel(f, d, g, 0, 0, w - 1.6);
  f.text({ x: 1.6, y: top + 3.8, s: d.model, h: 3, bold: true });
  if (w > 40) f.text({ x: w / 2 + 1, y: top + 3.7, s: d.rating, h: 2.4, a: 'c' });
  g.mains.x.forEach((x, i) => {
    f.screw(x, g.mains.y, g.mains.r, g.mains.r + 1);
    f.text({ x, y: g.mains.y + g.mains.r + 3.4, s: ['2/T1', '4/T2', '6/T3', '14/22'][i], h: 2.1, a: 'c' }, '#f2f3f4');
  });
}

/** 65-240 A: current transformers around the conductors with a small relay in front. */
function thermal225(f: Face, d: LsDevice) {
  const { w, h } = d;
  for (const x of [26, 73.5, 121]) {
    f.rect(x - 13, 0, x + 13, 43, METAL, { r: 0.8 });
    f.screw(x, 12, 7);
    f.rect(x - 13, 125, x + 13, h, METAL, { r: 0.8 });
    f.disc(x, h - 8, 5, '#23282c');
  }
  f.rect(0, 26, w, 125, GRAPHITE, { r: 2 });
  for (const x of [47.5, 99.5]) f.line('#23282c', 0.4, x, 26, x, 125);
  for (const [x, s] of [[26, '2/T1'], [121, '6/T3']] as const) {
    f.rect(x - 15, 50, x + 15, 104, '#4c535a', { r: 1.5 });
    f.text({ x, y: 114, s, h: 3.2, a: 'c' }, '#eef0f1');
  }
  const [x0, y0] = [51, 33];
  const g = MT['MT-32'];
  for (const x of g.lugs.x) f.rect(x0 + x - 1.6, y0, x0 + x + 1.6, y0 + g.lugs.y, COPPER);
  f.rect(x0, y0 + g.lugs.y, x0 + 45, 113, HOUSING, { r: 1.2 });
  f.rect(x0 + 0.4, y0 + g.low, x0 + 44.6, 112.6, LOWER, { r: 0.8 });
  relayPanel(f, d, g, x0, y0, x0 + 43.4);
  g.mains.x.forEach((x) => f.screw(x0 + x, y0 + g.mains.y, g.mains.r, g.mains.r + 1));
  f.text({ x: x0 + 1.6, y: y0 + g.lugs.y + 3.8, s: d.model, h: 3, bold: true });
  f.text({ x: x0 + 25, y: y0 + g.lugs.y + 3.7, s: d.rating, h: 2.4, a: 'c' });
  f.text({ x: 73.5, y: 120, s: '4/T2', h: 3.2, a: 'c' }, '#eef0f1');
}

// ---- both looks -----------------------------------------------------------------------------

function draw(f: Face, d: LsDevice) {
  if (d.kind === 'mccb') mccb(f, d);
  else if (d.kind === 'mcb') mcb(f, d);
  else if (d.kind === 'contactor') contactor(f, d);
  else thermal(f, d);
}

/** Line drawing of the device's front. */
export function lsGraphic(d: LsDevice): PartGraphic {
  const f = new LineFace();
  draw(f, d);
  const { lines, arcs, texts } = f.pen;
  return { w: d.w, h: d.h, src: 'builtin', lines, arcs, texts };
}

/** Shaded front on a canvas scaled to mm; texts under `minSize` mm are left out. */
export function paintLs(c: Ctx, d: LsDevice, minSize: number): void {
  draw(new PaintFace(c, minSize), d);
}
