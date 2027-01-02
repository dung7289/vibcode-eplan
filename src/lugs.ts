import type { LugSettings, Project, SymbolInstance, Wire, WireEndpoint } from './types';
import { MOTOR_TABLES } from './data/motorTables';
import { SYMBOL_BY_TYPE, TERMINAL_CATEGORY } from './data/symbolLibrary';
import {
  barTerminal,
  genericClamp,
  genericDrive,
  genericMccb,
  genericSoftStarter,
  motorTerminal,
  terminalByModel,
  terminalByPart,
  type PowerTerminal,
} from './data/terminals';
import { connectionRows } from './connections';
import { findPart } from './partLibrary';
import { hasNoCable, DEFAULT_CABLE, parseAmps, parseKw, powerCableSettings, powerPinPhase, sizeProject, splitCable, thermalMax, type CircuitDevice, type StartMode } from './powerCable';

/**
 * Đầu cos mạch động lực: mỗi đầu dây động lực là một đầu cos, chọn theo tiết diện lõi (bảng
 * cáp tự tính) và cực đấu của thiết bị ở đầu đó (cực kẹp → cos pin rỗng, cực vít / cọc → cos
 * lỗ đúng cỡ vít).
 */

export const DEFAULT_LUGS: LugSettings = { small: 'fork', plugRelay: true, terminals: {} };

export function lugSettings(project: Project): LugSettings {
  return { ...DEFAULT_LUGS, ...project.lugs };
}

/** What a terminal can be set to by hand. */
export const TERMINAL_CHOICES = ['clamp', 'M3', 'M3.5', 'M4', 'M5', 'M6', 'M8', 'M10', 'M12', 'M16'] as const;

const comma = (v: number) => String(v).replace('.', ',');

export function terminalText(t: PowerTerminal): string {
  if (t.kind === 'clamp') return 'Cực kẹp';
  return `${t.kind === 'plate' ? 'Vít' : 'Bu lông / cọc'} M${comma(t.stud!)}${t.maxWidth ? `, cos rộng ≤ ${comma(t.maxWidth)} mm` : ''}`;
}

export interface Conductors {
  /** Conductors side by side (2 cables, or "2x(…)"). */
  n: number;
  mm2: number;
}

/** Phase and earth conductors of a cable text: "2 cáp 3x6+1x4mm2" → 2 of 6 mm², 2 of 4 mm². */
export function cableConductors(cable: string): { phase: Conductors; pe: Conductors } | null {
  const text = cable.replace(/,/g, '.').replace(/mm2|mm²/gi, '').replace(/\s+/g, '').toLowerCase();
  if (!/[1-9]/.test(text)) return null;
  const two = /^(\d+)cáp/.exec(text);
  const rest = two ? text.slice(two[0].length) : text;
  const from = rest.search(/\d+x/);
  const { core, pe } = splitCable(from >= 0 ? rest.slice(from) : `1x${/[\d.]+/.exec(rest)?.[0] ?? ''}`);
  const read = (s: string): Conductors | null => {
    const m = /^(?:(\d+)x\()?1xm?(\d+(?:\.\d+)?)/.exec(s);
    return m && Number(m[2]) > 0 ? { n: Number(m[1] ?? 1) * Number(two?.[1] ?? 1), mm2: Number(m[2]) } : null;
  };
  const a = read(core);
  const b = read(pe);
  return a && { phase: a, pe: b ?? a };
}

// ---------------------------------------------------------------------------
// The lug itself
// ---------------------------------------------------------------------------

export type LugKind = 'ferrule' | 'fork' | 'ring' | 'sc';

export interface Lug {
  code: string;
  name: string;
  kind: LugKind;
  mm2: number;
  /** Nominal size of the screw it goes on; none for a ferrule. */
  stud?: number;
}

const FERRULE: Record<string, string> = {
  0.5: 'E0508', 0.75: 'E7508', 1: 'E1008', 1.5: 'E1508', 2.5: 'E2508', 4: 'E4009', 6: 'E6012', 10: 'E10-12', 16: 'E16-12', 25: 'E25-16', 35: 'E35-16', 50: 'E50-20',
};

export function ferrule(mm2: number): Lug {
  const code = FERRULE[mm2] ?? `EN${comma(mm2)}`;
  return { code, kind: 'ferrule', mm2, name: `Đầu cos pin rỗng ${mm2 <= 50 ? 'bọc nhựa' : 'trần'} ${code} (dây ${comma(mm2)} mm²)` };
}

/** Lug for a conductor on a terminal. */
export function chooseLug(mm2: number, t: PowerTerminal, small: LugSettings['small']): Lug {
  if (t.kind === 'clamp') return ferrule(mm2);
  const stud = t.stud!;
  // There is no lug of hole 3.5: the one for M4 goes on both screws.
  const hole = stud === 3.5 ? 4 : stud;
  if (mm2 > 6) {
    return { code: `SC${comma(mm2)}-${hole}`, kind: 'sc', mm2, stud, name: `Đầu cos bít đồng SC${comma(mm2)}-${hole} (dây ${comma(mm2)} mm², vít M${comma(hole)})` };
  }
  if (t.kind === 'plate' && small === 'ferrule') return ferrule(mm2);
  const size = mm2 <= 1.5 ? '1.25' : mm2 <= 2.5 ? '2' : '5.5';
  const fork = t.kind === 'plate' && small === 'fork';
  const code = `${fork ? 'SV' : 'RV'}${size}-${hole}`;
  return {
    code,
    kind: fork ? 'fork' : 'ring',
    mm2,
    stud,
    name: `Đầu cos ${fork ? 'chữ Y' : 'tròn'} bọc nhựa ${code} (dây ${mm2 <= 1.5 ? '0,5-1,5' : mm2 <= 2.5 ? '1,5-2,5' : '4-6'} mm², vít M${comma(hole)})`,
  };
}

/** Width of an SC lug by section (mm), Guchuan catalogue. */
const SC_WIDTH: Record<number, number> = { 16: 11.5, 25: 13, 35: 15, 50: 18, 70: 21.7, 95: 25 };
/** Smallest hole these lugs are usually made with. */
const minHole = (mm2: number) => (mm2 <= 10 ? 5 : mm2 <= 35 ? 6 : mm2 <= 70 ? 8 : 10);

function lugWarning(lug: Lug, t: PowerTerminal): string | null {
  if (lug.kind !== 'sc') return null;
  if (lug.stud! < minHole(lug.mm2)) return `${lug.code}: lỗ M${comma(lug.stud!)} nhỏ hơn loại bán sẵn cho dây ${comma(lug.mm2)} mm², cần đặt riêng hoặc dùng cos pin`;
  const width = SC_WIDTH[lug.mm2] ?? (lug.mm2 > 95 ? 25.1 : 0);
  if (!t.maxWidth || width <= t.maxWidth) return null;
  return `${lug.code}: rộng ${lug.mm2 > 95 ? 'trên 25' : `khoảng ${comma(width)}`} mm, cực chỉ nhận đến ${comma(t.maxWidth)} mm`;
}

// ---------------------------------------------------------------------------
// Counting
// ---------------------------------------------------------------------------

export interface LugRow extends Lug {
  /** Lugs the drawing needs, and to order with the spare. */
  qty: number;
  order: number;
  /** Where they go: device tag → count. */
  places: { tag: string; n: number }[];
}

export interface LugTerminalRow {
  /** Key of the setting that overrides it. */
  key: string;
  device: string;
  model: string;
  tags: string[];
  pe: boolean;
  terminal: PowerTerminal;
  manual: boolean;
  lugs: string[];
}

export interface PowerLugs {
  rows: LugRow[];
  terminals: LugTerminalRow[];
  warnings: string[];
  /** Earth cores counted though the drawing has no wire for them. */
  notes: string[];
  /** Contactor → relay connections left out: the relay plugs into the contactor. */
  plugged: number;
  /** Connections counted here, as `${sheetId}:${index in connectionRows}`. */
  handled: Set<string>;
}

const DEVICE_LABEL: Record<CircuitDevice['role'] | 'motor' | 'terminal' | 'bar' | 'pe' | 'other', string> = {
  breaker: 'Át / cầu chì',
  contactor: 'Khởi động từ',
  thermal: 'Rơ le nhiệt',
  vfd: 'Biến tần',
  soft: 'Khởi động mềm',
  motor: 'Động cơ',
  terminal: 'Cầu đấu',
  bar: 'Thanh cái nguồn',
  pe: 'Thanh tiếp địa',
  other: 'Thiết bị khác',
};

const DEVICE_ROLE: Record<string, CircuitDevice['role']> = { contactor_3p: 'contactor', thermal_relay: 'thermal', vfd: 'vfd', soft_starter: 'soft' };
const THREE_PHASE = new Set(['mccb', 'mccb_4p', 'mcb_3p', 'mcb_4p', 'contactor_3p', 'thermal_relay', 'vfd', 'soft_starter']);

function roleOf(sym: SymbolInstance): keyof typeof DEVICE_LABEL {
  const def = SYMBOL_BY_TYPE[sym.type];
  if (sym.type === 'ground' || (def?.potential && /^PE/i.test(sym.tag.trim()))) return 'pe';
  if (def?.potential) return 'bar';
  if (sym.type === 'motor') return 'motor';
  if (def?.category === TERMINAL_CATEGORY) return 'terminal';
  return DEVICE_ROLE[sym.type] ?? (/^(mccb|mcb|fuse)/.test(sym.type) ? 'breaker' : 'other');
}

export function computePowerLugs(project: Project, sparePct = 0): PowerLugs {
  const set = lugSettings(project);
  const { brand } = powerCableSettings(project);
  const warnings = new Set<string>();
  const notes: string[] = [];
  const handled = new Set<string>();
  let plugged = 0;

  // Wires of the power circuits, and the start mode of the circuit each device is in.
  const powerWires = new Set<string>();
  const modeOf = new Map<string, { mode: StartMode; kw: number | null }>();
  /** Motor → its cable, and the devices whose earth terminal has a wire. */
  const motorCable = new Map<string, { sym: SymbolInstance; pe: Conductors }>();
  const earthed = new Set<string>();
  for (const { c, mode, r } of sizeProject(project)) {
    for (const w of [...c.wires, ...c.peWires]) powerWires.add(`${w.sheetId}:${w.wireId}`);
    if (r.overTable && hasNoCable(project, c)) warnings.add(`${c.motor.tag || '(chưa tên)'}: chưa có cỡ cáp (vượt bảng chọn), gõ ở cột Loại cáp của danh sách dây để tính đầu cos`);
    for (const d of c.devices) modeOf.set(d.sym.id, { mode, kw: (r.motorRow ?? r.row)?.kw ?? null });
  }

  /** Terminal of a device, from its part, its catalogue number, else the selection table. */
  const deviceTerminal = (sym: SymbolInstance, role: keyof typeof DEVICE_LABEL, pe: boolean, mm2: number): PowerTerminal => {
    if (role === 'motor') return motorTerminal(parseKw(sym.spec), pe);
    if (role === 'bar') return barTerminal(mm2, 'Thanh cái: bu lông thường gặp theo cỡ dây');
    if (role === 'pe') return barTerminal(mm2, 'Thanh tiếp địa: bu lông thường gặp theo cỡ dây');
    if (role === 'terminal') return mm2 <= 35 ? genericClamp('Cầu đấu: cực kẹp') : barTerminal(mm2, 'Cầu đấu cỡ lớn: bắt bu lông');
    const byPart = terminalByPart(sym.part, pe);
    if (byPart) return byPart;
    const part = findPart(project, sym.part);
    const amps = parseAmps(sym.spec) ?? (part ? parseAmps(part.description) : null);
    const byModel = terminalByModel(`${part?.orderNr ?? ''} ${part?.typeNr ?? ''} ${sym.spec}`, amps);
    if (byModel) return byModel;
    if (role === 'vfd') return genericDrive(parseKw(sym.spec));
    if (role === 'soft') return genericSoftStarter(parseKw(sym.spec));
    if (role === 'breaker' && sym.type.startsWith('mccb')) return genericMccb(amps);
    if (role === 'contactor' || role === 'thermal') {
      // No catalogue number: the one the selection table gives for this current.
      const at = modeOf.get(sym.id);
      const table = MOTOR_TABLES[at?.mode === 'yd' ? 'yd' : 'direct'][brand];
      const row =
        amps !== null
          ? table.find((r) => (role === 'contactor' ? r.contactorA : (thermalMax(r.thermal) ?? 0)) >= amps)
          : table.find((r) => at?.kw != null && r.kw >= at.kw);
      const model = role === 'contactor' ? row?.contactor : row?.thermalType;
      const t = model ? terminalByModel(model, amps) : undefined;
      if (t) return { ...t, assumed: true, source: `Chưa chọn mã: lấy theo ${model} trong bảng chọn thiết bị` };
    }
    return genericClamp(role === 'breaker' ? 'MCB / cầu chì: cực kẹp' : 'Chưa có dữ liệu: coi là cực kẹp');
  };

  /** Nothing written on the device: told apart by its circuit, whose power decides the guess. */
  const ofCircuit = (id: string) => {
    const kw = modeOf.get(id)?.kw;
    return kw ? `chưa ghi mã (mạch ${comma(kw)} kW)` : '';
  };

  const rows = new Map<string, { lug: Lug; places: Map<string, number> }>();
  const terminals = new Map<string, LugTerminalRow>();
  const addEnd = (sym: SymbolInstance, pinId: string, peWire: boolean, c: Conductors) => {
    const def = SYMBOL_BY_TYPE[sym.type];
    if (def?.potential === 'end') return; // the line goes on to another page
    const role = roleOf(sym);
    const pe = pinId === 'pe' || role === 'pe';
    const bar = role === 'bar' || role === 'pe' || role === 'terminal';
    const model = bar ? `dây ${comma(c.mm2)} mm²` : (findPart(project, sym.part)?.orderNr ?? (sym.spec.trim() || ofCircuit(sym.id)));
    const key = [role, model, pe && !bar ? 'pe' : ''].join('|');
    const auto = deviceTerminal(sym, role, pe, c.mm2);
    const own = set.terminals[key];
    const stud = own && own !== 'clamp' ? Number(own.slice(1)) : undefined;
    const t: PowerTerminal = !own
      ? auto
      : own === 'clamp'
        ? { kind: 'clamp', source: 'Bạn chọn' }
        : { kind: stud! <= 5 && role !== 'motor' && !bar ? 'plate' : 'screw', stud, maxWidth: auto.stud === stud ? auto.maxWidth : undefined, source: 'Bạn chọn' };
    const lug = chooseLug(c.mm2, t, set.small);
    const tag = sym.tag.trim() || (role === 'pe' ? 'PE' : '(chưa tên)');
    const row = rows.get(lug.code) ?? { lug, places: new Map<string, number>() };
    row.places.set(tag, (row.places.get(tag) ?? 0) + c.n);
    rows.set(lug.code, row);
    const tr = terminals.get(key) ?? { key, device: DEVICE_LABEL[role], model, tags: [], pe: pe && !bar, terminal: t, manual: !!own, lugs: [] };
    if (!tr.tags.includes(tag)) tr.tags.push(tag);
    if (!tr.lugs.includes(lug.code)) tr.lugs.push(lug.code);
    terminals.set(key, tr);
    const warn = lugWarning(lug, t);
    if (warn) warnings.add(`${tag}: ${warn}`);
    if (peWire && role === 'other') warnings.add(`${tag}: chưa có dữ liệu cực tiếp địa`);
  };

  for (const sheet of project.schematicSheets) {
    const byId = new Map(sheet.symbols.map((s) => [s.id, s]));
    const wireById = new Map(sheet.wires.map((w) => [w.id, w]));
    const touches = (w: Wire, e: WireEndpoint) => [w.from, w.to].some((x) => x.symbolId === e.symbolId && x.pinId === e.pinId);
    const conns = connectionRows(sheet.symbols, sheet.wires);
    // Star-delta: the two cables may be drawn as two connections on one motor terminal.
    const onPin = new Map<string, number>();
    for (const e of conns.flatMap((r) => r.ends ?? [])) onPin.set(`${e.symbolId}:${e.pinId}`, (onPin.get(`${e.symbolId}:${e.pinId}`) ?? 0) + 1);
    conns.forEach((row, i) => {
      if (!row.ends) return;
      for (const e of row.ends) if (e.pinId === 'pe') earthed.add(e.symbolId);
      const ends = row.ends.map((e) => ({ e, sym: byId.get(e.symbolId) }));
      if (ends.some((x) => !x.sym)) return;
      const near = row.wireIds.map((id) => wireById.get(id)!).filter((w) => touches(w, row.ends![0]) || touches(w, row.ends![1]));
      const motorEnd = ends.find((x) => x.sym!.type === 'motor');
      const phase = ends.map((x) => THREE_PHASE.has(x.sym!.type) && powerPinPhase(x.sym!.type, x.e.pinId) !== null);
      // A wire typed by hand on a 3-phase device counts as well (main supply above the feeders).
      const isPower = (w: Wire) => powerWires.has(`${sheet.id}:${w.id}`) || (!!w.cableManual && phase.some(Boolean));
      for (const [k, x] of ends.entries()) {
        const own = near.filter((w) => touches(w, x.e));
        if (phase[k] && own.length && !own.some(isPower) && own.every((w) => w.cableType === DEFAULT_CABLE)) {
          warnings.add(`${x.sym!.tag || '(chưa tên)'}: dây nguồn chưa có cỡ cáp động lực, gõ ở cột Loại cáp của danh sách dây để tính đầu cos`);
        }
      }
      const power = near.filter((w) => isPower(w) && (!motorEnd || touches(w, motorEnd.e)));
      const pe = ends.some((x) => x.e.pinId === 'pe' || roleOf(x.sym!) === 'pe');
      let c: Conductors | null = null;
      for (const w of power) {
        const all = cableConductors(w.cableType);
        const got = all?.[pe ? 'pe' : 'phase'];
        if (got && (!c || got.n * got.mm2 > c.n * c.mm2)) c = got;
        const known = motorEnd && motorCable.get(motorEnd.sym!.id);
        if (motorEnd && all && (!known || all.pe.n * all.pe.mm2 > known.pe.n * known.pe.mm2)) motorCable.set(motorEnd.sym!.id, { sym: motorEnd.sym!, pe: all.pe });
      }
      if (!c) return;
      if (motorEnd && c.n > 1) c = { ...c, n: Math.max(1, Math.round(c.n / onPin.get(`${motorEnd.e.symbolId}:${motorEnd.e.pinId}`)!)) };
      handled.add(`${sheet.id}:${i}`);
      const roles = ends.map((x) => roleOf(x.sym!));
      if (set.plugRelay && roles.includes('contactor') && roles.includes('thermal')) {
        plugged += 1;
        return;
      }
      for (const x of ends) addEnd(x.sym!, x.e.pinId, pe, c);
    });
  }

  // The earth core of a motor cable is there, drawn or not: one lug at each of its ends.
  for (const { sym, pe } of motorCable.values()) {
    if (earthed.has(sym.id)) continue;
    addEnd(sym, 'pe', true, pe);
    addEnd({ ...sym, id: '', type: 'ground', tag: 'PE', spec: '', part: undefined }, 'pe', true, pe);
    notes.push(`${sym.tag || '(chưa tên)'}: bản vẽ chưa có dây tiếp địa, đã tính theo lõi PE của cáp`);
  }
  for (const { c } of sizeProject(project)) {
    for (const d of c.devices) {
      if ((d.role === 'vfd' || d.role === 'soft') && !earthed.has(d.sym.id)) warnings.add(`${d.sym.tag || '(chưa tên)'}: chưa vẽ dây tiếp địa, chưa tính đầu cos PE của thiết bị này`);
    }
  }

  const k = 1 + sparePct / 100;
  const byTag = (a: string, b: string) => a.localeCompare(b, 'vi', { numeric: true });
  const order: LugKind[] = ['ferrule', 'fork', 'ring', 'sc'];
  return {
    rows: [...rows.values()]
      .map(({ lug, places }) => {
        const qty = [...places.values()].reduce((a, b) => a + b, 0);
        return {
          ...lug,
          qty,
          order: orderQty(qty, k),
          places: [...places].map(([tag, n]) => ({ tag, n })).sort((a, b) => byTag(a.tag, b.tag)),
        };
      })
      .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.mm2 - b.mm2 || (a.stud ?? 0) - (b.stud ?? 0)),
    terminals: [...terminals.values()].map((t) => ({ ...t, tags: t.tags.sort(byTag) })),
    warnings: [...warnings],
    notes,
    plugged,
    handled,
  };
}

/** Rounded up, without 10 × 1.1 becoming 12 through the binary fraction. */
export const orderQty = (n: number, k: number) => Math.ceil(Math.round(n * k * 1e6) / 1e6);

export const placesText = (r: LugRow) => r.places.map((p) => `${p.tag} (${p.n})`).join(', ');
