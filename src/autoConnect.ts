import { v4 as uuid } from 'uuid';
import { SYMBOL_BY_TYPE, defOf } from './data/symbolLibrary';
import { fillConnectionNumbers } from './connections';
import { DEFAULT_CABLE } from './powerCable';
import { getPinAbsolute, rotatePoint } from './geometry';
import type { Pin, PinDir, SchematicSheet, SymbolDef, SymbolInstance, Wire, WireEndpoint } from './types';

/**
 * EPLAN-style "autoconnect": two connection points that face each other on the same
 * vertical or horizontal line, with nothing in between, are joined automatically.
 * Auto wires are marked `auto: true` and are re-evaluated whenever symbols change:
 * they appear when pins line up and disappear when the symbols are moved apart.
 */

const EPS = 0.5;

const OPPOSITE: Record<PinDir, PinDir> = { U: 'D', D: 'U', L: 'R', R: 'L' };
const VECTOR: Record<PinDir, { x: number; y: number }> = {
  U: { x: 0, y: -1 },
  D: { x: 0, y: 1 },
  L: { x: -1, y: 0 },
  R: { x: 1, y: 0 },
};

/** Direction a pin's wire leaves the symbol in, after the symbol's rotation. */
export function pinDirection(def: SymbolDef, pin: Pin, rotation: number): PinDir | null {
  if (def.type === 'junction') return null;
  let dir = pin.dir;
  if (!dir) {
    // Nearest edge of the symbol's box; ties prefer vertical (EPLAN schematics run top → bottom).
    const dist: [PinDir, number][] = [
      ['U', pin.y],
      ['D', def.height - pin.y],
      ['L', pin.x],
      ['R', def.width - pin.x],
    ];
    dir = dist.reduce((best, cur) => (cur[1] < best[1] ? cur : best))[0];
  }
  const v = rotatePoint(VECTOR[dir].x, VECTOR[dir].y, rotation);
  if (Math.abs(v.x) > Math.abs(v.y)) return v.x > 0 ? 'R' : 'L';
  return v.y > 0 ? 'D' : 'U';
}

export interface PlacedPin {
  symbolId: string;
  pinId: string;
  x: number;
  y: number;
  dir: PinDir | null;
}

export function placedPins(symbols: SymbolInstance[]): PlacedPin[] {
  const out: PlacedPin[] = [];
  for (const sym of symbols) {
    const def = SYMBOL_BY_TYPE[sym.type];
    if (!def) continue;
    for (const pin of def.pins) {
      const p = getPinAbsolute(sym, def, pin);
      out.push({ symbolId: sym.id, pinId: pin.id, x: p.x, y: p.y, dir: pinDirection(def, pin, sym.rotation) });
    }
  }
  return out;
}

/** Axis-aligned box of a placed symbol's body (rotation applied). */
export function symbolBox(sym: SymbolInstance, def: SymbolDef) {
  const corners = [
    { x: 0, y: 0 },
    { x: def.width, y: 0 },
    { x: 0, y: def.height },
    { x: def.width, y: def.height },
  ].map((c) => getPinAbsolute(sym, def, { id: '', ...c }));
  return {
    x1: Math.min(...corners.map((c) => c.x)),
    y1: Math.min(...corners.map((c) => c.y)),
    x2: Math.max(...corners.map((c) => c.x)),
    y2: Math.max(...corners.map((c) => c.y)),
  };
}

export function pairKey(a: WireEndpoint, b: WireEndpoint): string {
  const ka = `${a.symbolId}:${a.pinId}`;
  const kb = `${b.symbolId}:${b.pinId}`;
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

export interface AutoPair {
  key: string;
  from: WireEndpoint;
  to: WireEndpoint;
  /** Position of the start pin (used for page/column based wire numbers). */
  at: { x: number; y: number };
}

/** All pin pairs that should be auto-connected on this sheet. */
export function findAutoPairs(symbols: SymbolInstance[], wires: Wire[], blocked: Set<string>): AutoPair[] {
  const pins = placedPins(symbols);
  const boxes = symbols
    .map((sym) => {
      const def = defOf(sym);
      // A black box is only a frame: wires may run inside it and out through its edge.
      return def && !def.resizable ? { id: sym.id, ...symbolBox(sym, def) } : null;
    })
    .filter((b): b is NonNullable<typeof b> => b !== null);
  const manual = new Set(wires.filter((w) => !w.auto).map((w) => pairKey(w.from, w.to)));
  const pairs = new Map<string, AutoPair>();

  for (const a of pins) {
    if (!a.dir) continue;
    const v = VECTOR[a.dir];
    // First connection point (of another symbol) straight ahead of this pin.
    let hit: PlacedPin | null = null;
    let hitDist = Infinity;
    for (const b of pins) {
      if (b.symbolId === a.symbolId) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const along = dx * v.x + dy * v.y;
      const across = Math.abs(dx * v.y - dy * v.x);
      if (across > EPS || along <= EPS) continue;
      // Several pins at the same nearest point (angle / T / cross): take the one facing back.
      const tie = Math.abs(along - hitDist) <= EPS;
      if ((!tie && along < hitDist) || (tie && b.dir === OPPOSITE[a.dir] && hit?.dir !== OPPOSITE[a.dir])) {
        hit = b;
        hitDist = Math.min(hitDist, along);
      }
    }
    if (!hit || hit.dir !== OPPOSITE[a.dir]) continue;
    const b = hit;

    // Another symbol's body in between blocks the connection.
    const x1 = Math.min(a.x, b.x);
    const x2 = Math.max(a.x, b.x);
    const y1 = Math.min(a.y, b.y);
    const y2 = Math.max(a.y, b.y);
    const vertical = a.dir === 'U' || a.dir === 'D';
    const blockedByBody = boxes.some((box) => {
      if (box.id === a.symbolId || box.id === b.symbolId) return false;
      return vertical
        ? box.x1 + EPS < a.x && a.x < box.x2 - EPS && box.y1 < y2 - EPS && box.y2 > y1 + EPS
        : box.y1 + EPS < a.y && a.y < box.y2 - EPS && box.x1 < x2 - EPS && box.x2 > x1 + EPS;
    });
    if (blockedByBody) continue;

    const ea: WireEndpoint = { symbolId: a.symbolId, pinId: a.pinId };
    const eb: WireEndpoint = { symbolId: b.symbolId, pinId: b.pinId };
    const key = pairKey(ea, eb);
    if (manual.has(key) || blocked.has(key) || pairs.has(key)) continue;
    // Wire runs top → bottom / left → right, like reading the drawing.
    const aFirst = a.y < b.y - EPS || (Math.abs(a.y - b.y) <= EPS && a.x < b.x);
    const start = aFirst ? a : b;
    pairs.set(key, { key, from: aFirst ? ea : eb, to: aFirst ? eb : ea, at: { x: start.x, y: start.y } });
  }
  return [...pairs.values()];
}

/**
 * Bring the sheet's auto wires in line with the current symbol positions. Existing auto
 * wires that are still valid keep their number and cable data; new ones are numbered by
 * `nameWire` (the project's wire numbering rule).
 */
export function applyAutoConnect(sheet: SchematicSheet, nameWire: (at: { x: number; y: number }) => string): SchematicSheet {
  const pairs = findAutoPairs(sheet.symbols, sheet.wires, new Set(sheet.blockedAutoPairs ?? []));
  const wanted = new Map(pairs.map((p) => [p.key, p]));
  const wires: Wire[] = [];
  // Numbers of removed auto wires at the device pins they ended on: when a T is put into
  // wire 109, the wires that replace it keep 109.
  const hints = new Map<string, string>();
  let changed = false;
  for (const w of sheet.wires) {
    if (!w.auto) {
      wires.push(w);
      continue;
    }
    const key = pairKey(w.from, w.to);
    if (wanted.has(key)) {
      wires.push(w);
      wanted.delete(key);
    } else {
      changed = true;
      if (w.number) for (const e of [w.from, w.to]) hints.set(`${e.symbolId}:${e.pinId}`, w.number);
    }
  }
  // Number new wires in reading order (top → bottom, left → right); wires joined through
  // connection points (T, angle, cross) share one number.
  const added = [...wanted.values()].sort((p, q) => p.at.x - q.at.x || p.at.y - q.at.y);
  const at = new Map<string, { x: number; y: number }>();
  for (const p of added) {
    changed = true;
    const id = uuid();
    at.set(id, p.at);
    wires.push({ id, number: '', from: p.from, to: p.to, cableType: DEFAULT_CABLE, color: '', auto: true });
  }
  if (!changed) return sheet;
  const fresh = new Set(at.keys());
  return { ...sheet, wires: fillConnectionNumbers(sheet.symbols, wires, fresh, (w) => nameWire(at.get(w.id) ?? { x: 0, y: 0 }), hints) };
}
