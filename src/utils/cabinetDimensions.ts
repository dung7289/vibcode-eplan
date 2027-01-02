import { v4 as uuid } from 'uuid';
import type { CadDeviceBlock, CadDocument, CadEntity, CadLayer } from '../types/cad';
import type { Project } from '../types';
import { defOf } from '../data/symbolLibrary';
import { schematicParts } from '../layoutSync';
import { findPart } from '../partLibrary';

/**
 * 2D cabinet layout: the standard cabinet drawing (enclosure, mounting plate, cable ducts,
 * DIN rails, dimensions), real sizes of the devices (mm) and the devices of the wiring
 * diagram to place on it, with automatic placement on the DIN rails.
 */

export const CAD_LAYERS: CadLayer[] = [
  { name: '0', color: '#ffffff', visible: true, locked: false, lineType: 'CONTINUOUS' },
  { name: 'CABINET', color: '#c0c0c0', visible: true, locked: false, lineType: 'CONTINUOUS' },
  { name: 'PLATE', color: '#808080', visible: true, locked: false, lineType: 'CONTINUOUS' },
  { name: 'DUCT', color: '#7f7f7f', visible: true, locked: false, lineType: 'DASHED' },
  { name: 'DIN_RAIL', color: '#00ffff', visible: true, locked: false, lineType: 'CENTER' },
  { name: 'DEVICES', color: '#00ff00', visible: true, locked: false, lineType: 'CONTINUOUS' },
  { name: 'DIMENSION', color: '#ff00ff', visible: true, locked: false, lineType: 'CONTINUOUS' },
  { name: 'TEXT', color: '#ffff00', visible: true, locked: false, lineType: 'CONTINUOUS' },
  { name: 'SCHEMATIC', color: '#bfbfbf', visible: true, locked: false, lineType: 'CONTINUOUS' },
];

const rect = (layer: string, x: number, y: number, width: number, height: number): CadEntity => ({ id: uuid(), type: 'rect', layer, x, y, width, height });

/** Standard cabinet W×H (default 600×800): enclosure, plate, ducts, 2 DIN rails, dimensions. */
export function cabinetTemplateEntities(w = 600, h = 800, ox = 0, oy = 0): CadEntity[] {
  const e: CadEntity[] = [];
  e.push(rect('CABINET', ox, oy, w, h));
  e.push(rect('PLATE', ox + 30, oy + 30, w - 60, h - 60));
  // Cable ducts 40 mm: top, bottom, middle (horizontal), left and right (vertical).
  const dx0 = ox + 50;
  const dx1 = ox + w - 50;
  const top = oy + h - 90;
  const midLo = oy + Math.round(h * 0.55);
  e.push(rect('DUCT', dx0, top, dx1 - dx0, 40));
  e.push(rect('DUCT', dx0, oy + 50, dx1 - dx0, 40));
  e.push(rect('DUCT', dx0 + 40, midLo, dx1 - dx0 - 80, 40));
  e.push(rect('DUCT', dx0, oy + 90, 40, top - (oy + 90)));
  e.push(rect('DUCT', dx1 - 40, oy + 90, 40, top - (oy + 90)));
  // DIN rails 35 mm, centred between the ducts.
  const railX = ox + 100;
  const railW = w - 200;
  const upper = (midLo + 40 + top) / 2;
  const lower = (oy + 90 + midLo) / 2;
  e.push(rect('DIN_RAIL', railX, upper - 17.5, railW, 35));
  e.push(rect('DIN_RAIL', railX, lower - 17.5, railW, 35));
  e.push({ id: uuid(), type: 'dimension', layer: 'DIMENSION', x1: ox, y1: oy + h, x2: ox + w, y2: oy + h, offset: 40 });
  e.push({ id: uuid(), type: 'dimension', layer: 'DIMENSION', x1: ox + w, y1: oy + h, x2: ox + w, y2: oy, offset: 40 });
  return e;
}

export function newCabinetDocument(name = 'Layout tủ điện'): CadDocument {
  return { name, units: 'mm', layers: CAD_LAYERS.map((l) => ({ ...l })), entities: cabinetTemplateEntities(), activeLayer: 'DEVICES' };
}

/** Make sure the layers the cabinet tools draw on exist. */
export function withCabinetLayers(doc: CadDocument): CadDocument {
  const have = new Set(doc.layers.map((l) => l.name));
  const add = CAD_LAYERS.filter((l) => !have.has(l.name)).map((l) => ({ ...l }));
  return add.length ? { ...doc, layers: [...doc.layers, ...add] } : doc;
}

export type Mount = 'din' | 'plate' | 'door';

export interface DeviceSize {
  width: number;
  height: number;
  mount: Mount;
  /** Group on the rail, left to right. */
  order: number;
  color: string;
  kind: string;
}

const C = { protect: '#3b82f6', switch: '#f59e0b', control: '#22c55e', plc: '#10b981', power: '#a855f7', drive: '#ec4899', terminal: '#9ca3af', door: '#ef4444', meter: '#eab308', other: '#64748b' };

/** Real size (mm, front view) of the device a diagram symbol type stands for. */
export function deviceSizeOf(symbolType: string, points = 1): DeviceSize {
  const s = (width: number, height: number, mount: Mount, order: number, color: string, kind: string): DeviceSize => ({ width, height, mount, order, color, kind });
  const m = /^surge_arrester_(\d)p$/.exec(symbolType);
  if (m) return s(18 * Number(m[1]), 90, 'din', 1, C.protect, 'Chống sét');
  switch (symbolType) {
    case 'mcb_1p':
      return s(18, 90, 'din', 1, C.protect, 'MCB 1P');
    case 'mcb_2p':
      return s(36, 90, 'din', 1, C.protect, 'MCB 2P');
    case 'mcb_3p':
      return s(54, 90, 'din', 1, C.protect, 'MCB 3P');
    case 'mcb_4p':
      return s(72, 90, 'din', 1, C.protect, 'MCB 4P');
    case 'fuse':
      return s(18, 90, 'din', 1, C.protect, 'Cầu chì');
    case 'mccb':
    case 'mccb_2p':
    case 'mccb_4p':
      return s(105, 161, 'plate', 0, C.protect, 'MCCB');
    case 'contactor_3p':
    case 'contactor_coil':
      return s(45, 85, 'din', 2, C.switch, 'Contactor');
    case 'thermal_relay':
    case 'thermal_nc':
      return s(45, 80, 'din', 2, C.switch, 'Rơ le nhiệt');
    case 'relay_coil':
    case 'contactor_no':
    case 'contactor_nc':
      return s(27, 78, 'din', 3, C.control, 'Rơ le trung gian');
    case 'timer_coil':
      return s(22.5, 90, 'din', 3, C.control, 'Timer');
    case 'plc_io':
    case 'plc_do':
    case 'plc_ai':
    case 'plc_ao':
    case 'plc_di':
    case 'plc_rs485':
      return s(100, 100, 'din', 4, C.plc, 'PLC');
    case 'power_supply':
    case 'power_supply_3p':
      return s(40, 90, 'din', 5, C.power, 'Nguồn 24VDC');
    case 'transformer':
      return s(100, 90, 'plate', 5, C.power, 'Biến áp');
    case 'vfd':
    case 'vfd_ehvac':
    case 'vfd_ace':
    case 'vfd_ace_e3':
    case 'vfd_gd20':
    case 'vfd_gd200a':
    case 'vfd_gd270':
    case 'vfd_atv630':
    case 'vfd_atv610':
    case 'vfd_atv212':
    case 'vfd_acs580':
    case 'vfd_control':
      return s(100, 200, 'plate', 6, C.drive, 'Biến tần');
    case 'soft_starter':
      return s(100, 200, 'plate', 6, C.drive, 'Khởi động mềm');
    case 'terminal':
    case 'terminal_block':
      return s(5.2 * Math.max(1, points), 45, 'din', 9, C.terminal, 'Cầu đấu');
    case 'push_button_no':
    case 'push_button_nc':
    case 'selector_switch':
      return s(30, 30, 'door', 7, C.door, 'Nút nhấn');
    case 'lamp':
    case 'lamp_rotating':
      return s(30, 30, 'door', 7, C.door, 'Đèn báo');
    case 'emergency_stop':
      return s(40, 40, 'door', 7, C.door, 'Dừng khẩn');
    case 'voltmeter':
    case 'ammeter':
      return s(72, 72, 'door', 8, C.meter, 'Đồng hồ');
    case 'hour_meter':
      return s(48, 48, 'door', 8, C.meter, 'Đồng hồ giờ');
    case 'current_transformer':
      return s(30, 30, 'plate', 8, C.other, 'Biến dòng');
    case 'black_box':
    case 'black_box_free':
      return s(50, 80, 'plate', 6, C.other, 'Thiết bị');
    default:
      return s(45, 80, 'din', 6, C.other, 'Thiết bị');
  }
}

/** One device of the wiring diagram, to be placed in the cabinet. */
export interface CabinetDevice {
  tag: string;
  label: string;
  specsText: string;
  symbolType: string;
  componentId: string;
  pageId: string;
  size: DeviceSize;
}

/** Rank of a symbol type for "which symbol is the device" (main contacts before coils…). */
function mainRank(type: string): number {
  const o = deviceSizeOf(type);
  if (/^(mcb|mccb|fuse|contactor_3p|thermal_relay|vfd$|soft_starter|power_supply|transformer|black_box)/.test(type)) return 0;
  if (/coil/.test(type)) return 1;
  if (/^plc/.test(type)) return 2;
  return 3 + (o.kind === 'Thiết bị' ? 1 : 0);
}

/** Devices of the wiring diagram, one per device tag (DT); terminals one per strip. */
export function schematicCabinetDevices(project: Project): CabinetDevice[] {
  const parts = schematicParts(project.schematicSheets);
  const first = new Map<string, { type: string; componentId: string; pageId: string; rank: number }>();
  const stripCount = new Map<string, number>();
  for (const sheet of project.schematicSheets) {
    for (const sym of sheet.symbols) {
      const tag = sym.tag?.trim();
      const def = defOf(sym);
      if (!tag || !def || !parts.has(tag)) continue;
      if (def.autoNumberSpec) stripCount.set(tag, (stripCount.get(tag) ?? 0) + 1);
      const rank = def.autoNumberSpec ? 0 : mainRank(def.type);
      const cur = first.get(tag);
      if (!cur || rank < cur.rank) first.set(tag, { type: def.autoNumberSpec ? 'terminal' : def.type, componentId: sym.id, pageId: sheet.id, rank });
    }
  }
  const out: CabinetDevice[] = [];
  for (const [tag, p] of parts) {
    const f = first.get(tag);
    if (!f) continue;
    const size = { ...deviceSizeOf(f.type, stripCount.get(tag) ?? 1) };
    // A manufacturer part knows its real size.
    const part = findPart(project, p.part);
    if (part?.widthMm && part?.heightMm) {
      size.width = part.widthMm;
      size.height = part.heightMm;
    }
    out.push({ tag, label: p.name, specsText: p.spec, symbolType: f.type, componentId: f.componentId, pageId: f.pageId, size });
  }
  return out.sort((a, b) => a.size.order - b.size.order || a.tag.localeCompare(b.tag, undefined, { numeric: true }));
}

export function deviceBlockFor(d: CabinetDevice, x: number, y: number, layer = 'DEVICES'): CadDeviceBlock {
  return {
    id: uuid(),
    type: 'device_block',
    layer,
    componentId: d.componentId,
    pageId: d.pageId,
    deviceTag: d.tag,
    symbolType: d.symbolType,
    label: d.label,
    specsText: d.specsText || undefined,
    x,
    y,
    width: d.size.width,
    height: d.size.height,
    rotation: 0,
    categoryColor: d.size.color,
  };
}

/**
 * Put the devices not yet placed on the DIN rails of the drawing (rects of layer DIN_RAIL),
 * top rail first, left to right with a 2 mm gap, centred on the rail.
 * Returns the new blocks and the tags that did not fit.
 */
export function autoArrangeOnDin(doc: CadDocument, devices: CabinetDevice[], gap = 2): { blocks: CadDeviceBlock[]; notFit: string[]; rails: number } {
  const placed = new Set(doc.entities.filter((e): e is CadDeviceBlock => e.type === 'device_block').map((e) => e.deviceTag));
  const rails = doc.entities
    .filter((e) => e.type === 'rect' && e.layer.toUpperCase() === 'DIN_RAIL' && !(e.rotation ?? 0))
    .map((e) => e as Extract<CadEntity, { type: 'rect' }>)
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const todo = devices.filter((d) => !placed.has(d.tag) && d.size.mount === 'din');
  const blocks: CadDeviceBlock[] = [];
  const notFit: string[] = [];
  // Already placed blocks on a rail take their room.
  const cursor = rails.map((r) => {
    let x = r.x + 5;
    for (const e of doc.entities) {
      if (e.type !== 'device_block') continue;
      const cy = e.y + e.height / 2;
      if (cy >= r.y && cy <= r.y + r.height && e.x + e.width > x && e.x < r.x + r.width) x = Math.max(x, e.x + e.width + gap);
    }
    return x;
  });
  let ri = 0;
  for (const d of todo) {
    let done = false;
    for (let k = ri; k < rails.length; k++) {
      const r = rails[k];
      if (cursor[k] + d.size.width <= r.x + r.width - 5 + 1e-6) {
        blocks.push(deviceBlockFor(d, Math.round(cursor[k] * 10) / 10, r.y + r.height / 2 - d.size.height / 2));
        cursor[k] += d.size.width + gap;
        ri = k;
        done = true;
        break;
      }
    }
    if (!done) notFit.push(d.tag);
  }
  return { blocks, notFit, rails: rails.length };
}
