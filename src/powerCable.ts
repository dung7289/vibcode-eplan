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

const thermalMax = (s: string) => {
  const m = /([\d.]+)\s*-\s*([\d.]+)/.exec(s);
  return m ? Number(m[2]) : null;
};

// ---------------------------------------------------------------------------
// Tracing power circuits
// ---------------------------------------------------------------------------

export interface WireRef {
  sheetId: string;
  wireId: string;
  /** Wire to the motor itself (the field cable), not an in-panel wire. */
  field: boolean;
}

export interface CircuitDevice {
  role: Role;
  sheetId: string;
  sym: SymbolInstance;
}

export interface PowerCircuit {
  motor: SymbolInstance;
  sheetId: string;
  sheetName: string;
  devices: CircuitDevice[];
  wires: WireRef[];
}

/** Every 3-phase motor of the project with the devices and wires of its power circuit. */
export function tracePowerCircuits(project: Project): PowerCircuit[] {
  // Electrical nodes, project-wide: a device pin, or a whole connection point / terminal /
  // interruption point (same name on another page = same line).
  type PinRef = { sheetId: string; sym: SymbolInstance; pinId: string };
  const nodeOf = (sheetId: string, sym: SymbolInstance, pinId: string) => {
    const def = SYMBOL_BY_TYPE[sym.type];
    if (def?.potential === 'end' && sym.tag.trim()) return `pot:${sym.tag.trim()}`;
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

  const wireEnds = new Map<string, { sheetId: string; wireId: string; ends: PinRef[] }>();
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
  const isNode = (sym: SymbolInstance) => {
    const def = SYMBOL_BY_TYPE[sym.type];
    return !!(def?.connection || def?.potential);
  };

  const circuits: PowerCircuit[] = [];
  for (const sh of project.schematicSheets) {
    for (const motor of sh.symbols) {
      if (motor.type !== 'motor') continue;
      const wires = new Map<string, WireRef>();
      const devices = new Map<string, CircuitDevice>();
      const addWire = (key: string, field: boolean) => {
        const w = wireEnds.get(key)!;
        const prev = wires.get(key);
        wires.set(key, { sheetId: w.sheetId, wireId: w.wireId, field: field || !!prev?.field });
      };
      // The field cable: every wire on a motor pin (phases and PE).
      for (const [key, w] of wireEnds) if (w.ends.some((e) => e.sym.id === motor.id)) addWire(key, true);

      const seen = new Set<string>();
      const queue = ['p1', 'p2', 'p3'].map((p) => find(nodeOf(sh.id, motor, p)));
      while (queue.length) {
        const net = queue.shift()!;
        if (seen.has(net)) continue;
        seen.add(net);
        for (const key of netWires.get(net) ?? []) addWire(key, false);
        for (const pin of netPins.get(net) ?? []) {
          if (pin.sym.id === motor.id) continue;
          const role = ROLE[pin.sym.type];
          const other = partnerPin(pin.sym.type, pin.pinId);
          if (!role || !other) continue;
          devices.set(`${pin.sheetId}:${pin.sym.id}`, { role, sheetId: pin.sheetId, sym: pin.sym });
          const otherNet = find(nodeOf(pin.sheetId, pin.sym, other));
          if (role === 'breaker') {
            // Feeder protection: stop here. Only the drop from the busbar (T / start point)
            // to the breaker belongs to this circuit, not the busbar itself.
            for (const key of netWires.get(otherNet) ?? []) {
              const w = wireEnds.get(key)!;
              const onPin = w.ends.findIndex((e) => e.sym.id === pin.sym.id && e.pinId === other);
              if (onPin >= 0 && isNode(w.ends[1 - onPin].sym)) addWire(key, false);
            }
            continue;
          }
          queue.push(otherNet);
        }
      }
      circuits.push({
        motor,
        sheetId: sh.id,
        sheetName: sh.name,
        devices: [...devices.values()],
        wires: [...wires.values()],
      });
    }
  }
  return circuits;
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
  /** One protective earth core, e.g. "1x4mm2". */
  peCable: string;
  /** The table row for the motor power (reference devices), when the motor has one. */
  motorRow: MotorRow | null;
  warnings: string[];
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
  const candidates: { idx: number; basis: string }[] = [];
  const byKw = (kw: number) => {
    const i = table.findIndex((r) => r.kw >= kw - 1e-9);
    if (i < 0) warnings.push(`${kw}kW vượt bảng (lớn nhất ${table[table.length - 1].kw}kW)`);
    return i < 0 ? table.length - 1 : i;
  };
  const byAmps = (a: number, pick: (r: MotorRow) => number | null) => {
    const i = table.findIndex((r) => (pick(r) ?? 0) >= a - 1e-9);
    return i < 0 ? table.length - 1 : i;
  };

  const motorKw = parseKw(c.motor.spec);
  const motorIdx = motorKw !== null ? byKw(motorKw) : -1;
  const motorRow = motorIdx >= 0 ? table[motorIdx] : null;
  if (motorKw !== null) candidates.push({ idx: motorIdx, basis: `Động cơ ${c.motor.tag} ${motorKw}kW` });
  else warnings.push(`Động cơ ${c.motor.tag || '(chưa tên)'} chưa ghi công suất (vd "7.5kW")`);

  for (const d of c.devices) {
    const name = `${d.sym.tag || '?'}`;
    if (d.role === 'vfd' || d.role === 'soft') {
      const kw = parseKw(d.sym.spec);
      const what = d.role === 'vfd' ? 'Biến tần' : 'Khởi động mềm';
      if (kw === null) continue;
      candidates.push({ idx: byKw(kw), basis: `${what} ${name} ${kw}kW` });
      if (motorKw !== null && kw < motorKw) warnings.push(`${what} ${name} ${kw}kW nhỏ hơn động cơ ${motorKw}kW`);
      continue;
    }
    const a = parseAmps(d.sym.spec);
    if (a === null) continue;
    if (d.role === 'breaker') {
      candidates.push({ idx: byAmps(a, (r) => r.breakerA), basis: `Át ${name} ${a}A` });
      if (motorRow && a < motorRow.breakerA) warnings.push(`Át ${name} ${a}A nhỏ hơn bảng (${motorRow.breakerA}A ${motorRow.breaker})`);
    } else if (d.role === 'contactor' && mode !== 'vfd' && mode !== 'soft') {
      candidates.push({ idx: byAmps(a, (r) => r.contactorA || null), basis: `Khởi ${name} ${a}A` });
      if (motorRow && motorRow.contactorA && a < motorRow.contactorA)
        warnings.push(`Khởi ${name} ${a}A nhỏ hơn bảng (${motorRow.contactorA}A ${motorRow.contactor})`);
    } else if (d.role === 'thermal' && mode !== 'vfd' && mode !== 'soft') {
      candidates.push({ idx: byAmps(a, (r) => thermalMax(r.thermal)), basis: `Rơ le nhiệt ${name} ${a}A` });
    }
  }
  if (mode === 'vfd' || mode === 'soft') {
    for (const d of c.devices) {
      if (d.role === 'contactor' || d.role === 'thermal')
        warnings.push(`${d.role === 'contactor' ? 'Khởi' : 'Rơ le nhiệt'} ${d.sym.tag}: dùng ${START_MODE_LABEL[mode].toLowerCase()} thường không cần`);
    }
  }
  if (!c.devices.some((d) => d.role === 'breaker')) warnings.push('Không tìm thấy át/cầu chì cấp cho động cơ');

  if (candidates.length === 0) {
    return { row: null, basis: 'Chưa có công suất / dòng định mức', fieldCable: '', coreCable: '', peCable: '', motorRow, warnings };
  }
  const best = candidates.reduce((a, b) => (b.idx > a.idx ? b : a));
  const row = table[best.idx];
  const { core, pe } = splitCable(row.cable);
  return {
    row,
    basis: best.basis,
    fieldCable: `${mode === 'yd' ? '2 cáp ' : ''}${row.cable}mm2`,
    coreCable: `${core}mm2`,
    peCable: `${pe}mm2`,
    motorRow,
    warnings,
  };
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

/** Every power circuit of the project with its sizing. */
export function sizeProject(project: Project): { c: PowerCircuit; mode: StartMode; r: CableResult }[] {
  const { brand } = powerCableSettings(project);
  return tracePowerCircuits(project).map((c) => {
    const mode = circuitMode(project, c);
    return { c, mode, r: sizeCircuit(c, mode, brand) };
  });
}

/**
 * Fill the cable type of every power circuit wire (field cable to the motor, single cores in
 * the panel); a wire on two circuits takes the bigger cable. Cables typed by hand are kept;
 * a wire that leaves every power circuit goes back to the control cable.
 * Returns the same project when nothing changes.
 */
export function applyPowerCables(project: Project): Project {
  const best = new Map<string, { kw: number; cable: string }>();
  for (const { c, r } of sizeProject(project)) {
    if (!r.row) continue;
    for (const w of c.wires) {
      const key = `${w.sheetId}:${w.wireId}`;
      if ((best.get(key)?.kw ?? -1) < r.row.kw) best.set(key, { kw: r.row.kw, cable: w.field ? r.fieldCable : r.coreCable });
    }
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
