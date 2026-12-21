// Multi-section cabinet (tủ ghép nhiều khoang): one layout page holding several enclosures
// side by side. Panel coordinates stay as they are (0 = left edge of the first section);
// a section is the strip [x, x + widthMm) of the panel. Devices belong to the section their
// centre lies in, so moving a device across a wall moves it to the next section.
import { v4 as uuid } from 'uuid';
import { DEVICE_BY_TYPE, deviceBox } from './data/deviceLibrary';
import type { DeviceInstance, PanelSection, PanelSheet } from './types';

export interface PlacedSection extends PanelSection {
  /** Left edge, panel mm. */
  x: number;
}

/** The sections of a panel with their left edges; empty for a one-section cabinet. */
export function panelSections(panel: Pick<PanelSheet, 'sections'>): PlacedSection[] {
  const out: PlacedSection[] = [];
  let x = 0;
  for (const s of panel.sections ?? []) {
    out.push({ ...s, x });
    x += s.widthMm;
  }
  return out.length > 1 ? out : [];
}

/** The section (of a multi-section cabinet) at panel x, mm. */
export function sectionAt(panel: Pick<PanelSheet, 'sections'>, xMm: number): PlacedSection | undefined {
  const list = panelSections(panel);
  if (!list.length) return undefined;
  return list.find((s) => xMm < s.x + s.widthMm) ?? list[list.length - 1];
}

/** Section a placed device sits in, by its centre (none for a device in the staging area). */
export function deviceSectionOf(panel: Pick<PanelSheet, 'sections' | 'widthMm' | 'heightMm'>, d: DeviceInstance): PlacedSection | undefined {
  const def = DEVICE_BY_TYPE[d.type];
  if (!def) return undefined;
  const b = deviceBox(d, def);
  if (b.x1 >= panel.widthMm || b.y1 >= panel.heightMm || b.x2 <= 0 || b.y2 <= 0) return undefined;
  return sectionAt(panel, (b.x1 + b.x2) / 2);
}

/** Next free section name: +A1, +A2 … */
export function nextSectionName(sections: PanelSection[]): string {
  const used = new Set(sections.map((s) => s.name.trim().toUpperCase()));
  let n = 1;
  while (used.has(`+A${n}`)) n++;
  return `+A${n}`;
}

/**
 * Splits a one-section cabinet into sections: the current cabinet becomes the first section
 * and a new one of `widthMm` is added on its right.
 */
export function addSection(panel: PanelSheet, widthMm = 600): PanelSection[] {
  const now: PanelSection[] = panel.sections?.length ? panel.sections : [{ id: uuid(), name: '+A1', widthMm: panel.widthMm }];
  return [...now, { id: uuid(), name: nextSectionName(now), widthMm }];
}

/**
 * New section list for a panel: the panel width follows, and devices right of a section that
 * grew or shrank (or was removed) move with their section, and the staging area with the right
 * wall. Devices of a removed section stay where they are (the caller only removes empty ones).
 */
export function applySections(panel: PanelSheet, next: PanelSection[]): PanelSheet {
  const before = panelSections(panel);
  const sections = next.length > 1 ? next : undefined;
  const widthMm = next.length ? next.reduce((w, s) => w + s.widthMm, 0) : panel.widthMm;
  // left edge of every section, old and new, by id
  const oldX = new Map(before.map((s) => [s.id, s.x]));
  const newX = new Map<string, number>();
  let x = 0;
  for (const s of next) {
    newX.set(s.id, x);
    x += s.widthMm;
  }
  const shift = (d: DeviceInstance): number => {
    const def = DEVICE_BY_TYPE[d.type];
    if (!def) return 0;
    // the staging area right of the panel moves out with the right wall, so nothing lands inside
    if (deviceBox(d, def).x1 >= panel.widthMm) return widthMm - panel.widthMm;
    const sec = deviceSectionOf(panel, d);
    const to = sec && newX.get(sec.id);
    return sec && to !== undefined ? to - oldX.get(sec.id)! : 0;
  };
  return {
    ...panel,
    widthMm,
    sections,
    devices: panel.devices.map((d) => {
      const dx = shift(d);
      return dx ? { ...d, xMm: d.xMm + dx } : d;
    }),
  };
}
