import { create } from 'zustand';
import { v4 as uuid } from 'uuid';
import type { LibraryPart, Project, SymbolInstance, Wire } from './types';
import { withBoxContents } from './blackBox';
import { DEFAULT_CABLE } from './powerCable';

// Circuit macros ("mạch mẫu"): a group of symbols with the wires between them, saved to be
// put again on any page of any project (direct-on-line starter, VFD feeder …). The user's own
// are kept on this computer (like the title block library) and can be passed on as a file.

export interface CircuitMacro {
  id: string;
  name: string;
  note?: string;
  /** Positions relative to the macro's top-left (0, 0). */
  symbols: SymbolInstance[];
  wires: Wire[];
  blocked?: string[];
  /** Manufacturer parts the symbols are, so the macro works in a project without them. */
  parts?: LibraryPart[];
  builtin?: boolean;
  createdAt?: string;
}

const KEY = 'vedien.macros';
const FILE_KIND = 'vedien-macros';

function load(): CircuitMacro[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as CircuitMacro[]) : [];
    return Array.isArray(list) ? list.filter(isMacro) : [];
  } catch {
    return [];
  }
}

function isMacro(m: unknown): m is CircuitMacro {
  const o = m as CircuitMacro;
  return !!o && typeof o.id === 'string' && typeof o.name === 'string' && Array.isArray(o.symbols) && Array.isArray(o.wires);
}

interface MacroStore {
  macros: CircuitMacro[];
  add: (m: CircuitMacro) => void;
  remove: (id: string) => void;
  rename: (id: string, name: string) => void;
  /** Macros from a file; a name already used gets " (2)". Returns how many were added. */
  importAll: (list: CircuitMacro[]) => number;
}

function persist(macros: CircuitMacro[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(macros));
  } catch {
    window.alert('Bộ nhớ trình duyệt đã đầy, không lưu được mạch mẫu.');
  }
}

export const useMacros = create<MacroStore>((set, get) => ({
  macros: load(),
  add: (m) => {
    const macros = [...get().macros, m];
    persist(macros);
    set({ macros });
  },
  remove: (id) => {
    const macros = get().macros.filter((m) => m.id !== id);
    persist(macros);
    set({ macros });
  },
  rename: (id, name) => {
    const macros = get().macros.map((m) => (m.id === id ? { ...m, name } : m));
    persist(macros);
    set({ macros });
  },
  importAll: (list) => {
    const macros = [...get().macros];
    const names = new Set(macros.map((m) => m.name));
    let n = 0;
    for (const m of list.filter(isMacro)) {
      let name = m.name;
      for (let i = 2; names.has(name); i++) name = `${m.name} (${i})`;
      names.add(name);
      macros.push({ ...m, id: uuid(), name, builtin: undefined });
      n++;
    }
    persist(macros);
    set({ macros });
    return n;
  },
}));

/** The selected symbols of a page (with the contents of selected black boxes) as a macro. */
export function macroFromSelection(project: Project, sheetId: string, ids: string[], name: string): CircuitMacro | null {
  const sheet = project.schematicSheets.find((sh) => sh.id === sheetId);
  if (!sheet) return null;
  const keep = new Set(withBoxContents(sheet.symbols, ids));
  const picked = sheet.symbols.filter((sym) => keep.has(sym.id));
  if (!picked.length) return null;
  const x0 = Math.min(...picked.map((sym) => sym.x));
  const y0 = Math.min(...picked.map((sym) => sym.y));
  const symbols = picked.map((sym) => ({ ...sym, x: sym.x - x0, y: sym.y - y0 }));
  const wires = sheet.wires.filter((w) => keep.has(w.from.symbolId) && keep.has(w.to.symbolId));
  const blocked = (sheet.blockedAutoPairs ?? []).filter((k) => k.split('|').every((e) => keep.has(e.slice(0, e.indexOf(':')))));
  const used = new Set(symbols.map((sym) => sym.part).filter(Boolean));
  const parts = (project.partLibrary ?? []).filter((p) => used.has(p.key));
  return {
    id: uuid(),
    name,
    symbols,
    wires,
    blocked,
    parts: parts.length ? parts : undefined,
    createdAt: new Date().toISOString(),
  };
}

export function macrosToFile(list: CircuitMacro[]): string {
  return JSON.stringify({ kind: FILE_KIND, version: 1, macros: list.map(({ builtin: _b, ...m }) => m) }, null, 1);
}

export function macrosFromFile(text: string): CircuitMacro[] {
  const data = JSON.parse(text) as { kind?: string; macros?: unknown[] };
  if (data?.kind !== FILE_KIND || !Array.isArray(data.macros)) throw new Error('File không phải thư viện mạch mẫu.');
  return data.macros.filter(isMacro);
}

// ---------------------------------------------------------------------------
// Built-in circuits. Coordinates in px on the 20 px grid; pins line up so the wires
// are straight. Tags are placeholders: the naming rule gives free ones when placed.
// ---------------------------------------------------------------------------

type Spec = [key: string, type: string, x: number, y: number, tag: string, spec?: string];

function build(id: string, name: string, note: string, specs: Spec[], links: [string, string][]): CircuitMacro {
  const ids = new Map(specs.map(([key]) => [key, `${id}-${key}`]));
  const symbols: SymbolInstance[] = specs.map(([key, type, x, y, tag, spec]) => ({
    id: ids.get(key)!,
    type,
    x,
    y,
    rotation: 0,
    tag,
    spec: spec ?? '',
  }));
  const end = (s: string) => {
    const [key, pinId] = s.split('.');
    return { symbolId: ids.get(key)!, pinId };
  };
  const wires: Wire[] = links.map(([a, b], i) => ({ id: `${id}-w${i}`, number: '', from: end(a), to: end(b), cableType: DEFAULT_CABLE, color: '' }));
  return { id, name, note, symbols, wires, builtin: true };
}

/** Power path of a three-pole device chain: pole pins p2/p4/p6 down to the next p1/p3/p5. */
const poles = (a: string, b: string, top = ['p1', 'p3', 'p5']): [string, string][] =>
  ['p2', 'p4', 'p6'].map((pin, i) => [`${a}.${pin}`, `${b}.${top[i]}`]);

/** Start/stop control column with a holding contact, left lead at x = 20 of the column. */
function controlColumn(x: number, k: string, f: string): { specs: Spec[]; links: [string, string][] } {
  return {
    specs: [
      ['cf', 'fuse', x, 0, '-F2', '2A'],
      ['ol', 'thermal_nc', x, 100, f],
      ['stop', 'push_button_nc', x, 200, '-S1', 'DỪNG'],
      ['t1', 'conn_t_right', x, 280, ''],
      ['start', 'push_button_no', x, 320, '-S2', 'CHẠY'],
      ['t2', 'conn_t_right', x, 400, ''],
      ['coil', 'contactor_coil', x, 460, k, '220VAC'],
      ['c1', 'conn_corner_ld', x + 80, 280, ''],
      ['hold', 'contactor_no', x + 80, 320, k],
      ['c2', 'conn_corner_lu', x + 80, 400, ''],
    ],
    links: [
      ['cf.p2', 'ol.p1'],
      ['ol.p2', 'stop.p1'],
      ['stop.p2', 't1.u'],
      ['t1.d', 'start.p1'],
      ['t1.r', 'c1.l'],
      ['c1.d', 'hold.p1'],
      ['hold.p2', 'c2.u'],
      ['start.p2', 't2.u'],
      ['c2.l', 't2.r'],
      ['t2.d', 'coil.a1'],
    ],
  };
}

const dolControl = controlColumn(200, '-K1', '-F1');

export const BUILTIN_MACROS: CircuitMacro[] = [
  build(
    'builtin-dol',
    'Khởi động trực tiếp (động lực + điều khiển)',
    'MCCB → contactor → rơ le nhiệt → động cơ; mạch điều khiển chạy/dừng có duy trì.',
    [
      ['q', 'mccb', 0, 0, '-Q1', 'MCCB 3P 32A'],
      ['k', 'contactor_3p', 20, 140, '-K1'],
      ['f', 'thermal_relay', 20, 260, '-F1', '12-18A'],
      ['m', 'motor', 20, 400, '-M1', '7.5kW'],
      ...dolControl.specs,
    ],
    [...poles('q', 'k'), ...poles('k', 'f'), ...poles('f', 'm', ['p1', 'p2', 'p3']), ...dolControl.links],
  ),
  build(
    'builtin-vfd',
    'Động cơ chạy biến tần',
    'MCCB → biến tần → động cơ.',
    [
      ['q', 'mccb', 0, 0, '-Q1', 'MCCB 3P 32A'],
      ['t', 'vfd', 20, 140, '-T1', '7.5kW'],
      ['m', 'motor', 20, 320, '-M1', '7.5kW'],
    ],
    [...poles('q', 't', ['l1', 'l2', 'l3']), ['t.u', 'm.p1'], ['t.v', 'm.p2'], ['t.w', 'm.p3']],
  ),
  build(
    'builtin-startstop',
    'Mạch chạy/dừng có duy trì',
    'Cầu chì, rơ le nhiệt 95-96, nút dừng, nút chạy, tiếp điểm duy trì và cuộn hút.',
    controlColumn(0, '-K1', '-F1').specs,
    controlColumn(0, '-K1', '-F1').links,
  ),
];

/** Find a macro (built-in or the user's) by id, for a drop on the canvas. */
export function findMacro(id: string): CircuitMacro | undefined {
  return BUILTIN_MACROS.find((m) => m.id === id) ?? useMacros.getState().macros.find((m) => m.id === id);
}
