import type { PartGraphic } from '../types';
import { digits, fit, LineFace, PaintFace, seq, type Ctx, type Face, type Fill } from './frontDraw';
import type { OmronSupply } from './omronParts';

/**
 * Front views of the Omron S8VK power supplies, from the photos and outline drawings of the
 * maker's datasheets, positions in mm from the top-left corner, y down. One look in all series:
 * black housing with a recess in each side, output terminals at the top, mains at the bottom,
 * an upright slot in the middle, lamp and voltage adjuster right of it.
 * The mains block of the 240 W S8VK-W is drawn after the larger models of the series.
 */

const BODY: Fill = [[0, '#2b2d30'], [0.5, '#212326'], [1, '#1a1c1e']];
const BLOCK: Fill = [[0, '#3a3d40'], [1, '#2a2c2f']];
const DARK = '#0b0c0d';
const EDGE = '#0a0b0c';
const SHEEN = '#4b4f53';
const WHITE = '#e8eaeb';
const GREEN = '#39d353';

/** Push-in terminals with their middle at cx: the round wire hole outside, the release slot inside. */
function pushRow(f: Face, cx: number, edge: number, dir: 1 | -1, n: number, pitch: number, tall: number) {
  const half = (n * pitch) / 2 + 0.5;
  const [a, b] = [edge, edge + dir * tall];
  f.rect(cx - half, Math.min(a, b), cx + half, Math.max(a, b), BLOCK, { r: 0.6, edge: EDGE });
  for (const i of seq(n)) {
    const x = cx + (i - (n - 1) / 2) * pitch;
    f.disc(x, edge + dir * tall * 0.3, pitch * 0.38, DARK, SHEEN);
    const y = edge + dir * tall * 0.74;
    f.rect(x - pitch * 0.3, y - tall * 0.15, x + pitch * 0.3, y + tall * 0.15, DARK, { r: 0.3, edge: SHEEN });
  }
}

/** Screw terminals with their middle at cx, the screws at height y. */
function screwRow(f: Face, cx: number, y: number, edge: number, n: number, pitch: number) {
  const half = (n * pitch) / 2 + 0.6;
  const inner = y + Math.sign(y - edge) * 4.4;
  f.rect(cx - half, Math.min(edge, inner), cx + half, Math.max(edge, inner), BLOCK, { r: 0.5, edge: EDGE });
  for (const i of seq(n)) {
    const x = cx + (i - (n - 1) / 2) * pitch;
    if (i) f.line(EDGE, 0.5, x - pitch / 2, edge, x - pitch / 2, inner);
    f.screw(x, y, pitch * 0.34, pitch * 0.43);
  }
}

/** White bar with its name cut out of it. */
function bar(f: Face, x1: number, x2: number, y: number, s: string) {
  f.rect(x1, y, x2, y + 1.9, WHITE, { r: 0.2, edge: '#b9bdc0' });
  f.text({ x: (x1 + x2) / 2, y: y + 1.55, s, h: 1.6, a: 'c', bold: true }, '#1a1c1e');
}

/** Marks between the terminals and the bar: a bracket under the terminals of one potential. */
function marks(f: Face, cx: number, y: number, pitch: number, groups: [number, string][]) {
  const n = groups.reduce((s, [k]) => s + k, 0);
  let i = 0;
  for (const [k, s] of groups) {
    const x1 = cx + (i - (n - 1) / 2) * pitch;
    const x2 = x1 + (k - 1) * pitch;
    const m = (x1 + x2) / 2;
    if (k > 1) for (const [a, b] of [[x1, m - 1.6], [m + 1.6, x2]]) f.line(WHITE, 0.2, a, y - 0.6, b, y - 0.6);
    f.text({ x: m, y, s, h: 1.8, a: 'c', bold: true }, WHITE);
    i += k;
  }
}

function lamp(f: Face, x: number, y: number, s: string, color: string, left = false) {
  f.rect(x - 1, y, x + 1, y + 1.3, color, { r: 0.2, edge: '#6a6f73' });
  if (left) f.text({ x: x - 1.6, y: y + 1.2, s, h: 1.5, a: 'r' }, WHITE);
  else f.text({ x, y: y - 0.5, s, h: 1.5, a: 'c' }, WHITE);
}

/** Voltage adjuster: a small cross-head pot in a ring. */
function adjuster(f: Face, x: number, y: number) {
  f.text({ x, y: y - 2.7, s: 'V.ADJ', h: 1.5, a: 'c' }, WHITE);
  f.disc(x, y, 2.1, '#3a3d40', WHITE);
  f.screw(x, y, 1.3);
}

function qr(f: Face, x: number, y: number, size: number) {
  f.rect(x, y, x + size, y + size, WHITE, { edge: '#9aa0a4' });
  const u = size / 7;
  for (const [i, j] of [[0, 0], [5, 0], [0, 5], [3, 1], [3, 3], [5, 3], [4, 5], [2, 4], [6, 6], [1, 3]]) f.tint(x + i * u + u * 0.2, y + j * u + u * 0.2, x + (i + 1.6) * u - u * 0.4, y + (j + 1.6) * u - u * 0.4, '#1a1c1e');
}

/** Small terminal block of the signal outputs, 2 across and 3 down. */
function signal(f: Face, x: number, y: number) {
  f.text({ x: x + 3, y: y - 0.7, s: 'SIGNAL', h: 1.3, a: 'c' }, WHITE);
  f.rect(x, y, x + 6, y + 8.4, BLOCK, { r: 0.3, edge: SHEEN });
  for (const j of seq(3)) {
    f.disc(x + 4.3, y + 1.6 + j * 2.6, 0.95, DARK, SHEEN);
    f.rect(x + 1, y + 0.8 + j * 2.6, x + 2.4, y + 2.4 + j * 2.6, DARK, { edge: SHEEN });
  }
}

/** Ethernet socket of the S8VK-X. */
function rj45(f: Face, x: number, y: number) {
  f.rect(x, y, x + 13, y + 11, '#d9cdb4', { r: 0.4, edge: '#8a8271' });
  f.poly([x + 2, y + 1.6, x + 11, y + 1.6, x + 11, y + 7.4, x + 9, y + 7.4, x + 9, y + 9.2, x + 4, y + 9.2, x + 4, y + 7.4, x + 2, y + 7.4], '#2a2622', '#5a5347');
  for (const i of seq(8)) f.line('#c9a84a', 0.35, x + 3 + i, y + 1.8, x + 3 + i, y + 3.8);
}

function draw(f: Face, d: OmronSupply) {
  const { w, h } = d;
  const cx = w / 2;
  const tall = h > 100;
  const wide = d.series.startsWith('W');
  f.rect(0.2, 0.2, w - 0.2, h - 0.2, BODY, { r: 1, edge: EDGE });
  // Brushed front.
  for (const i of seq(Math.floor((w - 4) / 1.7))) f.tint(2 + i * 1.7, 3, 2.5 + i * 1.7, h - 3, 'rgba(255,255,255,0.035)');
  // Edges of the cover and the recesses in the sides.
  const [r1, r2] = [h * 0.31, h * 0.7];
  for (const [x, s] of [[0.2, 1], [w - 0.2, -1]] as const) {
    f.poly([x, r1, x + s * 2.2, r1 + 3.5, x + s * 2.2, r2 - 3.5, x, r2], '#33363a', EDGE);
    f.line(SHEEN, 0.25, x + s * 2.2, r1 + 3.5, x + s * 2.2, r2 - 3.5);
  }

  // Terminals.
  const pitch = d.pushIn ? (wide ? 7 : tall ? 6.6 : 5.4) : tall ? 6.35 : 5;
  const block = d.pushIn ? (wide ? 17 : tall ? 15 : 12) : tall ? 14.6 : 11.7;
  const n = d.threePhase ? 4 : d.pushIn ? 5 : 3;
  const low = d.pushIn ? (wide ? 6.4 : pitch) : tall ? 6.35 : 7.62;
  if (d.pushIn) {
    pushRow(f, cx, 0.4, 1, 5, pitch, block - 0.4);
    pushRow(f, cx, h - 0.4, -1, n, low, (wide ? 12 : block) - 0.4);
  } else {
    if (tall) for (const y of [5.6, h - 5.6]) f.line(SHEEN, 0.3, 0.3, y, w - 0.3, y);
    const y = tall ? 10.2 : 7.3;
    screwRow(f, cx, y, 0.4, 5, pitch);
    screwRow(f, cx, h - y, h - 0.4, n, low);
  }
  // Air slots in the corners beside the terminals.
  const side = cx - (5 * pitch) / 2 - 2.5;
  if (side > 4) for (const i of seq(Math.floor((side - 1) / 2.2))) for (const s of [-1, 1]) {
    const x = cx + s * (cx - 2.4 - i * 2.2);
    f.line(DARK, 0.8, x, 1.4, x, 4);
    f.line(DARK, 0.8, x, h - 4, x, h - 1.4);
  }
  const bottom = h - (wide ? 12 : block);

  // Lettering of the terminals.
  const half = Math.min((5 * pitch) / 2 + 1, cx - 2);
  let y = block + 2.4;
  marks(f, cx, y, pitch, [[2, '+'], [3, '-']]);
  y += 2.2;
  f.text({ x: cx, y, s: `DC24V ${d.amps}A`, h: 1.6, a: 'c' }, WHITE);
  y += 0.7;
  bar(f, cx - half, cx + half, y, 'OUTPUT');
  y += 1.9;
  const lowHalf = Math.min((n * low) / 2 + 1, cx - 2);
  const mains = d.series === 'WA' ? '3AC 200-240V' : d.threePhase ? '3AC 380-480V' : 'AC100-240V';
  marks(f, cx, bottom - 1, low, d.threePhase ? [[1, 'L1'], [1, 'L2'], [1, 'L3'], [1, 'PE']] : d.pushIn ? [[2, 'L'], [2, 'N'], [1, 'PE']] : [[1, 'L'], [1, 'N'], [1, 'PE']]);
  f.text({ x: cx, y: bottom - 3.6, s: `${mains} 50/60Hz`, h: fit(`${mains} 50/60Hz`, 2 * lowHalf + 2, 1.6), a: 'c' }, WHITE);
  bar(f, cx - lowHalf, cx + lowHalf, bottom - 7.4, 'INPUT');

  // Name.
  const name = wide ? 4.4 : 3.6;
  f.text({ x: name, y: y + 2.6, s: 'OMRON', h: 1.9, bold: true }, WHITE);
  f.text({ x: name, y: y + 5.2, s: d.order, h: fit(d.order, w - 7.5, 2.5), bold: true }, WHITE);
  f.text({ x: name, y: y + 7.2, s: 'POWER SUPPLY', h: 1.5 }, WHITE);
  y += 8;

  const right = w - (w < 36 ? 6.2 : 7);
  if (d.series === 'X') {
    qr(f, 3.6, y + 1, 5);
    const gap = tall ? 7 : 0;
    lamp(f, right, y + 2.2, 'DC ON', GREEN);
    lamp(f, right, y + 5.9, 'ALM', '#6b2a24');
    const shown = cx - (tall ? 1.5 : 1);
    if (d.display) {
      f.rect(shown - 7, y + 1.4 + gap * 1.4, shown + 7, y + 9 + gap * 1.4, '#08090a', { r: 0.5, edge: SHEEN });
      digits(f, '24.0', shown - 5.2, y + 2.8 + gap * 1.4, 0.56, 3.5, '#f4f7f8');
    }
    adjuster(f, right, y + 13 + gap);
    const key = y + 12.4 + gap * 2;
    f.rect(shown - 2, key, shown + 2, key + 2, '#3a3d40', { r: 0.8, edge: '#7d8388' });
    f.text({ x: shown, y: key + 3.9, s: d.display ? 'SELECT' : 'RESET', h: 1.3, a: 'c' }, WHITE);
    const jack = bottom - 20.4 - gap * 1.6;
    rj45(f, cx - 5, jack);
    for (const [i, s] of ['MS', 'NS'].entries()) lamp(f, cx - 7.2, jack + 3 + i * 3.4, s, GREEN, true);
    return;
  }

  // The slot in the middle.
  const [s1, s2] = d.pushIn && !tall ? [y + 2, h * 0.68] : tall ? [Math.max(y + 1, h * 0.27), h * 0.72] : [y + 1, h * 0.68];
  const slot = (x: number, a: number, b: number) => {
    f.rect(x - 0.9, a, x + 0.9, b, '#0e0f10', { r: 0.9, edge: SHEEN });
    f.line('#8d9397', 0.3, x - 0.3, a + 1, x - 0.3, b - 1);
  };
  if (wide) {
    slot(cx, h * 0.36, h * 0.62);
    qr(f, 4.4, y + 1.6, 6);
    signal(f, w - 11, y + 2.5);
    lamp(f, w - 5.4, y + 13, '>100%', '#5b4a1c', true);
    lamp(f, w - 5.4, y + 16.4, 'DC OK', GREEN, true);
    adjuster(f, w - 8, y + 23.5);
    f.rect(4.4, h * 0.67, 6.4, h * 0.67 + 1.3, GREEN, { r: 0.2, edge: '#6a6f73' });
    f.text({ x: 7.2, y: h * 0.67 + 1.25, s: 'INPUT OK', h: 1.5 }, WHITE);
  } else if (d.series === 'S' && tall) {
    // S8VK-S24024: signal block below the name, lamp and adjuster below it.
    qr(f, 3.6, y + 1.4, 5);
    signal(f, w - 11.5, y + 3);
    slot(cx - 2, y + 15, h * 0.7);
    lamp(f, right, y + 16, 'DC ON', GREEN);
    adjuster(f, right, y + 23);
  } else {
    slot(cx, s1, s2);
    if (d.series === 'S') qr(f, 3.4, y + 1.4, 5);
    lamp(f, right, y + 3, 'DC ON', GREEN);
    adjuster(f, right, y + 10.4);
  }
}

/** Line drawing of the supply's front. */
export function omronGraphic(d: OmronSupply): PartGraphic {
  const f = new LineFace();
  draw(f, d);
  const { lines, arcs, texts } = f.pen;
  return { w: d.w, h: d.h, src: 'builtin', lines, arcs, texts };
}

/** Shaded front on a canvas scaled to mm; texts under `minSize` mm are left out. */
export function paintOmron(c: Ctx, d: OmronSupply, minSize: number): void {
  draw(new PaintFace(c, minSize), d);
}
