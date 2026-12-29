import { v4 as uuid } from 'uuid';
import type { CadDocument, CadEntity, CadLayer, CadLineType, CadPoint } from '../types/cad';
import type { DeviceInstance, PanelSheet, PartGraphic, SchematicSheet, SymbolInstance } from '../types';
import { dimensionGeometry, getCadBounds, rectCorners, sampleArc, textWidth } from './cadGeometry';
import { defOf } from '../data/symbolLibrary';
import { DEVICE_BY_TYPE, deviceBox, deviceSize } from '../data/deviceLibrary';
import { getPinAbsolute, getPinLabel, rotatePoint, routeWire } from '../geometry';
import { frameGeom, PX_PER_MM } from '../paper';
import { doorHoles, holeBox } from '../cutout';
import { panelSections } from '../panelSections';
import { textLines } from '../text';

/**
 * DXF engine (pure TypeScript): AutoCAD colour index, DXF → CadDocument reader (layers,
 * blocks, inserts, lines, polylines, circles, arcs, ellipses, texts), CadDocument → DXF R12
 * writer, and the wiring diagram / panel layout drawn as CAD entities.
 */

// ---------- AutoCAD Color Index ----------

const ACI: string[] = (() => {
  const hex = (r: number, g: number, b: number) =>
    '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  const t: string[] = new Array(256).fill('#ffffff');
  t[0] = '#000000';
  const fixed = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ffffff', '#808080', '#c0c0c0'];
  fixed.forEach((c, i) => (t[i + 1] = c));
  const values = [255, 204, 153, 127, 76];
  for (let i = 10; i <= 249; i++) {
    const hue = Math.floor((i - 10) / 10) * 15;
    const k = (i - 10) % 10;
    const v = values[Math.floor(k / 2)];
    const s = k % 2 ? 0.5 : 1;
    // HSV → RGB
    const c = v * s;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = v - c;
    const [r, g, b] =
      hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
    t[i] = hex(r + m, g + m, b + m);
  }
  const grays = [51, 80, 105, 130, 190, 255];
  grays.forEach((g, i) => (t[250 + i] = hex(g, g, g)));
  return t;
})();

export function aciToHex(aci: number): string {
  const i = Math.abs(Math.round(aci));
  return i >= 1 && i <= 255 ? ACI[i] : '#ffffff';
}

export function hexToAci(hex: string | undefined): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return 7;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  // White and black both draw as colour 7 (it follows the background).
  if ((r > 240 && g > 240 && b > 240) || (r < 16 && g < 16 && b < 16)) return 7;
  let best = 7;
  let bd = Infinity;
  for (let i = 1; i <= 255; i++) {
    if (i === 7) continue;
    const c = parseInt(ACI[i].slice(1), 16);
    const d = (((c >> 16) & 255) - r) ** 2 + (((c >> 8) & 255) - g) ** 2 + ((c & 255) - b) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

// ---------- Reading ----------

type Pair = [number, string];

interface Rec {
  type: string;
  pairs: Pair[];
}

function num(r: Rec, code: number, def = 0): number {
  const p = r.pairs.find((q) => q[0] === code);
  const v = p ? parseFloat(p[1]) : NaN;
  return Number.isFinite(v) ? v : def;
}

function str(r: Rec, code: number, def = ''): string {
  const p = r.pairs.find((q) => q[0] === code);
  return p ? p[1] : def;
}

/** Text of a DXF file: UTF-8, or Windows-1252 when it is not valid UTF-8 (older files). */
export function decodeDxfBytes(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch {
    return new TextDecoder('windows-1252').decode(u8);
  }
}

/** \U+1EA0 escapes and %% codes of AutoCAD texts. */
function decodeText(s: string): string {
  return s
    .replace(/\\U\+([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\M\+[0-9a-fA-F]([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dD]/g, '°')
    .replace(/%%[pP]/g, '±')
    .replace(/%%[uUoOkK]/g, '')
    .replace(/%%%/g, '%');
}

/** MTEXT without its format codes; lines split at \P. */
function mtextLines(raw: string): string[] {
  let s = raw;
  s = s.replace(/\\[Pp]/g, '\n');
  s = s.replace(/\\[fFHhCcAaWwQqTtpx][^;]*;/g, '');
  s = s.replace(/\\S([^;]*);/g, (_, x) => String(x).replace(/[#^/]/, '/'));
  s = s.replace(/\\[LlOoKkNn]/g, '');
  s = s.replace(/\\~/g, ' ');
  s = s.replace(/\\([\\{}])/g, '$1');
  s = s.replace(/(?<!\\)[{}]/g, '');
  return decodeText(s)
    .split('\n')
    .map((l) => l.trim());
}

function pairsOf(text: string): Pair[] {
  const lines = text.split(/\r\n|\r|\n/);
  const out: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (!Number.isFinite(code)) {
      // Stray empty line: resynchronise on the next line.
      i -= 1;
      continue;
    }
    out.push([code, lines[i + 1].replace(/\s+$/, '')]);
  }
  return out;
}

/** Sections of the file → their records (each starting at a group code 0). */
function sectionsOf(pairs: Pair[]): Map<string, Rec[]> {
  const out = new Map<string, Rec[]>();
  let section: string | null = null;
  let recs: Rec[] = [];
  let cur: Rec | null = null;
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0 && v === 'SECTION') {
      section = pairs[i + 1]?.[0] === 2 ? pairs[i + 1][1].trim().toUpperCase() : 'UNKNOWN';
      i++;
      recs = [];
      cur = null;
      continue;
    }
    if (c === 0 && v === 'ENDSEC') {
      if (section) out.set(section, recs);
      section = null;
      cur = null;
      continue;
    }
    if (!section) continue;
    if (c === 0) {
      cur = { type: v.trim().toUpperCase(), pairs: [] };
      recs.push(cur);
    } else if (cur) cur.pairs.push([c, v]);
  }
  return out;
}

interface Xf {
  // p' = t + R·(S·(p - base))
  bx: number;
  by: number;
  sx: number;
  sy: number;
  rot: number;
  tx: number;
  ty: number;
}

const IDENTITY: Xf[] = [];

function applyXf(p: CadPoint, chain: Xf[]): CadPoint {
  let q = p;
  // Innermost insert first.
  for (let i = chain.length - 1; i >= 0; i--) {
    const x = chain[i];
    const r = rotatePoint((q.x - x.bx) * x.sx, (q.y - x.by) * x.sy, x.rot);
    q = { x: r.x + x.tx, y: r.y + x.ty };
  }
  return q;
}

function chainScale(chain: Xf[]): { sx: number; sy: number; rot: number } {
  let sx = 1;
  let sy = 1;
  let rot = 0;
  for (const x of chain) {
    sx *= x.sx;
    sy *= x.sy;
    rot += x.rot;
  }
  return { sx, sy, rot };
}

const LINETYPES: Record<string, CadLineType> = { DASHED: 'DASHED', HIDDEN: 'DASHED', DASHED2: 'DASHED', CENTER: 'CENTER', DASHDOT: 'CENTER', CENTER2: 'CENTER' };

export interface DxfParseResult {
  doc: CadDocument;
  /** Entity kinds skipped (HATCH, SOLID…), with counts. */
  skipped: Record<string, number>;
  /** $INSUNITS of the file (0 unitless, 1 inch, 4 mm, 5 cm, 6 m), when written. */
  insUnits?: number;
  /**
   * Drawing scale read from the dimensions: measured value ÷ drawn length (2 on a 1:2 sheet),
   * when the dimensions agree on one.
   */
  dimScale?: number;
}

export interface DxfParseOptions {
  /** false: leave out dimensions and leaders (a maker's drawing used as a device picture). */
  annotations?: boolean;
}

/** Points along a SPLINE (control points with knots and weights, else its fit points). */
function splinePoints(r: Rec): CadPoint[] {
  const deg = Math.max(1, Math.round(num(r, 71, 3)));
  const knots: number[] = [];
  const weights: number[] = [];
  const ctrl: CadPoint[] = [];
  const fit: CadPoint[] = [];
  let cc: CadPoint | null = null;
  let fc: CadPoint | null = null;
  for (const [c, v] of r.pairs) {
    const n = parseFloat(v);
    if (c === 40) knots.push(n);
    else if (c === 41) weights.push(n);
    else if (c === 10) ctrl.push((cc = { x: n, y: 0 }));
    else if (c === 20 && cc) cc.y = n;
    else if (c === 11) fit.push((fc = { x: n, y: 0 }));
    else if (c === 21 && fc) fc.y = n;
  }
  const nc = ctrl.length;
  if (nc <= deg || knots.length !== nc + deg + 1) return fit.length >= 2 ? fit : ctrl;
  const w = weights.length === nc ? weights : ctrl.map(() => 1);
  const t0 = knots[deg];
  const t1 = knots[nc];
  if (!(t1 > t0)) return ctrl;
  const steps = Math.min(240, Math.max(8, (nc - deg) * 10));
  const out: CadPoint[] = [];
  for (let k = 0; k <= steps; k++) {
    const t = k === steps ? t1 : t0 + ((t1 - t0) * k) / steps;
    // Knot span holding t (the last non-empty one at the end).
    let s = deg;
    for (let i = deg; i < nc; i++) if (knots[i] <= t && knots[i] < knots[i + 1]) s = i;
    // de Boor in homogeneous coordinates.
    const d = Array.from({ length: deg + 1 }, (_, j) => {
      const p = ctrl[j + s - deg];
      const wj = w[j + s - deg];
      return { x: p.x * wj, y: p.y * wj, w: wj };
    });
    for (let q = 1; q <= deg; q++) {
      for (let j = deg; j >= q; j--) {
        const i = j + s - deg;
        const den = knots[i + deg + 1 - q] - knots[i];
        const a = den ? (t - knots[i]) / den : 0;
        d[j] = { x: (1 - a) * d[j - 1].x + a * d[j].x, y: (1 - a) * d[j - 1].y + a * d[j].y, w: (1 - a) * d[j - 1].w + a * d[j].w };
      }
    }
    const e = d[deg];
    if (e.w) out.push({ x: e.x / e.w, y: e.y / e.w });
  }
  return out;
}

/** Measured ÷ drawn length of the linear dimensions, when most agree. */
function dimensionScale(recs: Rec[]): number | undefined {
  const ratios: number[] = [];
  for (const r of recs) {
    if (r.type !== 'DIMENSION') continue;
    const kind = num(r, 70) & 7;
    if (kind > 1) continue;
    let measured = num(r, 42, NaN);
    if (!Number.isFinite(measured)) {
      const m = /^\s*[ØR]?\s*(\d+(?:[.,]\d+)?)\s*$/.exec(str(r, 1));
      measured = m ? parseFloat(m[1].replace(',', '.')) : NaN;
    }
    const dx = num(r, 14) - num(r, 13);
    const dy = num(r, 24) - num(r, 23);
    const a = (num(r, 50) * Math.PI) / 180;
    const drawn = kind === 1 ? Math.hypot(dx, dy) : Math.abs(dx * Math.cos(a) + dy * Math.sin(a));
    if (measured > 0 && drawn > 1e-6) ratios.push(measured / drawn);
  }
  if (!ratios.length) return undefined;
  ratios.sort((a, b) => a - b);
  const mid = ratios[Math.floor(ratios.length / 2)];
  const agree = ratios.filter((x) => Math.abs(x / mid - 1) < 0.02).length;
  return agree >= ratios.length / 2 ? mid : undefined;
}

export function parseDxfToCadDocument(text: string, name = 'Bản vẽ', opts: DxfParseOptions = {}): DxfParseResult {
  const sections = sectionsOf(pairsOf(text));
  const unitsMatch = /\$INSUNITS\s*\r?\n\s*70\s*\r?\n\s*(\d+)/.exec(text.slice(0, 200000));
  const layers = new Map<string, CadLayer>();
  const skipped: Record<string, number> = {};

  for (const r of sections.get('TABLES') ?? []) {
    if (r.type !== 'LAYER') continue;
    const lname = str(r, 2).trim();
    if (!lname) continue;
    const color = num(r, 62, 7);
    const flags = num(r, 70, 0);
    const lt = str(r, 6, 'CONTINUOUS').toUpperCase();
    const tc = r.pairs.find((p) => p[0] === 420);
    layers.set(lname, {
      name: lname,
      color: tc ? '#' + (parseInt(tc[1], 10) & 0xffffff).toString(16).padStart(6, '0') : aciToHex(color),
      visible: color >= 0 && !(flags & 1),
      locked: !!(flags & 4),
      lineType: LINETYPES[lt] ?? 'CONTINUOUS',
    });
  }

  // Blocks: name → base point and entity records.
  const blocks = new Map<string, { bx: number; by: number; recs: Rec[] }>();
  {
    let cur: { name: string; bx: number; by: number; recs: Rec[] } | null = null;
    for (const r of sections.get('BLOCKS') ?? []) {
      if (r.type === 'BLOCK') cur = { name: str(r, 2), bx: num(r, 10), by: num(r, 20), recs: [] };
      else if (r.type === 'ENDBLK') {
        if (cur) blocks.set(cur.name, cur);
        cur = null;
      } else if (cur) cur.recs.push(r);
    }
  }

  const out: CadEntity[] = [];
  const ensureLayer = (n: string) => {
    if (!layers.has(n)) layers.set(n, { name: n, color: '#ffffff', visible: true, locked: false, lineType: 'CONTINUOUS' });
  };

  const colorOf = (r: Rec, parentColor: string | undefined): string | undefined => {
    const tc = r.pairs.find((p) => p[0] === 420);
    if (tc) return '#' + (parseInt(tc[1], 10) & 0xffffff).toString(16).padStart(6, '0');
    const c = num(r, 62, 256);
    if (c === 256) return undefined;
    if (c === 0) return parentColor;
    return aciToHex(c);
  };

  const walk = (recs: Rec[], chain: Xf[], parentLayer: string | null, parentColor: string | undefined, depth: number) => {
    for (let i = 0; i < recs.length; i++) {
      const r = recs[i];
      let layer = str(r, 8, '0').trim() || '0';
      // Entities of a block on layer 0 take the layer of the insert.
      if (layer === '0' && parentLayer) layer = parentLayer;
      ensureLayer(layer);
      const color = colorOf(r, parentColor);
      const base = { id: uuid(), layer, ...(color ? { color } : {}) };
      const P = (x: number, y: number) => applyXf({ x, y }, chain);
      const S = chainScale(chain);
      const uniform = Math.abs(Math.abs(S.sx) - Math.abs(S.sy)) < 1e-9;
      const mirrored = S.sx * S.sy < 0;
      const pushPoly = (pts: CadPoint[], closed: boolean) => {
        if (pts.length >= 2) out.push({ ...base, type: 'polyline', points: pts.map((p) => P(p.x, p.y)), closed });
      };
      switch (r.type) {
        case 'LINE': {
          const a = P(num(r, 10), num(r, 20));
          const b = P(num(r, 11), num(r, 21));
          out.push({ ...base, type: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y });
          break;
        }
        case 'CIRCLE': {
          const cx = num(r, 10);
          const cy = num(r, 20);
          const rr = num(r, 40);
          if (uniform) {
            const c = P(cx, cy);
            out.push({ ...base, type: 'circle', cx: c.x, cy: c.y, r: rr * Math.abs(S.sx) });
          } else pushPoly(sampleArc(cx, cy, rr, 0, 360, 64).slice(0, -1), true);
          break;
        }
        case 'ARC': {
          const cx = num(r, 10);
          const cy = num(r, 20);
          const rr = num(r, 40);
          const sa = num(r, 50);
          const ea = num(r, 51);
          if (uniform && !mirrored) {
            const c = P(cx, cy);
            out.push({ ...base, type: 'arc', cx: c.x, cy: c.y, r: rr * Math.abs(S.sx), startAngle: sa + S.rot, endAngle: ea + S.rot });
          } else pushPoly(sampleArc(cx, cy, rr, sa, ea, 32), false);
          break;
        }
        case 'ELLIPSE': {
          const cx = num(r, 10);
          const cy = num(r, 20);
          const mx = num(r, 11);
          const my = num(r, 21);
          const ratio = num(r, 40, 1);
          let t0 = num(r, 41, 0);
          let t1 = num(r, 42, Math.PI * 2);
          if (t1 <= t0) t1 += Math.PI * 2;
          const full = Math.abs(t1 - t0 - Math.PI * 2) < 1e-6;
          const a = Math.hypot(mx, my);
          const ang = Math.atan2(my, mx);
          const pts: CadPoint[] = [];
          const n = 64;
          for (let k = 0; k <= n; k++) {
            if (full && k === n) break;
            const t = t0 + ((t1 - t0) * k) / n;
            const ex = a * Math.cos(t);
            const ey = a * ratio * Math.sin(t);
            pts.push({ x: cx + ex * Math.cos(ang) - ey * Math.sin(ang), y: cy + ex * Math.sin(ang) + ey * Math.cos(ang) });
          }
          pushPoly(pts, full);
          break;
        }
        case 'LWPOLYLINE': {
          const pts: { x: number; y: number; b: number }[] = [];
          let cur: { x: number; y: number; b: number } | null = null;
          for (const [c, v] of r.pairs) {
            if (c === 10) {
              cur = { x: parseFloat(v), y: 0, b: 0 };
              pts.push(cur);
            } else if (c === 20 && cur) cur.y = parseFloat(v);
            else if (c === 42 && cur) cur.b = parseFloat(v);
          }
          const closed = !!(num(r, 70) & 1);
          pushPoly(withBulges(pts, closed), closed);
          break;
        }
        case 'POLYLINE': {
          const flags = num(r, 70);
          const pts: { x: number; y: number; b: number }[] = [];
          let j = i + 1;
          for (; j < recs.length && recs[j].type === 'VERTEX'; j++) {
            const v = recs[j];
            // Skip spline frame control points and mesh faces.
            if (num(v, 70) & (16 | 128)) continue;
            pts.push({ x: num(v, 10), y: num(v, 20), b: num(v, 42) });
          }
          if (recs[j]?.type === 'SEQEND') i = j;
          else i = j - 1;
          if (flags & (16 | 64)) {
            skipped['POLYMESH'] = (skipped['POLYMESH'] ?? 0) + 1;
            break;
          }
          const closed = !!(flags & 1);
          pushPoly(withBulges(pts, closed), closed);
          break;
        }
        case 'TEXT':
        case 'ATTRIB': {
          const t = decodeText(str(r, 1));
          if (!t.trim()) break;
          const h = num(r, 40, 2.5) * Math.abs(S.sy);
          const rot = num(r, 50) + S.rot;
          const hj = num(r, 72);
          const vj = num(r, 73);
          let x = num(r, 10);
          let y = num(r, 20);
          if (hj || vj) {
            x = num(r, 11, x);
            y = num(r, 21, y);
          }
          const w = textWidth(t, h);
          // Offsets to the left end of the base line, in the text's own direction.
          let dx = 0;
          let dy = 0;
          if (hj === 1 || hj === 4) dx = -w / 2;
          else if (hj === 2) dx = -w;
          if (hj === 4 || vj === 2) dy = -h / 2;
          else if (vj === 3) dy = -h;
          else if (vj === 1) dy = 0;
          const p = P(x, y);
          const o = rotatePoint(dx, dy, rot);
          out.push({ ...base, type: 'text', x: p.x + o.x, y: p.y + o.y, text: t, height: h, ...(rot ? { rotation: rot } : {}) });
          break;
        }
        case 'MTEXT': {
          let raw = '';
          for (const [c, v] of r.pairs) if (c === 3 || c === 1) raw += v;
          const lines = mtextLines(raw).filter((l, k, a) => l || k < a.length - 1);
          if (!lines.some((l) => l)) break;
          const h = num(r, 40, 2.5) * Math.abs(S.sy);
          let rot = num(r, 50);
          const dxv = r.pairs.find((p) => p[0] === 11);
          if (dxv) rot = (Math.atan2(num(r, 21), num(r, 11)) * 180) / Math.PI;
          rot += S.rot;
          const attach = num(r, 71, 1);
          const col = (attach - 1) % 3;
          const row = Math.floor((attach - 1) / 3);
          const gap = h * 1.6;
          const total = h + gap * (lines.length - 1);
          const p = P(num(r, 10), num(r, 20));
          // Top of the first line relative to the insertion point.
          const top = row === 0 ? 0 : row === 1 ? total / 2 : total;
          lines.forEach((l, k) => {
            if (!l) return;
            const w = textWidth(l, h);
            const dx = col === 0 ? 0 : col === 1 ? -w / 2 : -w;
            const dy = top - h - gap * k;
            const o = rotatePoint(dx, dy, rot);
            out.push({ ...base, id: uuid(), type: 'text', x: p.x + o.x, y: p.y + o.y, text: l, height: h, ...(rot ? { rotation: rot } : {}) });
          });
          break;
        }
        case 'SPLINE': {
          pushPoly(splinePoints(r), !!(num(r, 70) & 1));
          break;
        }
        case 'INSERT':
        case 'DIMENSION': {
          if (r.type === 'DIMENSION' && opts.annotations === false) break;
          const bname = str(r, 2);
          const blk = blocks.get(bname);
          if (!blk || depth > 8) {
            if (r.type === 'DIMENSION') {
              const a = P(num(r, 13), num(r, 23));
              const b = P(num(r, 14), num(r, 24));
              const d = P(num(r, 10), num(r, 20));
              const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
              const off = ((b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x)) / len;
              out.push({ ...base, type: 'dimension', x1: a.x, y1: a.y, x2: b.x, y2: b.y, offset: off });
            }
            break;
          }
          if (r.type === 'DIMENSION') {
            walk(blk.recs, chain, layer, color, depth + 1);
            break;
          }
          const sx = num(r, 41, 1);
          const sy = num(r, 42, 1);
          const rot = num(r, 50, 0);
          const cols = Math.max(1, num(r, 70, 1));
          const rows = Math.max(1, num(r, 71, 1));
          const cs = num(r, 44);
          const rs = num(r, 45);
          for (let ci = 0; ci < cols; ci++) {
            for (let ri = 0; ri < rows; ri++) {
              const o = rotatePoint(ci * cs, ri * rs, rot);
              const xf: Xf = { bx: blk.bx, by: blk.by, sx, sy, rot, tx: num(r, 10) + o.x, ty: num(r, 20) + o.y };
              walk(blk.recs, [...chain, xf], layer, color, depth + 1);
            }
          }
          break;
        }
        case 'ATTDEF':
        case 'SEQEND':
        case 'VERTEX':
        case 'POINT':
        case 'VIEWPORT':
          break;
        default:
          skipped[r.type] = (skipped[r.type] ?? 0) + 1;
      }
    }
  };

  walk(sections.get('ENTITIES') ?? [], IDENTITY, null, undefined, 0);

  if (!layers.has('0')) layers.set('0', { name: '0', color: '#ffffff', visible: true, locked: false, lineType: 'CONTINUOUS' });
  const list = [...layers.values()];
  return {
    doc: { name, units: 'mm', layers: list, entities: out, activeLayer: list.find((l) => l.name === '0') ? '0' : list[0].name },
    skipped,
    insUnits: unitsMatch ? Number(unitsMatch[1]) : undefined,
    dimScale: dimensionScale(sections.get('ENTITIES') ?? []),
  };
}

/** Polyline vertices with bulges → points (arcs sampled). */
function withBulges(pts: { x: number; y: number; b: number }[], closed: boolean): CadPoint[] {
  const out: CadPoint[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    out.push({ x: p.x, y: p.y });
    const q = pts[i + 1] ?? (closed ? pts[0] : null);
    if (!q || !p.b) continue;
    const theta = 4 * Math.atan(p.b);
    const chord = Math.hypot(q.x - p.x, q.y - p.y);
    if (chord < 1e-9) continue;
    const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
    const mx = (p.x + q.x) / 2;
    const my = (p.y + q.y) / 2;
    const h = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2));
    const ux = (q.x - p.x) / chord;
    const uy = (q.y - p.y) / chord;
    // Center to the left of p→q for a CCW (positive) bulge of less than half a circle.
    const sgn = (p.b > 0 ? 1 : -1) * (Math.abs(theta) > Math.PI ? -1 : 1);
    const cx = mx - uy * h * sgn;
    const cy = my + ux * h * sgn;
    const a0 = Math.atan2(p.y - cy, p.x - cx);
    const steps = Math.max(4, Math.ceil(Math.abs(theta) / (Math.PI / 16)));
    for (let k = 1; k < steps; k++) {
      const a = a0 + (theta * k) / steps;
      out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
    }
  }
  return out;
}

// ---------- Writing (DXF R12, AC1009) ----------

function f(n: number): string {
  if (!Number.isFinite(n)) return '0.0';
  const s = (Math.round(n * 10000) / 10000).toString();
  return s.includes('.') || s.includes('e') ? s : s + '.0';
}

/** Non-ASCII characters as \U+XXXX (read by every AutoCAD version). */
function encodeText(s: string): string {
  let out = '';
  for (const ch of s.replace(/[\r\n]+/g, ' ')) {
    const c = ch.codePointAt(0)!;
    out += c < 128 ? ch : c <= 0xffff ? `\\U+${c.toString(16).toUpperCase().padStart(4, '0')}` : '?';
  }
  return out;
}

/** Layer names AutoCAD accepts. */
function layerName(n: string): string {
  return encodeText(n.replace(/[<>/\\":;?*|=`,]/g, '_')) || '0';
}

export function exportCadDocumentToDxf(doc: CadDocument): string {
  const o: string[] = [];
  const g = (code: number, value: string | number) => o.push(String(code), typeof value === 'number' ? (Number.isInteger(value) && code >= 60 && code < 100 ? String(value) : f(value)) : value);
  const layerColor = new Map(doc.layers.map((l) => [l.name, l.color]));
  const used = new Set(doc.entities.map((e) => e.layer));
  const layers = [...doc.layers];
  for (const n of used) if (!layerColor.has(n)) layers.push({ name: n, color: '#ffffff', visible: true, locked: false, lineType: 'CONTINUOUS' });
  if (!layers.some((l) => l.name === '0')) layers.unshift({ name: '0', color: '#ffffff', visible: true, locked: false, lineType: 'CONTINUOUS' });
  const b = getCadBounds(doc.entities) ?? { minX: 0, minY: 0, maxX: 420, maxY: 297 };

  g(0, 'SECTION');
  g(2, 'HEADER');
  g(9, '$ACADVER');
  g(1, 'AC1009');
  g(9, '$INSBASE');
  g(10, 0);
  g(20, 0);
  g(30, 0);
  g(9, '$EXTMIN');
  g(10, b.minX);
  g(20, b.minY);
  g(30, 0);
  g(9, '$EXTMAX');
  g(10, b.maxX);
  g(20, b.maxY);
  g(30, 0);
  g(9, '$LIMMIN');
  g(10, b.minX);
  g(20, b.minY);
  g(9, '$LIMMAX');
  g(10, b.maxX);
  g(20, b.maxY);
  g(9, '$LTSCALE');
  g(40, 1);
  g(9, '$DWGCODEPAGE');
  g(3, 'ANSI_1252');
  g(0, 'ENDSEC');

  g(0, 'SECTION');
  g(2, 'TABLES');
  g(0, 'TABLE');
  g(2, 'LTYPE');
  g(70, 3);
  const ltypes: [string, string, number[]][] = [
    ['CONTINUOUS', 'Solid line', []],
    ['DASHED', '__ __ __ __', [10, -5]],
    ['CENTER', '____ _ ____ _', [30, -6, 6, -6]],
  ];
  for (const [n, d, pat] of ltypes) {
    g(0, 'LTYPE');
    g(2, n);
    g(70, 0);
    g(3, d);
    g(72, 65);
    g(73, pat.length);
    g(40, pat.reduce((s, v) => s + Math.abs(v), 0));
    for (const v of pat) g(49, v);
  }
  g(0, 'ENDTAB');
  g(0, 'TABLE');
  g(2, 'LAYER');
  g(70, layers.length);
  for (const l of layers) {
    g(0, 'LAYER');
    g(2, layerName(l.name));
    g(70, l.locked ? 4 : 0);
    const aci = hexToAci(l.color);
    g(62, l.visible ? aci : -aci);
    g(6, l.lineType);
  }
  g(0, 'ENDTAB');
  g(0, 'TABLE');
  g(2, 'STYLE');
  g(70, 1);
  g(0, 'STYLE');
  g(2, 'STANDARD');
  g(70, 0);
  g(40, 0);
  g(41, 1);
  g(50, 0);
  g(71, 0);
  g(42, 2.5);
  g(3, 'txt');
  g(4, '');
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');

  g(0, 'SECTION');
  g(2, 'BLOCKS');
  g(0, 'ENDSEC');

  g(0, 'SECTION');
  g(2, 'ENTITIES');
  const head = (type: string, layer: string, color?: string) => {
    g(0, type);
    g(8, layerName(layer));
    if (color) g(62, hexToAci(color));
  };
  const line = (layer: string, color: string | undefined, a: CadPoint, c: CadPoint) => {
    head('LINE', layer, color);
    g(10, a.x);
    g(20, a.y);
    g(30, 0);
    g(11, c.x);
    g(21, c.y);
    g(31, 0);
  };
  const poly = (layer: string, color: string | undefined, pts: CadPoint[], closed: boolean) => {
    if (pts.length < 2) return;
    head('POLYLINE', layer, color);
    g(66, 1);
    g(10, 0);
    g(20, 0);
    g(30, 0);
    g(70, closed ? 1 : 0);
    for (const p of pts) {
      g(0, 'VERTEX');
      g(8, layerName(layer));
      g(10, p.x);
      g(20, p.y);
      g(30, 0);
    }
    g(0, 'SEQEND');
    g(8, layerName(layer));
  };
  const text = (layer: string, color: string | undefined, x: number, y: number, h: number, t: string, rot = 0, center = false) => {
    if (!t.trim()) return;
    head('TEXT', layer, color);
    g(10, x);
    g(20, y);
    g(30, 0);
    g(40, h);
    g(1, encodeText(t));
    if (rot) g(50, rot);
    if (center) {
      g(72, 1);
      g(11, x);
      g(21, y);
      g(31, 0);
    }
  };

  for (const e of doc.entities) {
    const c = e.color;
    switch (e.type) {
      case 'line':
        line(e.layer, c, { x: e.x1, y: e.y1 }, { x: e.x2, y: e.y2 });
        break;
      case 'polyline':
        poly(e.layer, c, e.points, e.closed);
        break;
      case 'circle':
        head('CIRCLE', e.layer, c);
        g(10, e.cx);
        g(20, e.cy);
        g(30, 0);
        g(40, e.r);
        break;
      case 'arc':
        head('ARC', e.layer, c);
        g(10, e.cx);
        g(20, e.cy);
        g(30, 0);
        g(40, e.r);
        g(50, e.startAngle);
        g(51, e.endAngle);
        break;
      case 'rect':
        poly(e.layer, c, rectCorners(e.x, e.y, e.width, e.height, e.rotation), true);
        break;
      case 'text':
        text(e.layer, c, e.x, e.y, e.height, e.text, e.rotation ?? 0);
        break;
      case 'dimension': {
        const d = dimensionGeometry(e);
        line(e.layer, c, d.ext1[0], d.ext1[1]);
        line(e.layer, c, d.ext2[0], d.ext2[1]);
        line(e.layer, c, d.dimLine[0], d.dimLine[1]);
        for (const a of d.arrows) poly(e.layer, c, a, true);
        text(e.layer, c, d.textAt.x, d.textAt.y, d.textHeight, d.label, d.textAngle, true);
        break;
      }
      case 'device_block': {
        const col = c ?? e.categoryColor;
        poly(e.layer, col, rectCorners(e.x, e.y, e.width, e.height, e.rotation), true);
        const ctr = rectCorners(e.x, e.y, e.width, e.height, e.rotation);
        const mx = (ctr[0].x + ctr[2].x) / 2;
        const my = (ctr[0].y + ctr[2].y) / 2;
        const side = e.rotation % 180 ? e.height : e.width;
        const th = Math.max(1.5, Math.min(3.5, (side / Math.max(2, e.deviceTag.length)) * 1.1));
        text(e.layer, col, mx, my - th / 2, th, e.deviceTag, 0, true);
        break;
      }
    }
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return o.join('\r\n') + '\r\n';
}

// ---------- Wiring diagram / panel layout → CAD ----------

const SCHEMATIC_LAYERS: CadLayer[] = [
  { name: 'FRAME', color: '#808080', visible: true, locked: false, lineType: 'CONTINUOUS' },
  { name: 'SYMBOL', color: '#ffffff', visible: true, locked: false, lineType: 'CONTINUOUS' },
  { name: 'WIRE', color: '#00ffff', visible: true, locked: false, lineType: 'CONTINUOUS' },
  { name: 'TEXT', color: '#ffff00', visible: true, locked: false, lineType: 'CONTINUOUS' },
];

type NewEntity = CadEntity extends infer E ? (E extends CadEntity ? Omit<E, 'id'> : never) : never;

export interface SchematicToCadOptions {
  /** Put everything on this layer (else FRAME / SYMBOL / WIRE / TEXT). */
  layer?: string;
  /** Lower-left corner of the page in the drawing (mm). */
  originX?: number;
  originY?: number;
  /** Draw the frame and the column numbers (default true). */
  frame?: boolean;
}

/** One page of the wiring diagram as CAD entities (mm, Y up): frame, symbols, texts, wires. */
export function schematicPageToCadEntities(sheet: SchematicSheet, opt: SchematicToCadOptions = {}): CadEntity[] {
  const fg = frameGeom(sheet.paper);
  const ox = opt.originX ?? 0;
  const oy = opt.originY ?? 0;
  const L = (k: string) => opt.layer ?? k;
  const M = (x: number, y: number): CadPoint => ({ x: ox + x / PX_PER_MM, y: oy + (fg.h - y) / PX_PER_MM });
  const out: CadEntity[] = [];
  const add = (e: NewEntity) => out.push({ ...(e as CadEntity), id: uuid() });
  const addText = (layer: string, x: number, y: number, text: string, hPx: number, opts: { align?: 'left' | 'center' | 'right'; rotation?: number } = {}) => {
    const t = text.trim();
    if (!t) return;
    const h = (hPx * 0.7) / PX_PER_MM;
    const w = textWidth(t, h);
    const p = M(x, y);
    const dx = opts.align === 'center' ? -w / 2 : opts.align === 'right' ? -w : 0;
    const o = rotatePoint(dx, 0, opts.rotation ?? 0);
    add({ type: 'text', layer, x: p.x + o.x, y: p.y + o.y, text: t, height: h, ...(opts.rotation ? { rotation: opts.rotation } : {}) });
  };

  if (opt.frame !== false) {
    const a = M(fg.left, fg.bottom);
    const b = M(fg.right, fg.top);
    add({ type: 'rect', layer: L('FRAME'), x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y });
    const t1 = M(fg.left, fg.drawBottom);
    const t2 = M(fg.right, fg.drawBottom);
    add({ type: 'line', layer: L('FRAME'), x1: t1.x, y1: t1.y, x2: t2.x, y2: t2.y });
    const s1 = M(fg.left, fg.top + fg.strip);
    const s2 = M(fg.right, fg.top + fg.strip);
    add({ type: 'line', layer: L('FRAME'), x1: s1.x, y1: s1.y, x2: s2.x, y2: s2.y });
    for (let c = 0; c < fg.columns; c++) {
      const x = fg.left + c * fg.colW;
      if (c > 0) {
        const p = M(x, fg.top);
        const q = M(x, fg.top + fg.strip);
        add({ type: 'line', layer: L('FRAME'), x1: p.x, y1: p.y, x2: q.x, y2: q.y });
      }
      addText(L('FRAME'), x + fg.colW / 2, fg.top + fg.strip * 0.75, String(c), 14, { align: 'center' });
    }
    addText(L('FRAME'), fg.left + 10, fg.drawBottom + fg.titleH * 0.6, sheet.name, 22);
  }

  const syms = new Map<string, SymbolInstance>(sheet.symbols.map((s) => [s.id, s]));
  for (const sym of sheet.symbols) {
    const def = defOf(sym);
    if (!def) continue;
    const cx = def.width / 2;
    const cy = def.height / 2;
    const A = (lx: number, ly: number) => {
      const r = rotatePoint(lx - cx, ly - cy, sym.rotation);
      return M(sym.x + cx + r.x, sym.y + cy + r.y);
    };
    for (const s of def.draw) {
      if (s.kind === 'line') {
        const pts: CadPoint[] = [];
        for (let i = 0; i + 1 < s.points.length; i += 2) pts.push(A(s.points[i], s.points[i + 1]));
        if (pts.length === 2 && !s.closed) add({ type: 'line', layer: L('SYMBOL'), x1: pts[0].x, y1: pts[0].y, x2: pts[1].x, y2: pts[1].y });
        else if (pts.length >= 2) add({ type: 'polyline', layer: L('SYMBOL'), points: pts, closed: !!s.closed });
      } else if (s.kind === 'circle') {
        const c = A(s.x, s.y);
        add({ type: 'circle', layer: L('SYMBOL'), cx: c.x, cy: c.y, r: s.radius / PX_PER_MM });
      } else if (s.kind === 'rect') {
        const pts = [A(s.x, s.y), A(s.x + s.width, s.y), A(s.x + s.width, s.y + s.height), A(s.x, s.y + s.height)];
        add({ type: 'polyline', layer: L('SYMBOL'), points: pts, closed: true });
      } else if (s.kind === 'text') {
        const fs = s.fontSize ?? 12;
        const w = s.width ?? 0;
        const x = s.align === 'center' ? s.x + w / 2 : s.align === 'right' ? s.x + w : s.x;
        const p = A(x, s.y + fs * 0.8);
        const back = { x: (p.x - ox) * PX_PER_MM, y: fg.h - (p.y - oy) * PX_PER_MM };
        addText(L('SYMBOL'), back.x, back.y, s.text, fs, { align: w ? s.align : 'left' });
      }
    }
    // Device tag and spec at the left of the symbol (EPLAN style).
    if (!def.potential && !def.connection) {
      const corners = [A(0, 0), A(def.width, 0), A(def.width, def.height), A(0, def.height)];
      const minX = Math.min(...corners.map((p) => p.x));
      const maxY = Math.max(...corners.map((p) => p.y));
      const xPx = (minX - ox) * PX_PER_MM - 6;
      const yPx = fg.h - (maxY - oy) * PX_PER_MM + 14;
      const lines = [sym.tag, ...(def.specInside ? [] : textLines(sym.spec))].filter((t) => t && t.trim());
      lines.forEach((t, k) => addText(L('TEXT'), xPx, yPx + k * 16, t, 13, { align: 'right' }));
      if (def.specInside && sym.spec) {
        const si = def.specInside;
        const p = A(si.x + (si.align === 'center' ? si.width / 2 : 0), si.y + 10);
        const back = { x: (p.x - ox) * PX_PER_MM, y: fg.h - (p.y - oy) * PX_PER_MM };
        textLines(sym.spec).forEach((t, k) => addText(L('TEXT'), back.x, back.y + k * 12, t, 12, { align: si.align === 'center' ? 'center' : 'left' }));
      }
    } else if (def.potential && sym.tag.trim()) {
      const p = A(def.width / 2, 0);
      const back = { x: (p.x - ox) * PX_PER_MM, y: fg.h - (p.y - oy) * PX_PER_MM - 6 };
      addText(L('TEXT'), back.x, back.y, sym.tag, 14, { align: 'center' });
    }
    // Connection point designations.
    if (!def.connection && !def.potential) {
      def.pins.forEach((pin) => {
        const label = def.autoNumberSpec ? '' : getPinLabel(sym, def, pin.id);
        if (!label) return;
        const p = getPinAbsolute(sym, def, pin);
        addText(L('TEXT'), p.x + 3, p.y - 3, label, 10);
      });
    }
  }

  for (const w of sheet.wires) {
    const a = syms.get(w.from.symbolId);
    const b = syms.get(w.to.symbolId);
    const da = a && defOf(a);
    const db = b && defOf(b);
    if (!a || !b || !da || !db) continue;
    const pa = da.pins.find((p) => p.id === w.from.pinId);
    const pb = db.pins.find((p) => p.id === w.to.pinId);
    if (!pa || !pb) continue;
    const route = routeWire(getPinAbsolute(a, da, pa), getPinAbsolute(b, db, pb));
    const pts: CadPoint[] = [];
    for (let i = 0; i + 1 < route.length; i += 2) pts.push(M(route[i], route[i + 1]));
    if (pts.length === 2) add({ type: 'line', layer: L('WIRE'), x1: pts[0].x, y1: pts[0].y, x2: pts[1].x, y2: pts[1].y });
    else add({ type: 'polyline', layer: L('WIRE'), points: pts, closed: false });
    if (w.number?.trim()) {
      // Number beside the longest piece of the wire.
      let best = 0;
      let bl = -1;
      for (let i = 0; i + 1 < pts.length; i++) {
        const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
        if (l > bl) {
          bl = l;
          best = i;
        }
      }
      const p = pts[best];
      const q = pts[best + 1];
      const vertical = Math.abs(q.x - p.x) < Math.abs(q.y - p.y);
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      const h = 2;
      const tw = textWidth(w.number, h);
      out.push({
        id: uuid(),
        type: 'text',
        layer: L('TEXT'),
        text: w.number.trim(),
        height: h,
        ...(vertical ? { x: mid.x - 0.8, y: mid.y - tw / 2, rotation: 90 } : { x: mid.x - tw / 2, y: mid.y + 0.8 }),
      });
    }
  }
  return out;
}

export function schematicPageToCadDocument(sheet: SchematicSheet): CadDocument {
  return { name: sheet.name, units: 'mm', layers: SCHEMATIC_LAYERS.map((l) => ({ ...l })), entities: schematicPageToCadEntities(sheet), activeLayer: 'SYMBOL' };
}

export function exportSchematicPageToDxf(sheet: SchematicSheet): string {
  return exportCadDocumentToDxf(schematicPageToCadDocument(sheet));
}

/** Panel layout page (mm, from its top-left) as a CAD drawing (Y up). */
/**
 * A device's real front (its part's drawing) placed like the device: kept in proportion and
 * centred in its box, turned with it; DXF coordinates (Y up, sheet height H).
 */
function graphicEntities(d: DeviceInstance, w: number, h: number, g: PartGraphic, H: number): CadEntity[] {
  const s = Math.min(w / g.w, h / g.h);
  if (!(s > 0)) return [];
  const ox = (w - g.w * s) / 2 - w / 2;
  const oy = (h - g.h * s) / 2 - h / 2;
  const th = ((d.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  const cx = d.xMm + w / 2;
  const cy = d.yMm + h / 2;
  /** Graphic point → DXF point. */
  const at = (gx: number, gy: number): CadPoint => {
    const u = ox + gx * s;
    const v = oy + gy * s;
    return { x: cx + u * cos - v * sin, y: H - (cy + u * sin + v * cos) };
  };
  const out: CadEntity[] = [];
  for (const l of g.lines) {
    const points: CadPoint[] = [];
    for (let i = 0; i < l.length; i += 2) points.push(at(l[i], l[i + 1]));
    if (points.length === 2) out.push({ id: uuid(), type: 'line', layer: 'DEVICES', x1: points[0].x, y1: points[0].y, x2: points[1].x, y2: points[1].y });
    else out.push({ id: uuid(), type: 'polyline', layer: 'DEVICES', points, closed: false });
  }
  const rot = d.rotation ?? 0;
  for (const [x, y, r, a0, a1] of g.arcs) {
    const c = at(x, y);
    if (a1 - a0 >= 359.99) out.push({ id: uuid(), type: 'circle', layer: 'DEVICES', cx: c.x, cy: c.y, r: r * s });
    // Clockwise on screen (Y down) from a0 to a1 = counter-clockwise (Y up) from −a1 to −a0.
    else out.push({ id: uuid(), type: 'arc', layer: 'DEVICES', cx: c.x, cy: c.y, r: r * s, startAngle: -(a1 + rot), endAngle: -(a0 + rot) });
  }
  for (const t of g.texts) {
    const tr = ((t.r ?? 0) * Math.PI) / 180;
    t.s.split('\n').forEach((row, i) => {
      if (!row.trim()) return;
      // Next rows further down, across the text's own direction.
      const p = at(t.x - Math.sin(tr) * i * t.h * 1.2, t.y + Math.cos(tr) * i * t.h * 1.2);
      out.push({ id: uuid(), type: 'text', layer: 'DEVICE_TEXT', x: p.x, y: p.y, text: row, height: t.h * s * 0.72, rotation: -((t.r ?? 0) + rot) });
    });
  }
  return out;
}

/**
 * Multi-section cabinet: walls between the sections, their names above and one width dimension
 * each (the overall one then goes further up). Returns the overall dimension's offset.
 */
function sectionEntities(panel: PanelSheet, layer: string): { ents: CadEntity[]; offset: number } {
  const secs = panelSections(panel);
  if (!secs.length) return { ents: [], offset: 30 };
  const H = panel.heightMm;
  const ents: CadEntity[] = [];
  for (const sec of secs) {
    if (sec.x > 0) ents.push({ id: uuid(), type: 'line', layer, x1: sec.x, y1: 0, x2: sec.x, y2: H });
    const w = textWidth(sec.name, 8);
    ents.push({ id: uuid(), type: 'text', layer: 'TEXT', x: sec.x + sec.widthMm / 2 - w / 2, y: H + 8, text: sec.name, height: 8 });
    ents.push({ id: uuid(), type: 'dimension', layer: 'DIMENSION', x1: sec.x, y1: H, x2: sec.x + sec.widthMm, y2: H, offset: 30 });
  }
  return { ents, offset: 60 };
}

/**
 * Panel layout as a CAD drawing (Y up, origin at the plate's bottom-left). `graphicOf`: the
 * real front of a device's part, drawn in place of its box.
 */
export function panelSheetToCadDocument(panel: PanelSheet, graphicOf?: (d: DeviceInstance) => PartGraphic | undefined): CadDocument {
  const H = panel.heightMm;
  const ents: CadEntity[] = [{ id: uuid(), type: 'rect', layer: 'PLATE', x: 0, y: 0, width: panel.widthMm, height: H }];
  for (const d of panel.devices) {
    const def = DEVICE_BY_TYPE[d.type];
    if (!def) continue;
    const b = deviceBox(d, def);
    const y = H - b.y2;
    const layer = def.body === 'duct' ? 'DUCT' : def.body === 'rail' ? 'DIN_RAIL' : 'DEVICES';
    const g = layer === 'DEVICES' && def.body !== 'line' && def.body !== 'text' ? graphicOf?.(d) : undefined;
    if (g) {
      const { widthMm, heightMm } = deviceSize(d, def);
      ents.push(...graphicEntities(d, widthMm, heightMm, g, H));
    } else ents.push({ id: uuid(), type: 'rect', layer, x: b.x1, y, width: b.x2 - b.x1, height: b.y2 - b.y1 });
    if (d.tag?.trim() && layer === 'DEVICES') {
      const h = Math.max(1.5, Math.min(3.5, ((b.x2 - b.x1) / Math.max(2, d.tag.length)) * 1.1));
      const w = textWidth(d.tag, h);
      // Over a drawn front the tag goes under the device (as on screen), else in its middle.
      const ty = g ? y - h - 2 : y + (b.y2 - b.y1) / 2 - h / 2;
      ents.push({ id: uuid(), type: 'text', layer: 'TEXT', x: (b.x1 + b.x2) / 2 - w / 2, y: ty, text: d.tag.trim(), height: h });
    }
  }
  const secs = sectionEntities(panel, 'PLATE');
  ents.push(...secs.ents);
  ents.push({ id: uuid(), type: 'dimension', layer: 'DIMENSION', x1: 0, y1: H, x2: panel.widthMm, y2: H, offset: secs.offset });
  ents.push({ id: uuid(), type: 'dimension', layer: 'DIMENSION', x1: panel.widthMm, y1: H, x2: panel.widthMm, y2: 0, offset: 30 });
  const layers: CadLayer[] = [
    { name: 'PLATE', color: '#c0c0c0', visible: true, locked: false, lineType: 'CONTINUOUS' },
    { name: 'DUCT', color: '#808080', visible: true, locked: false, lineType: 'DASHED' },
    { name: 'DIN_RAIL', color: '#00ffff', visible: true, locked: false, lineType: 'CENTER' },
    { name: 'DEVICES', color: '#00ff00', visible: true, locked: false, lineType: 'CONTINUOUS' },
    { name: 'DEVICE_TEXT', color: '#ffffff', visible: true, locked: false, lineType: 'CONTINUOUS' },
    { name: 'TEXT', color: '#ffff00', visible: true, locked: false, lineType: 'CONTINUOUS' },
    { name: 'DIMENSION', color: '#ff00ff', visible: true, locked: false, lineType: 'CONTINUOUS' },
  ];
  return { name: panel.name, units: 'mm', layers, entities: ents, activeLayer: 'DEVICES' };
}

/**
 * Cut-out drawing of a door for the CNC / laser (Y up, origin at the door's bottom-left):
 * layer CUTOUT holds only the holes (circles, closed rectangles), so it can be cut as it is;
 * DOOR the outline, CENTER the centre marks, TEXT the hole numbers, DIMENSION the overall size.
 */
export function doorCutoutToCadDocument(door: PanelSheet): CadDocument {
  const H = door.heightMm;
  const ents: CadEntity[] = [{ id: uuid(), type: 'rect', layer: 'DOOR', x: 0, y: 0, width: door.widthMm, height: H }];
  for (const h of doorHoles(door)) {
    const cx = h.cx;
    const cy = H - h.cy;
    const b = holeBox(h);
    if (h.cut.kind === 'round') ents.push({ id: uuid(), type: 'circle', layer: 'CUTOUT', cx, cy, r: h.cut.d / 2 });
    else ents.push({ id: uuid(), type: 'rect', layer: 'CUTOUT', x: b.x1, y: H - b.y2, width: h.cut.w, height: h.cut.h });
    const hw = (b.x2 - b.x1) / 2 + 3;
    const hh = (b.y2 - b.y1) / 2 + 3;
    ents.push({ id: uuid(), type: 'line', layer: 'CENTER', x1: cx - hw, y1: cy, x2: cx + hw, y2: cy });
    ents.push({ id: uuid(), type: 'line', layer: 'CENTER', x1: cx, y1: cy - hh, x2: cx, y2: cy + hh });
    const label = h.tag ? `${h.no} ${h.tag}` : String(h.no);
    ents.push({ id: uuid(), type: 'text', layer: 'TEXT', x: cx + hw, y: cy + hh - 1, text: label, height: 3 });
  }
  const secs = sectionEntities(door, 'DOOR');
  ents.push(...secs.ents);
  ents.push({ id: uuid(), type: 'dimension', layer: 'DIMENSION', x1: 0, y1: H, x2: door.widthMm, y2: H, offset: secs.offset });
  ents.push({ id: uuid(), type: 'dimension', layer: 'DIMENSION', x1: door.widthMm, y1: H, x2: door.widthMm, y2: 0, offset: 30 });
  const layers: CadLayer[] = [
    { name: 'DOOR', color: '#ffffff', visible: true, locked: false, lineType: 'CONTINUOUS' },
    { name: 'CUTOUT', color: '#ff0000', visible: true, locked: false, lineType: 'CONTINUOUS' },
    { name: 'CENTER', color: '#00ffff', visible: true, locked: false, lineType: 'CENTER' },
    { name: 'TEXT', color: '#ffff00', visible: true, locked: false, lineType: 'CONTINUOUS' },
    { name: 'DIMENSION', color: '#ff00ff', visible: true, locked: false, lineType: 'CONTINUOUS' },
  ];
  return { name: `${door.name} - khoét lỗ`, units: 'mm', layers, entities: ents, activeLayer: 'CUTOUT' };
}

/** Save text as a file in the browser. */
export function downloadText(text: string, fileName: string, mime = 'application/dxf') {
  downloadBlob(new Blob([text], { type: mime }), fileName);
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** File name safe on Windows. */
export function safeFileName(n: string): string {
  return n.replace(/[<>:"/\\|?*]+/g, '_').trim() || 'ban-ve';
}

