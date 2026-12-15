import { DEVICE_BY_TYPE, deviceBox } from './data/deviceLibrary';
import { isStaged } from './layoutSync';
import { mountOf } from './panelArrange';
import type { DeviceInstance, PanelSheet } from './types';

/**
 * Door cut-outs (khoét lỗ): the holes punched / laser-cut in the door for the parts mounted on it.
 * Round hole Ø d, or rectangular w × h, centred on the part.
 */
export type Cutout = { kind: 'round'; d: number } | { kind: 'rect'; w: number; h: number };

/** Ø22.5 mm: the usual hole of 22 mm lamps, push buttons, selector switches and emergency stops. */
const ROUND_22: Record<string, true> = { indicator_lamp: true, push_button: true, selector_switch: true, emergency_stop: true };

const num = (s: string) => Number(s.replace(',', '.'));

/** "Ø22,5" / "D22.5" / "22.5" → round; "68x68" / "68 × 68" → rectangle; anything else → undefined. */
export function parseCutout(text: string | undefined): Cutout | undefined {
  const t = text?.trim();
  if (!t) return undefined;
  const rect = t.match(/^(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)$/i);
  if (rect) {
    const w = num(rect[1]);
    const h = num(rect[2]);
    return w > 0 && h > 0 ? { kind: 'rect', w, h } : undefined;
  }
  const round = t.match(/^(?:Ø|ø|D|phi)?\s*(\d+(?:[.,]\d+)?)$/i);
  if (round) {
    const d = num(round[1]);
    return d > 0 ? { kind: 'round', d } : undefined;
  }
  return undefined;
}

/** "Ø22,5" or "68 × 68" (Vietnamese decimal comma). */
export function cutoutText(c: Cutout): string {
  const f = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
  return c.kind === 'round' ? `Ø${f(c.d)}` : `${f(c.w)} × ${f(c.h)}`;
}

/**
 * The hole a part needs when the user typed none: Ø22.5 for 22 mm control units; a panel meter
 * a little smaller than its front (72 → 68, 96 → 92, 48 → 45); an HMI 16 mm smaller than its
 * bezel; any other part (ticked "on the door") its own outline.
 */
export function defaultCutout(d: DeviceInstance): Cutout {
  if (ROUND_22[d.type]) return { kind: 'round', d: 22.5 };
  const def = DEVICE_BY_TYPE[d.type];
  const w = d.widthMm ?? def?.widthMm ?? 50;
  const h = d.heightMm ?? def?.heightMm ?? 50;
  if (d.type === 'meter') {
    const cut = (s: number) => (s <= 50 ? s - 3 : s - 4);
    return { kind: 'rect', w: cut(w), h: cut(h) };
  }
  if (d.type === 'hmi') return { kind: 'rect', w: Math.max(10, w - 16), h: Math.max(10, h - 16) };
  return { kind: 'rect', w, h };
}

/** The part's hole: the one typed in its properties, else its default. */
export function cutoutOf(d: DeviceInstance): Cutout {
  return parseCutout(d.cutout) ?? defaultCutout(d);
}

export interface DoorHole {
  no: number;
  device: DeviceInstance;
  tag: string;
  label: string;
  /** Centre, mm from the door's top-left corner. */
  cx: number;
  cy: number;
  /** As cut (a rectangle of a part turned 90° is turned too). */
  cut: Cutout;
}

/** Holes of the parts placed on a door (not those still waiting beside it), top to bottom, left to right. */
export function doorHoles(door: PanelSheet): DoorHole[] {
  const holes = door.devices
    .filter((d) => {
      const def = DEVICE_BY_TYPE[d.type];
      return !!def && !def.noBom && mountOf(d.type) !== 'none' && !isStaged(d, def, door);
    })
    .map((d) => {
      const b = deviceBox(d, DEVICE_BY_TYPE[d.type]);
      let cut = cutoutOf(d);
      if (cut.kind === 'rect' && d.rotation % 180 !== 0) cut = { kind: 'rect', w: cut.h, h: cut.w };
      return {
        no: 0,
        device: d,
        tag: d.tag,
        label: d.name || DEVICE_BY_TYPE[d.type].label,
        cx: Math.round(((b.x1 + b.x2) / 2) * 10) / 10,
        cy: Math.round(((b.y1 + b.y2) / 2) * 10) / 10,
        cut,
      };
    })
    .sort((a, b) => a.cy - b.cy || a.cx - b.cx);
  holes.forEach((h, i) => (h.no = i + 1));
  return holes;
}

/** Extent of a hole, mm. */
export function holeBox(h: DoorHole) {
  const hw = h.cut.kind === 'round' ? h.cut.d / 2 : h.cut.w / 2;
  const hh = h.cut.kind === 'round' ? h.cut.d / 2 : h.cut.h / 2;
  return { x1: h.cx - hw, y1: h.cy - hh, x2: h.cx + hw, y2: h.cy + hh };
}

/**
 * Chain dimensions of the cut-outs (door mm, both door edges included): round holes at their
 * centre (drilled / punched there), rectangular ones at both edges.
 */
export function holeDimensions(door: PanelSheet, holes: DoorHole[]): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const h of holes) {
    if (h.cut.kind === 'round') {
      xs.push(h.cx);
      ys.push(h.cy);
    } else {
      const b = holeBox(h);
      xs.push(b.x1, b.x2);
      ys.push(b.y1, b.y2);
    }
  }
  const chain = (v: number[], end: number) => {
    const out: number[] = [];
    for (const n of [0, ...v.map((a) => Math.round(a * 10) / 10).filter((a) => a > 0 && a < end), end].sort((a, b) => a - b)) {
      if (!out.length || n - out[out.length - 1] >= 0.5) out.push(n);
    }
    return out.length > 2 ? out : [];
  };
  return { xs: chain(xs, door.widthMm), ys: chain(ys, door.heightMm) };
}
