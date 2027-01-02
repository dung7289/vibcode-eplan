import { SYMBOL_BY_TYPE } from './data/symbolLibrary';
import { frameColumnAt } from './paper';
import { getPinLabel } from './geometry';
import { netPotentials, wireNets } from './connections';
import type { SchematicSheet, SymbolInstance } from './types';

// Cross-references between the parts of one device (EPLAN "Querverweise"): a contactor's
// coil, main contacts and auxiliary contacts are separate symbols sharing one tag, drawn
// on whichever page they are needed. The coil carries the contact image (which contacts
// exist, where each one is used: "/page.column"); every contact shows where its coil is.

export type ContactKind = 'main' | 'no' | 'nc';

export interface ContactCount {
  main: number;
  no: number;
  nc: number;
}

/** Devices whose main function is a coil (or overload element): they own contacts. */
const COILS: Record<string, ContactCount> = {
  // A typical contactor (LS MC-9b … MC-32a): 3 main poles + 1 NO + 1 NC auxiliary.
  contactor_coil: { main: 1, no: 1, nc: 1 },
  // An auxiliary (control) relay (MY4 style): 4 changeover contacts, common 9-12,
  // NO 5-9 … 8-12, NC 1-9 … 4-12.
  relay_coil: { main: 0, no: 4, nc: 4 },
  timer_coil: { main: 0, no: 1, nc: 1 },
  thermal_relay: { main: 0, no: 0, nc: 1 },
};

/** Contact symbols and which kind of contact they use up. */
const CONTACTS: Record<string, ContactKind> = {
  contactor_3p: 'main',
  contactor_no: 'no',
  contactor_nc: 'nc',
  thermal_nc: 'nc',
};

/** Which coil types a contact symbol can belong to. */
const OWNERS: Record<string, string[]> = {
  contactor_3p: ['contactor_coil'],
  contactor_no: ['contactor_coil', 'relay_coil', 'timer_coil'],
  contactor_nc: ['contactor_coil', 'relay_coil', 'timer_coil'],
  thermal_nc: ['thermal_relay'],
};

/**
 * Contacts that work without a drawn main part: an overload relay has no coil, and its
 * 95-96 contact is often drawn alone in the control circuit (the heater element, if drawn
 * in the power circuit with the same tag, is linked as its "main part").
 */
const OWNER_OPTIONAL = new Set(['thermal_nc']);

/** What the main part of a device is called: "cuộn hút", or "rơ le nhiệt" for an overload relay. */
export const ownerName = (type: string) =>
  type === 'thermal_relay' || type === 'thermal_nc' ? 'rơ le nhiệt' : 'cuộn hút';

export const isCoil = (type: string) => type in COILS;
export const contactKind = (type: string): ContactKind | undefined => CONTACTS[type];
export const ownerTypes = (type: string): string[] => OWNERS[type] ?? [];

export const KIND_LABEL: Record<ContactKind, string> = { main: 'tiếp điểm chính', no: 'NO', nc: 'NC' };

/** Where a symbol is drawn: page (1-based sheet index) and frame column, written "/2.3". */
export interface Place {
  sheetId: string;
  symbolId: string;
  page: number;
  column: number;
  ref: string;
}

export interface MirrorRow {
  kind: ContactKind;
  top: string;
  bottom: string;
  /** Where this contact is used; none for a free contact of the device. */
  at?: Place;
  /** Duplicate pair or more contacts than the device has. */
  problem?: string;
}

export interface CoilInfo {
  tag: string;
  capacity: ContactCount;
  used: ContactCount;
  rows: MirrorRow[];
  problems: string[];
}

export interface ContactInfo {
  kind: ContactKind;
  coil?: Place;
  problem?: string;
}

/** Start / interruption point: the point of the same name it continues from or to. */
export interface PotentialInfo {
  partner?: Place;
  problem?: string;
}

export interface CrossRefs {
  coils: Map<string, CoilInfo>;
  contacts: Map<string, ContactInfo>;
  potentials: Map<string, PotentialInfo>;
  /** Every coil in the project, for "belongs to coil …" pickers. */
  coilList: { tag: string; type: string; at: Place }[];
}

interface Entry {
  sym: SymbolInstance;
  at: Place;
  y: number;
}

const tagKey = (tag: string) => tag.trim().toUpperCase();

export function capacityOf(sym: SymbolInstance): ContactCount {
  const base = COILS[sym.type] ?? { main: 0, no: 0, nc: 0 };
  return { main: base.main, no: sym.auxContacts?.no ?? base.no, nc: sym.auxContacts?.nc ?? base.nc };
}

/** Connection point pairs of a contact symbol: [top, bottom] per pole. */
function contactPairs(sym: SymbolInstance): [string, string][] {
  const def = SYMBOL_BY_TYPE[sym.type];
  if (!def) return [];
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < def.pins.length; i += 2) {
    pairs.push([getPinLabel(sym, def, def.pins[i].id), getPinLabel(sym, def, def.pins[i + 1].id)]);
  }
  return pairs;
}

/** Auxiliary contacts are numbered "sequence digit + function digit" (13-14 NO, 21-22 NC …). */
function sequenceOf(label: string): number | null {
  const n = Number(label);
  return Number.isInteger(n) && n >= 10 && n < 100 ? Math.floor(n / 10) : null;
}

/** Relay contact k (1-4): common 8+k, NO 4+k, NC k. */
const RELAY_CONTACTS = 4;
const relayPair = (kind: 'no' | 'nc', k: number): [string, string] => [String(kind === 'no' ? 4 + k : k), String(8 + k)];
/** Which changeover contact (1-4) a relay row belongs to, for listing them in order. */
function relayIndex(r: { top: string; bottom: string }): number {
  const c = Number(r.bottom);
  if (Number.isInteger(c) && c >= 9 && c <= 12) return c - 8;
  return (sequenceOf(r.top) ?? 99) + RELAY_CONTACTS;
}

/**
 * Next free contact numbers of a device, IEC 60947 style: each auxiliary contact takes the
 * next unused sequence digit, NO ends in 3-4 and NC in 1-2 (13-14, 21-22, 33-34 …).
 * A relay (MY4 style) has 4 changeover contacts: NO 5-9, 6-10, 7-11, 8-12 and NC 1-9,
 * 2-10, 3-11, 4-12; contact k is used up as NO by its 4+k and as NC by its k.
 * An overload relay's contacts are 95-96 (NC) and 97-98 (NO).
 * `used`: connection point numbers already used on the device (both ends of each contact).
 * `maker`: the numbers printed on the real device; they are handed out first, contacts
 * beyond them (an add-on block) by the rule above.
 */
export function freeContactLabels(
  coilType: string,
  kind: 'no' | 'nc',
  used: string[],
  count = 1,
  maker?: { no: [string, string][]; nc: [string, string][] },
): [string, string][] {
  if (coilType === 'thermal_relay') {
    const pair: [string, string] = kind === 'nc' ? ['95', '96'] : ['97', '98'];
    return Array.from({ length: count }, () => pair);
  }
  const out: [string, string][] = [];
  if (coilType === 'relay_coil') {
    // A relay has the contacts it is made with, no add-on blocks.
    const pairs = maker?.[kind] ?? Array.from({ length: RELAY_CONTACTS }, (_, i) => relayPair(kind, i + 1));
    return pairs.filter(([top]) => !used.includes(top)).slice(0, count);
  }
  if (maker) out.push(...maker[kind].filter(([top]) => !used.includes(top)).slice(0, count));
  const printed = maker ? [...maker.no, ...maker.nc].flat() : [];
  const taken = new Set([...used, ...printed].map(sequenceOf).filter((s): s is number => s !== null));
  for (let s = 1; s <= 9 && out.length < count; s++) {
    if (taken.has(s)) continue;
    taken.add(s);
    out.push(kind === 'no' ? [`${s}3`, `${s}4`] : [`${s}1`, `${s}2`]);
  }
  return out;
}

const MAIN_FREE: [string, string][] = [
  ['1', '2'],
  ['3', '4'],
  ['5', '6'],
];

export function buildCrossRefs(sheets: SchematicSheet[]): CrossRefs {
  const groups = new Map<string, Entry[]>();
  const coilList: CrossRefs['coilList'] = [];
  sheets.forEach((sh, i) => {
    for (const sym of sh.symbols) {
      const def = SYMBOL_BY_TYPE[sym.type];
      if (!def || !sym.tag.trim() || (!isCoil(sym.type) && !contactKind(sym.type))) continue;
      const column = frameColumnAt(sym.x + def.width / 2, sh.paper);
      const at: Place = { sheetId: sh.id, symbolId: sym.id, page: i + 1, column, ref: `/${i + 1}.${column}` };
      const k = tagKey(sym.tag);
      groups.set(k, [...(groups.get(k) ?? []), { sym, at, y: sym.y }]);
      if (isCoil(sym.type)) coilList.push({ tag: sym.tag, type: sym.type, at });
    }
  });

  const coils = new Map<string, CoilInfo>();
  const contacts = new Map<string, ContactInfo>();
  const order = (a: Entry, b: Entry) => a.at.page - b.at.page || a.at.column - b.at.column || a.y - b.y;

  for (const entries of groups.values()) {
    const coilEntries = entries.filter((e) => isCoil(e.sym.type)).sort(order);
    const contactEntries = entries.filter((e) => contactKind(e.sym.type)).sort(order);
    const coil = coilEntries[0];

    if (!coil) {
      for (const e of contactEntries) {
        const kind = contactKind(e.sym.type)!;
        contacts.set(
          e.sym.id,
          OWNER_OPTIONAL.has(e.sym.type) ? { kind } : { kind, problem: `Chưa có cuộn hút ${e.sym.tag}` },
        );
      }
      continue;
    }

    const capacity = capacityOf(coil.sym);
    const used: ContactCount = { main: 0, no: 0, nc: 0 };
    const seen = new Map<string, Place>();
    const rows: Record<ContactKind, MirrorRow[]> = { main: [], no: [], nc: [] };
    const problems: string[] = [];

    for (const e of contactEntries) {
      const kind = contactKind(e.sym.type)!;
      const pairs = contactPairs(e.sym);
      const info: ContactInfo = { kind, coil: coil.at };
      used[kind]++;
      const key = `${kind}|${pairs.map((p) => p.join('-')).join(',')}`;
      const first = seen.get(key);
      if (first) {
        const name = kind === 'main' ? 'tiếp điểm chính' : `cặp ${pairs[0].join('-')}`;
        info.problem = `Trùng ${name} với ${first.ref}`;
      } else {
        seen.set(key, e.at);
        if (used[kind] > capacity[kind]) {
          info.problem = `${coil.sym.tag} chỉ có ${capacity[kind]} ${KIND_LABEL[kind]} (đã dùng ${used[kind]})`;
        }
      }
      if (info.problem) problems.push(`${e.at.ref}: ${info.problem}`);
      contacts.set(e.sym.id, info);
      for (const [top, bottom] of pairs) rows[kind].push({ kind, top, bottom, at: e.at, problem: info.problem });
    }

    // Contacts the device has but the drawings do not use yet.
    if (used.main < capacity.main) for (const [top, bottom] of MAIN_FREE) rows.main.push({ kind: 'main', top, bottom });
    const labels = [...rows.no, ...rows.nc].flatMap((r) => [r.top, r.bottom]);
    for (const kind of ['no', 'nc'] as const) {
      const free = freeContactLabels(coil.sym.type, kind, labels, Math.max(0, capacity[kind] - used[kind]), coil.sym.auxContacts?.pairs);
      for (const [top, bottom] of free) {
        labels.push(top, bottom);
        rows[kind].push({ kind, top, bottom });
      }
    }
    // A relay lists its changeover contacts in order: 5-9, 1-9, 6-10, 2-10 …
    const aux =
      coil.sym.type === 'relay_coil'
        ? [...rows.no, ...rows.nc].sort((a, b) => relayIndex(a) - relayIndex(b) || (a.kind === 'no' ? -1 : 1))
        : [...rows.no, ...rows.nc];

    for (const dup of coilEntries.slice(1)) problems.push(`Trùng ${ownerName(coil.sym.type)} ${coil.sym.tag}: ${coil.at.ref} và ${dup.at.ref}`);
    const info: CoilInfo = { tag: coil.sym.tag, capacity, used, rows: [...rows.main, ...aux], problems };
    for (const c of coilEntries) coils.set(c.sym.id, info);
  }

  return { coils, contacts, coilList, potentials: buildPotentialRefs(sheets) };
}

/**
 * EPLAN pairs interruption points by name: a start point refers back to the end point the
 * line comes from (the last one before it in reading order), an end point refers on to the
 * next start point. With none on that side, the nearest one on the other side is used.
 */
function buildPotentialRefs(sheets: SchematicSheet[]): Map<string, PotentialInfo> {
  type P = { at: Place; y: number; end: boolean };
  const byName = new Map<string, P[]>();
  const out = new Map<string, PotentialInfo>();
  sheets.forEach((sh, i) => {
    const nets = wireNets(sh.symbols, sh.wires);
    const { clashes } = netPotentials(sh.symbols, sh.wires, nets);
    const clashOf = new Map<string, string[]>();
    for (const w of sh.wires) {
      const c = clashes.get(nets.get(w.id)!);
      if (c) for (const e of [w.from, w.to]) clashOf.set(e.symbolId, c);
    }
    for (const sym of sh.symbols) {
      const def = SYMBOL_BY_TYPE[sym.type];
      const name = sym.tag.trim();
      if (!def?.potential || !name) continue;
      const column = frameColumnAt(sym.x + def.width / 2, sh.paper);
      const at: Place = { sheetId: sh.id, symbolId: sym.id, page: i + 1, column, ref: `/${i + 1}.${column}` };
      const k = tagKey(name);
      byName.set(k, [...(byName.get(k) ?? []), { at, y: sym.y, end: def.potential === 'end' }]);
      const clash = clashOf.get(sym.id);
      out.set(sym.id, clash ? { problem: `Một đường dây mang 2 tên: ${clash.join(' và ')}` } : {});
    }
  });
  const order = (a: P, b: P) => a.at.page - b.at.page || a.at.column - b.at.column || a.y - b.y;
  for (const list of byName.values()) {
    list.sort(order);
    list.forEach((p, i) => {
      // An end point continues at the next start point; a start point is fed from the
      // previous end point. Looking the other way is only a fallback across pages
      // (a line that goes back to an earlier page), never to the same page.
      const other = (q: P) => q.end !== p.end;
      const elsewhere = (q: P) => other(q) && q.at.page !== p.at.page;
      const before = list.slice(0, i).filter(other);
      const after = list.slice(i + 1).filter(other);
      const partner = p.end
        ? (after[0] ?? before.filter(elsewhere).pop())
        : (before[before.length - 1] ?? after.filter(elsewhere)[0]);
      if (partner) out.get(p.at.symbolId)!.partner = partner.at;
    });
  }
  return out;
}

/** Free numbers for one more contact of `kind` on the coil tagged `tag` (null: none left / main contact). */
export function nextContactLabels(sheets: SchematicSheet[], tag: string, kind: ContactKind, exceptId?: string): [string, string] | null {
  return freeContactPairs(sheets, tag, kind, exceptId, 1)[0] ?? null;
}

/**
 * Contact number pairs of `kind` the coil tagged `tag` still has free (other contacts than
 * `exceptId` count as used): what a contact of it can be switched to. Up to `count`, by
 * default as many as the device has of that kind.
 */
export function freeContactPairs(sheets: SchematicSheet[], tag: string, kind: ContactKind, exceptId?: string, count?: number): [string, string][] {
  if (kind === 'main') return [];
  const k = tagKey(tag);
  const all = sheets.flatMap((sh) => sh.symbols).filter((s) => tagKey(s.tag) === k);
  const coil = all.find((s) => isCoil(s.type));
  if (!coil) return [];
  const labels = all
    .filter((s) => s.id !== exceptId && (contactKind(s.type) === 'no' || contactKind(s.type) === 'nc'))
    .flatMap((s) => contactPairs(s).flat());
  return freeContactLabels(coil.type, kind, labels, count ?? Math.max(1, capacityOf(coil)[kind]), coil.auxContacts?.pairs);
}
