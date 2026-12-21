// Black box (EPLAN "Black Box"): an empty frame the user fills with device connection
// points and other symbols. What was placed or dropped into it belongs to it (stored in
// SymbolInstance.box): moves, copies and deletes with it, and its connection points carry
// its tag (-A1:1, -A1:2 …). Moving a box over other symbols does not take them in.
import { SYMBOL_BY_TYPE, TERMINAL_CATEGORY, defOf } from './data/symbolLibrary';
import { symbolBox } from './autoConnect';
import { createSymbolNamer, symbolCenter } from './numbering';
import type { Project, SymbolInstance } from './types';

export function isBlackBox(sym: SymbolInstance): boolean {
  return !!SYMBOL_BY_TYPE[sym.type]?.resizable;
}

export function isDevicePoint(sym: SymbolInstance): boolean {
  return !!SYMBOL_BY_TYPE[sym.type]?.devicePoint;
}

function contains(box: SymbolInstance, sym: SymbolInstance): boolean {
  const def = defOf(box);
  if (!def) return false;
  const r = symbolBox(box, def);
  const c = symbolCenter(sym);
  return c.x >= r.x1 - 1 && c.x <= r.x2 + 1 && c.y >= r.y1 - 1 && c.y <= r.y2 + 1;
}

/** Black box `inner` lies wholly inside black box `outer` (a frame drawn around devices). */
function boxInBox(outer: SymbolInstance, inner: SymbolInstance): boolean {
  if (outer.id === inner.id) return false;
  const o = symbolBox(outer, defOf(outer)!);
  const i = symbolBox(inner, defOf(inner)!);
  const ow = o.x2 - o.x1, iw = i.x2 - i.x1;
  return iw < ow && i.x1 >= o.x1 - 1 && i.x2 <= o.x2 + 1 && i.y1 >= o.y1 - 1 && i.y2 <= o.y2 + 1;
}

const area = (b: SymbolInstance) => {
  const def = defOf(b)!;
  return def.width * def.height;
};

/** The innermost black box (among `boxes`) that `sym` sits in by position. */
function innermostAround(boxes: SymbolInstance[], sym: SymbolInstance): SymbolInstance | undefined {
  let best: SymbolInstance | undefined;
  for (const b of boxes) {
    if (b.id === sym.id) continue;
    const inside = isBlackBox(sym) ? boxInBox(b, sym) : contains(b, sym);
    if (inside && (!best || area(b) < area(best))) best = b;
  }
  return best;
}

/** The black box `sym` belongs to, if any. */
export function boxOf(symbols: SymbolInstance[], sym: SymbolInstance): SymbolInstance | undefined {
  return sym.box ? symbols.find((b) => b.id === sym.box && isBlackBox(b)) : undefined;
}

/**
 * The device (black box) a terminal sits in: its terminals are numbered points of that
 * device (R, S, T, U …), not a terminal strip of the panel, so they need no strip name.
 */
export function terminalDevice(symbols: SymbolInstance[], sym: SymbolInstance): SymbolInstance | undefined {
  return SYMBOL_BY_TYPE[sym.type]?.category === TERMINAL_CATEGORY ? boxOf(symbols, sym) : undefined;
}

/** `ids` plus everything that belongs to the black boxes among them (boxes in boxes too). */
export function withBoxContents(symbols: SymbolInstance[], ids: string[]): string[] {
  const out = new Set(ids);
  const todo = symbols.filter((s) => out.has(s.id) && isBlackBox(s)).map((s) => s.id);
  while (todo.length) {
    const box = todo.pop()!;
    for (const s of symbols) {
      if (s.box !== box || out.has(s.id)) continue;
      out.add(s.id);
      if (isBlackBox(s)) todo.push(s.id);
    }
  }
  return [...out];
}

/** Deleting black boxes `ids` also deletes the connection points that belong to them. */
export function withOwnPoints(symbols: SymbolInstance[], ids: string[]): string[] {
  const gone = new Set(ids);
  for (const s of symbols) if (s.box && gone.has(s.box) && isDevicePoint(s)) gone.add(s.id);
  return [...gone];
}

/**
 * Symbols `ids` were placed or moved on their own (not carried by a box moving with them):
 * each now belongs to the innermost black box it was dropped into, or to none. Boxes in
 * `prefer` (a macro inserted with its box) win over other boxes around it. A connection
 * point that joins a box with another tag becomes the next point of that device.
 */
export function assignBoxes(project: Project, symbols: SymbolInstance[], ids: string[], prefer: string[] = []): SymbolInstance[] {
  const which = new Set(ids);
  const carried = new Set(withBoxContents(symbols, ids));
  const preferred = new Set(prefer);
  const boxes = symbols.filter(isBlackBox);
  let namer: ReturnType<typeof createSymbolNamer> | null = null;
  return symbols.map((sym) => {
    if (!which.has(sym.id)) return sym;
    // Carried along by its own box (box and point moved together): stays where it is.
    if (sym.box && carried.has(sym.box) && which.has(sym.box)) return sym;
    // A box cannot go into what it carries.
    const candidates = isBlackBox(sym) ? boxes.filter((b) => !carried.has(b.id)) : boxes;
    const box =
      innermostAround(candidates.filter((b) => preferred.has(b.id)), sym) ?? innermostAround(candidates, sym);
    if (box?.id === sym.box) return sym;
    const next: SymbolInstance = { ...sym, box: box?.id };
    if (!box || !isDevicePoint(sym) || box.tag === sym.tag) return next;
    // A pin name the user gave (R, COM, 13…) stays unless that device already has it.
    const taken = symbols.some((o) => o.id !== sym.id && o.box === box.id && isDevicePoint(o) && o.spec.trim() === sym.spec.trim());
    if (sym.spec.trim() && !taken) return { ...next, tag: box.tag };
    namer ??= createSymbolNamer(project);
    return { ...next, tag: box.tag, spec: namer.spec(SYMBOL_BY_TYPE[sym.type], box.tag) };
  });
}

/**
 * Files from before SymbolInstance.box: connection points and boxes lying in a black box
 * belong to it (as they were drawn); other symbols drawn over a box stay free.
 */
export function migrateBoxMembers(symbols: SymbolInstance[]): SymbolInstance[] {
  const boxes = symbols.filter(isBlackBox);
  if (!boxes.length) return symbols;
  return symbols.map((sym) => {
    if (sym.box || !(isDevicePoint(sym) || isBlackBox(sym))) return sym;
    const box = innermostAround(boxes, sym);
    return box ? { ...sym, box: box.id } : sym;
  });
}

/** Renaming a black box renames its connection points that had its old tag. */
export function renameBoxContents(symbols: SymbolInstance[], box: SymbolInstance, newTag: string): SymbolInstance[] {
  if (!isBlackBox(box) || box.tag === newTag) return symbols;
  return symbols.map((s) => (s.box === box.id && s.tag === box.tag && isDevicePoint(s) ? { ...s, tag: newTag } : s));
}
