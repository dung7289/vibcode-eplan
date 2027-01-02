import { deviceMount, mountOf } from './panelArrange';
import { v4 as uuid } from 'uuid';
import type { DeviceDef, DeviceInstance, PanelSheet, Project, SchematicSheet, SymbolDef } from './types';
import { defOf } from './data/symbolLibrary';
import { terminalDevice } from './blackBox';
import { DEVICE_BY_TYPE, deviceBox } from './data/deviceLibrary';
import { findPart, partDeviceType } from './partLibrary';
import { oneLine } from './text';

/**
 * Wiring diagram → panel layout (EPLAN "device navigator"): every device drawn in the
 * diagram (one per device tag, DT) gets one part in the panel layout, so none is forgotten.
 * New parts wait to the right of the panel ("khu chờ bố trí") until they are dragged in.
 */

/** Layout part for a schematic symbol type, and how much that symbol says about the device (1 = main). */
const PART: Record<string, [device: string, rank: number]> = {
  mccb: ['mccb_small', 1],
  mccb_2p: ['mccb_small', 1],
  mccb_4p: ['mccb_small', 1],
  mcb_4p: ['mcb', 1],
  mcb_3p: ['mcb', 1],
  mcb_2p: ['mcb', 1],
  mcb_1p: ['mcb', 1],
  fuse: ['fuse_holder', 2],
  surge_arrester_1p: ['surge_arrester', 2],
  surge_arrester_2p: ['surge_arrester', 2],
  surge_arrester_3p: ['surge_arrester', 2],
  surge_arrester_4p: ['surge_arrester', 2],
  contactor_3p: ['contactor_small', 1],
  // The contactor coil is the contactor even where its main contacts are not drawn.
  contactor_coil: ['contactor_small', 2],
  relay_coil: ['relay', 2],
  timer_coil: ['relay', 2],
  contactor_no: ['relay', 6],
  contactor_nc: ['relay', 6],
  thermal_relay: ['thermal_relay', 1],
  thermal_nc: ['thermal_relay', 6],
  push_button_no: ['push_button', 3],
  push_button_nc: ['push_button', 3],
  emergency_stop: ['emergency_stop', 3],
  selector_switch: ['selector_switch', 3],
  lamp: ['indicator_lamp', 3],
  lamp_rotating: ['indicator_lamp', 3],
  hour_meter: ['meter', 3],
  voltmeter: ['meter', 3],
  ammeter: ['meter', 3],
  current_transformer: ['current_transformer', 3],
  transformer: ['transformer', 1],
  power_supply: ['power_supply', 1],
  power_supply_3p: ['power_supply', 1],
  vfd: ['vfd', 1],
  vfd_ehvac: ['vfd', 5],
  vfd_ace: ['vfd', 5],
  vfd_ace_e3: ['vfd', 5],
  vfd_gd20: ['vfd', 5],
  vfd_gd200a: ['vfd', 5],
  vfd_gd270: ['vfd', 5],
  vfd_atv630: ['vfd', 5],
  vfd_atv610: ['vfd', 5],
  vfd_atv212: ['vfd', 5],
  vfd_acs580: ['vfd', 5],
  vfd_control: ['vfd', 5],
  soft_starter: ['soft_starter', 1],
  black_box: ['generic', 1],
  black_box_free: ['generic', 1],
  plc_io: ['plc', 4],
  plc_do: ['plc', 4],
  plc_ai: ['plc', 4],
};

/** Field devices drawn in the diagram but mounted outside the panel. */
const OUTSIDE = new Set(['motor', 'motor_1p', 'flow_switch_no', 'thermal_switch_nc']);

/** Spec texts that are not ratings: PLC addresses, placeholders. */
const SPEC_IGNORED = new Set(['plc_io', 'plc_do', 'plc_ai']);
const PLACEHOLDER = 'TÊN THIẾT BỊ';

/** Name of the device kind, used when the specs do not already start with it. */
function baseName(main: SymbolDef, device: string, types: Set<string>): string {
  if (device === 'contactor_small') return 'Contactor 3P';
  if (device === 'relay') return types.has('timer_coil') ? 'Rơ le thời gian' : 'Rơ le trung gian';
  if (device === 'thermal_relay') return 'Rơ le nhiệt';
  if (device === 'plc') return 'PLC';
  if (device === 'power_supply') return 'Bộ nguồn';
  return main.label.replace(/\s*\(.*?\)\s*/g, ' ').trim();
}

export interface LayoutPart {
  tag: string;
  type: string;
  /** Device code for the BOM: "MCCB 3P 50A 16kA". */
  name: string;
  /** Ratings and texts: "50A, 16kA", "CHẠY". */
  spec: string;
  /** Manufacturer part given to the device in the diagram (LibraryPart.key). */
  part?: string;
}

/** One layout part per device tag of the wiring diagram (terminals: one per strip). */
export function schematicParts(sheets: SchematicSheet[]): Map<string, LayoutPart> {
  type Entry = { type: string; spec: string; def: SymbolDef; rank: number; part?: string };
  const byTag = new Map<string, Entry[]>();
  const strips = new Map<string, Set<string>>();
  for (const sheet of sheets) {
    for (const sym of sheet.symbols) {
      const def = defOf(sym);
      const tag = sym.tag?.trim();
      if (!def || !tag || def.potential || def.connection || OUTSIDE.has(def.type)) continue;
      // Connection points of a black box are part of that device, not a terminal strip.
      if (def.devicePoint || terminalDevice(sheet.symbols, sym)) continue;
      if (def.autoNumberSpec) {
        const set = strips.get(tag) ?? new Set<string>();
        if (sym.spec?.trim()) set.add(sym.spec.trim());
        strips.set(tag, set);
        continue;
      }
      if (!def.tagPrefix) continue;
      const [, rank] = PART[def.type] ?? ['generic', 8];
      const list = byTag.get(tag) ?? [];
      list.push({ type: def.type, spec: oneLine(sym.spec ?? ''), def, rank, part: sym.part });
      byTag.set(tag, list);
    }
  }

  const parts = new Map<string, LayoutPart>();
  for (const [tag, list] of byTag) {
    const sorted = [...list].sort((a, b) => a.rank - b.rank);
    const main = sorted[0];
    const device = PART[main.type]?.[0] ?? 'generic';
    const types = new Set(list.map((e) => e.type));
    let base = baseName(main.def, device, types);
    const specs: string[] = [];
    for (const e of sorted) {
      if (!e.spec || e.spec === PLACEHOLDER || SPEC_IGNORED.has(e.type) || specs.includes(e.spec)) continue;
      specs.push(e.spec);
    }
    // A black box is named by its spec ("Biến tần ABB ACS580").
    if ((main.type === 'black_box' || main.type === 'black_box_free') && specs.length) base = specs.shift()!;
    const ratings = specs.filter((t) => /\d/.test(t));
    const texts = specs.filter((t) => !/\d/.test(t));
    const firstWord = base.split(' ')[0].toLowerCase();
    let name = base;
    let rest = ratings;
    if (ratings.length && ratings[0].toLowerCase().startsWith(firstWord)) {
      name = ratings[0];
      rest = ratings.slice(1);
    }
    if (rest.length) name = `${name} ${rest.join(' ')}`;
    // Thông số: the ratings without the kind ("MCCB 3P 50A 16kA" → "3P, 50A, 16kA"), then the texts.
    const baseWords = new Set(base.toLowerCase().split(' '));
    const ratingWords = name
      .split(/\s+/)
      .filter((w) => /\d/.test(w) && !baseWords.has(w.toLowerCase()));
    const part = sorted.find((e) => e.part)?.part;
    parts.set(tag, { tag, type: device, name, spec: [...ratingWords, ...texts].join(', '), part });
  }
  for (const [tag, numbers] of strips) {
    const nums = [...numbers].map(Number).filter((n) => Number.isFinite(n));
    const range = nums.length ? ` (${Math.min(...nums)}–${Math.max(...nums)})` : '';
    parts.set(tag, { tag, type: 'terminal_block', name: 'Dãy cầu đấu', spec: `${numbers.size} điểm${range}` });
  }
  return parts;
}

export function schematicTags(sheets: SchematicSheet[]): Set<string> {
  return new Set(schematicParts(sheets).keys());
}

/** Part lies wholly outside the panel (still waiting in the staging area). */
export function isStaged(d: DeviceInstance, def: DeviceDef, panel: PanelSheet): boolean {
  const b = deviceBox(d, def);
  return b.x1 >= panel.widthMm || b.y1 >= panel.heightMm || b.x2 <= 0 || b.y2 <= 0;
}

/** Tags renamed in the diagram (same symbol, new tag), old → new. */
function renamedTags(prev: Project | undefined, next: Project): Map<string, string> {
  const renames = new Map<string, string>();
  if (!prev) return renames;
  const before = new Map<string, string>();
  for (const sh of prev.schematicSheets) for (const s of sh.symbols) before.set(s.id, s.tag);
  for (const sh of next.schematicSheets) {
    for (const s of sh.symbols) {
      const old = before.get(s.id);
      if (old && s.tag && old !== s.tag) renames.set(old, s.tag);
    }
  }
  return renames;
}

const STAGING_GAP = 80;
const STAGING_WIDTH = 520;

/**
 * Brings the panel layout in line with the wiring diagram: renames parts whose tag was
 * renamed, refreshes names/specs (unless typed by hand) and adds missing parts to the
 * staging area of `panelId`. Never deletes. Returns `project` itself when nothing changes.
 */
export function syncLayout(project: Project, prev: Project | undefined, panelId: string): Project {
  if (project.layoutSync === false || !project.panelSheets.length) return project;
  const parts = schematicParts(project.schematicSheets);
  // A manufacturer part sets the kind, the size and the name of the layout part.
  const sizeOf = new Map<string, { widthMm?: number; heightMm?: number }>();
  for (const p of parts.values()) {
    const lib = findPart(project, p.part);
    if (!lib) {
      p.part = undefined;
      continue;
    }
    p.type = partDeviceType(lib);
    p.name = lib.description || lib.orderNr;
    if (p.spec === p.name) p.spec = '';
    sizeOf.set(p.tag, { widthMm: lib.widthMm, heightMm: lib.heightMm });
  }
  const ignored = new Set(project.layoutIgnore ?? []);
  const renames = renamedTags(prev, project);
  let changed = false;

  const used = new Set(project.panelSheets.flatMap((p) => p.devices.map((d) => d.tag)));
  const willRename = (tag: string) => {
    const to = renames.get(tag);
    return !!to && !parts.has(tag) && !used.has(to);
  };
  let panelSheets = project.panelSheets.map((panel) => {
    let touched = false;
    // A part that only waited in the staging area, untouched, goes when its tag leaves the diagram.
    const kept = panel.devices.filter((d) => {
      const def = DEVICE_BY_TYPE[d.type];
      const drop = d.fromSchematic && !d.manual && def && !parts.has(d.tag) && !willRename(d.tag) && isStaged(d, def, panel);
      if (drop) touched = true;
      return !drop;
    });
    const devices = kept.map((d) => {
      if (!d.fromSchematic) return d;
      let next = d;
      if (willRename(d.tag)) next = { ...next, tag: renames.get(d.tag)! };
      const part = parts.get(next.tag);
      if (part && !next.manual && (next.name !== part.name || next.spec !== part.spec)) {
        next = { ...next, name: part.name, spec: part.spec };
      }
      if (part?.part && next.part !== part.part) {
        const size = sizeOf.get(part.tag);
        next = {
          ...next,
          part: part.part,
          type: part.type,
          widthMm: size?.widthMm ?? next.widthMm,
          heightMm: size?.heightMm ?? next.heightMm,
        };
      }
      if (next !== d) touched = true;
      return next;
    });
    if (!touched) return panel;
    changed = true;
    return { ...panel, devices };
  });

  const have = new Set(panelSheets.flatMap((p) => p.devices.map((d) => d.tag)));
  const missing = [...parts.values()].filter((p) => !have.has(p.tag) && !ignored.has(p.tag) && DEVICE_BY_TYPE[p.type]);
  if (missing.length) {
    changed = true;
    // Plate parts wait beside the mounting plate; door parts (lamps, buttons, meters…) beside its door, made if needed.
    const active = panelSheets.find((p) => p.id === panelId) ?? panelSheets[0];
    const plate = (active.door ? panelSheets.find((p) => p.id === active.ofPanel) : active) ?? panelSheets.find((p) => !p.door) ?? active;
    const toDoor = missing.filter((m) => mountOf(m.type) === 'door');
    const toPlate = missing.filter((m) => mountOf(m.type) !== 'door');
    let door = panelSheets.find((p) => p.door && p.ofPanel === plate.id);
    if (!door && toDoor.length) {
      door = newDoorOf(plate);
      const at = panelSheets.indexOf(plate) + 1;
      panelSheets = [...panelSheets.slice(0, at), door, ...panelSheets.slice(at)];
    }
    const addedTo = new Map<string, DeviceInstance[]>();
    for (const [target, group] of [
      [plate, toPlate],
      [door, toDoor],
    ] as const) {
      if (!target || !group.length) continue;
      const sorted = [...group].sort((a, b) => a.tag.localeCompare(b.tag, undefined, { numeric: true }));
      const spots = stagingSpots(
        target,
        sorted.map((part) => {
          const size = sizeOf.get(part.tag);
          return { w: size?.widthMm ?? DEVICE_BY_TYPE[part.type].widthMm, h: size?.heightMm ?? DEVICE_BY_TYPE[part.type].heightMm };
        }),
      );
      addedTo.set(
        target.id,
        sorted.map((part, i) => ({
          id: uuid(),
          type: part.type,
          xMm: spots[i].x,
          yMm: spots[i].y,
          rotation: 0,
          tag: part.tag,
          name: part.name,
          spec: part.spec,
          fromSchematic: true,
          ...(part.part ? { part: part.part, widthMm: spots[i].w, heightMm: spots[i].h } : {}),
        })),
      );
    }
    panelSheets = panelSheets.map((p) => (addedTo.has(p.id) ? { ...p, devices: [...p.devices, ...addedTo.get(p.id)!] } : p));
  }

  return changed ? { ...project, panelSheets } : project;
}

/** A new door sheet for panel `plate`: same size, right after it. */
export function newDoorOf(plate: PanelSheet): PanelSheet {
  return { id: uuid(), name: `${plate.name} - Mặt cửa`, widthMm: plate.widthMm, heightMm: plate.heightMm, devices: [], door: true, ofPanel: plate.id };
}

/** Free spots in the staging area right of `target` for parts of these sizes, row by row, left to right. */
export function stagingSpots(target: PanelSheet, sizes: { w: number; h: number }[]): { x: number; y: number; w: number; h: number }[] {
  const x0 = target.widthMm + STAGING_GAP;
  const Y0 = 40;
  const GX = 25; // gap beside a part
  const GY = 45; // gap under a part (its labels need ~35 mm)
  // Boxes already taken in the staging area.
  const taken = target.devices
    .filter((d) => DEVICE_BY_TYPE[d.type])
    .map((d) => deviceBox(d, DEVICE_BY_TYPE[d.type]))
    .filter((b) => b.x2 > target.widthMm);
  // Spots on a 10 mm grid from the staging area's top-left corner.
  const snapX = (x: number) => x0 + Math.max(0, Math.ceil((x - x0) / 10 - 1e-9) * 10);
  const snapY = (y: number) => Y0 + Math.max(0, Math.ceil((y - Y0) / 10 - 1e-9) * 10);
  return sizes.map(({ w, h }) => {
    const xMax = x0 + Math.max(STAGING_WIDTH, w) - w;
    // The highest free spot sits at the top, or just under a part; the leftmost one in that
    // row at the left edge, or just right of a part. Trying only those (not every 10 mm)
    // keeps this fast with hundreds of parts waiting.
    const ys = [...new Set([Y0, ...taken.map((b) => snapY(b.y2 + GY))])].sort((a, b) => a - b);
    let spot: { x: number; y: number } | null = null;
    for (const y of ys) {
      const row = taken.filter((b) => !(y + h + GY <= b.y1 || b.y2 + GY <= y));
      const xs = [...new Set([x0, ...row.map((b) => snapX(b.x2 + GX))])].filter((x) => x <= xMax).sort((a, b) => a - b);
      const x = xs.find((x) => row.every((b) => x + w + GX <= b.x1 || b.x2 + GX <= x));
      if (x !== undefined) {
        spot = { x, y };
        break;
      }
    }
    // (always found: below every part there is room)
    const { x, y } = spot ?? { x: x0, y: Y0 };
    taken.push({ x1: x, y1: y, x2: x + w, y2: y + h });
    return { x, y, w, h };
  });
}

/**
 * Moves the devices `ids` that sit on the wrong sheet for their mounting (door part on the plate,
 * plate part on the door) to the staging area of the right one, making the door if needed.
 * Returns `sheets` itself when nothing moves.
 */
export function moveToMount(sheets: PanelSheet[], ids: Set<string>): PanelSheet[] {
  let out = sheets;
  for (const sheet of sheets) {
    const wrong = sheet.devices.filter((d) => {
      if (!ids.has(d.id) || !DEVICE_BY_TYPE[d.type]) return false;
      const m = deviceMount(d);
      return m !== 'none' && (m === 'door') !== !!sheet.door;
    });
    if (!wrong.length) continue;
    const plate = sheet.door ? out.find((p) => p.id === sheet.ofPanel) : out.find((p) => p.id === sheet.id);
    if (!plate) continue;
    let target = sheet.door ? plate : out.find((p) => p.door && p.ofPanel === plate.id);
    if (!target) {
      target = newDoorOf(plate);
      const at = out.indexOf(plate) + 1;
      out = [...out.slice(0, at), target, ...out.slice(at)];
    }
    const current = out.find((p) => p.id === target!.id)!;
    const spots = stagingSpots(
      current,
      wrong.map((d) => {
        const b = deviceBox(d, DEVICE_BY_TYPE[d.type]);
        return { w: b.x2 - b.x1, h: b.y2 - b.y1 };
      }),
    );
    const moved = wrong.map((d, i) => {
      // the box may be rotated: put its top-left corner on the spot
      const b = deviceBox(d, DEVICE_BY_TYPE[d.type]);
      return { ...d, xMm: d.xMm + spots[i].x - b.x1, yMm: d.yMm + spots[i].y - b.y1 };
    });
    const gone = new Set(wrong.map((d) => d.id));
    out = out.map((p) =>
      p.id === sheet.id
        ? { ...p, devices: p.devices.filter((d) => !gone.has(d.id)) }
        : p.id === current.id
          ? { ...p, devices: [...p.devices, ...moved] }
          : p,
    );
  }
  return out;
}
