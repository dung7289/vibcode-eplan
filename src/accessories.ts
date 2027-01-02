import type { AccessorySettings, Project } from './types';
import { DEVICE_BY_TYPE } from './data/deviceLibrary';
import { idecRelay } from './data/idecParts';
import { connectionRows } from './connections';
import { computePowerLugs, ferrule, orderQty } from './lugs';
import { cableList, cableTotals, connectionParallel, isMultiCore } from './reports';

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

/** Cross-section of one conductor (mm²) read from a cable type: "1x1.5mm2" → 1.5, "4x2.5mm2" → 2.5, "CVV 2x1,5" → 1.5, "2x(1x120)mm2" → 120. */
export function conductorSection(cable: string): number | undefined {
  const c = cable.replace(/,/g, '.');
  const m = /x\s*\(?\s*M?(\d+(?:\.\d+)?)(?![\d.]|\s*x)/i.exec(c) ?? /(\d+(?:\.\d+)?)\s*mm/i.exec(c);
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

export function computeAccessories(project: Project): AccessoryRow[] {
  const set = accessorySettings(project);
  const k = 1 + set.sparePct / 100;
  const spareText = set.sparePct ? ` + ${vi(set.sparePct)}%` : '';
  const spareF = set.sparePct ? `*${num(k)}` : '';
  const rows: AccessoryRow[] = [];

  // Single wires inside the panel: one conductor per connection (device to device).
  const wires = new Map<string, { type: string; count: number; parallel: Set<string> }>();
  // Lugs by code: power circuits by conductor and terminal (lugs.ts), the other wires ferrules.
  const lugs = new Map<string, { name: string; mm2: number; control: number; power: number }>();
  const addLug = ({ code, name, mm2 }: { code: string; name: string; mm2: number }, what: 'control' | 'power', n: number) => {
    const l = lugs.get(code) ?? { name, mm2, control: 0, power: 0 };
    l[what] += n;
    lugs.set(code, l);
  };
  const controlLug = (mm2: number, n: number) => addLug(ferrule(mm2), 'control', 2 * n);
  const power = computePowerLugs(project);
  let markers = 0;
  for (const sheet of project.schematicSheets) {
    const conns = connectionRows(sheet.symbols, sheet.wires);
    const parallel = connectionParallel(sheet.symbols, conns);
    for (const [i, r] of conns.entries()) {
      const counted = power.handled.has(`${sheet.id}:${i}`);
      const { n, one } = parallel(r);
      const type = one || '1x1mm2';
      const mm2 = conductorSection(type);
      if (r.number) markers += 2 * n;
      if (isMultiCore(type)) {
        // Its conductors are counted with the cable; the lugs on its ends are counted here.
        if (mm2 && !counted) controlLug(mm2, n);
        continue;
      }
      const key = type.toUpperCase().replace(/\s+/g, '');
      const w = wires.get(key) ?? { type, count: 0, parallel: new Set<string>() };
      w.count += n;
      if (n > 1) w.parallel.add(r.wire.cableType.trim());
      wires.set(key, w);
      if (mm2 && !counted) controlLug(mm2, n);
    }
  }
  const byType = (a: { type: string }, b: { type: string }) => a.type.localeCompare(b.type, 'vi', { numeric: true });
  for (const w of [...wires.values()].sort(byType)) {
    rows.push({
      id: `wire:${w.type}`,
      group: 'wire',
      name: `Dây điện đơn đi trong tủ ${w.type}`,
      unit: 'm',
      qty: orderQty(w.count * set.wireLenM, k),
      calc: `${w.count} dây × ${vi(set.wireLenM)} m${spareText}`,
      formula: `=${w.count}*${num(set.wireLenM)}${spareF}`,
      note: w.parallel.size ? `Đã nhân số dây đi song song: ${[...w.parallel].join('; ')}` : undefined,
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
      qty: orderQty(t.length, k),
      calc: `${t.count} sợi, tổng ${vi(t.length)} m${spareText}`,
      formula: `=${num(t.length)}${spareF}`,
      note: t.missing ? `${t.missing} sợi chưa nhập chiều dài (bảng Cáp)` : undefined,
    });
  }

  for (const r of power.rows) addLug(r, 'power', r.qty);
  // Ferrules by section first, then the other lugs in the order of the power table.
  const other = power.rows.filter((r) => r.kind !== 'ferrule').map((r) => r.code);
  const rank = [...lugs].sort(([a, x], [b, y]) => other.indexOf(a) - other.indexOf(b) || x.mm2 - y.mm2);
  for (const [code, l] of rank) {
    const n = l.control + l.power;
    rows.push({
      id: `lug:${code}`,
      group: 'lug',
      name: l.name,
      unit: 'cái',
      qty: orderQty(n, k),
      calc: `${n} đầu dây${spareText}`,
      formula: `=${n}${spareF}`,
      note: !l.power ? 'Mỗi lõi 2 đầu' : l.control ? `Trong đó ${l.power} đầu động lực` : 'Mạch động lực, xem bảng Đầu cos',
    });
  }

  if (markers) {
    rows.push({
      id: 'label:wire',
      group: 'label',
      name: 'Ống lồng in số dây (nhãn đầu dây)',
      unit: 'cái',
      qty: orderQty(markers, k),
      calc: `${markers / 2} dây có số × 2 đầu${spareText}`,
      formula: `=${markers}${spareF}`,
    });
  }
  const cableCount = cables.reduce((n, r) => n + r.count, 0);
  if (cableCount) {
    rows.push({
      id: 'label:cable',
      group: 'label',
      name: 'Nhãn đánh dấu cáp',
      unit: 'cái',
      qty: orderQty(cableCount * 2, k),
      calc: `${cableCount} sợi cáp × 2 đầu${spareText}`,
      formula: `=${cableCount * 2}${spareF}`,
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
      qty: orderQty(plates, k),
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
  // Plug-in relays are ordered without the socket; one relay per tag, in the diagram and the layout.
  const sockets = new Map<string, { relay: string; tags: Set<string> }>();
  for (const s of [...project.schematicSheets.flatMap((sh) => sh.symbols), ...project.panelSheets.flatMap((p) => p.devices)]) {
    const relay = idecRelay(s.part);
    if (!relay) continue;
    const e = sockets.get(relay.socket) ?? { relay: relay.base, tags: new Set<string>() };
    e.tags.add(s.tag?.trim().toUpperCase() || s.id);
    sockets.set(relay.socket, e);
  }
  for (const [socket, { relay, tags }] of [...sockets].sort(([a], [b]) => a.localeCompare(b))) {
    rows.push({
      id: `socket:${socket}`,
      group: 'din',
      name: `Đế rơ le IDEC ${socket} gắn ray DIN`,
      unit: 'cái',
      qty: tags.size,
      calc: `${tags.size} rơ le ${relay}`,
      formula: `=${tags.size}`,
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
