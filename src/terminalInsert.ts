import { defOf, SYMBOL_BY_TYPE } from './data/symbolLibrary';
import { getPinAbsolute, routeWire } from './geometry';
import type { SymbolDef, SymbolInstance, Wire } from './types';

/**
 * Putting terminals onto existing wires (EPLAN "insert terminal"): one dropped on a wire
 * snaps onto it, a line dragged across several wires puts one terminal on each.
 * The wire is cut in two at the terminal: from → first pin, second pin → to.
 */

export interface WireSegment {
  wire: Wire;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Route length before this segment (orders several terminals on one wire). */
  offset: number;
}

export interface TerminalPlacement {
  type: string;
  x: number;
  y: number;
  wireId: string;
  /** Pin met first when walking the wire from its `from` end. */
  firstPin: string;
  secondPin: string;
  /** Position along the wire's route, from its `from` end. */
  along: number;
}

export function wireSegments(symbols: SymbolInstance[], wires: Wire[]): WireSegment[] {
  const byId = new Map(symbols.map((s) => [s.id, s]));
  const out: WireSegment[] = [];
  for (const wire of wires) {
    const a = endPoint(byId.get(wire.from.symbolId), wire.from.pinId);
    const b = endPoint(byId.get(wire.to.symbolId), wire.to.pinId);
    if (!a || !b) continue;
    const pts = routeWire(a, b);
    let offset = 0;
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const s = { wire, x1: pts[i], y1: pts[i + 1], x2: pts[i + 2], y2: pts[i + 3], offset };
      offset += Math.abs(s.x2 - s.x1) + Math.abs(s.y2 - s.y1);
      if (s.x1 !== s.x2 || s.y1 !== s.y2) out.push(s);
    }
  }
  return out;
}

function endPoint(sym: SymbolInstance | undefined, pinId: string) {
  if (!sym) return null;
  const def = defOf(sym);
  const pin = def?.pins.find((p) => p.id === pinId);
  return def && pin ? getPinAbsolute(sym, def, pin) : null;
}

/** A through terminal: exactly two pins, on one vertical or one horizontal line. */
export function throughAxis(def: SymbolDef | undefined): 'v' | 'h' | null {
  if (!def || def.pins.length !== 2) return null;
  const [a, b] = def.pins;
  if (a.x === b.x && a.y !== b.y) return 'v';
  if (a.y === b.y && a.x !== b.x) return 'h';
  return null;
}

/**
 * Placement of a terminal of `type` centred (along the wire) at `at` on segment `seg`,
 * moved along the segment so both pins stay on it. Null when the segment is too short.
 */
function placeOn(type: string, seg: WireSegment, at: number, grid: number): TerminalPlacement | null {
  const def = SYMBOL_BY_TYPE[type];
  const axis = throughAxis(def);
  const vertical = seg.x1 === seg.x2;
  if (!def || axis !== (vertical ? 'v' : 'h')) return null;
  const [p1, p2] = def.pins;
  const lo1 = vertical ? Math.min(p1.y, p2.y) : Math.min(p1.x, p2.x);
  const span = vertical ? Math.abs(p2.y - p1.y) : Math.abs(p2.x - p1.x);
  const s1 = vertical ? Math.min(seg.y1, seg.y2) : Math.min(seg.x1, seg.x2);
  const s2 = vertical ? Math.max(seg.y1, seg.y2) : Math.max(seg.x1, seg.x2);
  // Both pins strictly inside the segment, the terminal's first pin on the grid.
  const minStart = Math.ceil((s1 + 1) / grid) * grid;
  const maxStart = Math.floor((s2 - 1 - span) / grid) * grid;
  if (maxStart < minStart) return null;
  const start = Math.min(maxStart, Math.max(minStart, Math.round((at - span / 2) / grid) * grid));
  const x = vertical ? seg.x1 - p1.x : start - lo1;
  const y = vertical ? start - lo1 : seg.y1 - p1.y;
  // Pins in the order the wire runs through them.
  const forward = vertical ? seg.y2 > seg.y1 : seg.x2 > seg.x1;
  const pos1 = vertical ? p1.y : p1.x;
  const pos2 = vertical ? p2.y : p2.x;
  const firstIsP1 = forward ? pos1 < pos2 : pos1 > pos2;
  const segStart = vertical ? seg.y1 : seg.x1;
  const centre = start + span / 2;
  return {
    type,
    x,
    y,
    wireId: seg.wire.id,
    firstPin: firstIsP1 ? p1.id : p2.id,
    secondPin: firstIsP1 ? p2.id : p1.id,
    along: seg.offset + Math.abs(centre - segStart),
  };
}

/** A terminal dropped at (x, y): onto the nearest wire running its way, if one is close. */
export function snapTerminalToWire(
  type: string,
  point: { x: number; y: number },
  segments: WireSegment[],
  grid: number,
  reach = 24,
): TerminalPlacement | null {
  const axis = throughAxis(SYMBOL_BY_TYPE[type]);
  if (!axis) return null;
  let best: TerminalPlacement | null = null;
  let bestDist = reach;
  for (const seg of segments) {
    const vertical = seg.x1 === seg.x2;
    if ((axis === 'v') !== vertical) continue;
    const across = vertical ? Math.abs(point.x - seg.x1) : Math.abs(point.y - seg.y1);
    const at = vertical ? point.y : point.x;
    const lo = vertical ? Math.min(seg.y1, seg.y2) : Math.min(seg.x1, seg.x2);
    const hi = vertical ? Math.max(seg.y1, seg.y2) : Math.max(seg.x1, seg.x2);
    if (across >= bestDist || at < lo || at > hi) continue;
    const p = placeOn(type, seg, at, grid);
    if (p) {
      best = p;
      bestDist = across;
    }
  }
  return best;
}

/**
 * One terminal on every wire the line (x1,y1)-(x2,y2) crosses, in the order the line was
 * drawn (so they are numbered 1, 2, 3 … in that order). Vertical wires get `vType`,
 * horizontal ones `hType`.
 */
export function terminalsAcross(
  line: { x1: number; y1: number; x2: number; y2: number },
  segments: WireSegment[],
  grid: number,
  vType = 'terminal',
  hType = 'terminal_h',
): TerminalPlacement[] {
  const hits: { t: number; p: TerminalPlacement }[] = [];
  const dx = line.x2 - line.x1;
  const dy = line.y2 - line.y1;
  for (const seg of segments) {
    const vertical = seg.x1 === seg.x2;
    let t: number;
    let at: number;
    if (vertical) {
      if (dx === 0) continue;
      t = (seg.x1 - line.x1) / dx;
      at = line.y1 + t * dy;
      if (at < Math.min(seg.y1, seg.y2) || at > Math.max(seg.y1, seg.y2)) continue;
    } else {
      if (dy === 0) continue;
      t = (seg.y1 - line.y1) / dy;
      at = line.x1 + t * dx;
      if (at < Math.min(seg.x1, seg.x2) || at > Math.max(seg.x1, seg.x2)) continue;
    }
    if (t < 0 || t > 1) continue;
    const p = placeOn(vertical ? vType : hType, seg, at, grid);
    if (p) hits.push({ t, p });
  }
  hits.sort((a, b) => a.t - b.t);
  // Two wires on the same spot (overlapping runs) get one terminal.
  const seen = new Set<string>();
  return hits
    .map((h) => h.p)
    .filter((p) => {
      const k = `${p.x},${p.y},${p.type}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

/**
 * Terminal strips drawn in a row (or column): the strip name (-X1) is written once, at its
 * lowest terminal number, not at every terminal. Returns the ids whose name is hidden.
 * Terminals count as one row when they share a strip, lie on one line and are at most
 * `gap` apart from the next.
 */
export function stripTagsToHide(symbols: SymbolInstance[], gap = 100): Set<string> {
  // Terminals inside a device (black box) show no strip name at all: leave them out.
  const boxes = new Set(symbols.filter((s) => SYMBOL_BY_TYPE[s.type]?.resizable).map((s) => s.id));
  const terms = symbols.filter((s) => SYMBOL_BY_TYPE[s.type]?.autoNumberSpec && s.tag.trim() && !(s.box && boxes.has(s.box)));
  const hide = new Set<string>();
  const num = (s: SymbolInstance) => {
    const n = parseFloat(s.spec);
    return Number.isFinite(n) ? n : Infinity;
  };
  const chains = (key: (s: SymbolInstance) => string, along: (s: SymbolInstance) => number) => {
    const groups = new Map<string, SymbolInstance[]>();
    for (const s of terms) {
      const k = key(s);
      groups.set(k, [...(groups.get(k) ?? []), s]);
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      g.sort((a, b) => along(a) - along(b));
      let chain: SymbolInstance[] = [g[0]];
      const flush = () => {
        if (chain.length > 1) {
          const keep = chain.reduce((m, s) => (num(s) < num(m) ? s : m));
          for (const s of chain) if (s !== keep) hide.add(s.id);
        }
      };
      for (let i = 1; i < g.length; i++) {
        if (along(g[i]) - along(g[i - 1]) <= gap) chain.push(g[i]);
        else {
          flush();
          chain = [g[i]];
        }
      }
      flush();
    }
  };
  const centre = (s: SymbolInstance) => {
    const d = SYMBOL_BY_TYPE[s.type];
    return { x: s.x + (d?.width ?? 0) / 2, y: s.y + (d?.height ?? 0) / 2 };
  };
  // Same strip, same row (y) → chains along x; same column (x) → chains along y.
  chains((s) => `${s.tag.trim()}|y${Math.round(centre(s).y)}`, (s) => centre(s).x);
  chains((s) => `${s.tag.trim()}|x${Math.round(centre(s).x)}`, (s) => centre(s).y);
  return hide;
}
