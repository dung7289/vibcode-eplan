import { DEVICE_BY_TYPE, deviceBox } from './data/deviceLibrary';
import { isStaged } from './layoutSync';
import type { DimRef, PanelDim, PanelSheet } from './types';

export interface Pt {
  x: number;
  y: number;
}

/** A snap point, tied to the device (or panel) it lies on. */
export type SnapPt = Pt & { ref?: DimRef };

export interface DimGeometry {
  /** Ends of the dimension line. */
  p1: Pt;
  p2: Pt;
  /** Extension lines from the measured points to the dimension line. */
  ext: [Pt, Pt][];
  value: number;
}

type DimShape = Pick<PanelDim, 'ax' | 'ay' | 'bx' | 'by' | 'kind' | 'pos'>;

/** Where the lines of a dimension go. */
export function dimGeometry(d: DimShape): DimGeometry {
  const a = { x: d.ax, y: d.ay };
  const b = { x: d.bx, y: d.by };
  if (d.kind === 'h') {
    const p1 = { x: a.x, y: a.y + d.pos };
    const p2 = { x: b.x, y: a.y + d.pos };
    return { p1, p2, ext: [[a, p1], [b, p2]], value: Math.abs(b.x - a.x) };
  }
  if (d.kind === 'v') {
    const p1 = { x: a.x + d.pos, y: a.y };
    const p2 = { x: a.x + d.pos, y: b.y };
    return { p1, p2, ext: [[a, p1], [b, p2]], value: Math.abs(b.y - a.y) };
  }
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const n = { x: (b.y - a.y) / len, y: -(b.x - a.x) / len };
  const p1 = { x: a.x + n.x * d.pos, y: a.y + n.y * d.pos };
  const p2 = { x: b.x + n.x * d.pos, y: b.y + n.y * d.pos };
  return { p1, p2, ext: [[a, p1], [b, p2]], value: len };
}

/**
 * Kind and line position (relative to a) for a dimension from a to b with the cursor at c,
 * as in CAD: cursor above / below the two points → horizontal distance, beside them →
 * vertical; `aligned` gives the true distance along a→b.
 */
export function placeDim(a: Pt, b: Pt, c: Pt, aligned: boolean): { kind: PanelDim['kind']; pos: number } {
  if (aligned) {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const n = { x: (b.y - a.y) / len, y: -(b.x - a.x) / len };
    return { kind: 'a', pos: (c.x - a.x) * n.x + (c.y - a.y) * n.y };
  }
  if (Math.abs(a.y - b.y) < 0.01) return { kind: 'h', pos: c.y - a.y };
  if (Math.abs(a.x - b.x) < 0.01) return { kind: 'v', pos: c.x - a.x };
  const outX = Math.max(0, Math.min(a.x, b.x) - c.x, c.x - Math.max(a.x, b.x));
  const outY = Math.max(0, Math.min(a.y, b.y) - c.y, c.y - Math.max(a.y, b.y));
  return outX > outY ? { kind: 'v', pos: c.x - a.x } : { kind: 'h', pos: c.y - a.y };
}

/** Box around a dimension, its text included (mm). */
export function dimBounds(d: DimShape) {
  const g = dimGeometry(d);
  const xs = [d.ax, d.bx, g.p1.x, g.p2.x];
  const ys = [d.ay, d.by, g.p1.y, g.p2.y];
  const m = 12;
  return { x1: Math.min(...xs) - m, y1: Math.min(...ys) - m, x2: Math.max(...xs) + m, y2: Math.max(...ys) + m };
}

/** Boxes the measure tool can tie to: the panel and every placed device. */
function anchorBoxes(panel: Pick<PanelSheet, 'widthMm' | 'heightMm' | 'devices'>, staged?: (id: string) => boolean) {
  const boxes = new Map<string, { x1: number; y1: number; x2: number; y2: number }>();
  boxes.set('panel', { x1: 0, y1: 0, x2: panel.widthMm, y2: panel.heightMm });
  for (const d of panel.devices) {
    const def = DEVICE_BY_TYPE[d.type];
    if (!def || staged?.(d.id)) continue;
    boxes.set(d.id, deviceBox(d, def));
  }
  return boxes;
}

/** Points the measure tool snaps to: corners, edge middles and centres of placed devices and of the panel. */
export function snapPoints(panel: PanelSheet): SnapPt[] {
  const staged = new Set(
    panel.devices.filter((d) => DEVICE_BY_TYPE[d.type] && isStaged(d, DEVICE_BY_TYPE[d.type], panel)).map((d) => d.id),
  );
  const out: SnapPt[] = [];
  for (const [id, b] of anchorBoxes(panel, (i) => staged.has(i))) {
    for (const fx of [0, 0.5, 1]) {
      for (const fy of [0, 0.5, 1]) {
        out.push({ x: b.x1 + (b.x2 - b.x1) * fx, y: b.y1 + (b.y2 - b.y1) * fy, ref: { id, fx, fy } });
      }
    }
  }
  return out;
}

/** Nearest snap point within `reach`; else the edges it lines up with; else rounded to 1 mm. */
export function snapPoint(p: Pt, points: SnapPt[], reach: number): SnapPt & { snapped: boolean } {
  let best: SnapPt | null = null;
  let bestD = reach;
  for (const q of points) {
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  if (best) return { ...best, snapped: true };
  let x = Math.round(p.x);
  let y = Math.round(p.y);
  let dx = reach / 2;
  let dy = reach / 2;
  for (const q of points) {
    if (Math.abs(q.x - p.x) < dx) {
      dx = Math.abs(q.x - p.x);
      x = q.x;
    }
    if (Math.abs(q.y - p.y) < dy) {
      dy = Math.abs(q.y - p.y);
      y = q.y;
    }
  }
  return { x, y, snapped: false };
}

/** The dimension with its tied points moved to where their devices are now. */
export function resolveDim<T extends PanelDim>(d: T, panel: Pick<PanelSheet, 'widthMm' | 'heightMm' | 'devices'>): T {
  if (!d.aRef && !d.bRef) return d;
  const boxes = anchorBoxes(panel);
  const at = (ref: DimRef | undefined, x: number, y: number): Pt => {
    const b = ref && boxes.get(ref.id);
    return b ? { x: b.x1 + (b.x2 - b.x1) * ref.fx, y: b.y1 + (b.y2 - b.y1) * ref.fy } : { x, y };
  };
  const a = at(d.aRef, d.ax, d.ay);
  const b = at(d.bRef, d.bx, d.by);
  if (a.x === d.ax && a.y === d.ay && b.x === d.bx && b.y === d.by) return d;
  return { ...d, ax: a.x, ay: a.y, bx: b.x, by: b.y };
}

/** Value written on a dimension: whole mm, one decimal when needed. */
export function dimText(v: number): string {
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}
