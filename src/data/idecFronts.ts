import type { PartGraphic } from '../types';
import { fit, LineFace, PaintFace, seq, type Ctx, type Face, type Fill } from './frontDraw';
import type { IdecRelay } from './idecParts';

/**
 * Front view of an IDEC RU relay in its slim DIN rail socket, from the photos and drawings of the
 * maker's catalogue, positions in mm from the top-left corner, y down. Black socket with two rows
 * of M3 screws above and below; the relay (21 × 27.5) in clear yellow plastic between them.
 */

const SOCKET: Fill = [[0, '#3c3f42'], [0.5, '#2c2f31'], [1, '#232527']];
const STEP: Fill = [[0, '#34373a'], [1, '#26282b']];
const EDGE = '#0d0e0f';
const PALE = '#d5dadd';
const CASE: Fill = [[0, '#f0dc4a'], [0.45, '#e9cf3d'], [1, '#cfae35']];
const PLATE: Fill = [[0, '#ffb629'], [1, '#f49d10']];
const PRINT = '#1f3f74';

const ROWS = [4.8, 13.2, 56.3, 64.7];

/** Terminals of the sockets, [number, column] row by row; columns counted from the left. */
const TERMINALS: Record<IdecRelay['base'], { columns: number[]; rows: [string, number][][] }> = {
  RU2S: {
    columns: [4.2, 11, 17.8],
    rows: [[['4', 1], ['1', 2]], [['8', 0], ['5', 2]], [['12', 0], ['9', 2]], [['14', 0], ['13', 1]]],
  },
  RU4S: {
    columns: [4.1, 11, 18, 24.9],
    rows: [
      [['3', 1], ['2', 2], ['1', 3]],
      [['8', 0], ['7', 1], ['6', 2], ['5', 3]],
      [['12', 0], ['11', 1], ['10', 2], ['9', 3]],
      [['4', 0], ['14', 1], ['13', 2]],
    ],
  },
};

function draw(f: Face, d: IdecRelay) {
  const { w, h } = d;
  const t = TERMINALS[d.base];
  const last = t.columns.length - 1;
  f.rect(0.2, 0.2, w - 0.2, h - 0.2, SOCKET, { r: 0.8, edge: EDGE });
  // The outer rows lie lower than the inner ones.
  f.tint(0.4, 0.4, w - 0.4, 8.9, STEP, 0.6);
  f.tint(0.4, h - 8.9, w - 0.4, h - 0.4, STEP, 0.6);
  for (const y of [9, 17.6, h - 17.6, h - 9]) f.line(EDGE, 0.35, 0.3, y, w - 0.3, y);
  // Fixing holes in two opposite corners.
  f.disc(t.columns[0], ROWS[0], 2.1, '#101112', '#5a5f63');
  f.disc(t.columns[last], ROWS[3], 2.1, '#101112', '#5a5f63');
  t.rows.forEach((row, r) => {
    for (const [name, c] of row) {
      const [x, y] = [t.columns[c], ROWS[r]];
      f.rect(x - 3, y - 2.9, x + 3, y + 2.9, '#17191a', { r: 0.4, edge: '#4a4e52' });
      f.screw(x, y, 2.3);
      f.text({ x, y: r < 2 ? y + 4.2 : y - 3.1, s: name, h: 1.5, a: 'c' }, PALE);
    }
  });

  // The relay, 21 × 27.5.
  const x = w / 2 - 10.5;
  const y = h / 2 - 13.75;
  f.rect(x, y, x + 21, y + 27.5, CASE, { r: 1, edge: '#8a7420' });
  f.tint(x + 0.8, y + 0.7, x + 20.2, y + 1.6, 'rgba(255,255,255,0.45)', 0.4);
  // Windows showing the position of the contacts.
  f.rect(x + 1.2, y + 6.4, x + 19.8, y + 9.8, '#e8c53c', { r: 0.3, edge: '#a88c22' });
  for (const i of seq(5)) f.rect(x + 2.2 + i * 3.7, y + 7.1, x + 4 + i * 3.7, y + 9, '#3a2a1a', { edge: '#8a5a20' });
  if (d.lever) {
    const [fill, edge]: [Fill, string] = d.ac ? [[[0, '#ff7a3d'], [1, '#e2541a']], '#9a3409'] : [[[0, '#1f9a78'], [1, '#0f7459']], '#084a38'];
    f.rect(x + 5.6, y + 0.8, x + 15.4, y + 6, fill, { r: 0.6, edge });
    f.poly([x + 9, y + 4.4, x + 12, y + 4.4, x + 10.5, y + 2], fill, edge);
  } else {
    f.rect(x + 2, y + 2, x + 19, y + 5.2, d.ac ? '#e9542a' : '#1f5fae', { r: 0.4, edge: d.ac ? '#9a3409' : '#123a6c' });
  }
  f.rect(x + 0.3, y + 10.4, x + 20.7, y + 15.5, PLATE, { r: 0.3, edge: '#b06c00' });
  f.text({ x: x + 1.6, y: y + 18.7, s: d.order, h: fit(d.order, 17.8, 2.9), bold: true }, PRINT);
  f.text({ x: x + 1.6, y: y + 21.9, s: d.volts, h: fit(d.volts, 11, 2.3), bold: true }, PRINT);
  // Indicator lamp.
  f.rect(x + 14.6, y + 20.4, x + 16.2, y + 21.8, '#57e07a', { r: 0.3, edge: '#5a6a2a' });
  f.text({ x: x + 19.6, y: y + 25.7, s: 'IDEC', h: 2.9, a: 'r', bold: true }, PRINT);
  f.text({ x: x + 1.6, y: y + 25.5, s: `${d.amps}A 250VAC`, h: 1.7 }, PRINT);
}

/** Line drawing of the relay in its socket. */
export function idecGraphic(d: IdecRelay): PartGraphic {
  const f = new LineFace();
  draw(f, d);
  const { lines, arcs, texts } = f.pen;
  return { w: d.w, h: d.h, src: 'builtin', lines, arcs, texts };
}

/** Shaded front on a canvas scaled to mm; texts under `minSize` mm are left out. */
export function paintIdec(c: Ctx, d: IdecRelay, minSize: number): void {
  draw(new PaintFace(c, minSize), d);
}
