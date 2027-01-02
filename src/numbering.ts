import { SYMBOL_BY_TYPE, defOf } from './data/symbolLibrary';
import { frameColumnAt } from './paper';
import { placedPins } from './autoConnect';
import { netPotentials, wireNets } from './connections';
import { powerPinPhase, tracePowerCircuits } from './powerCable';
import { isCoil } from './crossRef';
import type { NumberingSettings, PaperSetting, Project, SymbolDef, SymbolInstance, Wire } from './types';

/**
 * Naming rules for device tags and wire numbers (EPLAN "numbering formats").
 * A pattern mixes text with placeholders:
 *   {P} letter code (Q, K, F…)   {S} page number   {SS} page number, 2 digits
 *   {C} frame column 0–9         {N} counter       {NN} / {NNN} counter, 2 / 3 digits
 * The counter is the highest one in use for the same prefix + 1, so "-{S}{P}{N}" restarts
 * at 1 on every page (-1K1, -1K2, -2K1 …). Without {N}, a name already in use gets a
 * letter suffix (1.3, 1.3a, 1.3b).
 */

export const DEFAULT_NUMBERING: NumberingSettings = { tagPattern: '-{P}{N}', wirePattern: '{N}', powerByPhase: true, powerByPage: true };

export const TAG_PRESETS: { pattern: string; label: string }[] = [
  { pattern: '-{P}{N}', label: 'Liên tục toàn dự án: -Q1, -K2' },
  { pattern: '-{S}{P}{N}', label: 'Theo trang: -1K1, -2K1' },
  { pattern: '-{P}{S}{NN}', label: 'Trang + số thứ tự: -K101, -K201' },
  { pattern: '-{P}{S}.{C}', label: 'Trang.cột: -K1.3 (trang 1, cột 3)' },
];

export const WIRE_PRESETS: { pattern: string; label: string }[] = [
  { pattern: '{N}', label: 'Liên tục: 1, 2, 3…' },
  { pattern: '{S}-{N}', label: 'Theo trang: 1-1, 1-2, 2-1…' },
  { pattern: '{S}{NN}', label: 'Trang + số thứ tự: 101, 102, 201…' },
  { pattern: '{S}.{C}', label: 'Trang.cột: 1.3, 1.3a…' },
];

export interface NameContext {
  letter: string;
  page: number;
  column: number;
}

type Part = { lit: string } | { tok: 'P' | 'S' | 'SS' | 'C' } | { counter: number };

function parse(pattern: string): Part[] {
  const parts: Part[] = [];
  const re = /\{(P|SS|S|C|N{1,4})\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pattern))) {
    if (m.index > last) parts.push({ lit: pattern.slice(last, m.index) });
    const t = m[1];
    parts.push(t[0] === 'N' ? { counter: t.length } : { tok: t as 'P' | 'S' | 'SS' | 'C' });
    last = re.lastIndex;
  }
  if (last < pattern.length) parts.push({ lit: pattern.slice(last) });
  return parts;
}

function tokenValue(tok: 'P' | 'S' | 'SS' | 'C', ctx: NameContext): string {
  if (tok === 'P') return ctx.letter;
  if (tok === 'S') return String(ctx.page);
  if (tok === 'SS') return String(ctx.page).padStart(2, '0');
  return String(ctx.column);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function format(parts: Part[], ctx: NameContext, n: number): string {
  return parts
    .map((p) => ('lit' in p ? p.lit : 'tok' in p ? tokenValue(p.tok, ctx) : String(n).padStart(p.counter, '0')))
    .join('');
}

/** Next free name for `pattern` in context `ctx`, given the names already in use. */
export function nextName(pattern: string, ctx: NameContext, used: Set<string>): string {
  const parts = parse(pattern);
  if (!parts.some((p) => 'counter' in p)) {
    const base = format(parts, ctx, 0);
    if (!used.has(base)) return base;
    for (let i = 0; ; i++) {
      const cand = base + (i < 26 ? String.fromCharCode(97 + i) : String(i));
      if (!used.has(cand)) return cand;
    }
  }
  const re = new RegExp(
    '^' + parts.map((p) => ('lit' in p ? escapeRe(p.lit) : 'tok' in p ? escapeRe(tokenValue(p.tok, ctx)) : '(\\d+)')).join('') + '$',
  );
  let max = 0;
  for (const u of used) {
    const m = re.exec(u);
    if (m) max = Math.max(max, Number(m[1]));
  }
  let n = max + 1;
  let name = format(parts, ctx, n);
  while (used.has(name)) name = format(parts, ctx, ++n);
  return name;
}

/** Example names for the settings dialog. */
export function previewName(pattern: string, ctx: NameContext, count = 3): string[] {
  const used = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const n = nextName(pattern, ctx, used);
    used.add(n);
    out.push(n);
  }
  return out;
}

export function numberingOf(project: Project): NumberingSettings {
  return { ...DEFAULT_NUMBERING, ...project.numbering };
}

export function symbolCenter(sym: SymbolInstance): { x: number; y: number } {
  const def = defOf(sym);
  return { x: sym.x + (def?.width ?? 0) / 2, y: sym.y + (def?.height ?? 0) / 2 };
}

/** Letter code of an existing tag ("-1K2" → "K"), else the symbol's default letter. */
function letterOf(tag: string, def: SymbolDef | undefined): string {
  return /[A-Za-z]+/.exec(tag)?.[0] ?? def?.tagPrefix ?? '';
}

/**
 * Hands out tags (and terminal numbers) for new symbols, remembering what it gave out so
 * several symbols created at once (paste, page copy) never get the same name.
 */
export function createSymbolNamer(project: Project) {
  const settings = numberingOf(project);
  const usedTags = new Set<string>();
  const terminalMax = new Map<string, number>();
  for (const sh of project.schematicSheets) {
    for (const sym of sh.symbols) {
      usedTags.add(sym.tag);
      if (SYMBOL_BY_TYPE[sym.type]?.autoNumberSpec) {
        // One count per strip / device: a fuse terminal after terminal 3 of -X1 is -X1:4.
        const key = sym.tag;
        terminalMax.set(key, Math.max(terminalMax.get(key) ?? 0, Number(sym.spec) || 0));
      }
    }
  }
  return {
    /** New tag for a symbol of `def` at x on page `page`; `like` keeps the letters of a copied tag. */
    tag(def: SymbolDef, page: number, x: number, like?: string): string {
      if (!def.tagPrefix) return like ?? def.defaultTag ?? '';
      const letter = like ? letterOf(like, def) : def.tagPrefix;
      const t = nextName(settings.tagPattern, { letter, page, column: frameColumnAt(x, project.schematicSheets[page - 1]?.paper) }, usedTags);
      usedTags.add(t);
      return t;
    },
    /** Spec for a new symbol: terminals get the next free terminal number of their strip. */
    spec(def: SymbolDef, tag: string, fallback?: string): string {
      if (!def.autoNumberSpec) return fallback ?? def.defaultSpec ?? '';
      const key = tag;
      const n = (terminalMax.get(key) ?? 0) + 1;
      terminalMax.set(key, n);
      return String(n);
    },
  };
}

/** Hands out wire numbers for one sheet by the project's wire pattern. */
export function createWireNamer(project: Project, sheetId: string): (at: { x: number; y: number }) => string {
  const settings = numberingOf(project);
  const page = project.schematicSheets.findIndex((sh) => sh.id === sheetId) + 1;
  const paper = project.schematicSheets[page - 1]?.paper;
  const used = new Set(project.schematicSheets.flatMap((sh) => sh.wires.map((w) => w.number)));
  return (at) => {
    const n = nextName(settings.wirePattern, { letter: '', page, column: frameColumnAt(at.x, paper) }, used);
    used.add(n);
    return n;
  };
}

/** Reading order on the drawings: page, then frame column, then top → bottom, left → right. */
type Positioned = { page: number; x: number; y: number; paper?: PaperSetting };
function byPosition(a: Positioned, b: Positioned) {
  return a.page - b.page || frameColumnAt(a.x, a.paper) - frameColumnAt(b.x, b.paper) || a.y - b.y || a.x - b.x;
}

/**
 * Renumber every lettered device tag by the current rule, in reading order: page, then
 * frame column left → right, then top → bottom. A device drawn in several places (coil +
 * contacts of one contactor) is placed by its main part, the coil (or overload element),
 * wherever its contacts are; one without a main part by its first symbol. Symbols that
 * share a tag keep sharing the new one; panel devices carrying an old schematic tag follow it.
 */
export function renumberDeviceTags(project: Project): Project {
  const settings = numberingOf(project);
  const entries = project.schematicSheets.flatMap((sh, i) =>
    sh.symbols.map((sym) => ({ sym, page: i + 1, paper: sh.paper, ...symbolCenter(sym) })),
  );
  entries.sort(byPosition);
  const used = new Set<string>();
  for (const e of entries) if (!SYMBOL_BY_TYPE[e.sym.type]?.tagPrefix) used.add(e.sym.tag);
  // Where each device sits: its first coil, else its first symbol (entries are in reading order).
  const anchor = new Map<string, (typeof entries)[number]>();
  for (const e of entries) {
    if (!SYMBOL_BY_TYPE[e.sym.type]?.tagPrefix || !e.sym.tag) continue;
    const have = anchor.get(e.sym.tag);
    if (!have || (isCoil(e.sym.type) && !isCoil(have.sym.type))) anchor.set(e.sym.tag, e);
  }
  const map = new Map<string, string>();
  for (const e of [...anchor.values()].sort(byPosition)) {
    const def = SYMBOL_BY_TYPE[e.sym.type];
    const t = nextName(settings.tagPattern, { letter: letterOf(e.sym.tag, def), page: e.page, column: frameColumnAt(e.x, e.paper) }, used);
    used.add(t);
    map.set(e.sym.tag, t);
  }
  const rename = (tag: string) => map.get(tag) ?? tag;
  return {
    ...project,
    schematicSheets: project.schematicSheets.map((sh) => ({
      ...sh,
      symbols: sh.symbols.map((sym) => (SYMBOL_BY_TYPE[sym.type]?.tagPrefix ? { ...sym, tag: rename(sym.tag) } : sym)),
    })),
    panelSheets: project.panelSheets.map((p) => ({ ...p, devices: p.devices.map((d) => ({ ...d, tag: rename(d.tag) })) })),
  };
}

/**
 * Power connections of a sheet (through terminals): net → its phase and its segment, the
 * devices it runs between (the 3 phases from -Q1 to -K1 are one segment). The phase is read
 * on the load side pin of the device feeding the connection, else on any power pin.
 */
/** Three-phase power devices: a wire on their main poles is a power wire even with no motor downstream (feeder to another cabinet, terminals…). */
const THREE_PHASE = new Set(['mccb', 'mccb_4p', 'mcb_3p', 'mcb_4p', 'contactor_3p', 'thermal_relay', 'vfd', 'soft_starter', 'motor']);

type NetPhase = { phase: number; segment: string; threePhase: boolean };

function powerNetPhases(sh: { symbols: SymbolInstance[]; wires: Wire[] }): Map<string, NetPhase> {
  const nets = wireNets(sh.symbols, sh.wires, { throughTerminals: true });
  const byId = new Map(sh.symbols.map((s) => [s.id, s]));
  const found = new Map<string, { out?: number; any?: number; three?: boolean; devices: Set<string> }>();
  for (const w of sh.wires) {
    const net = nets.get(w.id)!;
    const f = found.get(net) ?? { devices: new Set<string>() };
    found.set(net, f);
    for (const e of [w.from, w.to]) {
      const sym = byId.get(e.symbolId);
      const def = sym && SYMBOL_BY_TYPE[sym.type];
      if (!sym || !def || def.connection || def.potential) continue;
      const ph = powerPinPhase(sym.type, e.pinId);
      if (!ph) continue;
      f.devices.add(sym.id);
      if (THREE_PHASE.has(sym.type)) f.three = true;
      if (ph.out) f.out ??= ph.phase;
      else f.any ??= ph.phase;
    }
  }
  const out = new Map<string, NetPhase>();
  for (const [net, f] of found) {
    const phase = f.out ?? f.any;
    if (phase) out.set(net, { phase, segment: [...f.devices].sort().join('|'), threePhase: !!f.three });
  }
  return out;
}

/** Number of a power wire: L1-2, or 3L1-2 on page 3 when numbered by page. */
export function powerWireName(page: number, phase: number, k: number, byPage: boolean): string {
  return `${byPage ? page : ''}L${phase}-${k}`;
}

/** Power wire number → its page prefix ('' if none), phase and segment counter. */
const POWER_NO = /^(\d*)L([1-3])-(\d+)$/;

/**
 * New wires on page `sheetId` (`fresh`: drawn, autoconnected, pasted, from a macro) that are
 * power wires of a 3-phase device take phase numbers, as renumbering would give them:
 * L1-k, L2-k, L3-k, with the k of their segment if one of its wires already has one, else the
 * next free k. A connection that already had a number (an old wire on it) keeps it.
 */
export function numberFreshPowerWires(project: Project, sheetId: string, fresh: Set<string>): Project {
  if (!fresh.size || numberingOf(project).powerByPhase === false) return project;
  const sh = project.schematicSheets.find((x) => x.id === sheetId);
  if (!sh || !sh.wires.some((w) => fresh.has(w.id))) return project;
  const phases = powerNetPhases(sh);
  if (!phases.size) return project;
  const nets = wireNets(sh.symbols, sh.wires, { throughTerminals: true });
  const { names } = netPotentials(sh.symbols, sh.wires, nets);
  const byPage = numberingOf(project).powerByPage !== false;
  const page = project.schematicSheets.indexOf(sh) + 1;
  const prefix = byPage ? String(page) : '';
  // Highest k in use: on this page when numbered by page, else in the whole project.
  let maxK = 0;
  for (const x of byPage ? [sh] : project.schematicSheets)
    for (const w of x.wires) {
      const m = POWER_NO.exec(w.number);
      if (m && m[1] === prefix) maxK = Math.max(maxK, Number(m[3]));
    }
  // k already used by each segment on this page; nets with an old wire stay as they are.
  const segK = new Map<string, number>();
  const settled = new Set<string>();
  for (const w of sh.wires) {
    if (fresh.has(w.id)) continue;
    const net = nets.get(w.id)!;
    settled.add(net);
    const m = POWER_NO.exec(w.number);
    const ph = phases.get(net);
    if (m && ph) segK.set(ph.segment, Number(m[3]));
  }
  const pins = new Map(placedPins(sh.symbols).map((p) => [`${p.symbolId}:${p.pinId}`, p]));
  const order = sh.wires
    .filter((w) => fresh.has(w.id))
    .map((w) => ({ w, at: pins.get(`${w.from.symbolId}:${w.from.pinId}`) ?? { x: 0, y: 0 } }))
    .sort((a, b) => frameColumnAt(a.at.x, sh.paper) - frameColumnAt(b.at.x, sh.paper) || a.at.y - b.at.y || a.at.x - b.at.x);
  const numbers = new Map<string, string>();
  for (const { w } of order) {
    const net = nets.get(w.id)!;
    const ph = phases.get(net);
    if (!ph?.threePhase || settled.has(net) || names.get(net) !== undefined || POWER_NO.test(w.number)) continue;
    let k = segK.get(ph.segment);
    if (k === undefined) {
      k = ++maxK;
      segK.set(ph.segment, k);
    }
    numbers.set(w.id, powerWireName(page, ph.phase, k, byPage));
  }
  if (!numbers.size) return project;
  return {
    ...project,
    schematicSheets: project.schematicSheets.map((x) =>
      x.id === sheetId ? { ...x, wires: x.wires.map((w) => (numbers.has(w.id) ? { ...w, number: numbers.get(w.id)! } : w)) } : x,
    ),
  };
}

/** Renumber every wire by the current rule, in reading order of the wire's start point. */
export function renumberWires(project: Project): Project {
  const settings = numberingOf(project);
  const used = new Set<string>();
  const numbers = new Map<string, string>();
  // Power wires (on the poles of a 3-phase device, or anywhere in a motor feeder): wires between two devices of the power circuit share a segment number,
  // each wire named after its phase (L1-1, L2-1, L3-1; then L1-2 … after the contactor).
  const power = new Set(
    settings.powerByPhase === false
      ? []
      : tracePowerCircuits(project).flatMap((c) => c.wires.map((w) => `${w.sheetId}:${w.wireId}`)),
  );
  const segments: { ids: { id: string; phase: number }[]; page: number; x: number; y: number; paper?: PaperSetting }[] = [];
  // One number per connection: wires joined through a T / angle / cross share it,
  // placed in reading order at the connection's first wire.
  const entries = project.schematicSheets.flatMap((sh, i) => {
    const pins = new Map(placedPins(sh.symbols).map((p) => [`${p.symbolId}:${p.pinId}`, p]));
    // A terminal passes the number on: the wires above and below it get the same one.
    const nets = wireNets(sh.symbols, sh.wires, { throughTerminals: true });
    // Lines named by a start point (L1, N…) keep that name and take no counter number.
    const { names } = netPotentials(sh.symbols, sh.wires, nets);
    const first = new Map<string, { net: string; ids: string[]; page: number; x: number; y: number; paper?: PaperSetting }>();
    const phases = settings.powerByPhase === false ? new Map<string, NetPhase>() : powerNetPhases(sh);
    const segmentOf = new Map<string, (typeof segments)[number]>();
    for (const w of sh.wires) {
      const named = names.get(nets.get(w.id)!);
      if (named !== undefined) {
        numbers.set(w.id, named);
        continue;
      }
      const ph = phases.get(nets.get(w.id)!);
      if (ph && (ph.threePhase || power.has(`${sh.id}:${w.id}`))) {
        const p = pins.get(`${w.from.symbolId}:${w.from.pinId}`) ?? pins.get(`${w.to.symbolId}:${w.to.pinId}`);
        const e = { page: i + 1, x: p?.x ?? 0, y: p?.y ?? 0, paper: sh.paper };
        let seg = segmentOf.get(ph.segment);
        if (!seg) {
          seg = { ids: [], ...e };
          segmentOf.set(ph.segment, seg);
          segments.push(seg);
        } else if (byPosition(e, seg) < 0) Object.assign(seg, e);
        seg.ids.push({ id: w.id, phase: ph.phase });
        continue;
      }
      const a = pins.get(`${w.from.symbolId}:${w.from.pinId}`);
      const b = pins.get(`${w.to.symbolId}:${w.to.pinId}`);
      const start = a && b ? (byPosition({ page: 0, paper: sh.paper, ...a }, { page: 0, paper: sh.paper, ...b }) <= 0 ? a : b) : (a ?? b);
      const e = { page: i + 1, x: start?.x ?? 0, y: start?.y ?? 0, paper: sh.paper };
      const net = `${sh.id}/${nets.get(w.id)}`;
      const cur = first.get(net);
      if (!cur) first.set(net, { net, ids: [w.id], ...e });
      else {
        cur.ids.push(w.id);
        if (byPosition(e, cur) < 0) Object.assign(cur, e);
      }
    }
    return [...first.values()];
  });
  segments.sort(byPosition);
  // Counter of power segments: per page (3L1-1, 3L1-2 … 4L1-1) or over the whole project.
  const byPage = settings.powerByPage !== false;
  const count = new Map<number, number>();
  for (const seg of segments) {
    const key = byPage ? seg.page : 0;
    const k = (count.get(key) ?? 0) + 1;
    count.set(key, k);
    for (const { id, phase } of seg.ids) numbers.set(id, powerWireName(seg.page, phase, k, byPage));
  }
  entries.sort(byPosition);
  for (const e of entries) {
    const n = nextName(settings.wirePattern, { letter: '', page: e.page, column: frameColumnAt(e.x, e.paper) }, used);
    used.add(n);
    for (const id of e.ids) numbers.set(id, n);
  }
  return {
    ...project,
    schematicSheets: project.schematicSheets.map((sh) => ({
      ...sh,
      wires: sh.wires.map((w) => ({ ...w, number: numbers.get(w.id) ?? w.number })),
    })),
  };
}

/**
 * Tag for a new cabinet device, by the same rule as the schematic ({S} = cabinet number,
 * {C} = 1). Only cabinet tags count as used, so the first MCCB in the cabinet gets -Q1,
 * the same tag as the -Q1 it stands for on the schematic.
 */
export function nextDeviceTag(project: Project, panelId: string, letter: string): string {
  if (!letter) return '';
  const page = project.panelSheets.findIndex((p) => p.id === panelId) + 1;
  const used = new Set(project.panelSheets.flatMap((p) => p.devices.map((d) => d.tag)));
  return nextName(numberingOf(project).tagPattern, { letter, page, column: 1 }, used);
}

/** "MCB3" → "MCB5" when MCB4 exists: same text, highest trailing number in use + 1 (panel devices). */
export function nextSimilarName(tag: string, used: Set<string>): string {
  const m = /^(.*?)(\d+)$/.exec(tag);
  if (!m) return tag;
  const re = new RegExp(`^${escapeRe(m[1])}(\\d+)$`);
  let max = Number(m[2]);
  for (const u of used) {
    const k = re.exec(u);
    if (k) max = Math.max(max, Number(k[1]));
  }
  return `${m[1]}${max + 1}`;
}
