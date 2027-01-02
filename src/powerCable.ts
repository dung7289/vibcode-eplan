import { DRIVE_PATH, SYMBOL_BY_TYPE, TERMINAL_CATEGORY } from './data/symbolLibrary';
import { MOTOR_TABLES, type Brand, type MotorRow } from './data/motorTables';
import type { PowerCableSettings, Project, SymbolInstance } from './types';

/**
 * Cáp động lực tự tính: với mỗi động cơ 3 pha, dò ngược mạch động lực từ động cơ qua
 * rơ le nhiệt, contactor, biến tần / khởi động mềm, cầu đấu… đến aptomat (hoặc cầu chì) cấp
 * cho nó, rồi tra bảng chọn thiết bị (file mẫu Schneider) theo công suất động cơ, biến tần,
 * dòng aptomat, contactor, rơ le nhiệt — lấy cỡ cáp lớn nhất trong các nguồn đó.
 */

export type StartMode = 'direct' | 'yd' | 'vfd' | 'soft';

export const START_MODE_LABEL: Record<StartMode, string> = {
  direct: 'Trực tiếp',
  yd: 'Sao / tam giác',
  vfd: 'Biến tần',
  soft: 'Khởi động mềm',
};

type Role = 'breaker' | 'contactor' | 'thermal' | 'vfd' | 'soft';

const ROLE: Record<string, Role> = {
  mccb: 'breaker',
  mccb_2p: 'breaker',
  mccb_4p: 'breaker',
  mcb_4p: 'breaker',
  mcb_3p: 'breaker',
  mcb_2p: 'breaker',
  mcb_1p: 'breaker',
  fuse: 'breaker',
  contactor_3p: 'contactor',
  thermal_relay: 'thermal',
  vfd: 'vfd',
  soft_starter: 'soft',
};

/** The pin on the other side of the pole / power path, or null when power does not pass. */
function partnerPin(type: string, pinId: string): string | null {
  if (type === 'vfd' || type === 'soft_starter') return DRIVE_PATH[pinId] ?? null;
  if (!ROLE[type]) return null;
  const m = /^p(\d+)$/.exec(pinId);
  if (!m) return null;
  const n = Number(m[1]);
  return `p${n % 2 ? n + 1 : n - 1}`;
}

/**
 * Phase (1-3) a power pin carries: the pole of a breaker / contactor / overload relay
 * (1-2 → L1, 3-4 → L2, 5-6 → L3), L1-L3 / U-V-W of a drive, U1-V1-W1 of a motor.
 * `out`: the pin is on the load side of its device (2, 4, 6 / U, V, W).
 */
export function powerPinPhase(type: string, pinId: string): { phase: number; out: boolean } | null {
  if (type === 'vfd' || type === 'soft_starter') {
    const i = ['l1', 'l2', 'l3'].indexOf(pinId);
    if (i >= 0) return { phase: i + 1, out: false };
    const o = ['u', 'v', 'w'].indexOf(pinId);
    return o >= 0 ? { phase: o + 1, out: true } : null;
  }
  if (type === 'motor') {
    const i = ['p1', 'p2', 'p3'].indexOf(pinId);
    return i >= 0 ? { phase: i + 1, out: false } : null;
  }
  if (!ROLE[type]) return null;
  const m = /^p(\d+)$/.exec(pinId);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= 6 ? { phase: Math.ceil(n / 2), out: n % 2 === 0 } : null;
}

// ---------------------------------------------------------------------------
// Reading ratings from the spec text
// ---------------------------------------------------------------------------

const num = (s: string) => Number(s.replace(',', '.'));

export function parseKw(spec: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*kw/i.exec(spec);
  return m ? num(m[1]) : null;
}

/** Rated current: "MCCB 3P 50A" → 50 ("6kA" is breaking capacity, skipped); "LC1D18" → 18; "9-13A" → 13. */
export function parseAmps(spec: string): number | null {
  const range = /(\d+(?:[.,]\d+)?)\s*[-÷~]\s*(\d+(?:[.,]\d+)?)\s*A\b/i.exec(spec);
  if (range) return num(range[2]);
  const a = /(?:^|[^\d.,kK])(\d+(?:[.,]\d+)?)\s*A\b/.exec(spec);
  if (a) return num(a[1]);
  const lc1 = /LC1[DF](\d+)/i.exec(spec) ?? /DILM(\d+)/i.exec(spec);
  if (lc1) return num(lc1[1]);
  const gv = /(?:EZC\d+[NHF]3|LZM[BCN]\d-AE?)(\d+)/i.exec(spec);
  return gv ? num(gv[1]) : null;
}

export const thermalMax = (s: string) => {
  const m = /([\d.]+)\s*-\s*([\d.]+)/.exec(s);
  return m ? Number(m[2]) : null;
};

/** Setting range of an overload relay: "9-13A" → 9…13; null when the text has no range. */
export function thermalRange(spec: string): { min: number; max: number } | null {
  const m = /(\d+(?:[.,]\d+)?)\s*[-÷~]\s*(\d+(?:[.,]\d+)?)\s*A\b/i.exec(spec);
  return m ? { min: num(m[1]), max: num(m[2]) } : null;
}

/** Rated current (A) of 4-pole motors at 400 V by kW (IEC 60947-4-1, annex G). */
const MOTOR_AMPS: [kw: number, a: number][] = [
  [0.06, 0.2], [0.09, 0.3], [0.12, 0.44], [0.18, 0.6], [0.25, 0.85], [0.37, 1.1], [0.55, 1.5], [0.75, 1.9], [1.1, 2.7],
  [1.5, 3.6], [2.2, 4.9], [3, 6.5], [4, 8.5], [5.5, 11.5], [7.5, 15.5], [11, 22], [15, 29], [18.5, 35], [22, 41], [30, 55],
  [37, 66], [45, 80], [55, 97], [75, 132], [90, 160], [110, 195], [132, 230], [160, 280], [200, 350], [250, 430],
];

/** Current of a motor between two powers of the list; above it, in proportion to the power. */
export function motorAmps(kw: number): number {
  const i = MOTOR_AMPS.findIndex(([k]) => k >= kw);
  if (i < 0) return (430 / 250) * kw;
  const [k1, a1] = MOTOR_AMPS[i];
  if (i === 0) return (a1 / k1) * kw;
  const [k0, a0] = MOTOR_AMPS[i - 1];
  return a0 + ((a1 - a0) * (kw - k0)) / (k1 - k0);
}

// ---------------------------------------------------------------------------
// Tracing power circuits
// ---------------------------------------------------------------------------

export interface WireRef {
  sheetId: string;
  wireId: string;
  /** Wire to the motor itself (the field cable), not an in-panel wire. */
  field: boolean;
  /** Between the breaker and the first device: carries the line current (star-delta splits it after). */
  line?: boolean;
  /** Drive (symbol id) this wire of the circuit is fed by or feeds: it limits the current. */
  drive?: string;
}

export interface CircuitDevice {
  role: Role;
  sheetId: string;
  sym: SymbolInstance;
  /** This breaker feeds more than one motor. */
  shared?: boolean;
}

export interface PowerCircuit {
  motor: SymbolInstance;
  sheetId: string;
  sheetName: string;
  devices: CircuitDevice[];
  wires: WireRef[];
  /** Earth wires of its drives: sized with the circuit, not part of its phases. */
  peWires: WireRef[];
}

type PinRef = { sheetId: string; sym: SymbolInstance; pinId: string };
type WireEnds = { sheetId: string; wireId: string; ends: PinRef[] };

/** Electrical nets of the whole project, for tracing power through its devices. */
function buildNets(project: Project) {
  // Electrical nodes, project-wide: a device pin, or a whole connection point / terminal /
  // interruption point (same name on another page = same line).
  const nodeOf = (sheetId: string, sym: SymbolInstance, pinId: string) => {
    const def = SYMBOL_BY_TYPE[sym.type];
    if (def?.potential && sym.tag.trim()) return `pot:${sym.tag.trim()}`;
    if (def?.connection || def?.potential || def?.category === TERMINAL_CATEGORY) return `s:${sheetId}:${sym.id}`;
    return `p:${sheetId}:${sym.id}:${pinId}`;
  };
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

  const wireEnds = new Map<string, WireEnds>();
  for (const sh of project.schematicSheets) {
    const byId = new Map(sh.symbols.map((s) => [s.id, s]));
    for (const w of sh.wires) {
      const a = byId.get(w.from.symbolId);
      const b = byId.get(w.to.symbolId);
      if (!a || !b) continue;
      union(nodeOf(sh.id, a, w.from.pinId), nodeOf(sh.id, b, w.to.pinId));
      wireEnds.set(`${sh.id}:${w.id}`, {
        sheetId: sh.id,
        wireId: w.id,
        ends: [
          { sheetId: sh.id, sym: a, pinId: w.from.pinId },
          { sheetId: sh.id, sym: b, pinId: w.to.pinId },
        ],
      });
    }
  }
  // net → its wires and the device pins on it
  const netWires = new Map<string, string[]>();
  const netPins = new Map<string, PinRef[]>();
  for (const [key, w] of wireEnds) {
    const net = find(nodeOf(w.sheetId, w.ends[0].sym, w.ends[0].pinId));
    netWires.set(net, [...(netWires.get(net) ?? []), key]);
    for (const e of w.ends) {
      const list = netPins.get(net) ?? [];
      if (!list.some((p) => p.sym.id === e.sym.id && p.pinId === e.pinId)) list.push(e);
      netPins.set(net, list);
    }
  }
  const netOf = (sheetId: string, sym: SymbolInstance, pinId: string) => find(nodeOf(sheetId, sym, pinId));
  return { wireEnds, netWires, netPins, netOf };
}
type Nets = ReturnType<typeof buildNets>;

const isNode = (sym: SymbolInstance) => {
  const def = SYMBOL_BY_TYPE[sym.type];
  return !!(def?.connection || def?.potential);
};

/** The pin is on the load side of its device: 2, 4, 6 / U, V, W. */
const isOutPin = (type: string, pinId: string) =>
  type === 'vfd' || type === 'soft_starter' ? ['u', 'v', 'w'].includes(pinId) : Number(/^p(\d+)$/.exec(pinId)?.[1] ?? 1) % 2 === 0;

/** Nets from a motor up to its breaker, going only from the load side of a device to its supply side. */
function upstreamNets(n: Nets, sheetId: string, motor: SymbolInstance): Set<string> {
  const seen = new Set<string>();
  const queue = ['p1', 'p2', 'p3'].map((p) => n.netOf(sheetId, motor, p));
  while (queue.length) {
    const net = queue.shift()!;
    if (seen.has(net)) continue;
    seen.add(net);
    for (const pin of n.netPins.get(net) ?? []) {
      const role = ROLE[pin.sym.type];
      const other = partnerPin(pin.sym.type, pin.pinId);
      if (role && role !== 'breaker' && other && isOutPin(pin.sym.type, pin.pinId)) queue.push(n.netOf(pin.sheetId, pin.sym, other));
    }
  }
  return seen;
}

/** Every 3-phase motor of the project with the devices and wires of its power circuit. */
export function tracePowerCircuits(project: Project): PowerCircuit[] {
  return traceCircuits(project, buildNets(project));
}

function traceCircuits(project: Project, nets: Nets): PowerCircuit[] {
  const { wireEnds, netWires, netPins, netOf } = nets;
  const ups = new Map<string, Set<string>>();
  for (const sh of project.schematicSheets) for (const m of sh.symbols) if (m.type === 'motor') ups.set(m.id, upstreamNets(nets, sh.id, m));

  const circuits: PowerCircuit[] = [];
  for (const sh of project.schematicSheets) {
    for (const motor of sh.symbols) {
      if (motor.type !== 'motor') continue;
      const wires = new Map<string, WireRef>();
      const devices = new Map<string, CircuitDevice>();
      const addWire = (key: string, field: boolean, line = false, drive?: string) => {
        const w = wireEnds.get(key)!;
        // the cable of another motor on the same line is that motor's own
        if (!field && !wires.has(key) && w.ends.some((e) => e.sym.type === 'motor')) return;
        const prev = wires.get(key);
        wires.set(key, { sheetId: w.sheetId, wireId: w.wireId, field: field || !!prev?.field, line: line || prev?.line, drive: drive ?? prev?.drive });
      };
      const own = ups.get(motor.id)!;
      /** The net feeds another motor, not this one: the branch is not part of this circuit. */
      const foreign = (net: string) => !own.has(net) && [...ups].some(([id, set]) => id !== motor.id && set.has(net));
      const tapped: PinRef[] = [];
      // The field cable: every wire on a motor pin (phases and PE).
      for (const [key, w] of wireEnds) if (w.ends.some((e) => e.sym.id === motor.id)) addWire(key, true);

      const seen = new Set<string>();
      const queue: { net: string; drive?: string }[] = ['p1', 'p2', 'p3'].map((p) => ({ net: netOf(sh.id, motor, p) }));
      const breakerAt = (pin: PinRef, out: boolean) => ROLE[pin.sym.type] === 'breaker' && isOutPin(pin.sym.type, pin.pinId) === out;
      const addBreaker = (pin: PinRef) => {
        devices.set(`${pin.sheetId}:${pin.sym.id}`, { role: 'breaker', sheetId: pin.sheetId, sym: pin.sym });
        // Feeder protection: stop here. Only the drop from the busbar (T / start point)
        // to the breaker belongs to this circuit, not the busbar itself.
        const other = partnerPin(pin.sym.type, pin.pinId)!;
        for (const key of netWires.get(netOf(pin.sheetId, pin.sym, other)) ?? []) {
          const w = wireEnds.get(key)!;
          const onPin = w.ends.findIndex((e) => e.sym.id === pin.sym.id && e.pinId === other);
          if (onPin >= 0 && isNode(w.ends[1 - onPin].sym)) addWire(key, false, true);
        }
      };
      while (queue.length) {
        const at = queue.shift()!;
        const { net } = at;
        if (seen.has(net)) continue;
        seen.add(net);
        const pins = netPins.get(net) ?? [];
        const drive = at.drive ?? pins.find((p) => (p.sym.type === 'vfd' || p.sym.type === 'soft_starter') && isOutPin(p.sym.type, p.pinId))?.sym.id;
        const line = pins.some((p) => breakerAt(p, true));
        for (const key of netWires.get(net) ?? []) addWire(key, false, line, drive);
        for (const pin of pins) {
          if (pin.sym.id === motor.id) continue;
          const role = ROLE[pin.sym.type];
          const other = partnerPin(pin.sym.type, pin.pinId);
          if (!role || !other) continue;
          const otherNet = netOf(pin.sheetId, pin.sym, other);
          if (role === 'breaker') {
            // A breaker met from its supply side is fed by this circuit (control voltage), not feeding it.
            if (isOutPin(pin.sym.type, pin.pinId)) addBreaker(pin);
            else tapped.push(pin);
            continue;
          }
          if (foreign(otherNet)) continue;
          devices.set(`${pin.sheetId}:${pin.sym.id}`, { role, sheetId: pin.sheetId, sym: pin.sym });
          queue.push({ net: otherNet, drive });
        }
      }
      // Breaker drawn the other way round.
      if (![...devices.values()].some((d) => d.role === 'breaker')) tapped.forEach(addBreaker);
      circuits.push({
        motor,
        sheetId: sh.id,
        sheetName: sh.name,
        devices: [...devices.values()],
        wires: [...wires.values()],
        peWires: [...wireEnds.values()]
          .filter((w) => w.ends.some((e) => e.pinId === 'pe' && devices.has(`${e.sheetId}:${e.sym.id}`)) && !wires.has(`${w.sheetId}:${w.wireId}`))
          .map((w) => ({ sheetId: w.sheetId, wireId: w.wireId, field: false })),
      });
    }
  }
  const feeds = new Map<string, number>();
  for (const d of circuits.flatMap((c) => c.devices)) feeds.set(d.sym.id, (feeds.get(d.sym.id) ?? 0) + 1);
  for (const d of circuits.flatMap((c) => c.devices)) if (d.role === 'breaker' && feeds.get(d.sym.id)! > 1) d.shared = true;
  return circuits;
}

/** A supply of the motor feeders: its main breaker(s) and the busbar wires down to the feeders. */
export interface PowerSupply {
  mains: CircuitDevice[];
  /** Breakers fed by it, each with the motors behind it. */
  feeders: { sym: SymbolInstance; sheetId: string; circuits: PowerCircuit[] }[];
  /** Busbar wires, sized for the whole supply. */
  wires: WireRef[];
  /** Wires to one feeder only: [wire, feeder's symbol id]. */
  drops: [WireRef, string][];
}

/**
 * From the feeder breakers up: the busbars, over the pages, and the main breaker. Wires that
 * only go to control voltage breakers, lamps… are left alone.
 */
function traceSupplies(circuits: PowerCircuit[], nets: Nets): PowerSupply[] {
  const { wireEnds, netWires, netPins, netOf } = nets;
  const feederOf = new Map<string, PowerSupply['feeders'][number]>();
  for (const c of circuits) {
    for (const d of c.devices) {
      if (d.role !== 'breaker') continue;
      const f = feederOf.get(d.sym.id) ?? { sym: d.sym, sheetId: d.sheetId, circuits: [] };
      f.circuits.push(c);
      feederOf.set(d.sym.id, f);
    }
  }
  const polePins = (sym: SymbolInstance, out: boolean) => (SYMBOL_BY_TYPE[sym.type]?.pins ?? []).filter((p) => powerPinPhase(sym.type, p.id)?.out === out).map((p) => p.id);
  const inNets = (sheetId: string, sym: SymbolInstance) => polePins(sym, false).map((p) => netOf(sheetId, sym, p)).filter((n) => netWires.has(n));

  // Feeders on a common line belong to one supply.
  const supplies: { s: PowerSupply; nets: Set<string> }[] = [];
  for (const f of feederOf.values()) {
    const own = inNets(f.sheetId, f.sym);
    // (breakers with nothing drawn above them: taken as fed together)
    const hits = supplies.filter((x) => (own.length ? own.some((n) => x.nets.has(n)) : x.nets.size === 0));
    const to = hits[0] ?? { s: { mains: [], feeders: [], wires: [], drops: [] }, nets: new Set<string>() };
    if (!hits.length) supplies.push(to);
    for (const h of hits.slice(1)) {
      to.s.feeders.push(...h.s.feeders);
      for (const n of h.nets) to.nets.add(n);
      supplies.splice(supplies.indexOf(h), 1);
    }
    to.s.feeders.push(f);
    for (const n of own) to.nets.add(n);
  }

  for (const { s, nets: first } of supplies) {
    const wires = new Map<string, WireRef>();
    const drops = new Map<string, [WireRef, string]>();
    const seen = new Set<string>();
    /** What draws from a net: the feeders, or above a main breaker that breaker. */
    let level = { nets: first, loads: new Set(s.feeders.map((f) => f.sym.id)), main: false };
    while (level.nets.size) {
      const up = new Set<string>();
      const upLoads = new Set<string>();
      for (const net of level.nets) {
        if (seen.has(net)) continue;
        seen.add(net);
        const sources = new Set<string>();
        for (const pin of netPins.get(net) ?? []) {
          const role = ROLE[pin.sym.type];
          if (!role || role === 'thermal' || !isOutPin(pin.sym.type, pin.pinId)) continue;
          sources.add(pin.sym.id);
          if (role === 'breaker' && !feederOf.has(pin.sym.id) && !s.mains.some((m) => m.sym.id === pin.sym.id)) s.mains.push({ role, sheetId: pin.sheetId, sym: pin.sym });
          upLoads.add(pin.sym.id);
          const other = partnerPin(pin.sym.type, pin.pinId);
          if (other) up.add(netOf(pin.sheetId, pin.sym, other));
        }
        for (const [key, load] of busbarWires(net, level.loads, sources)) {
          const w = wireEnds.get(key)!;
          const ref: WireRef = { sheetId: w.sheetId, wireId: w.wireId, field: false };
          if (load && !level.main) drops.set(key, [ref, load]);
          else wires.set(key, ref);
        }
      }
      level = { nets: new Set([...up].filter((n) => netWires.has(n) && !seen.has(n))), loads: upLoads, main: true };
    }
    s.wires = [...wires.values()];
    s.drops = [...drops.values()];
  }
  return supplies.map((x) => x.s);

  /**
   * Wires of a busbar net that carry motor current, page by page: each with the one load it
   * goes to, or '' when it serves the whole busbar.
   */
  function busbarWires(net: string, loads: Set<string>, sources: Set<string>): [key: string, load: string][] {
    const out: [string, string][] = [];
    const bySheet = new Map<string, string[]>();
    for (const key of netWires.get(net) ?? []) bySheet.set(wireEnds.get(key)!.sheetId, [...(bySheet.get(wireEnds.get(key)!.sheetId) ?? []), key]);
    const node = (e: PinRef) => (isNode(e.sym) || SYMBOL_BY_TYPE[e.sym.type]?.category === TERMINAL_CATEGORY ? e.sym.id : `${e.sym.id}:${e.pinId}`);
    for (const keys of bySheet.values()) {
      const at = new Map<string, { key: string; to: string }[]>();
      const symAt = new Map<string, SymbolInstance>();
      for (const key of keys) {
        const [a, b] = wireEnds.get(key)!.ends;
        symAt.set(node(a), a.sym);
        symAt.set(node(b), b.sym);
        at.set(node(a), [...(at.get(node(a)) ?? []), { key, to: node(b) }]);
        at.set(node(b), [...(at.get(node(b)) ?? []), { key, to: node(a) }]);
      }
      const isLoad = (s: SymbolInstance) => loads.has(s.id);
      const potential = (s: SymbolInstance) => sources.has(s.id) || !!SYMBOL_BY_TYPE[s.type]?.potential;
      const all = [...symAt.values()];
      // Without a named line or a breaker above, the incoming terminals are the source.
      const terminals = !all.some(potential);
      const isEnd = (s: SymbolInstance) => potential(s) || (terminals && SYMBOL_BY_TYPE[s.type]?.category === TERMINAL_CATEGORY);
      const hasSource = all.some((s) => sources.has(s.id));
      if (!all.some(isLoad) && !hasSource) continue; // a page with only control voltage taps
      for (const key of keys) {
        const [a, b] = wireEnds.get(key)!.ends;
        const side = (from: string) => {
          const reached = new Set([from]);
          for (const n of reached) for (const e of at.get(n) ?? []) if (e.key !== key) reached.add(e.to);
          const syms = [...reached].map((n) => symAt.get(n)!);
          return { loads: [...new Set(syms.filter(isLoad).map((s) => s.id))], end: syms.some(isEnd) };
        };
        const [x, y] = [side(node(a)), side(node(b))];
        const dead = (s: typeof x) => !s.loads.length && !s.end;
        if (dead(x) || dead(y)) {
          // nothing on one side: a tap to other equipment, unless the line starts there
          const only = dead(x) ? y : x;
          const bare = symAt.get(dead(x) ? node(a) : node(b))!;
          if (only.end || ROLE[bare.type]) continue;
          out.push([key, only.loads.length === 1 ? only.loads[0] : '']);
          continue;
        }
        const tap = [x, y].find((s) => s.loads.length === 1 && !s.end);
        out.push([key, tap ? tap.loads[0] : '']);
      }
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Sizing
// ---------------------------------------------------------------------------

export function autoStartMode(c: PowerCircuit): StartMode {
  if (c.devices.some((d) => d.role === 'vfd')) return 'vfd';
  if (c.devices.some((d) => d.role === 'soft')) return 'soft';
  if (c.devices.filter((d) => d.role === 'contactor').length >= 3) return 'yd';
  return 'direct';
}

export interface CableResult {
  row: MotorRow | null;
  /** What decided the size, e.g. "Động cơ -M1 7.5kW". */
  basis: string;
  /** Cable to the motor, e.g. "3x6+1x4mm2" (YD: two of these). */
  fieldCable: string;
  /** One phase core for in-panel wires, e.g. "1x6mm2". */
  coreCable: string;
  /** One phase core between the breaker and the first device: bigger than coreCable with star-delta. */
  lineCable: string;
  /** One protective earth core, e.g. "1x4mm2". */
  peCable: string;
  /** The table row for the motor power (reference devices), when the motor has one. */
  motorRow: MotorRow | null;
  warnings: string[];
  /** The warnings about a wrong choice (rating too small / too big, out of the table): also in the design check. */
  faults: string[];
  /** A rating is above the selection table: no cable is chosen, the user types it. */
  overTable: boolean;
}

/** "3x6+1x4" → phase "1x6", PE "1x4"; "2x(3x120+1x95)" → "2x(1x120)", "2x(1x95)"; "4x1.5" → "1x1.5". */
export function splitCable(cable: string): { core: string; pe: string } {
  const par = /^(\d+)x\((.*)\)$/.exec(cable);
  const inner = par ? par[2] : cable;
  const wrap = (s: string) => (par ? `${par[1]}x(1x${s})` : `1x${s}`);
  const m = /^\d+x([^+]+)\+1x(.+)$/.exec(inner);
  if (m) return { core: wrap(m[1]), pe: wrap(m[2]) };
  const four = /^\d+x(.+)$/.exec(inner);
  const core = four ? four[1] : inner;
  return { core: wrap(core), pe: wrap(core) };
}

export function sizeCircuit(c: PowerCircuit, mode: StartMode, brand: Brand): CableResult {
  const table = MOTOR_TABLES[mode === 'yd' ? 'yd' : 'direct'][brand];
  const warnings: string[] = [];
  const faults: string[] = [];
  const fault = (text: string) => {
    faults.push(text);
    warnings.push(text);
  };
  let overTable = false;
  const candidates: { idx: number; basis: string }[] = [];
  /** Take the table row of a rating; above the table nothing is chosen, it is only reported. */
  const byKw = (kw: number, what: string) => {
    const idx = table.findIndex((r) => r.kw >= kw - 1e-9);
    if (idx >= 0) candidates.push({ idx, basis: `${what} ${kw}kW` });
    else {
      overTable = true;
      fault(`${what} ${kw}kW vượt bảng chọn (lớn nhất ${table[table.length - 1].kw}kW): chưa chọn cáp, hãy tính riêng và gõ tay`);
    }
    return idx;
  };
  const byAmps = (a: number, pick: (r: MotorRow) => number) => table.findIndex((r) => pick(r) >= a - 1e-9);
  const largest = (pick: (r: MotorRow) => number) => Math.max(...table.map(pick));
  const contactorAmps = (r: MotorRow) => Math.max(r.contactorA, parseAmps(r.contactor) ?? 0);

  const motorKw = parseKw(c.motor.spec);
  const motorIdx = motorKw !== null ? byKw(motorKw, `Động cơ ${c.motor.tag}`) : -1;
  const motorRow = motorIdx >= 0 ? table[motorIdx] : null;
  if (motorKw === null) warnings.push(`Động cơ ${c.motor.tag || '(chưa tên)'} chưa ghi công suất (vd "7.5kW")`);

  const drives = c.devices.filter((d) => d.role === 'vfd' || d.role === 'soft');
  for (const d of drives) {
    const kw = parseKw(d.sym.spec);
    if (kw === null) continue;
    const what = `${d.role === 'vfd' ? 'Biến tần' : 'Khởi động mềm'} ${d.sym.tag || '?'}`;
    byKw(kw, what);
    if (motorKw !== null && kw < motorKw) fault(`${what} ${kw}kW nhỏ hơn động cơ ${motorKw}kW`);
  }
  /** The row the breaker is compared with: the motor, or a drive bigger than the motor. */
  const loadRow = candidates.length ? table[Math.max(...candidates.map((x) => x.idx))] : null;

  for (const d of c.devices) {
    const name = `${d.sym.tag || '?'}`;
    if (d.role === 'vfd' || d.role === 'soft') continue;
    const a = parseAmps(d.sym.spec);
    if (a === null) continue;
    if (d.role === 'breaker') {
      const idx = byAmps(a, (r) => r.breakerA);
      if (idx >= 0) candidates.push({ idx, basis: `Át ${name} ${a}A` });
      else {
        overTable = true;
        fault(`Át ${name} ${a}A vượt bảng chọn (lớn nhất ${largest((r) => r.breakerA)}A): chưa chọn cáp, hãy kiểm tra dòng át hoặc gõ cáp bằng tay`);
      }
      if (motorRow && a < motorRow.breakerA) fault(`Át ${name} ${a}A nhỏ hơn bảng (${motorRow.breakerA}A ${motorRow.breaker})`);
      // A small motor on a 16 A breaker is usual; one breaker for several motors is bigger by design.
      else if (motorRow && loadRow && !d.shared && a > Math.max(16, 2 * loadRow.breakerA))
        fault(`Át ${name} ${a}A quá lớn so với động cơ ${motorKw}kW (bảng: ${loadRow.breakerA}A ${loadRow.breaker})`);
    } else if (d.role === 'contactor' && mode !== 'vfd' && mode !== 'soft') {
      const idx = byAmps(a, contactorAmps);
      if (idx >= 0) candidates.push({ idx, basis: `Khởi ${name} ${a}A` });
      else if (!motorRow) {
        overTable = true;
        fault(`Khởi ${name} ${a}A vượt bảng chọn (lớn nhất ${largest(contactorAmps)}A): chưa chọn cáp, hãy gõ tay`);
      } else if (motorRow.contactorA) fault(`Khởi ${name} ${a}A vượt bảng chọn (lớn nhất ${largest(contactorAmps)}A): cáp không tính theo khởi này`);
      if (motorRow && motorRow.contactorA && a < motorRow.contactorA)
        fault(`Khởi ${name} ${a}A nhỏ hơn bảng (${motorRow.contactorA}A ${motorRow.contactor})`);
    } else if (d.role === 'thermal' && mode !== 'vfd' && mode !== 'soft') {
      const tableMax = (r: MotorRow) => thermalMax(r.thermal) ?? 0;
      const idx = byAmps(a, tableMax);
      if (idx >= 0) candidates.push({ idx, basis: `Rơ le nhiệt ${name} ${a}A` });
      else if (!motorRow) {
        // Big motors have no relay range in the table: without the motor power nothing can be chosen.
        overTable = true;
        fault(`Rơ le nhiệt ${name} ${a}A vượt bảng chọn (lớn nhất ${largest(tableMax)}A): chưa chọn cáp, hãy ghi công suất động cơ`);
      }
      const wrong = motorKw !== null && thermalProblem(d.sym.spec, a, motorKw, mode, motorRow);
      if (wrong) fault(`Rơ le nhiệt ${name} ${wrong}`);
    }
  }
  if (mode === 'vfd' || mode === 'soft') {
    for (const d of c.devices) {
      if (d.role === 'contactor' || d.role === 'thermal')
        warnings.push(`${d.role === 'contactor' ? 'Khởi' : 'Rơ le nhiệt'} ${d.sym.tag}: dùng ${START_MODE_LABEL[mode].toLowerCase()} thường không cần`);
    }
  }
  if (!c.devices.some((d) => d.role === 'breaker')) warnings.push('Không tìm thấy át/cầu chì cấp cho động cơ');

  if (overTable || candidates.length === 0) {
    const basis = overTable ? 'Vượt bảng chọn thiết bị' : 'Chưa có công suất / dòng định mức';
    return { row: null, basis, fieldCable: '', coreCable: '', lineCable: '', peCable: '', motorRow, warnings, faults, overTable };
  }
  const best = candidates.reduce((a, b) => (b.idx > a.idx ? b : a));
  const row = table[best.idx];
  const { core, pe } = splitCable(row.cable);
  return {
    row,
    basis: best.basis,
    fieldCable: `${mode === 'yd' ? '2 cáp ' : ''}${row.cable}mm2`,
    coreCable: `${core}mm2`,
    // Star-delta: only the wires behind the contactors carry the phase current.
    lineCable: (mode === 'yd' && sizeCircuit(c, 'direct', brand).coreCable) || `${core}mm2`,
    peCable: `${pe}mm2`,
    motorRow,
    warnings,
    faults,
    overTable,
  };
}

/**
 * Why an overload relay cannot protect the motor, or '' when it can. The motor current is
 * the usual one for its power, or the nearest the table's own relay range allows (small
 * motors differ); star-delta: the relay may carry the phase current (58 %) or the line current.
 */
function thermalProblem(spec: string, max: number, kw: number, mode: StartMode, row: MotorRow | null): string {
  const line = motorAmps(kw);
  const amps = mode === 'yd' ? line / Math.sqrt(3) : line;
  const t = row && thermalRange(`${row.thermal}A`);
  const near = t ? Math.min(t.max, Math.max(t.min, amps)) : amps;
  const low = Math.min(amps, near);
  const high = mode === 'yd' ? line : Math.max(amps, near);
  const about = `động cơ ${kw}kW chạy khoảng ${Math.round(amps * 10) / 10}A${mode === 'yd' ? ' mỗi pha' : ''}`;
  const hint = t ? `, bảng: ${row.thermal}A` : '';
  const range = thermalRange(spec);
  const text = range ? `${range.min}-${range.max}A` : `${max}A`;
  if (max < low) return `${text} quá nhỏ: ${about}${hint}`;
  // 15 %: motors of one power differ that much, and take a little more at 380 V.
  if (range && range.min > high * 1.15) return `${text} quá lớn, không bảo vệ được quá tải: ${about}${hint}`;
  return '';
}

/** Written on the motor cable / the panel wires of a circuit above the selection table, in place of a wrong size. */
export const NO_CABLE = 'chưa chọn cỡ cáp (vượt bảng)';
export const NO_WIRE = 'chưa chọn cỡ dây (vượt bảng)';

/** A wire of the circuit still waits for a cable typed by hand. */
export function hasNoCable(project: Project, c: PowerCircuit): boolean {
  const own = new Set([...c.wires, ...c.peWires].map((w) => `${w.sheetId}:${w.wireId}`));
  return project.schematicSheets.some((sh) => sh.wires.some((w) => (w.cableType === NO_CABLE || w.cableType === NO_WIRE) && own.has(`${sh.id}:${w.id}`)));
}

/** Cable of a wire that is in no power circuit (control wiring). */
export const DEFAULT_CABLE = '1x1mm2';
/** Default control cable of older drawings: moved to DEFAULT_CABLE unless typed by hand. */
const OLD_DEFAULT_CABLE = '1x1.5mm2';

export function powerCableSettings(project: Project): PowerCableSettings {
  return project.powerCable ?? { brand: 'Schneider', modes: {} };
}

export function circuitMode(project: Project, c: PowerCircuit): StartMode {
  return powerCableSettings(project).modes[c.motor.id] ?? autoStartMode(c);
}

/** Current of a circuit's load (A): its motor, else its drive; null when no power is written. */
export function circuitAmps(c: PowerCircuit): number | null {
  const kw = parseKw(c.motor.spec) ?? c.devices.filter((d) => d.role === 'vfd' || d.role === 'soft').map((d) => parseKw(d.sym.spec)).find((k) => k !== null);
  return kw != null ? motorAmps(kw) : null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
export const vi = (n: number) => String(round1(n)).replace('.', ',');

/** Selection table row for a wire carrying `amps`: that of the first breaker rated for it. */
const rowForAmps = (brand: Brand, amps: number): MotorRow | null => MOTOR_TABLES.direct[brand].find((r) => r.breakerA >= amps - 1e-9) ?? null;

export interface SizedCircuit {
  c: PowerCircuit;
  mode: StartMode;
  r: CableResult;
}

export interface SupplyResult {
  s: PowerSupply;
  /** Sum of the motor currents (A), and what the supply is sized for (with demand factor and other loads). */
  motorA: number;
  totalA: number;
  /** Motors without a power: not in the sum. */
  unknown: string[];
  row: MotorRow | null;
  /** Supply cable "3x35+1x25mm2", and one phase core for the busbar wires. */
  cable: string;
  coreCable: string;
  basis: string;
  faults: string[];
  /** Above the selection table: no cable chosen. */
  overTable: boolean;
  /** Key of its settings, and the settings. */
  settingsKey: string;
  demand: number;
  otherA: number;
  lenM?: number;
  /** Symbol to show: the main breaker, else the first feeder. */
  symbolId: string;
  sheetId: string;
}

interface PowerSizing {
  circuits: SizedCircuit[];
  supplies: SupplyResult[];
  /** Phase core of each in-panel wire that serves several motors: null = above the table. */
  shared: Map<string, MotorRow | null>;
}

const keyOf = (w: WireRef) => `${w.sheetId}:${w.wireId}`;

/** Wires of several circuits carry the sum of their currents; a drive common to them limits it. */
function sizeShared(circuits: SizedCircuit[], brand: Brand): PowerSizing['shared'] {
  const on = new Map<string, { x: SizedCircuit; w: WireRef }[]>();
  for (const x of circuits) for (const w of x.c.wires) if (!w.field) on.set(keyOf(w), [...(on.get(keyOf(w)) ?? []), { x, w }]);
  const shared = new Map<string, MotorRow | null>();
  const warned = new Set<string>();
  for (const [key, list] of on) {
    if (list.length < 2) continue;
    let amps = 0;
    const drives = new Set<string>();
    for (const { x, w } of list) {
      const drive = w.drive ? x.c.devices.find((d) => d.sym.id === w.drive) : undefined;
      const kw = drive ? parseKw(drive.sym.spec) : null;
      if (drive && kw !== null) {
        if (!drives.has(drive.sym.id)) amps += motorAmps(kw);
        drives.add(drive.sym.id);
      } else amps += circuitAmps(x.c) ?? 0;
    }
    const row = rowForAmps(brand, amps);
    shared.set(key, row);
    for (const { x, w } of list) {
      if (!w.line) continue;
      for (const d of x.c.devices) {
        const a = d.shared ? parseAmps(d.sym.spec) : null;
        if (a === null || warned.has(d.sym.id) || a >= amps - 0.5) continue;
        // the wires of this breaker: every circuit on them goes through it
        if (!list.every((l) => l.x.c.devices.some((o) => o.sym.id === d.sym.id))) continue;
        warned.add(d.sym.id);
        const text = `Át ${d.sym.tag || '?'} ${vi(a)}A nhỏ hơn tổng dòng ${list.length} động cơ chạy cùng lúc (khoảng ${vi(amps)}A)`;
        x.r.faults.push(text);
        x.r.warnings.push(text);
      }
    }
  }
  return shared;
}

function sizeSupply(s: PowerSupply, circuits: SizedCircuit[], settings: PowerCableSettings): SupplyResult {
  const { brand } = settings;
  const mine = circuits.filter((x) => s.feeders.some((f) => f.circuits.includes(x.c)));
  const amps = mine.map((x) => circuitAmps(x.c));
  const motorA = amps.reduce((n: number, a) => n + (a ?? 0), 0);
  const ids = [...s.mains, ...s.feeders].map((d) => d.sym.id);
  const settingsKey = ids.find((id) => settings.supplies?.[id]) ?? ids[0];
  const { demand = 1, otherA = 0, lenM } = settings.supplies?.[settingsKey] ?? {};
  const totalA = motorA * demand + otherA;
  const faults: string[] = [];
  let need = totalA;
  let basis = `Tổng dòng ${vi(totalA)}A`;
  for (const m of s.mains) {
    const a = parseAmps(m.sym.spec);
    if (a === null) continue;
    if (a < totalA - 0.5)
      faults.push(
        `Át tổng ${m.sym.tag || '?'} ${vi(a)}A nhỏ hơn tổng dòng tải ${vi(totalA)}A (${mine.length} động cơ${demand !== 1 ? `, hệ số đồng thời ${String(demand).replace('.', ',')}` : ''}). Nếu có máy dự phòng, giảm hệ số đồng thời trong Tính cáp`,
      );
    if (a > need) {
      need = a;
      basis = `Át tổng ${m.sym.tag || '?'} ${vi(a)}A`;
    }
  }
  const table = MOTOR_TABLES.direct[brand];
  let row = rowForAmps(brand, need);
  const overTable = !row;
  // (feeders whose supply is not drawn: nothing to warn about on the drawing)
  if (overTable && (s.wires.length || s.mains.length)) faults.push(`Nguồn tổng ${vi(need)}A vượt bảng chọn (lớn nhất ${Math.max(...table.map((r) => r.breakerA))}A): chưa chọn cáp, hãy tính riêng và gõ tay`);
  // never below the wires of its biggest feeder
  for (const x of mine) {
    const own = x.r.row && table.find((r) => `${splitCable(r.cable).core}mm2` === x.r.lineCable);
    if (row && own && own.kw > row.kw) {
      row = own;
      basis = `Mạch lớn nhất (${x.r.basis})`;
    }
  }
  const main = s.mains[0] ?? s.feeders[0];
  return {
    s,
    motorA,
    totalA,
    unknown: mine.filter((_, i) => amps[i] === null).map((x) => x.c.motor.tag || '(chưa tên)'),
    row: motorA || s.mains.some((m) => parseAmps(m.sym.spec) !== null) ? row : null,
    cable: row ? `${row.cable}mm2` : '',
    coreCable: row ? `${splitCable(row.cable).core}mm2` : '',
    basis,
    faults,
    overTable,
    settingsKey,
    demand,
    otherA,
    lenM,
    symbolId: main.sym.id,
    sheetId: main.sheetId,
  };
}

const sizingCache = new WeakMap<Project['schematicSheets'], { settings: PowerCableSettings | undefined; out: PowerSizing }>();

/** Every power circuit of the project and its supplies, sized. Kept until the drawing or the settings change. */
export function sizePower(project: Project): PowerSizing {
  const hit = sizingCache.get(project.schematicSheets);
  if (hit && hit.settings === project.powerCable) return hit.out;
  const settings = powerCableSettings(project);
  const nets = buildNets(project);
  const traced = traceCircuits(project, nets);
  const circuits = traced.map((c) => {
    const mode = circuitMode(project, c);
    return { c, mode, r: sizeCircuit(c, mode, settings.brand) };
  });
  const shared = sizeShared(circuits, settings.brand);
  const out = { circuits, shared, supplies: traceSupplies(traced, nets).map((s) => sizeSupply(s, circuits, settings)) };
  sizingCache.set(project.schematicSheets, { settings: project.powerCable, out });
  return out;
}

export function sizeProject(project: Project): SizedCircuit[] {
  return sizePower(project).circuits;
}

/**
 * Fill the cable type of every power circuit wire (field cable to the motor, single cores in
 * the panel, busbar wires above the feeders); a wire on two circuits takes the cable for both
 * currents. Cables typed by hand are kept; a wire that leaves every power circuit goes back to
 * the control cable. Returns the same project when nothing changes.
 */
export function applyPowerCables(project: Project): Project {
  const { circuits, shared, supplies } = sizePower(project);
  const best = new Map<string, { kw: number; cable: string }>();
  const put = (w: WireRef, kw: number, cable: string) => {
    if ((best.get(keyOf(w))?.kw ?? -1) < kw) best.set(keyOf(w), { kw, cable });
  };
  const putRow = (w: WireRef, row: MotorRow | null) => put(w, row?.kw ?? Infinity, row ? `${splitCable(row.cable).core}mm2` : NO_WIRE);
  const { brand } = powerCableSettings(project);
  /** Size of a phase core in the direct table: star-delta wires before the contactors. */
  const lineKw = (r: CableResult) => MOTOR_TABLES.direct[brand].find((x) => `${splitCable(x.cable).core}mm2` === r.lineCable)?.kw ?? r.row!.kw;
  for (const { c, r } of circuits) {
    if (!r.row && !r.overTable) continue;
    // Above the table: the wires say that no cable was chosen, never a smaller one.
    for (const w of c.wires) {
      if (!r.row) put(w, Infinity, w.field ? NO_CABLE : NO_WIRE);
      else if (w.field) put(w, r.row.kw, r.fieldCable);
      else if (w.line) put(w, Math.max(r.row.kw, lineKw(r)), r.lineCable);
      else put(w, r.row.kw, r.coreCable);
    }
    for (const w of c.peWires) put(w, r.row?.kw ?? Infinity, r.row ? r.peCable : NO_WIRE);
  }
  for (const { c } of circuits) for (const w of c.wires) if (!w.field && shared.has(keyOf(w))) putRow(w, shared.get(keyOf(w))!);
  for (const { s, row, overTable } of supplies) {
    for (const [w, id] of s.drops) {
      // the wires to one feeder are sized like those behind it
      const own = circuits.filter((x) => x.c.devices.some((d) => d.sym.id === id));
      for (const { c, r } of own) {
        if (!r.row && !r.overTable) continue;
        put(w, r.row ? Math.max(r.row.kw, lineKw(r)) : Infinity, r.row ? r.lineCable : NO_WIRE);
        for (const o of c.wires) if (o.line && shared.has(keyOf(o))) putRow(w, shared.get(keyOf(o))!);
      }
    }
    if (row || overTable) for (const w of s.wires) putRow(w, row);
  }
  let changed = false;
  const sheets = project.schematicSheets.map((sh) => {
    let sheetChanged = false;
    const wires = sh.wires.map((w) => {
      if (w.cableManual) return w;
      const b = best.get(`${sh.id}:${w.id}`);
      if (b) {
        if (w.cableAuto && w.cableType === b.cable) return w;
        sheetChanged = true;
        return { ...w, cableType: b.cable, cableAuto: true };
      }
      // Control wire: keep its cable, except the old default (and empty), which becomes the new one.
      if (!w.cableAuto && w.cableType !== OLD_DEFAULT_CABLE && w.cableType.trim() !== '') return w;
      sheetChanged = true;
      return { ...w, cableType: DEFAULT_CABLE, cableAuto: undefined };
    });
    if (!sheetChanged) return sh;
    changed = true;
    return { ...sh, wires };
  });
  return changed ? { ...project, schematicSheets: sheets } : project;
}
