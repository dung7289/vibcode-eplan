import { v4 as uuid } from 'uuid';
import type { DeviceInstance, PanelSheet } from './types';

/**
 * Standard mounting plate frame: wiring ducts round the edge and between rows, a DIN rail
 * centred in every row (the usual layout of a panel builder). All sizes in mm.
 */
export interface RailTemplate {
  /** Number of DIN rail rows. */
  rows: number;
  /** Width of the ducts (40, 60, 80…). */
  ductW: number;
  /** Distance from the panel edge to the outer ducts. */
  margin: number;
  /** Vertical ducts down the left and right side. */
  sideDucts: boolean;
  /** Gap left between a rail end and the side duct. */
  railGap: number;
}

export const RAIL_H = 35;

/** Rows that leave about 200 mm per row (rail + room to wire it) on this panel. */
export function defaultTemplate(panel: Pick<PanelSheet, 'widthMm' | 'heightMm'>): RailTemplate {
  const margin = 20;
  const ductW = panel.widthMm >= 600 ? 60 : 40;
  const free = panel.heightMm - 2 * margin - ductW;
  return { rows: Math.max(1, Math.floor(free / 230)), ductW, margin, sideDucts: true, railGap: 10 };
}

export interface TemplatePlan {
  devices: Omit<DeviceInstance, 'id'>[];
  /** Clear height between two horizontal ducts (where the devices go). */
  bay: number;
  railLength: number;
  ducts: number;
  /** Problems to show before applying. */
  warnings: string[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function planTemplate(panel: Pick<PanelSheet, 'widthMm' | 'heightMm'>, t: RailTemplate): TemplatePlan {
  const { widthMm: W, heightMm: H } = panel;
  const m = Math.max(0, t.margin);
  const dw = Math.max(10, t.ductW);
  const rows = Math.max(1, Math.round(t.rows));
  const warnings: string[] = [];
  const devices: Omit<DeviceInstance, 'id'>[] = [];
  const base = { rotation: 0, tag: '', spec: '' };

  // side ducts, full height
  const innerX1 = t.sideDucts ? m + dw : m;
  const innerX2 = t.sideDucts ? W - m - dw : W - m;
  if (t.sideDucts) {
    for (const x of [m, W - m - dw]) devices.push({ ...base, type: 'duct_v', xMm: r1(x), yMm: r1(m), widthMm: dw, heightMm: r1(H - 2 * m) });
  }
  // rows: duct, bay with a rail in the middle, duct, bay … duct
  const bay = (H - 2 * m - (rows + 1) * dw) / rows;
  const railLength = r1(innerX2 - innerX1 - 2 * t.railGap);
  for (let i = 0; i <= rows; i++) {
    const y = m + i * (dw + bay);
    devices.push({ ...base, type: 'duct', xMm: r1(innerX1), yMm: r1(y), widthMm: r1(innerX2 - innerX1), heightMm: dw });
    if (i < rows) {
      const cy = y + dw + bay / 2;
      devices.push({ ...base, type: 'din_rail', xMm: r1(innerX1 + t.railGap), yMm: r1(cy - RAIL_H / 2), widthMm: railLength, heightMm: RAIL_H });
    }
  }
  if (bay < 90) warnings.push(`Khoảng trống giữa hai máng chỉ còn ${r1(bay)} mm: quá chật cho thiết bị (MCB cao ~90 mm, contactor ~130 mm). Giảm số hàng ray hoặc bề rộng máng.`);
  else if (bay < 130) warnings.push(`Khoảng trống giữa hai máng ${r1(bay)} mm: vừa MCB, hơi chật cho contactor lớn, PLC, nguồn.`);
  if (railLength < 100) warnings.push('Tủ quá hẹp cho thanh DIN.');
  return { devices, bay: r1(bay), railLength, ducts: rows + 1 + (t.sideDucts ? 2 : 0), warnings };
}

/** Rails and ducts already on the panel (what the template replaces when asked). */
export function isFrameDevice(d: Pick<DeviceInstance, 'type'>): boolean {
  return d.type === 'duct' || d.type === 'duct_v' || d.type === 'din_rail';
}

/** The panel's devices with the template applied: old rails/ducts removed or kept, new ones first (drawn under the devices). */
export function applyTemplate(panel: PanelSheet, t: RailTemplate, replace: boolean): DeviceInstance[] {
  const plan = planTemplate(panel, t);
  const kept = replace ? panel.devices.filter((d) => !isFrameDevice(d)) : panel.devices;
  return [...plan.devices.map((d) => ({ ...d, id: uuid() })), ...kept];
}
