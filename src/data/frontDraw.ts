import type { PartGraphic } from '../types';

/**
 * Drawing tools shared by the ready-made device fronts (S7-1200, LS switchgear, drives): line drawings
 * for the technical look, PDF and DXF (Pen), and shaded fronts on a canvas for the look "Thực tế".
 * Positions in mm from the top-left corner, y down.
 */

export type Anchor = 'l' | 'c' | 'r';
export interface Mark {
  x: number;
  y: number;
  s: string;
  /** Font size (mm). */
  h: number;
  r?: number;
  a?: Anchor;
  bold?: boolean;
  italic?: boolean;
}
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

// ---- line drawing -------------------------------------------------------------------------

export class Pen {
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
}
export const round = (v: number) => Math.round(v * 100) / 100;

// ---- shaded ---------------------------------------------------------------------------------

export type Ctx = CanvasRenderingContext2D;

export function vgrad(c: Ctx, y1: number, y2: number, stops: [number, string][]) {
  const g = c.createLinearGradient(0, y1, 0, y2);
  for (const [o, s] of stops) g.addColorStop(o, s);
  return g;
}

export function box(c: Ctx, x1: number, y1: number, x2: number, y2: number, fill: string | CanvasGradient) {
  c.fillStyle = fill;
  c.fillRect(x1, y1, x2 - x1, y2 - y1);
}

export function stroke(c: Ctx, color: string, width: number, ...p: number[]) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
  c.stroke();
}

export function write(c: Ctx, t: Mark, color: string, minSize: number) {
  if (!t.s || t.h < minSize) return;
  c.save();
  c.translate(t.x, t.y);
  if (t.r) c.rotate((t.r * Math.PI) / 180);
  // Fonts drawn 10× and scaled down: tiny font sizes are not drawn well.
  c.scale(0.1, 0.1);
  c.font = `${t.italic ? 'italic ' : ''}${t.bold ? 'bold ' : ''}${t.h * 10}px Arial, sans-serif`;
  c.textAlign = t.a === 'c' ? 'center' : t.a === 'r' ? 'right' : 'left';
  c.textBaseline = 'alphabetic';
  c.fillStyle = color;
  c.fillText(t.s, 0, 0);
  c.restore();
}

export function screw(c: Ctx, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = '#aeb6bc';
  c.fill();
  c.strokeStyle = '#565e65';
  c.lineWidth = 0.2;
  c.stroke();
  stroke(c, '#3b4248', 0.4, x - r * 0.65, y + r * 0.65, x + r * 0.65, y - r * 0.65);
}

// ---- one description, both looks --------------------------------------------------------------

export const INK = '#2b3036';

/** A colour, or stops of a gradient from top to bottom. */
export type Fill = string | [number, string][];

export interface Face {
  rect(x1: number, y1: number, x2: number, y2: number, fill: Fill, o?: { r?: number; edge?: string }): void;
  /** Closed outline of a plate or housing with cut corners; put it down before what lies on it. */
  poly(p: number[], fill: Fill, edge?: string): void;
  /** Takes the lines away that lie under a part about to be drawn with `poly`. */
  clear(x1: number, y1: number, x2: number, y2: number): void;
  /** Colour only, no outline in the line drawing. */
  tint(x1: number, y1: number, x2: number, y2: number, fill: Fill, r?: number): void;
  line(color: string, width: number, ...p: number[]): void;
  disc(x: number, y: number, r: number, fill: string, edge?: string): void;
  /** Cross-head terminal screw; `well`: radius of the dark hole it sits in. */
  screw(x: number, y: number, r: number, well?: number): void;
  text(t: Mark, color?: string): void;
}

/** The parts of a polyline outside a rectangle. */
function cutInside(p: number[], x1: number, y1: number, x2: number, y2: number): number[][] {
  const out: number[][] = [];
  let run = [p[0], p[1]];
  let cut = false;
  for (let i = 2; i < p.length; i += 2) {
    const [ax, ay, bx, by] = [p[i - 2], p[i - 1], p[i], p[i + 1]];
    // Stretch t0..t1 of the segment that lies inside.
    let [t0, t1] = [0, 1];
    for (const [a, d, lo, hi] of [[ax, bx - ax, x1, x2], [ay, by - ay, y1, y2]]) {
      if (d === 0) {
        if (a <= lo || a >= hi) t1 = -1;
        continue;
      }
      const [u, v] = [(lo - a) / d, (hi - a) / d];
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    if (t1 <= t0) {
      run.push(bx, by);
      continue;
    }
    cut = true;
    const at = (t: number) => [round(ax + t * (bx - ax)), round(ay + t * (by - ay))];
    if (t0 > 0) run.push(...at(t0));
    if (run.length > 2) out.push(run);
    run = t1 < 1 ? [...at(t1), bx, by] : [bx, by];
  }
  if (!cut) return [p];
  if (run.length > 2) out.push(run);
  return out;
}

export class LineFace implements Face {
  pen = new Pen();
  rect(x1: number, y1: number, x2: number, y2: number) {
    this.clear(x1, y1, x2, y2);
    this.pen.rect(x1, y1, x2, y2);
  }
  /** Takes away what was drawn before and now lies under a part put in front of it. */
  clear(x1: number, y1: number, x2: number, y2: number) {
    const e = 0.02;
    this.pen.lines = this.pen.lines.flatMap((p) => cutInside(p, x1 + e, y1 + e, x2 - e, y2 - e));
    this.pen.arcs = this.pen.arcs.filter(([x, y, r]) => x - r < x1 || x + r > x2 || y - r < y1 || y + r > y2);
  }
  poly(p: number[]) {
    this.pen.line(...p, p[0], p[1]);
  }
  tint() {}
  line(_color: string, _width: number, ...p: number[]) {
    this.pen.line(...p);
  }
  disc(x: number, y: number, r: number) {
    this.pen.circle(x, y, r);
  }
  screw(x: number, y: number, r: number, well?: number) {
    if (well) this.pen.circle(x, y, well);
    this.pen.circle(x, y, r);
    const s = r * 0.65;
    this.pen.line(x - s, y, x + s, y);
    this.pen.line(x, y - s, x, y + s);
  }
  text(t: Mark) {
    this.pen.text(t);
  }
}

export class PaintFace implements Face {
  private c: Ctx;
  private minSize: number;
  constructor(c: Ctx, minSize: number) {
    this.c = c;
    this.minSize = minSize;
  }
  private area(x1: number, y1: number, x2: number, y2: number, fill: Fill, r = 0) {
    this.c.fillStyle = typeof fill === 'string' ? fill : vgrad(this.c, y1, y2, fill);
    this.c.beginPath();
    this.c.roundRect(x1, y1, x2 - x1, y2 - y1, r);
    this.c.fill();
  }
  rect(x1: number, y1: number, x2: number, y2: number, fill: Fill, o: { r?: number; edge?: string } = {}) {
    this.area(x1, y1, x2, y2, fill, o.r);
    this.c.strokeStyle = o.edge ?? 'rgba(30,36,42,0.55)';
    this.c.lineWidth = 0.2;
    this.c.stroke();
  }
  poly(p: number[], fill: Fill, edge = 'rgba(30,36,42,0.55)') {
    const ys = p.filter((_, i) => i % 2);
    this.c.fillStyle = typeof fill === 'string' ? fill : vgrad(this.c, Math.min(...ys), Math.max(...ys), fill);
    this.c.beginPath();
    this.c.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) this.c.lineTo(p[i], p[i + 1]);
    this.c.closePath();
    this.c.fill();
    this.c.strokeStyle = edge;
    this.c.lineWidth = 0.2;
    this.c.stroke();
  }
  clear() {}
  tint(x1: number, y1: number, x2: number, y2: number, fill: Fill, r?: number) {
    this.area(x1, y1, x2, y2, fill, r);
  }
  line(color: string, width: number, ...p: number[]) {
    this.c.strokeStyle = color;
    this.c.lineWidth = width;
    this.c.beginPath();
    this.c.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) this.c.lineTo(p[i], p[i + 1]);
    this.c.stroke();
  }
  disc(x: number, y: number, r: number, fill: string, edge = 'rgba(30,36,42,0.6)') {
    this.c.fillStyle = fill;
    this.c.beginPath();
    this.c.arc(x, y, r, 0, Math.PI * 2);
    this.c.fill();
    this.c.strokeStyle = edge;
    this.c.lineWidth = 0.2;
    this.c.stroke();
  }
  screw(x: number, y: number, r: number, well?: number) {
    if (well) this.disc(x, y, well, '#14171a', '#0a0c0e');
    const g = this.c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, '#f6f7f8');
    g.addColorStop(0.6, '#b9bfc5');
    g.addColorStop(1, '#7b838b');
    this.c.fillStyle = g;
    this.c.beginPath();
    this.c.arc(x, y, r, 0, Math.PI * 2);
    this.c.fill();
    const s = r * 0.65;
    this.line('#454c53', r * 0.24, x - s, y, x + s, y);
    this.line('#454c53', r * 0.24, x, y - s, x, y + s);
  }
  text(t: Mark, color = INK) {
    write(this.c, t, color, this.minSize);
  }
}

/** The face with its corner moved to (x, y) and another scale, so a keypad drawn once serves other sizes. */
export function scaled(f: Face, x: number, y: number, kx: number, ky = kx): Face {
  const X = (v: number) => x + v * kx;
  const Y = (v: number) => y + v * ky;
  const all = (p: number[]) => p.map((v, i) => (i % 2 ? Y(v) : X(v)));
  const k = Math.min(kx, ky);
  return {
    rect: (x1, y1, x2, y2, fill, o) => f.rect(X(x1), Y(y1), X(x2), Y(y2), fill, o?.r ? { ...o, r: o.r * k } : o),
    poly: (p, fill, edge) => f.poly(all(p), fill, edge),
    clear: (x1, y1, x2, y2) => f.clear(X(x1), Y(y1), X(x2), Y(y2)),
    tint: (x1, y1, x2, y2, fill, r) => f.tint(X(x1), Y(y1), X(x2), Y(y2), fill, r && r * k),
    line: (color, width, ...p) => f.line(color, width * k, ...all(p)),
    disc: (cx, cy, r, fill, edge) => f.disc(X(cx), Y(cy), round(r * k), fill, edge),
    screw: (cx, cy, r, well) => f.screw(X(cx), Y(cy), round(r * k), well && round(well * k)),
    text: (t, color) => f.text({ ...t, x: X(t.x), y: Y(t.y), h: round(t.h * k) }, color),
  };
}

// Segments a-g of a digit 5 wide and 8.6 high.
const SEGMENTS: number[][] = [
  [0.6, 0, 4.4, 0],
  [4.8, 0.5, 4.8, 3.9],
  [4.8, 4.7, 4.8, 8.1],
  [0.6, 8.6, 4.4, 8.6],
  [0.2, 4.7, 0.2, 8.1],
  [0.2, 0.5, 0.2, 3.9],
  [0.6, 4.3, 4.4, 4.3],
];
const LIT: Record<string, number[]> = { '0': [0, 1, 2, 3, 4, 5], '2': [0, 1, 6, 4, 3], '4': [5, 6, 1, 2], '5': [0, 2, 3, 5, 6], '6': [0, 2, 3, 4, 5, 6] };

/** Lit 7-segment display ("60.00") from (x, y), `k` times 8.6 mm high, the digits `pitch` apart. */
export function digits(f: Face, s: string, x: number, y: number, k: number, pitch: number, color: string) {
  let i = 0;
  for (const c of s) {
    if (c === '.') {
      f.disc(x + i * pitch - 1.3 * k, y + 8.6 * k, 0.4 * k, color, color);
      continue;
    }
    // Digits lean to the right.
    const at = (p: number[]) => p.map((v, n) => (n % 2 ? y + v * k : x + i * pitch + (v + (8.6 - p[n + 1]) * 0.12) * k));
    for (const n of LIT[c]) f.line(color, 0.95 * k, ...at(SEGMENTS[n]));
    i++;
  }
}

export const seq = (n: number) => Array.from({ length: n }, (_, i) => i);
/** Size at which `s` fits in `width`, at most `max`. */
export const fit = (s: string, width: number, max: number) => Math.round(Math.min(max, width / textWidth(s, 1)) * 100) / 100;
