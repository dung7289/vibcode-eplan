import { SYMBOL_BY_TYPE, defOf } from './data/symbolLibrary';
import { frameColumnAt } from './paper';
import { placedPins } from './autoConnect';
import { netPotentials, wireNets } from './connections';
import type { NumberingSettings, PaperSetting, Project, SymbolDef, SymbolInstance } from './types';

/**
 * Naming rules for device tags and wire numbers (EPLAN "numbering formats").
 * A pattern mixes text with placeholders:
 *   {P} letter code (Q, K, F…)   {S} page number   {SS} page number, 2 digits
 *   {C} frame column 0–9         {N} counter       {NN} / {NNN} counter, 2 / 3 digits
 * The counter is the highest one in use for the same prefix + 1, so "-{S}{P}{N}" restarts
 * at 1 on every page (-1K1, -1K2, -2K1 …). Without {N}, a name already in use gets a
 * letter suffix (1.3, 1.3a, 1.3b).
 */

export const DEFAULT_NUMBERING: NumberingSettings = { tagPattern: '-{P}{N}', wirePattern: '{N}' };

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
 * Renumber every lettered device tag by the current rule, in reading order. Symbols that
 * share a tag (coil + contacts of one contactor) keep sharing the new one; panel devices
 * carrying an old schematic tag follow it.
 */
export function renumberDeviceTags(project: Project): Project {
  const settings = numberingOf(project);
  const entries = project.schematicSheets.flatMap((sh, i) =>
    sh.symbols.map((sym) => ({ sym, page: i + 1, paper: sh.paper, ...symbolCenter(sym) })),
  );
  entries.sort(byPosition);
  const map = new Map<string, string>();
  const used = new Set<string>();
  for (const e of entries) if (!SYMBOL_BY_TYPE[e.sym.type]?.tagPrefix) used.add(e.sym.tag);
  for (const e of entries) {
    const def = SYMBOL_BY_TYPE[e.sym.type];
    if (!def?.tagPrefix || !e.sym.tag || map.has(e.sym.tag)) continue;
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

/** Renumber every wire by the current rule, in reading order of the wire's start point. */
export function renumberWires(project: Project): Project {
  const settings = numberingOf(project);
  const used = new Set<string>();
  const numbers = new Map<string, string>();
  // One number per connection: wires joined through a T / angle / cross share it,
  // placed in reading order at the connection's first wire.
  const entries = project.schematicSheets.flatMap((sh, i) => {
    const pins = new Map(placedPins(sh.symbols).map((p) => [`${p.symbolId}:${p.pinId}`, p]));
    const nets = wireNets(sh.symbols, sh.wires);
    // Lines named by a start point (L1, N…) keep that name and take no counter number.
    const { names } = netPotentials(sh.symbols, sh.wires, nets);
    const first = new Map<string, { net: string; ids: string[]; page: number; x: number; y: number; paper?: PaperSetting }>();
    for (const w of sh.wires) {
      const named = names.get(nets.get(w.id)!);
      if (named !== undefined) {
        numbers.set(w.id, named);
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
