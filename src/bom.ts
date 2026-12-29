import type { BomRow, Project } from './types';
import { DEVICE_BY_TYPE, deviceSize } from './data/deviceLibrary';
import { findPart } from './partLibrary';
import { oneLine } from './text';

/**
 * Aggregates all panel-layout devices (the physical parts list) into BOM rows.
 * "Loại thiết bị" is the device code ("MCCB 3P 50A 16kA"), else the library label;
 * ducts and DIN rails are summed by length; drawing shapes are left out.
 */
export function computeBom(project: Project): BomRow[] {
  const groups = new Map<
    string,
    { type: string; spec: string; tags: string[]; qty: number; lengthMm: number; rack: boolean; manufacturer?: string; orderNr?: string }
  >();
  for (const panel of project.panelSheets) {
    for (const device of panel.devices) {
      const def = DEVICE_BY_TYPE[device.type];
      if (def?.noBom) continue;
      const rack = def?.body === 'duct' || def?.body === 'rail';
      const part = findPart(project, device.part);
      let type = oneLine(device.name ?? '') || part?.description || def?.label || device.type;
      let spec = oneLine(device.spec);
      let lengthMm = 0;
      if (rack && def) {
        const { widthMm, heightMm } = deviceSize(device, def);
        lengthMm = Math.max(widthMm, heightMm);
        const depth = Math.min(widthMm, heightMm);
        if (!device.name?.trim()) type = def.body === 'duct' ? `Máng điện răng lược rộng ${depth} mm` : 'Thanh DIN rail 35 mm';
      }
      const key = part ? `part__${part.key}__${spec}` : `${type}__${spec}`;
      const entry = groups.get(key);
      if (entry) {
        if (device.tag) entry.tags.push(device.tag);
        entry.qty += 1;
        entry.lengthMm += lengthMm;
      } else {
        groups.set(key, {
          type,
          spec,
          tags: device.tag ? [device.tag] : [],
          qty: 1,
          lengthMm,
          rack,
          manufacturer: part?.manufacturer,
          orderNr: part?.orderNr,
        });
      }
    }
  }
  return Array.from(groups.entries()).map(([key, g]) => ({
    id: key,
    tag: g.tags.join(', '),
    type: g.type,
    spec: g.rack ? [g.spec, `tổng dài ${g.lengthMm} mm (${g.qty} đoạn), SL tính theo thanh 2 m`].filter(Boolean).join(', ') : g.spec,
    qty: g.rack ? Math.ceil(g.lengthMm / 2000) : g.qty,
    unit: g.rack ? 'thanh' : 'cái',
    manufacturer: g.manufacturer,
    orderNr: g.orderNr,
  }));
}
