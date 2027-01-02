import { create } from 'zustand';
import type { LibraryPart, PartConnection, PartGraphic, Project, SymbolInstance } from './types';
import { plcAddress, type PlcStarts } from './plcAddress';
import { plcChannel, plcIo } from './import/partImport';
import { getMeta, setMeta } from './persistence/projectDb';
import { DEVICE_BY_TYPE } from './data/deviceLibrary';
import { breakerType, builtinCatalogues, builtinParts } from './data/builtinParts';
import { driveInfo, type DriveInfo } from './data/drives';
import { idecRelay } from './data/idecParts';
import { lsDevice, type LsDevice } from './data/lsParts';
import { omronSupply, supplySpec, supplyType } from './data/omronParts';

/**
 * Manufacturer parts library (EPLAN "Artikelverwaltung"), in two places:
 * - project library: Project.partLibrary, saved in the project file, so the drawing opens
 *   the same on any computer. A part used in the drawing is copied here by itself.
 * - global library: every project on this computer (browser IndexedDB).
 * Behind them come the ready-made parts of the app (builtinParts), read only: one of the same
 * key in the project or global library goes first.
 */

export type PartScope = 'project' | 'global';

const GLOBAL_KEY = 'partLibrary.global';

interface GlobalParts {
  parts: LibraryPart[];
  loaded: boolean;
}

export const useGlobalParts = create<GlobalParts>(() => ({ parts: [], loaded: false }));

let loading: Promise<void> | null = null;

export function loadGlobalParts(): Promise<void> {
  loading ??= getMeta<LibraryPart[]>(GLOBAL_KEY)
    .then((parts) => useGlobalParts.setState({ parts: parts ?? [], loaded: true }))
    .catch(() => useGlobalParts.setState({ loaded: true }));
  return loading;
}

export function setGlobalParts(parts: LibraryPart[]): void {
  useGlobalParts.setState({ parts, loaded: true });
  void setMeta(GLOBAL_KEY, parts);
}

/**
 * Part read again from the maker's file: the new data, but the drawing the user gave it from
 * the maker's DXF stays (the .edz only has EPLAN's macro drawing).
 */
export function refreshedPart(old: LibraryPart | undefined, fresh: LibraryPart): LibraryPart {
  return old?.graphic?.src === 'dxf' ? { ...fresh, graphic: old.graphic } : fresh;
}

/** `parts` added to `list`: a part with the same key replaces the old one. */
export function mergeParts(list: LibraryPart[], parts: LibraryPart[]): LibraryPart[] {
  const byKey = new Map(list.map((p) => [p.key, p]));
  for (const p of parts) byKey.set(p.key, refreshedPart(byKey.get(p.key), p));
  return [...byKey.values()].sort((a, b) => a.manufacturer.localeCompare(b.manufacturer) || a.orderNr.localeCompare(b.orderNr));
}

/** Short tag of the drawing's origin. */
export function graphicBadge(g: PartGraphic | undefined): string {
  if (!g) return 'Khối';
  return g.src === 'builtin' ? 'Có sẵn' : g.src.toUpperCase();
}

let builtinKeys: Map<string, LibraryPart> | null = null;
export function builtinPart(key: string | undefined): LibraryPart | undefined {
  builtinKeys ??= new Map(builtinParts().map((p) => [p.key, p]));
  return key ? builtinKeys.get(key) : undefined;
}

/** The part `key` outside the project: global library, else ready-made. */
function sharedPart(key: string): LibraryPart | undefined {
  return useGlobalParts.getState().parts.find((p) => p.key === key) ?? builtinPart(key);
}

/** The part `key`: the project's copy first, else the global library's, else the ready-made one. */
export function findPart(project: Project, key: string | undefined): LibraryPart | undefined {
  if (!key) return undefined;
  return project.partLibrary?.find((p) => p.key === key) ?? sharedPart(key);
}

/** Project with part `key` in its own library (copied from the global / ready-made one when missing). */
export function withProjectPart(project: Project, key: string | undefined): Project {
  if (!key || project.partLibrary?.some((p) => p.key === key)) return project;
  const part = sharedPart(key);
  return part ? { ...project, partLibrary: mergeParts(project.partLibrary ?? [], [part]) } : project;
}

/** Keys of the parts used in the drawing (diagram or layout). */
export function usedPartKeys(project: Project): Set<string> {
  const keys = new Set<string>();
  for (const sh of project.schematicSheets) for (const s of sh.symbols) if (s.part) keys.add(s.part);
  for (const p of project.panelSheets) for (const d of p.devices) if (d.part) keys.add(d.part);
  return keys;
}

/**
 * Every word of `query` is somewhere in the part: "1223 relay", "1214c dc/dc". Order numbers
 * also without dashes. `group`: the headings it is listed under.
 */
export function partMatches(p: LibraryPart, query: string, group = ''): boolean {
  const text = [p.manufacturer, p.orderNr, p.orderNr.replace(/-/g, ''), p.description, p.series, group].join(' ').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every((w) => text.includes(w));
}

/** Parts that can be placed (project, global, ready-made; each key once) and match `query`. */
export function searchParts(project: Project, query: string): LibraryPart[] {
  const out = new Map<string, LibraryPart>();
  const add = (p: LibraryPart, group?: string) => {
    if (!out.has(p.key) && partMatches(p, query, group)) out.set(p.key, p);
  };
  for (const p of project.partLibrary ?? []) add(p);
  for (const p of useGlobalParts.getState().parts) add(p);
  for (const c of builtinCatalogues()) for (const g of c.groups) for (const p of g.parts) add(p, `${c.title} ${g.name}`);
  return [...out.values()];
}

/** The part named by its key or its order number, however it is spaced or dashed. */
export function partByName(project: Project, name: string): LibraryPart | undefined {
  const plain = (s: string | undefined) => (s ?? '').toLowerCase().replace(/[\s-]/g, '');
  const want = plain(name);
  return findPart(project, name) ?? (want ? searchParts(project, '').find((p) => plain(p.key) === want || plain(p.orderNr) === want) : undefined);
}

/** Layout device kind of a part: the one chosen, else guessed from its text and letter code. */
export function partDeviceType(part: LibraryPart): string {
  if (part.deviceType && DEVICE_BY_TYPE[part.deviceType]) return part.deviceType;
  const t = `${part.description} ${part.series ?? ''} ${part.typeNr ?? ''}`.toLowerCase();
  const has = (re: RegExp) => re.test(t);
  if (has(/\b(cpu|plc|simatic|s7-|logo!|modicon|signal module|sm \d|digital (input|output)|analog|i\/o|io-link|profinet|interface module)/)) return 'plc';
  if (has(/(soft ?start|khởi động mềm)/)) return 'soft_starter';
  if (has(/(\bhmi\b|operator panel|touch ?panel|màn hình)/)) return 'hmi';
  if (has(/(frequency|inverter|sinamics|altivar|\bvfd\b|drive|biến tần)/)) return 'vfd';
  if (has(/(power supply|sitop|nguồn|psu)/)) return 'power_supply';
  if (has(/(overload|3ru|lrd|rơ le nhiệt|thermal)/)) return 'thermal_relay';
  if (has(/(contactor|3rt|lc1|khởi động từ)/)) return 'contactor_small';
  if (has(/(mccb|molded case|3va|nsx|compact)/)) return 'mccb_small';
  if (has(/(mcb|miniature circuit|5sl|5sy|ic60|circuit breaker|aptomat)/)) return 'mcb';
  if (has(/(relay|relais|rơ le)/)) return 'relay';
  if (has(/(terminal|klemme|cầu đấu)/)) return 'terminal_block';
  if (has(/(emergency|e-stop|dừng khẩn)/)) return 'emergency_stop';
  if (has(/(selector|công tắc xoay|chuyển mạch)/)) return 'selector_switch';
  if (has(/(push ?button|nút nhấn)/)) return 'push_button';
  if (has(/(pilot light|indicator|đèn báo)/)) return 'indicator_lamp';
  if (has(/(current transformer|biến dòng)/)) return 'current_transformer';
  if (has(/(fuse|cầu chì)/)) return 'fuse_holder';
  if (has(/(surge|spd|chống sét)/)) return 'surge_arrester';
  if (has(/(meter|đồng hồ)/)) return 'meter';
  if (has(/(transformer|biến áp)/)) return 'transformer';
  return 'generic';
}

/** Tag letter of new devices of this part. */
export function partLetter(part: LibraryPart): string {
  const l = part.codeLetter?.trim().toUpperCase();
  if (l && /^[A-Z]{1,3}$/.test(l)) return l;
  return DEVICE_BY_TYPE[partDeviceType(part)]?.tagPrefix || 'A';
}

/** Short one-line name: "Siemens 6ES7212-1AE40-0XB0". */
export function partTitle(part: LibraryPart): string {
  return `${part.manufacturer} ${part.orderNr}`.trim();
}

const G = 20;

/** Pitch of the connection points of a part: 8 mm, as in EPLAN's PLC macros (2 grid steps). */
const PITCH = 2 * G;

/**
 * Edge of every point: the real device's (EDZ positions); else plugs with outputs (DQ, AQ)
 * at the bottom and the rest on top, as on a PLC card; else a long row split in two at the
 * plug boundary nearest the middle.
 */
function pointRows(conns: PartConnection[]): { edge: 'top' | 'bottom'; conns: PartConnection[] }[] {
  let bottom: (c: PartConnection, i: number) => boolean;
  if (conns.some((c) => c.side)) {
    bottom = (c) => c.side === 'bottom';
  } else if (conns.some((c) => c.io)) {
    const outPlugs = new Set(conns.filter((c) => c.io === 'DQ' || c.io === 'AQ').map((c) => c.group ?? ''));
    bottom = (c) => outPlugs.has(c.group ?? '');
    if (conns.every((c, i) => bottom(c, i))) bottom = () => false;
  } else {
    let split = conns.length;
    if (conns.length > 16) {
      split = Math.ceil(conns.length / 2);
      const bounds = conns.map((_, i) => i).filter((i) => i > 0 && conns[i].group !== conns[i - 1].group);
      if (bounds.length) split = bounds.reduce((a, b) => (Math.abs(b - conns.length / 2) < Math.abs(a - conns.length / 2) ? b : a));
    }
    bottom = (_, i) => i >= split;
  }
  return [
    { edge: 'top' as const, conns: conns.filter((c, i) => !bottom(c, i)) },
    { edge: 'bottom' as const, conns: conns.filter((c, i) => bottom(c, i)) },
  ].filter((r) => r.conns.length);
}

/** The contacts of an LS contactor or a relay, by the maker's numbers. */
const auxOf = (d: Pick<LsDevice, 'no' | 'nc'>): SymbolInstance['auxContacts'] => ({ no: d.no.length, nc: d.nc.length, pairs: { no: d.no, nc: d.nc } });

/** What a symbol takes over from the ready-made part given to it: its rating, a coil its auxiliary contacts. */
export function partPatch(part: LibraryPart | undefined, type: string): Partial<SymbolInstance> {
  const drive = driveInfo(part?.key);
  if (drive) return type === 'vfd' ? { spec: drive.spec } : type.startsWith('vfd_') ? { spec: drive.name } : {};
  const supply = omronSupply(part?.key);
  if (supply) return type.startsWith('power_supply') ? { spec: supplySpec(supply, type) } : {};
  const relay = idecRelay(part?.key);
  if (relay) return type === 'relay_coil' ? { spec: relay.spec, auxContacts: auxOf(relay) } : {};
  const d = lsDevice(part?.key);
  if (!d) return {};
  if (type === 'contactor_coil') return d.kind === 'contactor' ? { auxContacts: auxOf(d) } : {};
  const main = d.kind === 'contactor' ? 'contactor_3p' : d.kind === 'thermal' ? 'thermal_relay' : breakerType(d.kind, d.poles);
  return type === main ? { spec: d.spec } : {};
}

/** `sym` as part `part` (undefined: none); the contact numbers of the part it was before go. */
export function givePart(sym: SymbolInstance, part: LibraryPart | undefined): SymbolInstance {
  const next = { ...sym, part: part?.key };
  if (next.auxContacts?.pairs) delete next.auxContacts;
  return { ...next, ...partPatch(part, sym.type) };
}

/**
 * LS switchgear has symbols of its own: a breaker by its poles; a contactor its main contacts
 * and, right of them, its coil; an overload relay its heaters and its 95-96 contact. Pole 1 is
 * on the same line for all of them, so that parts dropped below each other connect pole to
 * pole; the 95-96 contact stays clear of the line of the coil.
 */
function lsSymbols(part: LibraryPart, d: LsDevice, x: number, y: number, tag: string): Omit<SymbolInstance, 'id'>[] {
  const symbol = (type: string, dx = 0, dy = 0, spec = '') => ({ type, x: x + dx, y: y + dy, rotation: 0, tag, spec, part: part.key, ...partPatch(part, type) });
  if (d.kind === 'contactor') return [symbol('contactor_3p'), symbol('contactor_coil', 6 * G, G, '220VAC')];
  if (d.kind === 'thermal') return [symbol('thermal_relay'), symbol('thermal_nc', 9 * G, G)];
  return [symbol(breakerType(d.kind, d.poles), -G)];
}

/**
 * A drive: its power terminals, and beside them its control terminals under the same tag, clear
 * of the lines of the coil and of the 95-96 contact of switchgear above it.
 */
function driveSymbols(part: LibraryPart, d: DriveInfo, x: number, y: number, tag: string): Omit<SymbolInstance, 'id'>[] {
  return ['vfd', d.control].map((type, i) => ({ type, x: x + i * 12 * G, y, rotation: 0, tag, spec: '', part: part.key, ...partPatch(part, type) }));
}

/**
 * Diagram symbols of a part: LS switchgear, drives, supplies and relays (the coil) by their own
 * symbols, anything else by its connection points: a black box with one device connection point per point, as EPLAN draws a PLC card: points 8 mm apart on the edge they
 * are on on the real device, the point's number right of it, its PLC address below that
 * (from `starts`, the card's first byte of each kind), its description written up along the
 * point. A gap separates the plugs; the plug name is kept in the point's properties.
 */
export function partSymbols(
  part: LibraryPart,
  x: number,
  y: number,
  tag: string,
  starts?: PlcStarts,
): Omit<SymbolInstance, 'id'>[] {
  const ls = lsDevice(part.key);
  if (ls) return lsSymbols(part, ls, x, y, tag);
  const drive = driveInfo(part.key);
  if (drive) return driveSymbols(part, drive, x, y, tag);
  const supply = omronSupply(part.key);
  const own = supply ? supplyType(supply) : idecRelay(part.key) && 'relay_coil';
  if (own) return [{ type: own, x, y, rotation: 0, tag, spec: '', part: part.key, ...partPatch(part, own) }];
  const conns: PartConnection[] = part.connections.length
    ? part.connections
        // Parts imported before PLC kinds were read: from their description now ("n.c." left out).
        .filter((c) => !/^n\.?\s?c\.?$/i.test(c.text ?? ''))
        .map((c) => {
          if (c.io || !plcIo(c.text)) return c;
          const io = plcIo(c.text);
          return { ...c, io, channel: plcChannel(c.text, null) };
        })
    : [{ designation: '1' }, { designation: '2' }];
  const rows = pointRows(conns);
  // Slot of every point along its row, one empty slot between plugs.
  const slots = rows.map(({ conns: row }) => {
    let slot = 0;
    return row.map((c, i) => {
      if (i > 0 && c.group !== row[i - 1].group) slot += 1;
      return slot++;
    });
  });
  const lastSlot = Math.max(...slots.map((s) => s[s.length - 1]));
  // First point one pitch in from the left edge, one pitch after the last.
  const width = (lastSlot + 2) * PITCH;
  const longest = Math.max(0, ...conns.map((c) => (c.text ?? '').length));
  const textSpace = Math.ceil((longest * 5.5 + 20) / G) * G;
  const height = Math.max(4 * G, rows.length === 2 ? 2 * textSpace + 3 * G : textSpace + 3 * G);

  const out: Omit<SymbolInstance, 'id'>[] = [
    { type: 'black_box_free', x, y, rotation: 0, tag, spec: part.description || part.orderNr, width, height, part: part.key },
  ];
  rows.forEach(({ edge, conns: row }, r) => {
    row.forEach((c, i) => {
      out.push({
        type: edge === 'top' ? 'devpoint_u' : 'devpoint_d',
        // Point (its pin in the middle of the 20 px symbol) on the grid: x + PITCH, + 2·PITCH …
        x: x + (slots[r][i] + 1) * PITCH - G / 2,
        y: edge === 'top' ? y : y + height - G,
        rotation: 0,
        tag,
        spec: c.designation,
        plug: c.group || undefined,
        funcText: c.text || undefined,
        io: c.io,
        channel: c.channel,
        address: starts && c.io && c.channel !== undefined ? plcAddress(c.io, c.channel, starts[c.io]) : undefined,
      });
    });
  });
  return out;
}
