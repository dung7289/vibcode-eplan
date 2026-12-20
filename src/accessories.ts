import type { AccessorySettings, Project } from './types';
import { DEVICE_BY_TYPE } from './data/deviceLibrary';
import { connectionRows } from './connections';
import { cableList, cableTotals, isMultiCore } from './reports';

/**
 * Accessory materials estimated from the drawing: wires inside the panel (by meter),
 * multi-core cables (lengths typed in the cable list), lugs, labels and DIN end stops.
 * Quantities are estimates for ordering; every row says how it was counted.
 */

export const DEFAULT_ACCESSORIES: AccessorySettings = { wireLenM: 1.5, sparePct: 10 };

export function accessorySettings(project: Project): AccessorySettings {
  return { ...DEFAULT_ACCESSORIES, ...project.accessories };
}

export type AccessoryGroup = 'wire' | 'cable' | 'lug' | 'label' | 'din';

export interface AccessoryRow {
  id: string;
  group: AccessoryGroup;
  name: string;
  unit: string;
  /** Quantity to order (rounded up). */
  qty: number;
  /** How it was counted, in words ("18 dây × 1,5 m + 10%"). */
  calc: string;
  /** The same as an Excel formula, without rounding ("=18*1.5*1.1"). */
  formula: string;
  note?: string;
}

/** Cross-section of one conductor (mm²) read from a cable type: "1x1.5mm2" → 1.5, "4x2.5mm2" → 2.5, "CVV 2x1,5" → 1.5. */
export function conductorSection(cable: string): number | undefined {
  const c = cable.replace(/,/g, '.');
  const m = /x\s*\(?\s*(\d+(?:\.\d+)?)/i.exec(c) ?? /(\d+(?:\.\d+)?)\s*mm/i.exec(c);
  const v = m ? Number(m[1]) : NaN;
  return Number.isFinite(v) && v > 0 ? v : undefined;
}

/** Conductors of a multi-core cable: "4x2.5mm2" → 4, "3x6+1x4mm2" → 4, "CVV 2x1.5" → 2. */
export function cableCores(cable: string): number {
  let n = 0;
  for (const m of cable.matchAll(/(\d+)\s*x/gi)) n += Number(m[1]);
  return n || 1;
}

const num = (v: number) => String(Math.round(v * 1000) / 1000);
const vi = (v: number) => num(v).replace('.', ',');
const lugName = (mm2: number) =>
  mm2 <= 6 ? `Đầu cos pin rỗng bọc nhựa (cos kim) ${vi(mm2)} mm²` : `Đầu cos bít đồng (SC) ${vi(mm2)} mm²`;

export function computeAccessories(project: Project): AccessoryRow[] {
  const set = accessorySettings(project);
  const k = 1 + set.sparePct / 100;
  const spareText = set.sparePct ? ` + ${vi(set.sparePct)}%` : '';
  const spareF = set.sparePct ? `*${num(k)}` : '';
  const rows: AccessoryRow[] = [];

  // Single wires inside the panel: one conductor per connection (device to device).
  const wires = new Map<string, { type: string; count: number }>();
  const lugs = new Map<number, number>();
  let markers = 0;
  for (const sheet of project.schematicSheets) {
    for (const r of connectionRows(sheet.symbols, sheet.wires)) {
      const type = r.wire.cableType.trim() || '1x1mm2';
      const mm2 = conductorSection(type);
      if (r.number) markers += 2;
      if (isMultiCore(type)) {
        // Its conductors are counted with the cable; the lugs on its ends are counted here.
        if (mm2) lugs.set(mm2, (lugs.get(mm2) ?? 0) + 2);
        continue;
      }
      const key = type.toUpperCase().replace(/\s+/g, '');
      const w = wires.get(key) ?? { type, count: 0 };
      w.count += 1;
      wires.set(key, w);
      if (mm2) lugs.set(mm2, (lugs.get(mm2) ?? 0) + 2);
    }
  }
  const byType = (a: { type: string }, b: { type: string }) => a.type.localeCompare(b.type, 'vi', { numeric: true });
  for (const w of [...wires.values()].sort(byType)) {
    rows.push({
      id: `wire:${w.type}`,
      group: 'wire',
      name: `Dây điện đơn đi trong tủ ${w.type}`,
      unit: 'm',
      qty: Math.ceil(w.count * set.wireLenM * k),
      calc: `${w.count} dây × ${vi(set.wireLenM)} m${spareText}`,
      formula: `=${w.count}*${num(set.wireLenM)}${spareF}`,
    });
  }

  // Multi-core cables: lengths typed in the cable list.
  const cables = cableList(project);
  for (const t of cableTotals(cables)) {
    rows.push({
      id: `cable:${t.type}`,
      group: 'cable',
      name: `Cáp ${t.type}`,
      unit: 'm',
      qty: Math.ceil(t.length * k),
      calc: `${t.count} sợi, tổng ${vi(t.length)} m${spareText}`,
      formula: `=${num(t.length)}${spareF}`,
      note: t.missing ? `${t.missing} sợi chưa nhập chiều dài (bảng Cáp)` : undefined,
    });
  }

  for (const [mm2, n] of [...lugs.entries()].sort((a, b) => a[0] - b[0])) {
    rows.push({
      id: `lug:${mm2}`,
      group: 'lug',
      name: lugName(mm2),
      unit: 'cái',
      qty: Math.ceil(n * k),
      calc: `${n} đầu dây${spareText}`,
      formula: `=${n}${spareF}`,
      note: 'Mỗi lõi 2 đầu',
    });
  }

  if (markers) {
    rows.push({
      id: 'label:wire',
      group: 'label',
      name: 'Ống lồng in số dây (nhãn đầu dây)',
      unit: 'cái',
      qty: Math.ceil(markers * k),
      calc: `${markers / 2} dây có số × 2 đầu${spareText}`,
      formula: `=${markers}${spareF}`,
    });
  }
  if (cables.length) {
    rows.push({
      id: 'label:cable',
      group: 'label',
      name: 'Nhãn đánh dấu cáp',
      unit: 'cái',
      qty: Math.ceil(cables.length * 2 * k),
      calc: `${cables.length} sợi cáp × 2 đầu${spareText}`,
      formula: `=${cables.length * 2}${spareF}`,
    });
  }

  // Device name plates and DIN rail end stops, from the panel layout.
  let plates = 0;
  let doorPlates = 0;
  let rails = 0;
  for (const panel of project.panelSheets) {
    for (const d of panel.devices) {
      const def = DEVICE_BY_TYPE[d.type];
      if (def?.body === 'rail') {
        rails += 1;
        continue;
      }
      if (def?.noBom || def?.body === 'duct' || !d.tag?.trim()) continue;
      if (panel.door) doorPlates += 1;
      else plates += 1;
    }
  }
  if (plates) {
    rows.push({
      id: 'label:device',
      group: 'label',
      name: 'Nhãn tên thiết bị trong tủ (decal in)',
      unit: 'cái',
      qty: Math.ceil(plates * k),
      calc: `${plates} thiết bị có mã${spareText}`,
      formula: `=${plates}${spareF}`,
    });
  }
  if (doorPlates) {
    rows.push({
      id: 'label:door',
      group: 'label',
      name: 'Nhãn mica khắc chữ mặt cửa tủ',
      unit: 'cái',
      qty: doorPlates,
      calc: `${doorPlates} thiết bị trên mặt cửa`,
      formula: `=${doorPlates}`,
    });
  }
  if (rails) {
    rows.push({
      id: 'din:stop',
      group: 'din',
      name: 'Chặn cuối thanh DIN (end stop)',
      unit: 'cái',
      qty: rails * 2,
      calc: `${rails} thanh DIN × 2`,
      formula: `=${rails}*2`,
    });
  }
  return rows;
}
