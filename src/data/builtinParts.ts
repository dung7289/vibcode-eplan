import type { LibraryPart } from '../types';
import { ABB_SERIES, abbDrive, abbParts } from './abbParts';
import { driveInfo } from './drives';
import { FUJI_SERIES, fujiDrive, fujiParts, type FujiSeries } from './fujiParts';
import { idecParts, idecRelay } from './idecParts';
import { INVT_SERIES, invtDrive, invtParts, type InvtSeries } from './invtParts';
import { LS_CATALOGUES, lsDevice, lsParts } from './lsParts';
import { omronParts, omronSupply, supplyType } from './omronParts';
import { S7_MODULES, s7Module, s71200Parts } from './s71200Parts';
import { SCHNEIDER_SERIES, schneiderDrive, schneiderParts, type SchneiderSeries } from './schneiderParts';

/** The ready-made parts by catalogue ("Siemens S7-1200", "LS · MCCB", "Fuji · FRENIC-eHVAC", "INVT · Goodrive200A" …), each split in groups. */
export interface Catalogue {
  title: string;
  /** Symbol types / layout kinds these parts are for; none: any device without a catalogue of its own. */
  fits?: (part: LibraryPart, type: string, layout: boolean) => boolean;
  groups: { name: string; parts: LibraryPart[] }[];
}

function grouped(parts: LibraryPart[], groupOf: (p: LibraryPart) => string, order: string[] = []): Catalogue['groups'] {
  const groups = new Map<string, LibraryPart[]>(order.map((name) => [name, []]));
  for (const p of parts) {
    const name = groupOf(p);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(p);
  }
  return [...groups].map(([name, list]) => ({ name, parts: list }));
}

/** Symbols and layout kinds of each LS family: a breaker also has to have the same poles. */
function lsFits(part: LibraryPart, type: string): boolean {
  const d = lsDevice(part.key);
  if (!d) return false;
  if (d.kind === 'mccb') return type === 'mccb_small' || type === 'mccb_large' || type === breakerType(d.kind, d.poles);
  if (d.kind === 'mcb') return type === 'mcb' || type === breakerType(d.kind, d.poles);
  if (d.kind === 'contactor') return type.startsWith('contactor_');
  return type.startsWith('thermal_relay') || type === 'thermal_nc';
}

const FUJI_ORDER: FujiSeries[] = ['eHVAC', 'Ace', 'AceE3'];
const INVT_ORDER: InvtSeries[] = ['GD20', 'GD200A', 'GD270'];
const SCHNEIDER_ORDER: SchneiderSeries[] = ['ATV630', 'ATV610', 'ATV212'];
/** Power terminals, control terminals of any drive, and those of the series itself. */
const driveFits = (part: LibraryPart, type: string) => type === 'vfd' || type === 'vfd_control' || type === driveInfo(part.key)!.control;

/** A supply with three mains conductors for that symbol only, but the S8VK-WA runs on one phase too. */
function supplyFits(part: LibraryPart, type: string, layout: boolean): boolean {
  const d = omronSupply(part.key)!;
  if (layout) return type === 'power_supply';
  return type === 'power_supply' || type === 'power_supply_3p' ? type === supplyType(d) || d.series === 'WA' : false;
}

/** The coil and the contacts of an auxiliary relay, and its block in the layout. */
const relayFits = (_part: LibraryPart, type: string) => ['relay', 'relay_coil', 'contactor_no', 'contactor_nc'].includes(type);

/** Diagram symbol of a breaker with `poles` poles. */
export function breakerType(kind: 'mccb' | 'mcb', poles: number): string {
  return kind === 'mccb' && poles === 3 ? 'mccb' : `${kind}_${poles}p`;
}

let catalogues: Catalogue[] | null = null;
export function builtinCatalogues(): Catalogue[] {
  catalogues ??= [
    { title: 'Siemens S7-1200', groups: grouped(s71200Parts(), (p) => s7Module(p.key)!.group, S7_MODULES.map((m) => m.group)) },
    ...LS_CATALOGUES.map(({ kind, title }) => ({
      title,
      fits: lsFits,
      groups: grouped(lsParts().filter((p) => lsDevice(p.key)!.kind === kind), (p) => lsDevice(p.key)!.group),
    })),
    ...FUJI_ORDER.map((series) => ({
      title: `Fuji · ${FUJI_SERIES[series].name} (≤ ${series === 'AceE3' ? 37 : 55}kW)`,
      fits: driveFits,
      groups: grouped(fujiParts().filter((p) => fujiDrive(p.key)!.series === series), (p) => fujiDrive(p.key)!.group),
    })),
    ...INVT_ORDER.map((series) => ({
      title: `INVT · ${INVT_SERIES[series].name} (≤ 55kW)`,
      fits: driveFits,
      groups: grouped(invtParts().filter((p) => invtDrive(p.key)!.series === series), (p) => invtDrive(p.key)!.group),
    })),
    ...SCHNEIDER_ORDER.map((series) => ({
      title: `Schneider · ${SCHNEIDER_SERIES[series].name} (≤ ${series === 'ATV212' ? 75 : 160}kW)`,
      fits: driveFits,
      groups: grouped(schneiderParts().filter((p) => schneiderDrive(p.key)!.series === series), (p) => schneiderDrive(p.key)!.group),
    })),
    { title: `ABB · ${ABB_SERIES.ACS580.name} (≤ 200kW)`, fits: driveFits, groups: grouped(abbParts(), (p) => abbDrive(p.key)!.group) },
    { title: 'Omron · Nguồn 24VDC S8VK (2,5 … 10A)', fits: supplyFits, groups: grouped(omronParts(), (p) => omronSupply(p.key)!.group) },
    { title: 'IDEC · Rơ le trung gian RU2S, RU4S', fits: relayFits, groups: grouped(idecParts(), (p) => idecRelay(p.key)!.group) },
  ];
  return catalogues;
}

let all: LibraryPart[] | null = null;
export function builtinParts(): LibraryPart[] {
  all ??= [...s71200Parts(), ...lsParts(), ...fujiParts(), ...invtParts(), ...schneiderParts(), ...abbParts(), ...omronParts(), ...idecParts()];
  return all;
}

/**
 * Catalogues for a device of `type` (diagram symbol or layout kind): the parts of its own
 * family when there are any, the general ones otherwise. A plain box can be anything.
 * `layout`: the type is a layout kind (a supply there is of any mains).
 */
export function cataloguesFor(type: string, layout = false): Catalogue[] {
  const list = builtinCatalogues();
  if (type === 'generic' || type.startsWith('black_box')) return list;
  const own = list
    .filter((c) => c.fits)
    .map((c) => ({ ...c, groups: c.groups.map((g) => ({ ...g, parts: g.parts.filter((p) => c.fits!(p, type, layout)) })).filter((g) => g.parts.length) }))
    .filter((c) => c.groups.length);
  return own.length ? own : list.filter((c) => !c.fits);
}
