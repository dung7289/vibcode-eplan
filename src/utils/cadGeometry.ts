import type { CadBounds, CadDimension, CadEntity, CadPoint } from '../types/cad';

/**
 * 2D CAD geometry: view transform (CAD Y-up ⇄ screen Y-down), object snaps (OSNAP),
 * hit testing, bounds and the edit operations (move, rotate, scale, offset).
 */

export interface CadView {
  /** Screen px per mm. */
  zoom: number;
  /** Screen position of the CAD origin. */
  panX: number;
  panY: number;
}

export function cadToScreen(p: CadPoint, v: CadView): CadPoint {
  return { x: p.x * v.zoom + v.panX, y: -p.y * v.zoom + v.panY };
}

export function screenToCad(p: CadPoint, v: CadView): CadPoint {
  return { x: (p.x - v.panX) / v.zoom, y: -(p.y - v.panY) / v.zoom };
}

const RAD = Math.PI / 180;

export function rotateAround(p: CadPoint, c: CadPoint, deg: number): CadPoint {
  const a = deg * RAD;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  // Exact quarter turns (no 1e-16 noise in the coordinates).
  const r = (n: number) => Math.round(n * 1e9) / 1e9;
  return { x: r(c.x + dx * cos - dy * sin), y: r(c.y + dx * sin + dy * cos) };
}

export function dist(a: CadPoint, b: CadPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Corners of a (rotated) rectangle built from (x, y). */
export function rectCorners(x: number, y: number, w: number, h: number, rotation = 0): CadPoint[] {
  const o = { x, y };
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ].map((p) => (rotation ? rotateAround(p, o, rotation) : p));
}

export type Segment = [CadPoint, CadPoint];

/** Straight edges of an entity (used for hits, snaps and intersections). */
export function entitySegments(e: CadEntity): Segment[] {
  switch (e.type) {
    case 'line':
      return [[{ x: e.x1, y: e.y1 }, { x: e.x2, y: e.y2 }]];
    case 'polyline': {
      const s: Segment[] = [];
      for (let i = 0; i + 1 < e.points.length; i++) s.push([e.points[i], e.points[i + 1]]);
      if (e.closed && e.points.length > 2) s.push([e.points[e.points.length - 1], e.points[0]]);
      return s;
    }
    case 'rect':
    case 'device_block': {
      const c = rectCorners(e.x, e.y, e.width, e.height, e.rotation);
      return c.map((p, i) => [p, c[(i + 1) % 4]] as Segment);
    }
    case 'dimension': {
      const g = dimensionGeometry(e);
      return [g.ext1, g.ext2, g.dimLine];
    }
    default:
      return [];
  }
}

/** Everything a dimension is drawn from: extension lines, dimension line, arrows, text. */
export function dimensionGeometry(d: CadDimension) {
  const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) || 1;
  const ux = (d.x2 - d.x1) / len;
  const uy = (d.y2 - d.y1) / len;
  const nx = -uy;
  const ny = ux;
  const gap = 2 * Math.sign(d.offset || 1);
  const over = 2 * Math.sign(d.offset || 1);
  const a = { x: d.x1 + nx * d.offset, y: d.y1 + ny * d.offset };
  const b = { x: d.x2 + nx * d.offset, y: d.y2 + ny * d.offset };
  const ext1: Segment = [
    { x: d.x1 + nx * gap, y: d.y1 + ny * gap },
    { x: a.x + nx * over, y: a.y + ny * over },
  ];
  const ext2: Segment = [
    { x: d.x2 + nx * gap, y: d.y2 + ny * gap },
    { x: b.x + nx * over, y: b.y + ny * over },
  ];
  const arrow = Math.min(3, len / 4);
  const w = arrow / 3;
  const head = (tip: CadPoint, dir: number): CadPoint[] => [
    tip,
    { x: tip.x + ux * arrow * dir + nx * w, y: tip.y + uy * arrow * dir + ny * w },
    { x: tip.x + ux * arrow * dir - nx * w, y: tip.y + uy * arrow * dir - ny * w },
  ];
  // Text reads left to right / bottom to top, above the dimension line.
  let angle = Math.atan2(uy, ux) / RAD;
  if (angle > 90.001 || angle <= -90) angle += 180;
  const textHeight = 3.5;
  const side = Math.sign(d.offset || 1);
  const mid = { x: (a.x + b.x) / 2 + nx * 1.2 * side, y: (a.y + b.y) / 2 + ny * 1.2 * side };
  const textAt = side > 0 ? mid : { x: mid.x - nx * textHeight, y: mid.y - ny * textHeight };
  const value = Math.round(len * 10) / 10;
  return {
    length: len,
    label: Number.isInteger(value) ? String(value) : value.toFixed(1),
    ext1,
    ext2,
    dimLine: [a, b] as Segment,
    arrows: [head(a, 1), head(b, -1)],
    textAt,
    textAngle: angle,
    textHeight,
  };
}

/** Approximate width of a text (mm) for its height. */
export function textWidth(text: string, height: number): number {
  return Math.max(1, text.length) * height * 0.78;
}

function textBox(x: number, y: number, text: string, height: number, rotation = 0, center = false): CadPoint[] {
  const w = textWidth(text, height);
  const x0 = center ? x - w / 2 : x;
  return rectCorners(x0, y - height * 0.25, w, height * 1.35, 0).map((p) => (rotation ? rotateAround(p, { x, y }, rotation) : p));
}

function boundsOf(points: CadPoint[]): CadBounds | null {
  if (!points.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

function normAngle(a: number): number {
  return ((a % 360) + 360) % 360;
}

/** Is angle `a` (deg) on the CCW arc from start to end? */
export function angleOnArc(a: number, start: number, end: number): boolean {
  const s = normAngle(start);
  const e = normAngle(end);
  const x = normAngle(a);
  return s <= e ? x >= s - 1e-9 && x <= e + 1e-9 : x >= s - 1e-9 || x <= e + 1e-9;
}

export function arcPoint(cx: number, cy: number, r: number, deg: number): CadPoint {
  return { x: cx + r * Math.cos(deg * RAD), y: cy + r * Math.sin(deg * RAD) };
}

export function getEntityBounds(e: CadEntity): CadBounds | null {
  switch (e.type) {
    case 'circle':
      return { minX: e.cx - e.r, minY: e.cy - e.r, maxX: e.cx + e.r, maxY: e.cy + e.r };
    case 'arc': {
      const pts = [arcPoint(e.cx, e.cy, e.r, e.startAngle), arcPoint(e.cx, e.cy, e.r, e.endAngle)];
      for (const q of [0, 90, 180, 270]) if (angleOnArc(q, e.startAngle, e.endAngle)) pts.push(arcPoint(e.cx, e.cy, e.r, q));
      return boundsOf(pts);
    }
    case 'text':
      return boundsOf(textBox(e.x, e.y, e.text, e.height, e.rotation));
    case 'dimension': {
      const g = dimensionGeometry(e);
      return boundsOf([...g.ext1, ...g.ext2, ...textBox(g.textAt.x, g.textAt.y, g.label, g.textHeight, g.textAngle, true)]);
    }
    default:
      return boundsOf(entitySegments(e).flat());
  }
}

export function getCadBounds(entities: CadEntity[]): CadBounds | null {
  let b: CadBounds | null = null;
  for (const e of entities) {
    const x = getEntityBounds(e);
    if (!x) continue;
    b = b ? { minX: Math.min(b.minX, x.minX), minY: Math.min(b.minY, x.minY), maxX: Math.max(b.maxX, x.maxX), maxY: Math.max(b.maxY, x.maxY) } : x;
  }
  return b;
}

/** View that shows `b` inside a w×h px viewport with a margin. */
export function fitView(b: CadBounds | null, w: number, h: number, margin = 40): CadView {
  if (!b) return { zoom: 1, panX: w / 2, panY: h / 2 };
  const bw = Math.max(1, b.maxX - b.minX);
  const bh = Math.max(1, b.maxY - b.minY);
  const zoom = Math.min((w - 2 * margin) / bw, (h - 2 * margin) / bh);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  return { zoom, panX: w / 2 - cx * zoom, panY: h / 2 + cy * zoom };
}

export function distToSegment(p: CadPoint, a: CadPoint, b: CadPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function pointInPolygon(p: CadPoint, poly: CadPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Does point `p` (mm) touch the entity, within `tol` mm? */
export function hitTestCadEntity(e: CadEntity, p: CadPoint, tol: number): boolean {
  switch (e.type) {
    case 'circle':
      return Math.abs(dist(p, { x: e.cx, y: e.cy }) - e.r) <= tol;
    case 'arc': {
      const d = dist(p, { x: e.cx, y: e.cy });
      const a = Math.atan2(p.y - e.cy, p.x - e.cx) / RAD;
      return Math.abs(d - e.r) <= tol && angleOnArc(a, e.startAngle, e.endAngle);
    }
    case 'text':
      return pointInPolygon(p, textBox(e.x, e.y, e.text, e.height, e.rotation));
    case 'device_block':
      // A device is picked anywhere on its face.
      return pointInPolygon(p, rectCorners(e.x, e.y, e.width, e.height, e.rotation));
    case 'dimension': {
      const g = dimensionGeometry(e);
      if (pointInPolygon(p, textBox(g.textAt.x, g.textAt.y, g.label, g.textHeight, g.textAngle, true))) return true;
      break;
    }
  }
  return entitySegments(e).some(([a, b]) => distToSegment(p, a, b) <= tol);
}

/** Is the entity fully inside / touching the box (window / crossing selection)? */
export function entityInBox(e: CadEntity, box: CadBounds, crossing: boolean): boolean {
  const b = getEntityBounds(e);
  if (!b) return false;
  const inside = b.minX >= box.minX && b.maxX <= box.maxX && b.minY >= box.minY && b.maxY <= box.maxY;
  if (inside || !crossing) return inside;
  if (b.maxX < box.minX || b.minX > box.maxX || b.maxY < box.minY || b.minY > box.maxY) return false;
  const corners = rectCorners(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
  const edges = corners.map((p, i) => [p, corners[(i + 1) % 4]] as Segment);
  const segs = entitySegments(e);
  if (segs.length) {
    const inBox = (p: CadPoint) => p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
    return segs.some(([a, c]) => inBox(a) || inBox(c) || edges.some(([p, q]) => segmentIntersection(a, c, p, q)));
  }
  if (e.type === 'circle' || e.type === 'arc') {
    // Touches when some sampled point of the curve is inside the box.
    const [s, en] = e.type === 'arc' ? [e.startAngle, e.endAngle] : [0, 360];
    const span = normAngle(en - s) || 360;
    for (let i = 0; i <= 48; i++) {
      const q = arcPoint(e.cx, e.cy, e.r, s + (span * i) / 48);
      if (q.x >= box.minX && q.x <= box.maxX && q.y >= box.minY && q.y <= box.maxY) return true;
    }
    return false;
  }
  return true;
}

export function segmentIntersection(a: CadPoint, b: CadPoint, c: CadPoint, d: CadPoint): CadPoint | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { x: a.x + t * r.x, y: a.y + t * r.y };
}

export type SnapKind = 'intersection' | 'endpoint' | 'midpoint' | 'center' | 'grid' | 'none';

export interface SnapResult {
  point: CadPoint;
  kind: SnapKind;
}

function endpoints(e: CadEntity): CadPoint[] {
  switch (e.type) {
    case 'line':
      return [
        { x: e.x1, y: e.y1 },
        { x: e.x2, y: e.y2 },
      ];
    case 'polyline':
      return e.points;
    case 'rect':
    case 'device_block':
      return rectCorners(e.x, e.y, e.width, e.height, e.rotation);
    case 'arc':
      return [arcPoint(e.cx, e.cy, e.r, e.startAngle), arcPoint(e.cx, e.cy, e.r, e.endAngle)];
    case 'circle':
      // Quadrants count as end points of a circle.
      return [0, 90, 180, 270].map((q) => arcPoint(e.cx, e.cy, e.r, q));
    case 'text':
      return [{ x: e.x, y: e.y }];
    case 'dimension':
      return [
        { x: e.x1, y: e.y1 },
        { x: e.x2, y: e.y2 },
      ];
  }
}

function centers(e: CadEntity): CadPoint[] {
  if (e.type === 'circle' || e.type === 'arc') return [{ x: e.cx, y: e.cy }];
  if (e.type === 'rect' || e.type === 'device_block') {
    const c = rectCorners(e.x, e.y, e.width, e.height, e.rotation);
    return [{ x: (c[0].x + c[2].x) / 2, y: (c[0].y + c[2].y) / 2 }];
  }
  return [];
}

function midpoints(e: CadEntity): CadPoint[] {
  if (e.type === 'arc') {
    const span = normAngle(e.endAngle - e.startAngle) || 360;
    return [arcPoint(e.cx, e.cy, e.r, e.startAngle + span / 2)];
  }
  if (e.type === 'dimension' || e.type === 'text') return [];
  return entitySegments(e).map(([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }));
}

/**
 * Best snap near `p` (radius `r` mm), in priority order: intersection, end point, mid point,
 * center, grid. `grid` = 0 turns grid snap off.
 */
export function findBestSnap(p: CadPoint, entities: CadEntity[], r: number, grid: number, osnap = true): SnapResult {
  if (osnap) {
    const near = entities.filter((e) => {
      const b = getEntityBounds(e);
      return b && p.x >= b.minX - r && p.x <= b.maxX + r && p.y >= b.minY - r && p.y <= b.maxY + r;
    });
    // Intersections of the edges passing near the cursor.
    const segs = near.flatMap((e) => entitySegments(e)).filter(([a, b]) => distToSegment(p, a, b) <= r);
    let best: SnapResult | null = null;
    let bestD = r;
    for (let i = 0; i < segs.length && i < 200; i++) {
      for (let j = i + 1; j < segs.length && j < 200; j++) {
        const x = segmentIntersection(segs[i][0], segs[i][1], segs[j][0], segs[j][1]);
        if (!x) continue;
        const d = dist(p, x);
        // Shared end points of joined edges are end points, not crossings.
        const isEnd = [segs[i][0], segs[i][1]].some((q) => dist(q, x) < 1e-6) && [segs[j][0], segs[j][1]].some((q) => dist(q, x) < 1e-6);
        if (d <= bestD && !isEnd) {
          best = { point: x, kind: 'intersection' };
          bestD = d;
        }
      }
    }
    if (best) return best;
    const pick = (kind: SnapKind, f: (e: CadEntity) => CadPoint[]): SnapResult | null => {
      let out: SnapResult | null = null;
      let d0 = r;
      for (const e of near) {
        for (const q of f(e)) {
          const d = dist(p, q);
          if (d <= d0) {
            out = { point: q, kind };
            d0 = d;
          }
        }
      }
      return out;
    };
    const s = pick('endpoint', endpoints) ?? pick('midpoint', midpoints) ?? pick('center', centers);
    if (s) return s;
  }
  if (grid > 0) return { point: { x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid }, kind: 'grid' };
  return { point: p, kind: 'none' };
}

// ---------- Edit operations ----------

export function translateCadEntity(e: CadEntity, dx: number, dy: number): CadEntity {
  switch (e.type) {
    case 'line':
    case 'dimension':
      return { ...e, x1: e.x1 + dx, y1: e.y1 + dy, x2: e.x2 + dx, y2: e.y2 + dy };
    case 'polyline':
      return { ...e, points: e.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
    case 'circle':
    case 'arc':
      return { ...e, cx: e.cx + dx, cy: e.cy + dy };
    default:
      return { ...e, x: e.x + dx, y: e.y + dy };
  }
}

/** Turn by 90° CCW (or `deg`) around `c`. */
export function rotateCadEntity90(e: CadEntity, c: CadPoint, deg = 90): CadEntity {
  const R = (x: number, y: number) => rotateAround({ x, y }, c, deg);
  switch (e.type) {
    case 'line':
    case 'dimension': {
      const a = R(e.x1, e.y1);
      const b = R(e.x2, e.y2);
      return { ...e, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    }
    case 'polyline':
      return { ...e, points: e.points.map((p) => R(p.x, p.y)) };
    case 'circle': {
      const q = R(e.cx, e.cy);
      return { ...e, cx: q.x, cy: q.y };
    }
    case 'arc': {
      const q = R(e.cx, e.cy);
      return { ...e, cx: q.x, cy: q.y, startAngle: normAngle(e.startAngle + deg), endAngle: normAngle(e.endAngle + deg) };
    }
    default: {
      const q = R(e.x, e.y);
      return { ...e, x: q.x, y: q.y, rotation: normAngle((e.rotation ?? 0) + deg) };
    }
  }
}

export function scaleCadEntity(e: CadEntity, c: CadPoint, f: number): CadEntity {
  const S = (x: number, y: number) => ({ x: c.x + (x - c.x) * f, y: c.y + (y - c.y) * f });
  switch (e.type) {
    case 'line':
    case 'dimension': {
      const a = S(e.x1, e.y1);
      const b = S(e.x2, e.y2);
      return { ...e, x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...(e.type === 'dimension' ? { offset: e.offset * f } : {}) };
    }
    case 'polyline':
      return { ...e, points: e.points.map((p) => S(p.x, p.y)) };
    case 'circle':
    case 'arc': {
      const q = S(e.cx, e.cy);
      return { ...e, cx: q.x, cy: q.y, r: e.r * f };
    }
    case 'text': {
      const q = S(e.x, e.y);
      return { ...e, x: q.x, y: q.y, height: e.height * f };
    }
    default: {
      const q = S(e.x, e.y);
      return { ...e, x: q.x, y: q.y, width: e.width * f, height: e.height * f };
    }
  }
}

/** Side of the directed line a→b point p is on: +1 left, -1 right. */
function sideOf(a: CadPoint, b: CadPoint, p: CadPoint): number {
  return Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) || 1;
}

function offsetPolyline(points: CadPoint[], closed: boolean, d: number): CadPoint[] {
  // d > 0: to the left of the direction of travel. Corners: intersection of the offset edges.
  const n = points.length;
  const edges: Segment[] = [];
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const len = dist(a, b) || 1;
    const nx = (-(b.y - a.y) / len) * d;
    const ny = ((b.x - a.x) / len) * d;
    edges.push([
      { x: a.x + nx, y: a.y + ny },
      { x: b.x + nx, y: b.y + ny },
    ]);
  }
  const lineX = (s: Segment, t: Segment): CadPoint | null => {
    const r = { x: s[1].x - s[0].x, y: s[1].y - s[0].y };
    const q = { x: t[1].x - t[0].x, y: t[1].y - t[0].y };
    const den = r.x * q.y - r.y * q.x;
    if (Math.abs(den) < 1e-12) return null;
    const k = ((t[0].x - s[0].x) * q.y - (t[0].y - s[0].y) * q.x) / den;
    return { x: s[0].x + k * r.x, y: s[0].y + k * r.y };
  };
  const out: CadPoint[] = [];
  for (let i = 0; i < n; i++) {
    const prev = closed ? edges[(i - 1 + edges.length) % edges.length] : edges[i - 1];
    const next = edges[i] ?? undefined;
    if (prev && next) out.push(lineX(prev, next) ?? next[0]);
    else if (next) out.push(next[0]);
    else if (prev) out.push(prev[1]);
  }
  return out;
}

/** Parallel copy at distance `d` on the side of point `toward`. */
export function offsetCadEntity(e: CadEntity, d: number, toward: CadPoint): CadEntity | null {
  switch (e.type) {
    case 'line': {
      const a = { x: e.x1, y: e.y1 };
      const b = { x: e.x2, y: e.y2 };
      const s = sideOf(a, b, toward) * d;
      const len = dist(a, b) || 1;
      const nx = (-(b.y - a.y) / len) * s;
      const ny = ((b.x - a.x) / len) * s;
      return translateCadEntity(e, nx, ny);
    }
    case 'circle':
    case 'arc': {
      const out = dist(toward, { x: e.cx, y: e.cy }) > e.r;
      const r = e.r + (out ? d : -d);
      return r > 0 ? { ...e, r } : null;
    }
    case 'rect': {
      const c = rectCorners(e.x, e.y, e.width, e.height, e.rotation);
      const inside = pointInPolygon(toward, c);
      const k = inside ? -d : d;
      if (e.width + 2 * k <= 0 || e.height + 2 * k <= 0) return null;
      const o = rotateAround({ x: e.x - k, y: e.y - k }, { x: e.x, y: e.y }, e.rotation ?? 0);
      return { ...e, x: o.x, y: o.y, width: e.width + 2 * k, height: e.height + 2 * k };
    }
    case 'polyline': {
      if (e.points.length < 2) return null;
      // Side from the edge nearest the picked point.
      let best = 0;
      let bd = Infinity;
      const segs = entitySegments(e);
      segs.forEach(([a, b], i) => {
        const x = distToSegment(toward, a, b);
        if (x < bd) {
          bd = x;
          best = i;
        }
      });
      const [a, b] = segs[best];
      return { ...e, points: offsetPolyline(e.points, e.closed, sideOf(a, b, toward) * d) };
    }
    default:
      return null;
  }
}

/** Center of the circle through three points (null when they are in line). */
export function circleFrom3(a: CadPoint, b: CadPoint, c: CadPoint): { cx: number; cy: number; r: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-9) return null;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const cx = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const cy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  return { cx, cy, r: Math.hypot(a.x - cx, a.y - cy) };
}

/** Arc through start, a point on it and end (CCW angles chosen so it passes the middle point). */
export function arcFrom3(a: CadPoint, m: CadPoint, b: CadPoint): { cx: number; cy: number; r: number; startAngle: number; endAngle: number } | null {
  const c = circleFrom3(a, m, b);
  if (!c) return null;
  const ang = (p: CadPoint) => normAngle(Math.atan2(p.y - c.cy, p.x - c.cx) / RAD);
  const sa = ang(a);
  const ea = ang(b);
  const ma = ang(m);
  return angleOnArc(ma, sa, ea) ? { ...c, startAngle: sa, endAngle: ea } : { ...c, startAngle: ea, endAngle: sa };
}

/** Sample points of an arc (deg), for polylines and export. */
export function sampleArc(cx: number, cy: number, r: number, start: number, end: number, steps = 32): CadPoint[] {
  const span = normAngle(end - start) || 360;
  const out: CadPoint[] = [];
  for (let i = 0; i <= steps; i++) out.push(arcPoint(cx, cy, r, start + (span * i) / steps));
  return out;
}

export function boundsCenter(b: CadBounds): CadPoint {
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}
