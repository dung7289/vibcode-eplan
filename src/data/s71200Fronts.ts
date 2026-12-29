import type { PartConnection, PartGraphic } from '../types';
import type { LedGroup, Plug, S7Module } from './s71200Parts';

/**
 * Front views of the S7-1200 modules, drawn from the measurements of Siemens' EPLAN macros,
 * CAD drawings and product photos (positions in mm from the top-left corner, y down):
 * - s71200Graphic: line drawing with the doors open, terminals and pin names visible, as the
 *   EPLAN macros show the modules (technical look, PDF, DXF);
 * - paintS71200: shaded front with the doors closed, as in the photos (look "Thực tế").
 */

type Anchor = 'l' | 'c' | 'r';
interface Mark {
  x: number;
  y: number;
  s: string;
  /** Font size (mm). */
  h: number;
  r?: number;
  a?: Anchor;
  bold?: boolean;
}
/** What is printed on the front: LED windows, brackets and texts, the same in both looks. */
interface Marks {
  /** Left, top corner of the LED windows. */
  leds: [number, number][];
  lines: number[][];
  texts: Mark[];
}

const LED = 1.5;
/** Bars that hold the doors of a classic module, upper and lower. */
const BAR = { up: [34, 39.1], lo: [60.9, 66] } as const;
const BAR2 = { up: [31.6, 36.4], lo: [88.6, 93.4] } as const;
const SMALL = 1.9;
const NAME = 2.4;

/** Width of a text in Arial (fraction of the font size), close enough to centre labels. */
export function textWidth(s: string, h: number): number {
  let w = 0;
  for (const c of s) {
    if (/[.,:/ I]/.test(c)) w += 0.278;
    else if (/[-()]/.test(c)) w += 0.333;
    else if (/[0-9a-z+]/.test(c)) w += 0.556;
    else if (/[MW]/.test(c)) w += 0.84;
    else w += 0.69;
  }
  return w * h;
}

/** Left edge of the signal board cover of a classic CPU. */
export function boardX(cpu: Pick<S7Module, 'w'>): number {
  return cpu.w <= 110 ? 15 : cpu.w <= 130 ? 33 : 42;
}

// ---- marks --------------------------------------------------------------------------------

/** One LED bracket: line under (upper bar) or over (lower bar) the digits, and its name. */
function bracket(k: Marks, g: LedGroup | undefined, x: number, width: number, upper: boolean) {
  if (!g) return;
  if (upper) k.lines.push([x, 40, x, 42.8, x + width, 42.8, x + width, 40]);
  else k.lines.push([x, 60, x, 57.2, x + width, 57.2, x + width, 60]);
  g.digits.forEach((d, i) => k.texts.push({ x: x + 1.55 + 3 * i, y: upper ? 42 : 59.6, s: d, h: SMALL, a: 'c' }));
  k.texts.push({ x, y: upper ? 45.2 : 56.4, s: g.label, h: SMALL });
}

function classicMarks(m: S7Module): Marks {
  const k: Marks = { leds: [], lines: [], texts: [] };
  const [uy, ly] = [36.3, 62.3];
  const nameAt = (x: number) => {
    k.texts.push({ x, y: 49.9, s: m.name, h: NAME, a: 'r' }, { x, y: 52.9, s: m.sub, h: NAME, a: 'r' });
  };
  const groups = (starts: number[], widths: number[]) => {
    starts.forEach((x, i) => {
      for (let l = 0; l < Math.round(widths[i] / 3); l++) k.leds.push([x + 0.8 + 3 * l, uy], [x + 0.8 + 3 * l, ly]);
      bracket(k, m.up[i], x, widths[i], true);
      bracket(k, m.lo[i], x, widths[i], false);
    });
  };
  if (m.family === 'cpu') {
    ['RUN / STOP', 'ERROR', 'MAINT'].forEach((s, i) => {
      k.leds.push([6.3 + 3 * i, uy]);
      k.texts.push({ x: 7.7 + 3 * i, y: 40.4, s, h: SMALL, r: -90, a: 'r' });
    });
    // Two bytes: 8 + 6 LEDs, else one bracket of 8, flush right.
    if (m.up.length > 1) groups([m.w - 49.5, m.w - 22.5], [24, 18]);
    else groups([m.w - 29.5], [24]);
    nameAt(m.w - 6);
    return k;
  }
  k.leds.push([6.2, uy]);
  k.texts.push({ x: 7.9, y: 40.4, s: 'DIAG', h: SMALL, r: -90, a: 'r' });
  if (m.family === 'sm') {
    if (m.w > 45) groups(m.up.length > 1 ? [13.5, 40.5] : [13.5], [24, 24]);
    else groups([15.5], [24]);
    nameAt(m.w - 5);
  } else {
    nameAt(m.w - 4.5);
  }
  return k;
}

/** Vertical LED column of a G2 module: digits on one side, the name beside the first LED. */
function column(k: Marks, g: LedGroup | undefined, x: number, y: number, pitch: number, digits: 'l' | 'r', name: string | undefined) {
  if (!g) return;
  g.digits.forEach((d, i) => {
    k.leds.push([x, y + pitch * i]);
    k.texts.push({ x: digits === 'l' ? x - 1.1 : x + 2.9, y: y + pitch * i + 1.45, s: d.replace('.', ''), h: 1.8, a: digits === 'l' ? 'r' : 'l' });
  });
  if (name) k.texts.push({ x: digits === 'l' ? x - 4.1 : x - 1.1, y: y + 1.45, s: name, h: 1.8, a: 'r' });
}

function g2Marks(m: S7Module): Marks {
  const k: Marks = { leds: [], lines: [], texts: [] };
  if (m.family === 'cpu2') {
    const status: [string, number][] = [
      ['RUN / STOP', 39.7],
      ['ERROR', 44.2],
      ['MAINT', 46.5],
    ];
    for (const [s, y] of status) {
      k.leds.push([6.6, y]);
      k.texts.push({ x: 9.2, y: y + 1.5, s, h: 1.8 });
    }
    // Byte b sits right of byte a, its digits on the right.
    const wide = m.up.length > 1;
    const bottom = (n: number, y: number) => y + 2.3 * n;
    ([[m.up, 44.4], [m.lo, 64.6]] as const).forEach(([gs, y]) => {
      column(k, gs[0], 31.2, y, 2.3, 'l', gs[0]?.label);
      if (wide) {
        column(k, gs[1], 34.9, y, 2.3, 'r', undefined);
        k.texts.push({ x: 40.4, y: y + 1.45, s: gs[1].label.slice(-1), h: 1.8 });
      }
      const end = bottom(gs[0].digits.length, y);
      k.lines.push([30, y - 0.5, 27.6, y - 0.5, 27.6, end, 30, end]);
      if (wide) k.lines.push([37.4, y - 0.5, 39.8, y - 0.5, 39.8, end, 37.4, end]);
    });
    k.texts.push({ x: 16, y: 85.5, s: m.name, h: 2.1 }, { x: 16, y: 88, s: m.sub, h: 2.1 });
    return k;
  }
  const sm = m.family === 'sm2';
  const x = sm ? 14.2 : 7.2;
  const [diag, first, second, pitch] = sm ? [40.6, 45, 66, 2.35] : [9.4, 14, 33.9, 2.2];
  k.leds.push([x, diag]);
  k.texts.push({ x: x - 1.1, y: diag + 1.45, s: 'DIAG', h: 1.8, a: 'r' });
  // The boards have no room for the byte letter.
  const short = (g: LedGroup | undefined) => (sm ? g?.label : g?.label.split(' ')[0]);
  column(k, m.up[0], x, first, pitch, 'r', short(m.up[0]));
  column(k, m.lo[0], x, second, pitch, 'r', short(m.lo[0]));
  // Only the kind is printed at the bottom ("DC", "RLY"), as on the real ones.
  k.texts.push({ x: m.w / 2, y: sm ? 87.3 : 55, s: m.sub, h: 2.1, a: 'c' });
  return k;
}

/** Classic signal / communication board: LEDs on two bars, plug with 6 screws at the bottom. */
function boardMarks(m: S7Module): Marks {
  const k: Marks = { leds: [], lines: [], texts: [] };
  const plug = m.plugs[0];
  const info = m.description.split(', ').slice(1).join(' ');
  k.texts.push({ x: 2, y: 3.9, s: `${m.name} ${m.sub}`, h: 2.2 }, { x: 2, y: 6.8, s: m.sub === info ? m.order : info, h: 1.8 });
  if (m.sub !== info) k.texts.push({ x: 2, y: 9.6, s: m.order, h: 1.8 });
  for (let i = 0; i < 4; i++) k.leds.push([21.1 + 3 * i, 13], [21.1 + 3 * i, 39.2]);
  if (m.name === 'CB 1241') {
    k.texts.push({ x: 22.6, y: 37, s: 'TxD', h: 1.7, r: -90 }, { x: 25.6, y: 37, s: 'RxD', h: 1.7, r: -90 });
  }
  const g = (gr: LedGroup | undefined, upper: boolean) => {
    if (!gr) return;
    const [x, x2] = [20.3, 32.3];
    const y = upper ? 17 : 37;
    const dy = upper ? 2.8 : -2.8;
    k.lines.push([x, y, x, y + dy, x2, y + dy, x2, y]);
    gr.digits.forEach((d, i) => k.texts.push({ x: x + 1.55 + 3 * i, y: upper ? 19.1 : 36.6, s: d.replace('.', ''), h: 1.8, a: 'c' }));
    k.texts.push({ x, y: upper ? 22 : 33.4, s: gr.label, h: 1.8 });
  };
  g(m.up[0], true);
  g(m.lo[0], false);
  // Pin names written up over the plug.
  k.lines.push([11.4, 47.4, 11.4, 45.7, 32.8, 45.7, 32.8, 47.4]);
  k.texts.push({ x: 11.4, y: 45, s: plug.id + (m.name === 'CB 1241' ? ':RS485' : ''), h: 1.8 });
  plug.pins.forEach((c, i) => k.texts.push({ x: 14 + 3.5 * i, y: 50.6, s: pinText(c, true), h: 1.6, r: -90 }));
  return k;
}

function marksOf(m: S7Module): Marks {
  if (m.family === 'sb') return boardMarks(m);
  return m.family.endsWith('2') ? g2Marks(m) : classicMarks(m);
}

/** Pin name as printed next to the terminal: "DI a.0" → ".0", "L+ OUT" → "L+". */
function pinText(c: PartConnection, long = false): string {
  const t = c.text ?? '';
  if (t === 'n.c.') return '';
  if (long) return t.replace(/\b[a-z]\./, '.').replace(/^(D[IQ]) \./, '$1.');
  return t
    .replace(/^D[IQ] [a-z]/, '')
    .replace(/^A[IQ] /, '')
    .replace(/^(\d) /, '$1')
    .replace(' OUT', '');
}

// ---- open front (line drawing) ------------------------------------------------------------

class Pen {
  lines: number[][] = [];
  arcs: number[][] = [];
  texts: PartGraphic['texts'] = [];
  line(...p: number[]) {
    this.lines.push(p.map(round));
  }
  rect(x1: number, y1: number, x2: number, y2: number) {
    this.line(x1, y1, x2, y1, x2, y2, x1, y2, x1, y1);
  }
  circle(x: number, y: number, r: number) {
    this.arcs.push([round(x), round(y), r, 0, 360]);
  }
  text(t: Mark) {
    if (!t.s) return;
    const w = textWidth(t.s, t.h) * (t.a === 'c' ? 0.5 : t.a === 'r' ? 1 : 0);
    const a = ((t.r ?? 0) * Math.PI) / 180;
    this.texts.push({ x: round(t.x - w * Math.cos(a)), y: round(t.y - w * Math.sin(a)), s: t.s, h: t.h, ...(t.r ? { r: t.r } : {}) });
  }
  marks(k: Marks) {
    for (const [x, y] of k.leds) this.rect(x, y, x + LED, y + LED);
    for (const l of k.lines) this.line(...l);
    for (const t of k.texts) this.text(t);
  }
}
const round = (v: number) => Math.round(v * 100) / 100;

const PITCH = 4;

/** Row of screw terminals: block outline, screws, pin names, a line over each I/O byte. */
function screwRow(p: Pen, plug: Plug, x0: number, y: number, block: [number, number], labelY: number, top: boolean) {
  const last = x0 + PITCH * (plug.pins.length - 1);
  p.rect(x0 - 2.5, block[0], last + 2.5, block[1]);
  plug.pins.forEach((c, i) => {
    const x = x0 + PITCH * i;
    p.circle(x, y, 1.8);
    p.line(x - 1.2, y - 1.2, x + 1.2, y + 1.2);
    p.text({ x, y: labelY, s: pinText(c), h: 1.7, a: 'c' });
  });
  // One line per run of the same signal ("DI a"), with its name at the end.
  const kind = (c: PartConnection) => /^(?:D[IQ] [a-z]|A[IQ])(?=[. ])/.exec(c.text ?? '')?.[0];
  for (let i = 0; i < plug.pins.length; ) {
    const name = kind(plug.pins[i]);
    let j = i + 1;
    while (j < plug.pins.length && kind(plug.pins[j]) === name) j++;
    if (name && j - i > 1) {
      const ly = top ? labelY + 0.5 : labelY - 1.8;
      p.line(x0 + PITCH * i - 1.6, ly, x0 + PITCH * (j - 1) + 1.6, ly);
    }
    i = j;
  }
  p.text({ x: x0 - 3.2, y: y + 0.7, s: plug.id, h: SMALL, a: 'r' });
}

/** Housing of a classic module with the doors taken off. */
function classicBody(p: Pen, w: number, gap?: [number, number]) {
  for (const [a, b] of [BAR.up, BAR.lo]) {
    for (const y of [a, b]) {
      if (gap) {
        p.line(0, y, gap[0], y);
        p.line(gap[1], y, w, y);
      } else p.line(0, y, w, y);
    }
    p.line(2.2, a, 2.2, b);
    p.line(w - 2.2, a, w - 2.2, b);
  }
  p.line(0, 33, 0, 40.4, 2.2, 40.4, 2.2, 59.6, 0, 59.6, 0, 67, 2.2, 67, 2.2, 93.4, 0.6, 93.4, 0.6, 100, w - 0.6, 100, w - 0.6, 93.4, w - 2.2, 93.4, w - 2.2, 67, w, 67, w, 59.6, w - 2.2, 59.6, w - 2.2, 40.4, w, 40.4, w, 33, w - 2.2, 33, w - 2.2, 6.6, w - 0.6, 6.6, w - 0.6, 0, 0.6, 0, 0.6, 6.6, 2.2, 6.6, 2.2, 33, 0, 33);
}

function openCpu(p: Pen, m: S7Module) {
  const bx = boardX(m);
  classicBody(p, m.w, [bx + 0.6, bx + 38.6]);
  p.rect(bx + 0.6, 22.3, bx + 38.6, 75.6);
  p.rect(bx + 1.2, 22.9, bx + 38, 75);
  // Plugs on top, one after the other; the output plug flush right at the bottom.
  let x = 10.7;
  for (const plug of m.plugs.filter((q) => q.side === 'top')) {
    screwRow(p, plug, x, 7.8, [1.2, 12.9], 15.8, true);
    x += PITCH * (plug.pins.length - 1) + 6;
  }
  // The plug names of the top row would run into the plug before: under the pin names.
  const names = p.texts.filter((t) => /^X1[0-3]$/.test(t.s));
  names.forEach((t) => {
    t.x = round(t.x + textWidth(t.s, t.h) + 1.4);
    t.y = 18.6;
  });
  const out = m.plugs.find((q) => q.side === 'bottom')!;
  screwRow(p, out, m.w - 5.5 - PITCH * (out.pins.length - 1), 92.2, [87.1, 98.8], 85.8, false);
  // Memory card slot.
  p.rect(m.w - 7.9, 19.5, m.w - 5.1, 32.8);
  p.text({ x: m.w - 8.8, y: 32, s: 'MC', h: SMALL, a: 'r' });
  p.text({ x: m.w - 8.8, y: 29, s: 'X50', h: SMALL, a: 'r' });
  // PROFINET.
  ['LINK', 'Rx/Tx'].forEach((s, i) => {
    p.rect(6.2, 68.7 + 4.4 * i, 7.8, 70.3 + 4.4 * i);
    p.text({ x: 8.6, y: 70.3 + 4.4 * i, s, h: SMALL });
  });
  const ports = m.ports ?? 1;
  const px2 = Math.min(26.5 + 15 * (ports - 1), m.w - 5.5 - PITCH * (out.pins.length - 1) - 9);
  p.rect(3, 79.7, px2, 87.5);
  p.text({ x: 3.6, y: 78.6, s: ports > 1 ? 'X1 P1  P2' : 'X1 P1', h: SMALL });
  p.text({ x: 4.2, y: 83, s: 'PROFINET (LAN)', h: SMALL });
  p.text({ x: 4.2, y: 86.2, s: 'MAC ADDRESS', h: SMALL });
  for (let i = 0; i < ports; i++) {
    const a = 3 + i * 17;
    p.line(a, 100, a, 95, a + 2.5, 95, a + 2.5, 92.6, a + 13, 92.6, a + 13, 95, a + 15.5, 95, a + 15.5, 100);
  }
}

function openSm(p: Pen, m: S7Module) {
  classicBody(p, m.w);
  // Slider of the bus connector.
  p.rect(9, 46.8, 23, 53.3);
  p.line(15.1, 46.8, 15.1, 53.3);
  p.line(16.1, 46.8, 16.1, 53.3);
  p.rect(19.6, 47, 22.6, 53);
  p.rect(20.6, 48, 21.6, 52);
  const x0 = m.w > 45 ? 18.5 : 13.5;
  const top = m.plugs.filter((q) => q.side === 'top');
  const bottom = m.plugs.filter((q) => q.side === 'bottom').reverse();
  // [0] is the row at the edge of the module, [1] the one nearer the middle.
  const two = top.length > 1;
  top.forEach((q, i) => screwRow(p, q, x0 + 2 * i, i ? 21.4 : 7.5, i ? [14, 26.6] : [2.1, 14], (two ? 29.2 : 17.4) + (i ? 3.2 : 0), true));
  const twoB = bottom.length > 1;
  bottom.forEach((q, i) => screwRow(p, q, x0 + 2 * i, i ? 78.6 : 92.5, i ? [73.4, 86] : [86, 97.9], (twoB ? 72.6 : 84.4) - (i ? 3.2 : 0), false));
}

/** 9-pin D-sub, `female` with holes. */
function dsub(p: Pen, cx: number, cy: number, female: boolean) {
  p.line(cx - 4.4, cy - 7.2, cx + 4.4, cy - 8.4, cx + 4.4, cy + 8.4, cx - 4.4, cy + 7.2, cx - 4.4, cy - 7.2);
  p.line(cx - 3.2, cy - 6, cx + 3.2, cy - 7, cx + 3.2, cy + 7, cx - 3.2, cy + 6, cx - 3.2, cy - 6);
  for (let i = 0; i < 9; i++) {
    const five = i < 5;
    p.circle(cx + (five ? 1.4 : -1.4), cy + (five ? (i - 2) * 2.3 : (i - 6.5) * 2.3), female ? 0.55 : 0.4);
  }
  for (const y of [cy - 10.55, cy + 10.55]) {
    p.circle(cx, y, 3);
    p.circle(cx, y, 1.4);
  }
}

function openCm(p: Pen, m: S7Module) {
  classicBody(p, m.w);
  ['TX', 'RX'].forEach((s, i) => {
    p.rect(6.2, 20.4 + 3 * i, 7.7, 21.9 + 3 * i);
    p.text({ x: 8.8, y: 21.9 + 3 * i, s, h: SMALL });
  });
  p.text({ x: 5, y: 69.2, s: `X30:${m.sub}`, h: SMALL });
  p.line(2.2, 71.6, m.w - 2.2, 71.6);
  dsub(p, 15, 85.2, m.sub !== 'RS232');
}

function openBoard(p: Pen) {
  p.line(0, 51, 0, 0, 38, 0, 38, 51, 0, 51);
  for (const y of [11, 16, 38, 43]) p.line(0, y, 38, y);
  p.rect(2, 44.2, 8, 50.2);
  p.rect(10.9, 51, 33.4, 61.8);
  p.line(10.9, 52.4, 33.4, 52.4);
  for (let i = 0; i < 6; i++) {
    const x = 13.4 + 3.5 * i;
    p.circle(x, 56.7, 1.5);
    p.line(x, 55.3, x, 58.1);
  }
}

/** Push-in plug with two rows of pins (pin 1 left / top, 2 beside it), names around it. */
function doublePlug(p: Pen, plug: Plug, x0: number, y0: number, names: 'above' | 'below') {
  const cols = plug.pins.length / 2;
  const x1 = x0 + 4.4;
  const pitch = 3.6;
  const w = pitch * (cols - 1) + 8.8;
  p.rect(x0, y0, x0 + w, y0 + 16.4);
  p.rect(x0 + 2.4, y0 + 1, x0 + w - 2.4, y0 + 15.4);
  plug.pins.forEach((c, i) => {
    const x = x1 + pitch * (i >> 1);
    const y = y0 + (i % 2 ? 10.8 : 3.2);
    p.rect(x - 1.3, y - 1, x + 1.3, y + 1.6);
    p.circle(x, y + (i % 2 ? 3 : -1.4), 0.9);
    const ly = names === 'below' ? y0 + 19.4 + 3 * (i % 2) : y0 - 4.4 + 3 * (i % 2);
    p.text({ x, y: ly, s: pinText(c).replace(/^\./, ''), h: 1.7, a: 'c' });
  });
  const sep = names === 'below' ? y0 + 20 : y0 - 3.8;
  p.line(x1 - 1.6, sep, x0 + w - 2.8, sep);
  // What each row is, on its left: "DI a", "DQ a-b"; the supply plug has in and out.
  for (const row of [0, 1]) {
    const bytes = [...new Set(plug.pins.filter((_, i) => i % 2 === row).map((c) => /^D[IQ] [a-z]/.exec(c.text ?? '')?.[0]).filter(Boolean))] as string[];
    const s = plug.id === 'X80' ? ['IN', 'OUT'][row] : bytes.length > 1 ? `${bytes[0]}-${bytes[1].slice(-1)}` : bytes[0];
    if (s) p.text({ x: x1 - 2.8, y: (names === 'below' ? y0 + 19.4 : y0 - 4.4) + 3 * row, s, h: 1.7, a: 'r' });
  }
  p.text({ x: x0 + w, y: names === 'below' ? y0 - 0.8 : y0 + 18.6, s: plug.id, h: SMALL, a: 'r' });
  return w;
}

function openCpu2(p: Pen, m: S7Module) {
  const { w, h } = m;
  p.line(1, 0, w - 1, 0, w, 1, w, 124, w - 1, h, 1, h, 0, 124, 0, 1, 1, 0);
  for (const [a, b] of [BAR2.up, BAR2.lo]) for (const y of [a, b]) p.line(0, y, w, y);
  p.line(1, 2, 1, BAR2.up[0]);
  p.line(1, BAR2.lo[1], 1, h - 2);
  for (const [a, b] of g2Slots(w)) p.rect(a, 30.4, b, 94.4);
  // Ethernet, lock and memory card, upper left.
  p.rect(7.8, 0.6, 13.6, 3.6);
  p.rect(7.8, 3.6, 13.6, 6.6);
  p.text({ x: 10.7, y: 2.9, s: 'P1R', h: 1.7, a: 'c' });
  p.text({ x: 10.7, y: 5.9, s: 'P2R', h: 1.7, a: 'c' });
  p.text({ x: 4.6, y: 3, s: 'X1', h: 1.7 });
  p.text({ x: 6.4, y: 9.8, s: 'PN(LAN)', h: 1.7 });
  p.text({ x: 6.4, y: 12.6, s: 'MAC ADD', h: 1.7 });
  p.rect(4.8, 16.4, 16.8, 28.4);
  p.line(18.6, 30, 18.6, 12, 20.6, 12, 20.6, 30);
  p.text({ x: 22.6, y: 3.6, s: 'LOCK', h: 1.7 });
  p.text({ x: 21.4, y: 7.6, s: 'X50', h: 1.7 });
  p.rect(21, 8.4, 25.4, 11.4);
  p.text({ x: 21.4, y: 10.7, s: 'MC', h: 1.7 });
  p.rect(26.8, 8, 30.4, 30);
  // NFC mark.
  for (const r of [1.4, 2.4, 3.4]) p.arcs.push([10, 62.6, r, 140, 220]);
  const [x10, x80, x11] = [plugOf(m, 'X10'), plugOf(m, 'X80'), plugOf(m, 'X11')];
  const width = (q: Plug) => 3.6 * (q.pins.length / 2 - 1) + 8.8;
  doublePlug(p, x10, w - 5.8 - width(x10), 4.2, 'below');
  doublePlug(p, x80, 8.2, 104.6, 'above');
  doublePlug(p, x11, w - 9 - width(x11), 104.6, 'above');
}

/** Signal board covers of a G2 CPU, left and right edge. */
function g2Slots(w: number): [number, number][] {
  return w > 70
    ? [
        [43, 58],
        [58.4, 73.4],
      ]
    : [
        [43, 58],
        [58, w],
      ];
}

const plugOf = (m: S7Module, id: string) => m.plugs.find((q) => q.id === id)!;

/** Plug standing upright: odd pins in the left column, even ones in the right. */
function uprightPlug(p: Pen, plug: Plug, cx: number, y0: number, pitch: number) {
  const rows = plug.pins.length / 2;
  p.rect(cx - 5.4, y0, cx + 5.4, y0 + pitch * rows + 1.4);
  plug.pins.forEach((c, i) => {
    const left = i % 2 === 0;
    const y = y0 + 0.7 + pitch * ((i >> 1) + 0.5);
    const x = cx + (left ? -2.4 : 2.4);
    p.rect(x - 1.3, y - 1.1, x + 1.3, y + 1.1);
    p.circle(x, y, 0.8);
    p.text({ x: cx + (left ? -6.2 : 6.2), y: y + 0.6, s: pinText(c), h: 1.7, a: left ? 'r' : 'l' });
  });
}

function openSm2(p: Pen, m: S7Module) {
  const { w, h } = m;
  p.line(1, 0, w - 1, 0, w, 1, w, h - 1, w - 1, h, 1, h, 0, h - 1, 0, 1, 1, 0);
  for (const [a, b] of [BAR2.up, BAR2.lo]) for (const y of [a, b]) p.line(0, y, w, y);
  const [a, b] = [plugOf(m, 'X10'), plugOf(m, 'X11')];
  const pitch = 3.4;
  uprightPlug(p, a, w / 2, 1.6, pitch);
  uprightPlug(p, b, w / 2, h - 3 - pitch * (b.pins.length / 2), pitch);
  p.text({ x: 1.4, y: 30.6, s: 'X10', h: SMALL });
  p.text({ x: 1.4, y: 96.2, s: 'X11', h: SMALL });
}

function openBoard2(p: Pen, m: S7Module) {
  p.rect(0, 0, m.w, m.h);
  for (const y of [1, 5, 57, 61]) p.line(0, y, m.w, y);
  p.text({ x: m.w / 2, y: 3.8, s: 'X19', h: 1.8, a: 'c' });
}

/** Line drawing of the module's front, doors open. */
export function s71200Graphic(m: S7Module): PartGraphic {
  const p = new Pen();
  p.marks(marksOf(m));
  if (m.family === 'cpu') openCpu(p, m);
  else if (m.family === 'sm') openSm(p, m);
  else if (m.family === 'cm') openCm(p, m);
  else if (m.family === 'sb') openBoard(p);
  else if (m.family === 'cpu2') openCpu2(p, m);
  else if (m.family === 'sm2') openSm2(p, m);
  else openBoard2(p, m);
  return { w: m.w, h: m.h, src: 'builtin', lines: p.lines, arcs: p.arcs, texts: p.texts };
}

// ---- closed front (shaded) ----------------------------------------------------------------

type Ctx = CanvasRenderingContext2D;

const PRINT = '#e3e9ee';
const DARK = '#1c2126';

interface Skin {
  body: string;
  bodyLow: string;
  band: string;
  edge: string;
  bar: [number, string][];
}
const CLASSIC: Skin = {
  body: '#617281',
  bodyLow: '#4a5762',
  band: '#515f6b',
  edge: '#2d353d',
  bar: [
    [0, '#46535f'],
    [0.22, '#a3b5c4'],
    [0.38, '#bccbd7'],
    [0.7, '#6d8090'],
    [1, '#38434d'],
  ],
};
const G2: Skin = {
  body: '#7b8792',
  bodyLow: '#68737e',
  band: '#717d88',
  edge: '#3a434b',
  bar: [
    [0, '#56616b'],
    [0.25, '#a4b0ba'],
    [0.45, '#b3bec7'],
    [0.75, '#76828d'],
    [1, '#4a545d'],
  ],
};

function vgrad(c: Ctx, y1: number, y2: number, stops: [number, string][]) {
  const g = c.createLinearGradient(0, y1, 0, y2);
  for (const [o, s] of stops) g.addColorStop(o, s);
  return g;
}

function box(c: Ctx, x1: number, y1: number, x2: number, y2: number, fill: string | CanvasGradient) {
  c.fillStyle = fill;
  c.fillRect(x1, y1, x2 - x1, y2 - y1);
}

function stroke(c: Ctx, color: string, width: number, ...p: number[]) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.stroke();
}

function write(c: Ctx, t: Mark, color: string, minSize: number) {
  if (!t.s || t.h < minSize) return;
  c.save();
  c.translate(t.x, t.y);
  if (t.r) c.rotate((t.r * Math.PI) / 180);
  // Fonts drawn 10× and scaled down: tiny font sizes are not drawn well.
  c.scale(0.1, 0.1);
  c.font = `${t.bold ? 'bold ' : ''}${t.h * 10}px Arial, sans-serif`;
  c.textAlign = t.a === 'c' ? 'center' : t.a === 'r' ? 'right' : 'left';
  c.textBaseline = 'alphabetic';
  c.fillStyle = color;
  c.fillText(t.s, 0, 0);
  c.restore();
}

function printed(c: Ctx, k: Marks, minSize: number) {
  for (const [x, y] of k.leds) {
    box(c, x, y, x + LED, y + LED, '#39434c');
    box(c, x + 0.25, y + 0.25, x + LED - 0.25, y + LED - 0.25, '#cbd3d9');
  }
  for (const l of k.lines) stroke(c, PRINT, 0.18, ...l);
  for (const t of k.texts) write(c, t, PRINT, minSize);
}

function bar(c: Ctx, skin: Skin, x1: number, x2: number, y1: number, y2: number) {
  box(c, x1, y1, x2, y2, vgrad(c, y1, y2, skin.bar));
  stroke(c, skin.edge, 0.2, x1, y2, x2, y2);
}

/** Upper door, its top edge dipping at the left; the lower door is the same turned half round. */
function doors(c: Ctx, skin: Skin, w: number, h: number, dip: number, upTo: number, from: number) {
  box(c, 0.2, 0.3, w - 0.2, h - 0.3, '#37414a');
  // Vents of the housing behind the upper door.
  c.fillStyle = '#232a30';
  for (let x = 4; x < w * 0.5 - 3; x += 7) c.fillRect(x, 1.2, 4.6, dip * 0.45);
  const door = (fill: CanvasGradient) => {
    c.beginPath();
    c.moveTo(0, dip);
    c.lineTo(w * 0.42, dip);
    c.bezierCurveTo(w * 0.6, dip, w * 0.66, 0.4, w, 0.2);
    c.lineTo(w, upTo);
    c.lineTo(0, upTo);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.strokeStyle = skin.edge;
    c.lineWidth = 0.25;
    c.stroke();
  };
  door(vgrad(c, 0, upTo, [[0, shadeUp(skin.body)], [0.25, skin.body], [1, skin.bodyLow]]));
  c.save();
  c.translate(w, h);
  c.rotate(Math.PI);
  door(vgrad(c, 0, h - from, [[0, skin.edge], [0.3, skin.bodyLow], [1, skin.body]]));
  c.restore();
}
const shadeUp = (hex: string) => {
  const n = [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * 1.14)));
  return `rgb(${n.join(',')})`;
};

/** Teal maker's plate and the system's name on the upper door of a CPU. */
function brand(c: Ctx, w: number, system: string, minSize: number, y: number, size: number) {
  box(c, 6.2, y, 22.6, y + 4.6, '#0b9a97');
  write(c, { x: 14.4, y: y + 3.5, s: 'SIEMENS', h: 3.3, a: 'c', bold: true }, '#ffffff', minSize);
  write(c, { x: w - 6, y: y + 3.6, s: 'SIMATIC', h: size, a: 'r' }, PRINT, minSize);
  write(c, { x: w - 6, y: y + 3.6 + size * 1.15, s: system, h: size, a: 'r' }, PRINT, minSize);
}

function closedClassic(c: Ctx, m: S7Module, minSize: number) {
  const { w } = m;
  const s = CLASSIC;
  doors(c, s, w, 100, 5, BAR.up[0], BAR.lo[1]);
  box(c, 0.6, BAR.up[1], w - 0.6, BAR.lo[0], s.band);
  bar(c, s, 0, w, BAR.up[0], BAR.up[1]);
  bar(c, s, 0, w, BAR.lo[0], BAR.lo[1]);
  // Shadow of the upper bar on the front, hinge slots at both sides.
  box(c, 0.6, BAR.up[1], w - 0.6, BAR.up[1] + 0.9, 'rgba(20,26,32,0.35)');
  for (const x of [2.2, w - 2.2]) {
    stroke(c, DARK, 0.45, x, 29, x, 34);
    stroke(c, DARK, 0.45, x, 66, x, 71);
    stroke(c, s.edge, 0.3, x, 34, x, 39.1);
    stroke(c, s.edge, 0.3, x, 60.9, x, 66);
  }
  if (m.family === 'cpu') {
    const x = boardX(m);
    for (const e of [x, x + 38]) {
      stroke(c, s.edge, 0.4, e, BAR.up[0], e, BAR.lo[1]);
      stroke(c, 'rgba(255,255,255,0.25)', 0.2, e + 0.35, BAR.up[0], e + 0.35, BAR.lo[1]);
    }
    brand(c, w, 'S7-1200', minSize, 10, 3.4);
  } else if (m.family === 'sm') {
    // Window with the white slider of the bus connector.
    box(c, 9, 46.8, 23, 53.3, '#14181c');
    box(c, 16.2, 46.8, 23, 53.3, vgrad(c, 46.8, 53.3, [[0, '#dfe4e8'], [0.6, '#c2cacf'], [1, '#97a1a8']]));
    box(c, 19.8, 47.6, 22.4, 52.5, '#eef1f3');
    box(c, 20.6, 48.3, 21.6, 51.8, '#8b959c');
  }
}

function closedBoard(c: Ctx) {
  const s = CLASSIC;
  box(c, 0, 0, 38, 51, vgrad(c, 0, 51, [[0, shadeUp(s.body)], [0.2, s.body], [1, s.bodyLow]]));
  box(c, 0, 16, 38, 38, s.band);
  bar(c, s, 0, 38, 11, 16);
  bar(c, s, 0, 38, 38, 43);
  c.strokeStyle = s.edge;
  c.lineWidth = 0.3;
  c.strokeRect(0.1, 0.1, 37.8, 50.9);
  // Data matrix label.
  box(c, 2, 44.2, 8, 50.2, '#c9d1d7');
  c.fillStyle = '#39434c';
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) if ((i * 7 + j * 5 + i * j) % 3 === 0 || i === 0 || j === 5) c.fillRect(2.4 + i * 0.88, 44.6 + j * 0.88, 0.8, 0.8);
  // Plug.
  box(c, 10.9, 51, 33.4, 61.9, vgrad(c, 51, 61.9, [[0, '#101214'], [0.15, '#34393e'], [1, '#17191c']]));
  for (let i = 0; i < 6; i++) screw(c, 13.4 + 3.5 * i, 56.5, 1.45);
}

function screw(c: Ctx, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = '#aeb6bc';
  c.fill();
  c.strokeStyle = '#565e65';
  c.lineWidth = 0.2;
  c.stroke();
  stroke(c, '#3b4248', 0.4, x - r * 0.65, y + r * 0.65, x + r * 0.65, y - r * 0.65);
}

function closedG2(c: Ctx, m: S7Module, minSize: number) {
  const { w, h } = m;
  const s = G2;
  doors(c, s, w, h, 2.4, BAR2.up[0], BAR2.lo[1]);
  box(c, 0.5, BAR2.up[1], w - 0.5, BAR2.lo[0], s.band);
  bar(c, s, 0, w, BAR2.up[0], BAR2.up[1]);
  bar(c, s, 0, w, BAR2.lo[0], BAR2.lo[1]);
  box(c, 0.5, BAR2.up[1], w - 0.5, BAR2.up[1] + 0.8, 'rgba(20,26,32,0.28)');
  for (const x of [2, w - 2]) {
    stroke(c, DARK, 0.4, x, 26.6, x, 31.6);
    stroke(c, DARK, 0.4, x, 93.4, x, 98.4);
  }
  if (m.family !== 'cpu2') return;
  for (const [a, b] of g2Slots(w)) {
    for (const e of [a, b]) {
      if (e >= w) continue;
      stroke(c, s.edge, 0.4, e, BAR2.up[0], e, BAR2.lo[1]);
      stroke(c, 'rgba(255,255,255,0.22)', 0.2, e + 0.35, BAR2.up[0], e + 0.35, BAR2.lo[1]);
    }
  }
  brand(c, w, 'S7-1200 G2', minSize, 8, 2.9);
  // NFC mark.
  c.strokeStyle = PRINT;
  c.lineWidth = 0.35;
  for (const r of [1.4, 2.4, 3.4]) {
    c.beginPath();
    c.arc(10, 62.6, r, (140 * Math.PI) / 180, (220 * Math.PI) / 180);
    c.stroke();
  }
}

function closedBoard2(c: Ctx, m: S7Module) {
  const { w, h } = m;
  box(c, 0, 0, w, h, G2.band);
  bar(c, G2, 0, w, 0, 4.9);
  bar(c, G2, 0, w, h - 4.9, h);
  c.strokeStyle = G2.edge;
  c.lineWidth = 0.3;
  c.strokeRect(0.1, 0.1, w - 0.2, h - 0.2);
}

/**
 * The module as it looks with its doors closed, on a canvas scaled to mm.
 * Texts smaller than `minSize` mm (unreadable at this zoom) are left out.
 */
export function paintS71200(c: Ctx, m: S7Module, minSize: number): void {
  const board = m.family === 'sb' || m.family === 'sb2';
  if (!board) box(c, 0.7, 1, m.w + 0.7, m.h + 1, 'rgba(0,0,0,0.22)');
  if (m.family === 'sb') closedBoard(c);
  else if (m.family === 'sb2') closedBoard2(c, m);
  else if (m.family.endsWith('2')) closedG2(c, m, minSize);
  else closedClassic(c, m, minSize);
  printed(c, marksOf(m), minSize);
}
