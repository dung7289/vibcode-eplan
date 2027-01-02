import { SYMBOL_BY_TYPE, TERMINAL_CATEGORY } from './data/symbolLibrary';
import { endpointLabel, getPinAbsolute } from './geometry';
import type { SymbolInstance, Wire, WireEndpoint } from './types';

const ANALOG = new Set(['AI', 'AQ']);

/**
 * Connections through connection points. Wires that meet at an angle / T / cross symbol
 * (or on the same device pin) are one electrical connection, so, like EPLAN, they carry
 * one wire number and the wire list shows the devices they join, not the T itself.
 */

export function isConnectionSymbol(type: string): boolean {
  return !!SYMBOL_BY_TYPE[type]?.connection;
}

/** Electrical node of a wire end: the whole connection symbol, or one device pin. */
function nodeOf(symbols: Map<string, SymbolInstance>, e: WireEndpoint, throughTerminals: boolean): string {
  const sym = symbols.get(e.symbolId);
  if (sym && isConnectionSymbol(sym.type)) return `c:${e.symbolId}`;
  if (throughTerminals && sym && SYMBOL_BY_TYPE[sym.type]?.category === TERMINAL_CATEGORY) return `t:${e.symbolId}`;
  return `p:${e.symbolId}:${e.pinId}`;
}

export interface NetOptions {
  /**
   * A terminal passes its wire number on: the wires above and below terminal -X1:1 are one
   * connection for numbering (as in EPLAN), though the wire list still shows each piece.
   */
  throughTerminals?: boolean;
}

/** wire id → id of the connection (net) it belongs to. */
export function wireNets(symbols: SymbolInstance[], wires: Wire[], opts: NetOptions = {}): Map<string, string> {
  const through = !!opts.throughTerminals;
  const byId = new Map(symbols.map((s) => [s.id, s]));
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    parent.set(k, r);
    return r;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const w of wires) union(nodeOf(byId, w.from, through), nodeOf(byId, w.to, through));
  return new Map(wires.map((w) => [w.id, find(nodeOf(byId, w.from, through))]));
}

/**
 * Signal name a wire takes from the pin it ends on, as EPLAN names PLC wires after the PLC
 * address: a card point I0.0 / Q0.1 / IW64+, a PLC point symbol (its spec + the pin's
 * suffix: IW64+ / IW64-), an RS485 port (RS485+ / RS485-). '' for any other pin.
 */
export function pinSignalName(sym: SymbolInstance, pinId: string): string {
  const def = SYMBOL_BY_TYPE[sym.type];
  if (!def) return '';
  const address = def.devicePoint && sym.io ? sym.address?.trim() : undefined;
  if (address) {
    if (!ANALOG.has(sym.io!)) return address;
    // Analog point of a card: polarity from its description ("AI 0+", "0 M"), else +.
    const d = (sym.funcText ?? '').trim();
    return address + (/(-|−|M)$/i.test(d) ? '-' : '+');
  }
  if (!def.plcPoint && !def.wireSuffix) return '';
  const base = sym.spec.replace(/\s+/g, '');
  if (!base) return '';
  const i = def.pins.findIndex((p) => p.id === pinId);
  return base + (def.wireSuffix?.[i] ?? '');
}

export function isPotentialSymbol(type: string): boolean {
  return !!SYMBOL_BY_TYPE[type]?.potential;
}

/**
 * Connections that touch a start / interruption point: net id → the point's name (L1, N…).
 * When two different names meet on one connection, the first point in reading order wins
 * and the clash is reported (it would be a short circuit between two potentials).
 */
export function netPotentials(
  symbols: SymbolInstance[],
  wires: Wire[],
  nets: Map<string, string> = wireNets(symbols, wires),
): { names: Map<string, string>; clashes: Map<string, string[]> } {
  const byId = new Map(symbols.map((s) => [s.id, s]));
  const found = new Map<string, { name: string; x: number; y: number }[]>();
  for (const w of wires) {
    for (const e of [w.from, w.to]) {
      const sym = byId.get(e.symbolId);
      const name = sym?.tag.trim();
      if (!sym || !name || !isPotentialSymbol(sym.type)) continue;
      const net = nets.get(w.id)!;
      const list = found.get(net) ?? [];
      if (!list.some((p) => p.name === name)) list.push({ name, x: sym.x, y: sym.y });
      found.set(net, list);
    }
  }
  const names = new Map<string, string>();
  const clashes = new Map<string, string[]>();
  for (const [net, list] of found) {
    list.sort((a, b) => a.x - b.x || a.y - b.y);
    names.set(net, list[0].name);
    if (list.length > 1) clashes.set(net, list.map((p) => p.name));
  }
  // A connection to a PLC point / bus port is named after its address (I0.0, QW64+, RS485+),
  // unless a start point (L1, L+…) already names it.
  const signals = new Map<string, { name: string; x: number; y: number }[]>();
  for (const w of wires) {
    const net = nets.get(w.id)!;
    if (names.has(net)) continue;
    for (const e of [w.from, w.to]) {
      const sym = byId.get(e.symbolId);
      const name = sym ? pinSignalName(sym, e.pinId) : '';
      if (!name) continue;
      const list = signals.get(net) ?? [];
      if (!list.some((p) => p.name.toUpperCase() === name.toUpperCase())) list.push({ name, x: sym!.x, y: sym!.y });
      signals.set(net, list);
    }
  }
  for (const [net, list] of signals) {
    list.sort((a, b) => a.x - b.x || a.y - b.y);
    names.set(net, list[0].name);
    if (list.length > 1) clashes.set(net, list.map((p) => p.name));
  }
  return { names, clashes };
}

/** Every wire on a connection with a start point carries the point's name as its number. */
export function applyPotentialNumbers(symbols: SymbolInstance[], wires: Wire[]): Wire[] {
  const nets = wireNets(symbols, wires, { throughTerminals: true });
  const { names } = netPotentials(symbols, wires, nets);
  if (names.size === 0) return wires;
  let changed = false;
  const out = wires.map((w) => {
    const name = names.get(nets.get(w.id)!);
    if (name === undefined || w.number === name) return w;
    changed = true;
    return { ...w, number: name };
  });
  return changed ? out : wires;
}

/**
 * Number the new wires (`fresh`, ids): the name of a start point on their connection, else
 * the number their connection already uses, else a
 * hint (number of a wire that was just replaced at one of its device pins), else a new
 * one from `name` (called once per connection, with its first new wire).
 * New wires should be in reading order so a connection is named at its first wire.
 */
export function fillConnectionNumbers(
  symbols: SymbolInstance[],
  wires: Wire[],
  fresh: Set<string>,
  name: (w: Wire) => string,
  hints: Map<string, string> = new Map(),
): Wire[] {
  if (fresh.size === 0) return wires;
  wires = wires.map((w) => (fresh.has(w.id) ? { ...w, number: '' } : w));
  const nets = wireNets(symbols, wires, { throughTerminals: true });
  const byId = new Map(symbols.map((s) => [s.id, s]));
  // A line named by a start point (L1, N…) never takes a counter number.
  const numberOf = new Map<string, string>(netPotentials(symbols, wires, nets).names);
  for (const w of wires) {
    const net = nets.get(w.id)!;
    if (w.number && !numberOf.has(net)) numberOf.set(net, w.number);
  }
  const taken = new Set(wires.map((w) => w.number).filter(Boolean));
  return wires.map((w) => {
    if (!fresh.has(w.id)) return w;
    const net = nets.get(w.id)!;
    let n = numberOf.get(net);
    if (!n) {
      // Reuse the number of a wire this connection replaced (e.g. a T inserted into wire 109).
      for (const x of wires) {
        if (nets.get(x.id) !== net) continue;
        for (const e of [x.from, x.to]) {
          if (n || isConnectionSymbol(byId.get(e.symbolId)?.type ?? '')) continue;
          const h = hints.get(`${e.symbolId}:${e.pinId}`);
          if (h && !taken.has(h)) n = h;
        }
      }
      if (n) {
        for (const [k, v] of hints) if (v === n) hints.delete(k);
      } else {
        n = name(w);
      }
      numberOf.set(net, n);
      taken.add(n);
    }
    return { ...w, number: n };
  });
}

/** Device pins (not connection points) joined by one connection, in reading order. */
function devicePins(symbols: SymbolInstance[], wires: Wire[]) {
  const byId = new Map(symbols.map((s) => [s.id, s]));
  const seen = new Map<string, { e: WireEndpoint; x: number; y: number }>();
  for (const w of wires) {
    for (const e of [w.from, w.to]) {
      const sym = byId.get(e.symbolId);
      const def = sym && SYMBOL_BY_TYPE[sym.type];
      const pin = def?.pins.find((p) => p.id === e.pinId);
      if (!sym || !def || !pin || def.connection) continue;
      const key = `${e.symbolId}:${e.pinId}`;
      if (!seen.has(key)) seen.set(key, { e, ...getPinAbsolute(sym, def, pin) });
    }
  }
  return [...seen.values()].sort((a, b) => a.x - b.x || a.y - b.y);
}

export interface ConnectionRow {
  /** The wire to select / edit: the drawn wire, or the first wire of a branched connection. */
  wire: Wire;
  number: string;
  from: string;
  to: string;
  /** All drawn wires of this connection. */
  wireIds: string[];
  /** The two device pins it joins; none when one side is not connected. */
  ends?: [WireEndpoint, WireEndpoint];
}

/**
 * Wire list rows, EPLAN style: a plain wire is one row; a connection through T / angle
 * points becomes one row per pair of devices it joins (daisy chain in reading order),
 * so the list says "-S2:12 → -K1:13" rather than "-S2:12 → T".
 */
export function connectionRows(symbols: SymbolInstance[], wires: Wire[]): ConnectionRow[] {
  const nets = wireNets(symbols, wires);
  const groups = new Map<string, Wire[]>();
  for (const w of wires) {
    const k = nets.get(w.id)!;
    groups.set(k, [...(groups.get(k) ?? []), w]);
  }
  const label = (e: WireEndpoint) => endpointLabel(symbols, e.symbolId, e.pinId, SYMBOL_BY_TYPE);
  const rows: ConnectionRow[] = [];
  const done = new Set<string>();
  for (const w of wires) {
    const k = nets.get(w.id)!;
    if (done.has(k)) continue;
    done.add(k);
    const group = groups.get(k)!;
    const viaPoint = group.some((x) => [x.from, x.to].some((e) => isConnectionSymbol(symbols.find((s) => s.id === e.symbolId)?.type ?? '')));
    if (!viaPoint) {
      for (const x of group) rows.push({ wire: x, number: x.number, from: label(x.from), to: label(x.to), wireIds: [x.id], ends: [x.from, x.to] });
      continue;
    }
    const pins = devicePins(symbols, group);
    const ids = group.map((x) => x.id);
    if (pins.length < 2) {
      rows.push({ wire: w, number: w.number, from: pins[0] ? label(pins[0].e) : '(điểm chia)', to: '(chưa nối)', wireIds: ids });
      continue;
    }
    for (let i = 0; i + 1 < pins.length; i++) {
      rows.push({ wire: w, number: w.number, from: label(pins[i].e), to: label(pins[i + 1].e), wireIds: ids, ends: [pins[i].e, pins[i + 1].e] });
    }
  }
  return rows;
}
