import type { CadEntity, CadPoint } from '../types/cad';
import type { LibraryPart, PartGraphic } from '../types';
import { parseDxfToCadDocument } from '../utils/dxfEngine';

/**
 * Front view of a manufacturer part, drawn in the panel layout as the real device looks:
 * - from the maker's DXF drawing (the exact one): the sheet usually holds a frame, several
 *   views (front, side, top) and dimensions; the front view is picked out of it;
 * - from the EPLAN panel-layout macro (MacroFuncType 6) in the .edz.
 * Result: millimetres from the top-left corner, y down (PartGraphic).
 */

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const r2 = (v: number) => {
  const n = Math.round(v * 100) / 100;
  return n === 0 ? 0 : n;
};

/** Douglas–Peucker on a flat x, y list. */
function simplify(pts: number[], tol: number): number[] {
  const n = pts.length / 2;
  if (n <= 2 || tol <= 0) return pts;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = pts[2 * a];
    const ay = pts[2 * a + 1];
    const dx = pts[2 * b] - ax;
    const dy = pts[2 * b + 1] - ay;
    const len2 = dx * dx + dy * dy;
    let best = -1;
    let bd = t2;
    for (let i = a + 1; i < b; i++) {
      const px = pts[2 * i] - ax;
      const py = pts[2 * i + 1] - ay;
      let d: number;
      if (len2 === 0) d = px * px + py * py;
      else {
        const c = px * dy - py * dx;
        d = (c * c) / len2;
      }
      if (d > bd) {
        bd = d;
        best = i;
      }
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[2 * i], pts[2 * i + 1]);
  return out;
}

/** Rounded to 0.01 mm, simplified, repeated points dropped. */
function finishLine(pts: number[], tol: number): number[] | null {
  const s = simplify(pts, tol);
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 2) {
    const x = r2(s[i]);
    const y = r2(s[i + 1]);
    if (out.length && out[out.length - 2] === x && out[out.length - 1] === y) continue;
    out.push(x, y);
  }
  return out.length >= 4 ? out : null;
}

function pointCount(g: Pick<PartGraphic, 'lines'>): number {
  return g.lines.reduce((n, l) => n + l.length / 2, 0);
}

// ---------------------------------------------------------------------------
// EDZ: EPLAN panel-layout macro (.ema, MacroFuncType 6)
// ---------------------------------------------------------------------------

function decodeXml(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function attrsOf(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /(\w+)="([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out[m[1]] = m[2];
  return out;
}

function xy(s: string | undefined): [number, number] | null {
  if (!s) return null;
  const [a, b] = s.split('/');
  const x = parseFloat(a);
  const y = parseFloat(b);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

/** EPLAN multilingual text: the language-neutral one, else English, else the first. */
function emaText(v: string): string {
  const s = decodeXml(v);
  const texts = new Map<string, string>();
  const re = /([a-z?]{2}_[A-Z?]{2})@([^;]*);?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) if (!texts.has(m[1])) texts.set(m[1], m[2]);
  if (!texts.size) return s;
  return texts.get('??_??') ?? texts.get('en_US') ?? [...texts.values()][0];
}

/** Front view in the panel-layout variant of an EPLAN window macro, if it has one. */
export function emaLayoutGraphic(ema: string, file?: string): PartGraphic | undefined {
  const head = /<MacroVariant\b[^>]*\bMacroFuncType="6"[^>]*>/.exec(ema);
  if (!head) return undefined;
  const end = ema.indexOf('</MacroVariant>', head.index);
  const v = ema.slice(head.index, end < 0 ? undefined : end);

  // Drawn in mm, y up, the device's top-left at the origin (y down to −height).
  const lines: number[][] = [];
  const arcs: number[][] = [];
  const texts: PartGraphic['texts'] = [];
  let place: Box | null = null;
  const geo: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const grow = (x: number, y: number) => {
    geo.minX = Math.min(geo.minX, x);
    geo.maxX = Math.max(geo.maxX, x);
    geo.minY = Math.min(geo.minY, y);
    geo.maxY = Math.max(geo.maxY, y);
  };

  const re = /<(S\d+x\d+)\b([^>]*?)\/?>(\s*<S54x505\b([^>]*?)\/>)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(v))) {
    const tag = m[1];
    const a = attrsOf(m[2]);
    const layer = Number(a.A411);
    if (tag === 'S89x5') {
      // Placement area: the device's outline.
      const p = xy(a.A1651);
      const q = xy(a.A1652);
      if (p && q) place = { minX: Math.min(p[0], q[0]), minY: Math.min(p[1], q[1]), maxX: Math.max(p[0], q[0]), maxY: Math.max(p[1], q[1]) };
      continue;
    }
    // Graphics and texts only (layers 100…199); macro outline, placeholders: no.
    if (!(layer >= 100 && layer < 200)) continue;
    if (tag === 'S31x5') {
      const p = xy(a.A531);
      const q = xy(a.A532);
      if (!p || !q) continue;
      lines.push([p[0], p[1], q[0], q[1]]);
      grow(...p);
      grow(...q);
    } else if (tag === 'S34x5') {
      const pts = (a.A621 ?? '').split(';').map(xy).filter((p): p is [number, number] => !!p);
      if (pts.length < 2) continue;
      lines.push(pts.flat());
      pts.forEach((p) => grow(...p));
    } else if (tag === 'S32x5') {
      const c = xy(a.A555);
      const rv = xy(a.A556);
      if (!c || !rv) continue;
      const R = Math.hypot(rv[0], rv[1]);
      const phi = Math.atan2(rv[1], rv[0]);
      const ratio = Number.isFinite(parseFloat(a.A557)) ? parseFloat(a.A557) : 1;
      const a0 = parseFloat(a.A553) || 0;
      let a1 = parseFloat(a.A554);
      if (!Number.isFinite(a1)) a1 = Math.PI * 2;
      if (!(R > 0)) continue;
      grow(c[0] - R, c[1] - R);
      grow(c[0] + R, c[1] + R);
      if (Math.abs(ratio - 1) > 1e-3 && ratio > 0) {
        // Ellipse (arc): as a polyline.
        const span = a1 > a0 ? a1 - a0 : a1 - a0 + Math.PI * 2;
        const n = 48;
        const pts: number[] = [];
        for (let k = 0; k <= n; k++) {
          const t = a0 + (span * k) / n;
          const ex = R * Math.cos(t);
          const ey = R * ratio * Math.sin(t);
          pts.push(c[0] + ex * Math.cos(phi) - ey * Math.sin(phi), c[1] + ex * Math.sin(phi) + ey * Math.cos(phi));
        }
        lines.push(pts);
      } else {
        // Counter-clockwise (y up) from a0 to a1: [cx, cy, r, start, end] in y-up degrees for now.
        arcs.push([c[0], c[1], R, ((a0 + phi) * 180) / Math.PI, ((a1 + phi) * 180) / Math.PI]);
      }
    } else if (tag === 'S30x5') {
      const p = xy(a.A501);
      const s = emaText(a.A511 ?? '').replace(/\r/g, '');
      if (!p || !s.trim()) continue;
      const st = attrsOf(m[4] ?? '');
      const h = parseFloat(st.A961) > 0 ? parseFloat(st.A961) : 2.5;
      const ang = parseFloat(st.A962) || 0;
      // Justification "VH": 2 = middle / centre (22 = centred both ways); 0 = bottom left.
      const just = Number(a.A506) || 0;
      const hj = just % 10;
      const vj = Math.floor(just / 10);
      const rows = s.split('\n');
      const w = Math.max(...rows.map((l) => l.length)) * h * 0.6;
      const tall = h * (1 + 1.2 * (rows.length - 1));
      const dx = hj === 2 ? -w / 2 : hj === 3 ? -w : 0;
      // From the reference point to the first base line, y up.
      const dy = vj === 2 ? tall / 2 - h * 0.72 : vj === 1 ? -h * 0.72 : 0;
      const ox = p[0] + dx * Math.cos(ang) - dy * Math.sin(ang);
      const oy = p[1] + dx * Math.sin(ang) + dy * Math.cos(ang);
      texts.push({ x: ox, y: oy, s, h, r: (-ang * 180) / Math.PI });
    }
  }
  // Some maker macros hold stray pieces far outside the device (a very flat ellipse 800 mm
  // long in the S7-1200 G2): drop what reaches well beyond the placement area.
  if (place) {
    const p = place;
    const tol = Math.max(5, 0.1 * Math.max(p.maxX - p.minX, p.maxY - p.minY));
    const fits = (xs: number[], ys: number[]) =>
      Math.min(...xs) >= p.minX - tol && Math.max(...xs) <= p.maxX + tol && Math.min(...ys) >= p.minY - tol && Math.max(...ys) <= p.maxY + tol;
    const keptLines = lines.filter((l) => fits(l.filter((_, i) => i % 2 === 0), l.filter((_, i) => i % 2 === 1)));
    const keptArcs = arcs.filter(([cx, cy, r, s, e]) => {
      const xs: number[] = [];
      const ys: number[] = [];
      const span = e > s ? e - s : e - s + 360;
      for (let k = 0; k <= 16; k++) {
        const t = ((s + (span * k) / 16) * Math.PI) / 180;
        xs.push(cx + r * Math.cos(t));
        ys.push(cy + r * Math.sin(t));
      }
      return fits(xs, ys);
    });
    lines.splice(0, lines.length, ...keptLines);
    arcs.splice(0, arcs.length, ...keptArcs);
  }
  if (!lines.length && !arcs.length) return undefined;
  const box = place ?? geo;
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  if (!(w > 0 && h > 0)) return undefined;
  const X = (x: number) => x - box.minX;
  const Y = (y: number) => box.maxY - y;
  const out: PartGraphic = { w: r2(w), h: r2(h), src: 'edz', file, lines: [], arcs: [], texts: [] };
  for (const l of lines) {
    const t: number[] = [];
    for (let i = 0; i < l.length; i += 2) t.push(X(l[i]), Y(l[i + 1]));
    const f = finishLine(t, 0.01);
    if (f) out.lines.push(f);
  }
  for (const [cx, cy, r, s, e] of arcs) {
    const full = e - s >= 359.999;
    // y flipped: counter-clockwise from s to e becomes clockwise on screen from −e to −s.
    out.arcs.push(full ? [r2(X(cx)), r2(Y(cy)), r2(r), 0, 360] : [r2(X(cx)), r2(Y(cy)), r2(r), r2(-e), r2(-s)]);
  }
  for (const t of texts) out.texts.push({ x: r2(X(t.x)), y: r2(Y(t.y)), s: t.s, h: r2(t.h), ...(r2(t.r ?? 0) ? { r: r2(t.r ?? 0) } : {}) });
  return out;
}

// ---------------------------------------------------------------------------
// DXF: the maker's drawing
// ---------------------------------------------------------------------------

/** Layers of what is not the device: frame, title block, dimensions, notes, centre lines. */
const ANNOTATION_LAYER = /(dim|bema|ma(ss|ß)|frame|rahmen|title|border|schrift|tip|note|hinweis|center|centre|mitte|phantom|hatch|symbol|achs)/i;

export interface DxfView extends Box {
  /** Entities in it. */
  count: number;
  score: number;
}

export interface DxfDrawing {
  name: string;
  /** The device's lines and texts (drawing units, y up): no dimensions, frame layers, hidden layers. */
  entities: CadEntity[];
  bounds: Box;
  /** Views found on the sheet, the likely front view first. */
  views: DxfView[];
  /** Millimetres per drawing unit: $INSUNITS × the drawing scale read from the dimensions. */
  mmPerUnit: number;
  /** How mmPerUnit was found, for the user. */
  scaleNote: string;
}

function emptyBox(): Box {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function addPt(b: Box, x: number, y: number) {
  if (x < b.minX) b.minX = x;
  if (x > b.maxX) b.maxX = x;
  if (y < b.minY) b.minY = y;
  if (y > b.maxY) b.maxY = y;
}

function unionBox(a: Box, b: Box): Box {
  return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

const bw = (b: Box) => b.maxX - b.minX;
const bh = (b: Box) => b.maxY - b.minY;

function inside(a: Box, b: Box, tol: number): boolean {
  return a.minX >= b.minX - tol && a.maxX <= b.maxX + tol && a.minY >= b.minY - tol && a.maxY <= b.maxY + tol;
}

function overlaps(a: Box, b: Box, tol: number): boolean {
  return a.minX <= b.maxX + tol && b.minX <= a.maxX + tol && a.minY <= b.maxY + tol && b.minY <= a.maxY + tol;
}

function arcAngles(s: number, e: number): number[] {
  let span = (((e - s) % 360) + 360) % 360;
  if (span === 0) span = 360;
  const out = [s, s + span];
  for (let k = Math.ceil(s / 90) * 90; k < s + span; k += 90) out.push(k);
  return out;
}

function rectPoints(e: Extract<CadEntity, { type: 'rect' }>): CadPoint[] {
  const a = ((e.rotation ?? 0) * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    [0, 0],
    [e.width, 0],
    [e.width, e.height],
    [0, e.height],
  ].map(([u, v]) => ({ x: e.x + u * c - v * s, y: e.y + u * s + v * c }));
}

/** Bounding box of an entity (texts: their approximate extent). */
function entityBox(e: CadEntity): Box {
  const b = emptyBox();
  switch (e.type) {
    case 'line':
      addPt(b, e.x1, e.y1);
      addPt(b, e.x2, e.y2);
      break;
    case 'polyline':
      for (const p of e.points) addPt(b, p.x, p.y);
      break;
    case 'circle':
      addPt(b, e.cx - e.r, e.cy - e.r);
      addPt(b, e.cx + e.r, e.cy + e.r);
      break;
    case 'arc':
      for (const t of arcAngles(e.startAngle, e.endAngle)) {
        const a = (t * Math.PI) / 180;
        addPt(b, e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a));
      }
      break;
    case 'rect':
      for (const p of rectPoints(e)) addPt(b, p.x, p.y);
      break;
    case 'text': {
      const w = e.text.length * e.height * 0.78;
      const a = ((e.rotation ?? 0) * Math.PI) / 180;
      for (const [u, v] of [
        [0, 0],
        [w, 0],
        [w, e.height],
        [0, e.height],
      ])
        addPt(b, e.x + u * Math.cos(a) - v * Math.sin(a), e.y + u * Math.sin(a) + v * Math.cos(a));
      break;
    }
    default:
      break;
  }
  return b;
}

const SHEET_RATIO = Math.SQRT2;

/** What a view title says the view is: "Vorne / Front", "Vorne offen / Front open", "Links / Left"… */
type ViewKind = 'front' | 'open' | 'side';

function titleKind(text: string): ViewKind | undefined {
  if (/(front|vorne|vorder)\W*(open|offen|ge(ö|oe)ffnet)|(open|offen)\W*(front|vorne)/i.test(text)) return 'open';
  if (/\b(front|vorne|vorderansicht|frontansicht)\b|mặt trước/i.test(text)) return 'front';
  if (/\b(left|links|right|rechts|top|oben|bottom|unten|back|hinten|rear|side|seite|iso|isometric|draufsicht|seitenansicht)\b|mặt (bên|trên|dưới|sau)/i.test(text)) return 'side';
  return undefined;
}

function layerKind(layer: string): ViewKind | undefined {
  if (/front_?o\b|front.?open|offen/i.test(layer)) return 'open';
  if (/front|vorder/i.test(layer)) return 'front';
  if (/\b(top|left|right|side|back|rear|bottom|iso)\b|_(top|left|right|side|back|bottom|iso)|seite|drauf|unten|oben/i.test(layer)) return 'side';
  return undefined;
}

const KIND_SCORE: Record<ViewKind, number> = { front: 90, open: 75, side: -45 };

interface Title {
  x: number;
  y: number;
  kind: ViewKind;
}

interface Cluster {
  b: Box;
  count: number;
  kinds: Record<ViewKind, number>;
}

/** Distance from a point to a box (0 inside). */
function boxDistance(b: Box, x: number, y: number): number {
  const dx = Math.max(b.minX - x, 0, x - b.maxX);
  const dy = Math.max(b.minY - y, 0, y - b.maxY);
  return Math.hypot(dx, dy);
}

/**
 * Views of the drawing: the line work split into groups that touch one another, groups lying
 * inside or over one another merged, the sheet frame left out. Best guess of the front view
 * first: its title ("Front", "Vorne"…) or layer, the size of the part, a side view beside it and
 * a top view below or above it (ISO / US projection).
 */
function findViews(ents: CadEntity[], bounds: Box, part: LibraryPart | undefined, mmPerUnit: number, titles: Title[]): DxfView[] {
  const ext = Math.max(bw(bounds), bh(bounds)) || 1;
  const tol = ext * 5e-4;
  const edgeTol = ext * 0.01;
  const geo = ents.map((e, i) => ({ e, i })).filter(({ e }) => e.type !== 'text');
  const boxes = ents.map(entityBox);

  // Pieces: a big polyline or rectangle (the frame) by its segments, else the whole entity.
  const pieces: { b: Box; i: number; edge: boolean }[] = [];
  /** A line along an edge of the whole drawing, about as long as it: a border round everything. */
  const isEdge = (b: Box) =>
    (bh(b) <= edgeTol && bw(b) >= bw(bounds) * 0.9 && (b.minY - bounds.minY <= edgeTol || bounds.maxY - b.maxY <= edgeTol)) ||
    (bw(b) <= edgeTol && bh(b) >= bh(bounds) * 0.9 && (b.minX - bounds.minX <= edgeTol || bounds.maxX - b.maxX <= edgeTol));
  for (const { e, i } of geo) {
    const b = boxes[i];
    const big = bw(b) > ext * 0.25 && bh(b) > ext * 0.25;
    if (big && (e.type === 'polyline' || e.type === 'rect')) {
      const pts = e.type === 'rect' ? rectPoints(e) : e.points;
      const n = e.type === 'rect' || e.closed ? pts.length : pts.length - 1;
      for (let k = 0; k < n; k++) {
        const p = pts[k];
        const q = pts[(k + 1) % pts.length];
        const s = emptyBox();
        addPt(s, p.x, p.y);
        addPt(s, q.x, q.y);
        pieces.push({ b: s, i, edge: isEdge(s) });
      }
    } else pieces.push({ b, i, edge: isEdge(b) });
  }

  function cluster(use: typeof pieces): Cluster[] {
    // Union-find over touching pieces (sweep along x).
    const parent = new Int32Array(ents.length).map((_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    const sorted = [...use].sort((p, q) => p.b.minX - q.b.minX);
    let active: typeof pieces = [];
    for (const p of sorted) {
      if (active.length > 64) active = active.filter((a) => a.b.maxX >= p.b.minX - tol);
      for (const a of active) {
        if (a.b.maxX < p.b.minX - tol) continue;
        if (a.b.minY <= p.b.maxY + tol && p.b.minY <= a.b.maxY + tol) {
          const x = find(a.i);
          const y = find(p.i);
          if (x !== y) parent[y] = x;
        }
      }
      active.push(p);
    }
    const groups = new Map<number, Cluster>();
    const seen = new Set<number>();
    for (const { i } of use) {
      if (seen.has(i)) continue;
      seen.add(i);
      const r = find(i);
      const g = groups.get(r) ?? { b: emptyBox(), count: 0, kinds: { front: 0, open: 0, side: 0 } };
      g.b = unionBox(g.b, boxes[i]);
      g.count++;
      const k = layerKind(ents[i].layer);
      if (k) g.kinds[k]++;
      groups.set(r, g);
    }

    let list = [...groups.values()].filter((g) => Math.max(bw(g.b), bh(g.b)) >= ext * 0.015);
    // The frame: about the whole sheet, the proportions of an A-size sheet, with views inside.
    const isFrame = (g: Cluster) => {
      const ratio = Math.max(bw(g.b), bh(g.b)) / Math.max(1e-9, Math.min(bw(g.b), bh(g.b)));
      return (
        bw(g.b) >= bw(bounds) * 0.85 &&
        bh(g.b) >= bh(bounds) * 0.85 &&
        Math.abs(ratio - SHEET_RATIO) < 0.08 &&
        list.some((o) => o !== g && inside(o.b, g.b, tol) && Math.max(bw(o.b), bh(o.b)) >= ext * 0.05)
      );
    };
    const frames = list.filter(isFrame);
    list = list.filter((g) => !frames.includes(g));

    // Groups inside or over one another: one view.
    list.sort((a, b) => bw(b.b) * bh(b.b) - bw(a.b) * bh(a.b));
    let merged = true;
    while (merged) {
      merged = false;
      for (let a = 0; a < list.length && !merged; a++) {
        for (let b = a + 1; b < list.length; b++) {
          if (overlaps(list[a].b, list[b].b, -tol)) {
            const A = list[a];
            const B = list[b];
            list[a] = {
              b: unionBox(A.b, B.b),
              count: A.count + B.count,
              kinds: { front: A.kinds.front + B.kinds.front, open: A.kinds.open + B.kinds.open, side: A.kinds.side + B.kinds.side },
            };
            list.splice(b, 1);
            merged = true;
            break;
          }
        }
      }
    }
    return list.filter((g) => Math.max(bw(g.b), bh(g.b)) >= ext * 0.04 && g.count >= 2);
  }

  // Lines round the whole drawing: a frame when the views come apart without them, else the
  // device's own outline (a drawing of one view).
  let list = cluster(pieces.filter((p) => !p.edge));
  if (list.length < 2 && pieces.some((p) => p.edge)) list = cluster(pieces);
  if (!list.length) return [{ ...bounds, count: ents.length, score: 0 }];

  // View titles: to the nearest view, close to it.
  const titled = new Map<Cluster, ViewKind[]>();
  for (const t of titles) {
    let best: Cluster | undefined;
    let bd = Infinity;
    for (const g of list) {
      const d = boxDistance(g.b, t.x, t.y);
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    if (best && bd <= Math.max(bw(best.b), bh(best.b)) * 0.5) titled.set(best, [...(titled.get(best) ?? []), t.kind]);
  }

  const total = list.reduce((s, g) => s + bw(g.b) * bh(g.b), 0) || 1;
  const pw = part?.widthMm;
  const ph = part?.heightMm;
  const views = list.map((g) => {
    const b = g.b;
    let score = ((bw(b) * bh(b)) / total) * 10;
    const byLayer = (['front', 'open', 'side'] as const).find((k) => g.kinds[k] > g.count / 2);
    if (byLayer) score += byLayer === 'front' ? 100 : byLayer === 'open' ? 85 : -50;
    const kinds = titled.get(g) ?? [];
    if (kinds.length) score += Math.max(...kinds.map((k) => KIND_SCORE[k]));
    if (pw && ph) {
      const w = bw(b) * mmPerUnit;
      const h = bh(b) * mmPerUnit;
      if (Math.abs(w / pw - 1) < 0.06 && Math.abs(h / ph - 1) < 0.06) score += 60;
      else if (Math.abs(w / h / (pw / ph) - 1) < 0.05) score += 30;
    }
    // A view on its right at the same height, one above or below at the same place across.
    const yOverlap = (o: Box) => Math.min(o.maxY, b.maxY) - Math.max(o.minY, b.minY) > bh(b) * 0.5;
    const xOverlap = (o: Box) => Math.min(o.maxX, b.maxX) - Math.max(o.minX, b.minX) > bw(b) * 0.5;
    if (list.some((o) => o.b !== b && o.b.minX > b.maxX && yOverlap(o.b))) score += 5;
    if (list.some((o) => o.b !== b && (o.b.maxY < b.minY || o.b.minY > b.maxY) && xOverlap(o.b))) score += 5;
    return { ...b, count: g.count, score };
  });
  return views.sort((a, b) => b.score - a.score);
}

/** Dimension value ("45", "74,4", "Ø5,5", "2x M4", "1:1"). */
const NUMERIC_TEXT = /^[\s()RØø⌀∅M±+\-]*\d+([.,]\d+)?(\s*[x×:]\s*M?\d+([.,]\d+)?)?\s*(mm|°)?[\s()]*$/i;
/** Words of a title block. */
const SHEET_WORDS = /\b(format|size|scale|ma(ss|ß)stab|blatt|sheet|drawn|gezeichnet|datum|date|title|benennung|zeichnungs?nr|revision|approved|checked|gepr(ü|ue)ft|projection)\b/i;

/**
 * Layers that hold the dimensions or the frame although named like anything ("200", "201"):
 * a minor layer (a quarter of the lines at most) with dimension values next to its lines, or
 * title block words.
 */
function annotationLayers(ents: CadEntity[]): Set<string> {
  const stat = new Map<string, { geo: number; num: number; sheet: number }>();
  let geo = 0;
  for (const e of ents) {
    const s = stat.get(e.layer) ?? { geo: 0, num: 0, sheet: 0 };
    if (e.type === 'text') {
      if (NUMERIC_TEXT.test(e.text)) s.num++;
      if (SHEET_WORDS.test(e.text)) s.sheet++;
    } else {
      s.geo++;
      geo++;
    }
    stat.set(e.layer, s);
  }
  const out = new Set<string>();
  for (const [layer, s] of stat) if (s.geo < geo * 0.25 && ((s.num >= 2 && s.geo >= s.num) || s.sheet >= 1)) out.add(layer);
  return out;
}

const UNIT_MM: Record<number, number> = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 8: 0.0000254, 9: 0.0254, 10: 914.4, 13: 0.001, 14: 100 };

/** A maker's DXF drawing: its line work without annotations, and the views on it. */
export function readDxfDrawing(text: string, name: string, part?: LibraryPart): DxfDrawing {
  const { doc, insUnits, dimScale } = parseDxfToCadDocument(text, name, { annotations: false });
  const hidden = new Set(doc.layers.filter((l) => !l.visible).map((l) => l.name));
  const all = doc.entities.filter((e) => e.type !== 'dimension' && e.type !== 'device_block' && !hidden.has(e.layer));
  const notes = annotationLayers(all);
  const entities = all.filter((e) => !ANNOTATION_LAYER.test(e.layer) && !notes.has(e.layer));
  // Nothing left (everything on a layer named like a frame): keep every line.
  const kept = entities.some((e) => e.type !== 'text') ? entities : all;
  const bounds = kept.reduce<Box>((b, e) => (e.type === 'text' ? b : unionBox(b, entityBox(e))), emptyBox());
  if (!Number.isFinite(bounds.minX)) throw new Error('không có nét vẽ nào đọc được trong file');
  const titles: Title[] = [];
  for (const e of all) {
    if (e.type !== 'text' || e.text.length > 60) continue;
    const kind = titleKind(e.text);
    if (!kind) continue;
    const b = entityBox(e);
    titles.push({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, kind });
  }

  let mmPerUnit = (insUnits && UNIT_MM[insUnits]) || 1;
  const scaleNotes: string[] = [insUnits === 1 ? 'đơn vị inch' : insUnits && insUnits !== 4 && UNIT_MM[insUnits] ? `đơn vị ×${UNIT_MM[insUnits]} mm` : 'đơn vị mm'];
  if (dimScale && Math.abs(dimScale - 1) > 0.01) {
    mmPerUnit *= dimScale;
    scaleNotes.push(`tỉ lệ bản vẽ 1:${r2(dimScale)} (theo kích thước ghi trên bản vẽ)`);
  }
  let views = findViews(kept, bounds, part, mmPerUnit, titles);
  // No scale read and a view is the part at another plain scale (1:2, 2:1, inch…): use it.
  if (!dimScale && part?.widthMm && part.heightMm) {
    const nice = [2, 0.5, 2.5, 0.4, 5, 0.2, 10, 0.1, 25.4, 1 / 25.4, 4, 0.25];
    const fits = (v: Box, k: number) =>
      Math.abs(part.widthMm! / (bw(v) * mmPerUnit * k) - 1) < 0.04 && Math.abs(part.heightMm! / (bh(v) * mmPerUnit * k) - 1) < 0.04;
    const atOne = views.some((v) => fits(v, 1));
    const hit = atOne ? undefined : nice.find((k) => views.slice(0, 6).some((v) => fits(v, k)));
    if (hit) {
      mmPerUnit *= hit;
      scaleNotes.push(`tỉ lệ ×${r2(hit)} cho khớp kích thước linh kiện`);
      views = findViews(kept, bounds, part, mmPerUnit, titles);
    }
  }
  return { name, entities: kept, bounds, views, mmPerUnit, scaleNote: scaleNotes.join(', ') };
}

/**
 * The lines and texts inside `box` (drawing units) as a front view of real size: `mmPerUnit`
 * millimetres per drawing unit.
 */
export function dxfViewGraphic(d: DxfDrawing, box: Box, mmPerUnit: number, file?: string): PartGraphic {
  const k = mmPerUnit;
  const tol = Math.max(bw(box), bh(box)) * 0.01;
  const X = (x: number) => (x - box.minX) * k;
  const Y = (y: number) => (box.maxY - y) * k;
  const raw: number[][] = [];
  const arcs: number[][] = [];
  const texts: PartGraphic['texts'] = [];
  let last: number[] | null = null;
  const push = (pts: number[]) => {
    // Joined to the previous line when it starts where that one ends.
    if (last && pts.length === 4 && Math.abs(last[last.length - 2] - pts[0]) < 1e-6 && Math.abs(last[last.length - 1] - pts[1]) < 1e-6) {
      last.push(pts[2], pts[3]);
      return;
    }
    last = pts;
    raw.push(pts);
  };
  for (const e of d.entities) {
    if (e.type === 'text') {
      if (!(e.x >= box.minX - tol && e.x <= box.maxX + tol && e.y >= box.minY - tol && e.y <= box.maxY + tol)) continue;
      const rot = -(e.rotation ?? 0);
      texts.push({ x: r2(X(e.x)), y: r2(Y(e.y)), s: e.text, h: r2((e.height * k) / 0.72), ...(r2(rot) ? { r: r2(rot) } : {}) });
      continue;
    }
    if (!inside(entityBox(e), box, tol)) continue;
    switch (e.type) {
      case 'line':
        push([X(e.x1), Y(e.y1), X(e.x2), Y(e.y2)]);
        break;
      case 'polyline': {
        const pts = e.points.flatMap((p) => [X(p.x), Y(p.y)]);
        if (e.closed && e.points.length > 2) pts.push(pts[0], pts[1]);
        last = null;
        raw.push(pts);
        break;
      }
      case 'rect': {
        const pts = rectPoints(e).flatMap((p) => [X(p.x), Y(p.y)]);
        last = null;
        raw.push([...pts, pts[0], pts[1]]);
        break;
      }
      case 'circle':
        arcs.push([r2(X(e.cx)), r2(Y(e.cy)), r2(e.r * k), 0, 360]);
        break;
      case 'arc': {
        // Counter-clockwise (y up) from start to end = clockwise on screen from −end to −start.
        let s = -e.endAngle;
        let t = -e.startAngle;
        while (t <= s) t += 360;
        while (s < 0) {
          s += 360;
          t += 360;
        }
        arcs.push([r2(X(e.cx)), r2(Y(e.cy)), r2(e.r * k), r2(s), r2(t)]);
        break;
      }
      default:
        break;
    }
  }
  const g: PartGraphic = { w: r2(bw(box) * k), h: r2(bh(box) * k), src: 'dxf', file, lines: [], arcs, texts };
  // Simplified harder while the drawing is very heavy (spline-sampled curves, lettering).
  for (const t of [0.02, 0.05, 0.1, 0.2, 0.3]) {
    g.lines = raw.map((l) => finishLine(l, t)).filter((l): l is number[] => !!l);
    if (pointCount(g) < 20000) break;
  }
  return g;
}

/** SVG path (y down) of a graphic's lines and arcs, for previews. */
export function graphicSvgPath(g: Pick<PartGraphic, 'lines' | 'arcs'>): string {
  const parts: string[] = [];
  for (const l of g.lines) {
    let s = `M${l[0]} ${l[1]}`;
    for (let i = 2; i < l.length; i += 2) s += `L${l[i]} ${l[i + 1]}`;
    parts.push(s);
  }
  for (const [cx, cy, r, s, e] of g.arcs) {
    if (e - s >= 359.99) {
      parts.push(`M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`);
      continue;
    }
    const a = (s * Math.PI) / 180;
    const b = (e * Math.PI) / 180;
    const x1 = cx + r * Math.cos(a);
    const y1 = cy + r * Math.sin(a);
    const x2 = cx + r * Math.cos(b);
    const y2 = cy + r * Math.sin(b);
    parts.push(`M${r2(x1)} ${r2(y1)}A${r} ${r} 0 ${e - s > 180 ? 1 : 0} 1 ${r2(x2)} ${r2(y2)}`);
  }
  return parts.join('');
}

/** SVG path of a whole DXF drawing (drawing units, y flipped to down), for the view picker. */
export function drawingSvgPath(d: DxfDrawing): string {
  const g = dxfViewGraphic(d, d.bounds, 1);
  return graphicSvgPath(g);
}

/** Bounding box of the line work lying wholly inside `region` (a region dragged round a view). */
export function entitiesBox(d: DxfDrawing, region: Box): Box | undefined {
  const tol = Math.max(bw(region), bh(region)) * 0.002;
  let b = emptyBox();
  for (const e of d.entities) {
    if (e.type === 'text') continue;
    const eb = entityBox(e);
    if (inside(eb, region, tol)) b = unionBox(b, eb);
  }
  return Number.isFinite(b.minX) && bw(b) > 0 && bh(b) > 0 ? b : undefined;
}

/** The graphic turned 90° clockwise (as seen on the screen), `turns` times. */
export function rotateGraphic(g: PartGraphic, turns: number): PartGraphic {
  let out = g;
  for (let i = 0; i < ((turns % 4) + 4) % 4; i++) {
    const h = out.h;
    // (x, y) → (h − y, x): a quarter turn clockwise with y down.
    out = {
      ...out,
      w: out.h,
      h: out.w,
      lines: out.lines.map((l) => {
        const n: number[] = new Array(l.length);
        for (let k = 0; k < l.length; k += 2) {
          n[k] = r2(h - l[k + 1]);
          n[k + 1] = l[k];
        }
        return n;
      }),
      arcs: out.arcs.map(([cx, cy, r, s, e]) => [r2(h - cy), cx, r, s + 90, e + 90]),
      texts: out.texts.map((t) => ({ ...t, x: r2(h - t.y), y: t.x, r: (((t.r ?? 0) + 90) % 360) || undefined })),
    };
  }
  return out;
}

/** The graphic at another size (its drawing scaled). */
export function scaleGraphic(g: PartGraphic, k: number): PartGraphic {
  if (Math.abs(k - 1) < 1e-9) return g;
  return {
    ...g,
    w: r2(g.w * k),
    h: r2(g.h * k),
    lines: g.lines.map((l) => l.map((v) => r2(v * k))),
    arcs: g.arcs.map(([cx, cy, r, s, e]) => [r2(cx * k), r2(cy * k), r2(r * k), s, e]),
    texts: g.texts.map((t) => ({ ...t, x: r2(t.x * k), y: r2(t.y * k), h: r2(t.h * k) })),
  };
}
