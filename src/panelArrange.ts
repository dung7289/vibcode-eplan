import { DEVICE_BY_TYPE, deviceBox, deviceSize } from './data/deviceLibrary';
import { isS7Board, s7Module } from './data/s71200Parts';
import { boardSpot, hostCpu } from './s7Boards';
import type { DeviceInstance, PanelSheet } from './types';

/**
 * Panel layout helpers: auto-arrange devices on the DIN rails (like the CAD module) and
 * stacking order (later in the devices array = drawn on top).
 */

/** Order along a rail for DIN-mounted device types; types not listed do not go on a rail. */
const DIN_ORDER: Record<string, number> = {
  mcb: 1,
  contactor_small: 2,
  contactor_large: 2,
  thermal_relay: 3,
  relay: 4,
  generic: 5,
  plc: 6,
  power_supply: 7,
  terminal_block: 8,
  fuse_holder: 1,
  surge_arrester: 1,
};

/** Door parts by kind, in the order the door rows are laid out (top first). */
const DOOR_ORDER: Record<string, number> = {
  hmi: 0,
  meter: 1,
  indicator_lamp: 2,
  push_button: 3,
  selector_switch: 4,
  emergency_stop: 5,
};

export type Mount = 'din' | 'plate' | 'door' | 'none';

/** Where a device type is mounted: on a DIN rail, straight on the plate, on the door, or not a device. */
export function mountOf(type: string): Mount {
  if (type in DIN_ORDER) return 'din';
  if (type in DOOR_ORDER) return 'door';
  const body = DEVICE_BY_TYPE[type]?.body;
  if (body || !DEVICE_BY_TYPE[type]) return 'none';
  return 'plate';
}

/** Mounting of one device: its kind's, unless the user ticked / unticked "on the door". */
export function deviceMount(d: Pick<DeviceInstance, 'type' | 'onDoor'>): Mount {
  const m = mountOf(d.type);
  if (m === 'none' || d.onDoor === undefined) return m;
  if (d.onDoor) return 'door';
  return m === 'door' ? 'plate' : m;
}

const tagCompare = (a: string, b: string) => a.localeCompare(b, 'vi', { numeric: true });

export interface ArrangeResult {
  devices: DeviceInstance[];
  placed: number;
  /** DIN devices with no room left on the rails. */
  notFit: string[];
  /** Plate / door devices left where they are. */
  other: number;
  rails: number;
}

/**
 * Puts DIN-mounted devices on the panel's horizontal DIN rails: top rail first, left to right,
 * `gap` mm apart, centred on the rail, skipping devices already sitting on a rail.
 * S7-1200 signal boards go into the slot of a CPU instead, and follow a CPU that is moved.
 * `ids`: devices to arrange (the selection); empty = those still in the waiting area outside the panel.
 */
export function arrangeOnDin(panel: PanelSheet, ids: string[], isWaiting: (d: DeviceInstance) => boolean, gap = 2): ArrangeResult {
  const rails = panel.devices
    .filter((d) => DEVICE_BY_TYPE[d.type]?.body === 'rail')
    .map((d) => ({ d, b: deviceBox(d, DEVICE_BY_TYPE[d.type]) }))
    .filter(({ b }) => b.x2 - b.x1 >= b.y2 - b.y1)
    .sort((a, b) => a.b.y1 - b.b.y1 || a.b.x1 - b.b.x1);

  const isBoard = (d: DeviceInstance) => isS7Board(s7Module(d.part));
  const pick = new Set(ids);
  const chosen = panel.devices.filter((d) => (pick.size ? pick.has(d.id) : isWaiting(d)));
  const todo = chosen
    .filter((d) => deviceMount(d) === 'din' && !isBoard(d))
    .sort((a, b) => DIN_ORDER[a.type] - DIN_ORDER[b.type] || tagCompare(a.tag, b.tag));
  let other = chosen.filter((d) => deviceMount(d) !== 'din' && deviceMount(d) !== 'none').length;
  const moving = new Set(todo.map((d) => d.id));

  // Space already taken on each rail by devices that stay.
  const taken = rails.map(({ b }) =>
    panel.devices
      .filter((d) => !moving.has(d.id) && !isBoard(d) && mountOf(d.type) !== 'none' && DEVICE_BY_TYPE[d.type])
      .map((d) => deviceBox(d, DEVICE_BY_TYPE[d.type]))
      .filter((o) => o.x2 > b.x1 && o.x1 < b.x2 && o.y2 > b.y1 && o.y1 < b.y2)
      .map((o) => [o.x1, o.x2] as [number, number]),
  );

  const moved = new Map<string, { xMm: number; yMm: number }>();
  const notFit: string[] = [];
  let r = 0;
  let cursor = rails[0] ? rails[0].b.x1 + 5 : 0;
  for (const d of todo) {
    const { widthMm: w, heightMm: h } = deviceSize(d, DEVICE_BY_TYPE[d.type]);
    let done = false;
    while (r < rails.length) {
      const { b } = rails[r];
      let x = Math.max(cursor, b.x1 + 5);
      // Step past devices already on this rail.
      for (let again = true; again; ) {
        again = false;
        for (const [a1, a2] of taken[r]) {
          if (x < a2 + gap && x + w + gap > a1) {
            x = a2 + gap;
            again = true;
          }
        }
      }
      if (x + w <= b.x2 - 5) {
        const cy = (b.y1 + b.y2) / 2;
        moved.set(d.id, { xMm: Math.round(x * 10) / 10, yMm: Math.round((cy - h / 2) * 10) / 10 });
        taken[r].push([x, x + w]);
        cursor = x + w + gap;
        done = true;
        break;
      }
      r++;
      cursor = rails[r] ? rails[r].b.x1 + 5 : 0;
    }
    if (!done) notFit.push(d.tag || DEVICE_BY_TYPE[d.type]?.label || d.type);
  }

  // Signal boards: with the CPU they sit on, else into the first free slot of a CPU in the panel.
  const picked = new Set(chosen.map((d) => d.id));
  const cpus = panel.devices.filter((d) => s7Module(d.part) && !isBoard(d) && (moved.has(d.id) || !isWaiting(d)));
  const after = cpus.map((d) => ({ ...d, ...moved.get(d.id), ...(moved.has(d.id) ? { rotation: 0 } : {}) }));
  const seated: DeviceInstance[] = [];
  const loose: DeviceInstance[] = [];
  for (const d of panel.devices.filter(isBoard)) {
    const host = hostCpu(cpus, d);
    const to = host && moved.get(host.id);
    if (host && to) moved.set(d.id, { xMm: d.xMm + to.xMm - host.xMm, yMm: d.yMm + to.yMm - host.yMm });
    if (host) seated.push({ ...d, ...moved.get(d.id) });
    else if (picked.has(d.id)) loose.push(d);
  }
  for (const d of loose.sort((a, b) => tagCompare(a.tag, b.tag))) {
    const board = s7Module(d.part)!;
    let spot: { x: number; y: number } | undefined;
    for (const cpu of after) {
      const m = s7Module(cpu.part)!;
      spot = boardSpot({ devices: [cpu, ...seated] }, d.part!, cpu.xMm + (m.w - board.w) / 2, cpu.yMm + (m.h - board.h) / 2);
      if (spot) break;
    }
    if (!spot) {
      other++;
      continue;
    }
    moved.set(d.id, { xMm: spot.x, yMm: spot.y });
    seated.push({ ...d, xMm: spot.x, yMm: spot.y });
  }

  return {
    devices: panel.devices.map((d) => {
      const m = moved.get(d.id);
      return m ? { ...d, ...m, rotation: 0 } : d;
    }),
    placed: moved.size,
    notFit,
    other,
    rails: rails.length,
  };
}

export type StackMove = 'up' | 'down' | 'top' | 'bottom';

/** Moves the devices `ids` one step / all the way up (drawn later, on top) or down in the stacking order. */
export function restack(devices: DeviceInstance[], ids: string[], move: StackMove): DeviceInstance[] {
  const sel = new Set(ids);
  if (!sel.size) return devices;
  if (move === 'top') return [...devices.filter((d) => !sel.has(d.id)), ...devices.filter((d) => sel.has(d.id))];
  if (move === 'bottom') return [...devices.filter((d) => sel.has(d.id)), ...devices.filter((d) => !sel.has(d.id))];
  const out = [...devices];
  if (move === 'up') {
    for (let i = out.length - 2; i >= 0; i--) {
      if (sel.has(out[i].id) && !sel.has(out[i + 1].id)) [out[i], out[i + 1]] = [out[i + 1], out[i]];
    }
  } else {
    for (let i = 1; i < out.length; i++) {
      if (sel.has(out[i].id) && !sel.has(out[i - 1].id)) [out[i], out[i - 1]] = [out[i - 1], out[i]];
    }
  }
  return out;
}

/**
 * Door layout: door parts (HMI, meters, lamps, buttons, switches, parts ticked "on the door") in rows across the door, from the top,
 * `pitch` apart (cut-out centres), the same type kept together.
 * `ids`: devices to arrange; empty = door devices still waiting outside the door.
 */
export function arrangeOnDoor(panel: PanelSheet, ids: string[], isWaiting: (d: DeviceInstance) => boolean): ArrangeResult {
  const pick = new Set(ids);
  const chosen = panel.devices.filter((d) => (pick.size ? pick.has(d.id) : isWaiting(d)));
  const todo = chosen
    .filter((d) => deviceMount(d) === 'door')
    .sort((a, b) => (DOOR_ORDER[a.type] ?? -1) - (DOOR_ORDER[b.type] ?? -1) || a.type.localeCompare(b.type) || tagCompare(a.tag, b.tag));
  const other = chosen.length - todo.length;
  const moving = new Set(todo.map((d) => d.id));
  const stay = panel.devices
    .filter((d) => !moving.has(d.id) && DEVICE_BY_TYPE[d.type] && !DEVICE_BY_TYPE[d.type].noBom && !isWaiting(d))
    .map((d) => deviceBox(d, DEVICE_BY_TYPE[d.type]));

  const margin = Math.min(80, panel.widthMm * 0.12);
  const moved = new Map<string, { xMm: number; yMm: number }>();
  const notFit: string[] = [];
  let x = margin;
  let y = Math.min(100, panel.heightMm * 0.15);
  let rowH = 0;
  let lastType = '';
  const free = (x1: number, y1: number, x2: number, y2: number) =>
    stay.every((b) => x2 + 10 <= b.x1 || b.x2 + 10 <= x1 || y2 + 10 <= b.y1 || b.y2 + 10 <= y1);
  for (const d of todo) {
    const { widthMm: w, heightMm: h } = deviceSize(d, DEVICE_BY_TYPE[d.type]);
    // a new type starts a new row (meters above lamps / buttons)
    if (lastType && d.type !== lastType && rowH) {
      x = margin;
      y += rowH + 40;
      rowH = 0;
    }
    lastType = d.type;
    const pitch = Math.max(w + 28, 50);
    let placed = false;
    while (y + h <= panel.heightMm - 40) {
      if (x + w > panel.widthMm - margin) {
        x = margin;
        y += rowH + 40;
        rowH = 0;
        continue;
      }
      if (free(x, y, x + w, y + h)) {
        moved.set(d.id, { xMm: Math.round(x), yMm: Math.round(y) });
        stay.push({ x1: x, y1: y, x2: x + w, y2: y + h });
        rowH = Math.max(rowH, h);
        x += pitch;
        placed = true;
        break;
      }
      x += 10;
    }
    if (!placed) notFit.push(d.tag || DEVICE_BY_TYPE[d.type]?.label || d.type);
  }
  return {
    devices: panel.devices.map((d) => {
      const m = moved.get(d.id);
      return m ? { ...d, ...m, rotation: 0 } : d;
    }),
    placed: moved.size,
    notFit,
    other,
    rails: 1,
  };
}

/** Door parts with a round hole (drilled at its centre). */
const ROUND_CUTOUT = new Set(['indicator_lamp', 'push_button', 'selector_switch', 'emergency_stop']);

/**
 * Chain dimensions of a layout, mm from the panel's top-left corner, both ends included:
 * DIN rails at their centre line and ducts at both edges (mounting plate),
 * or the door cut-outs: round holes (lamps, buttons, switches) at their centre, square ones at both edges.
 */
export function layoutDimensions(panel: PanelSheet, isWaiting: (d: DeviceInstance) => boolean): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const d of panel.devices) {
    const def = DEVICE_BY_TYPE[d.type];
    if (!def || def.noBom || isWaiting(d)) continue;
    const b = deviceBox(d, def);
    const across = b.x2 - b.x1 >= b.y2 - b.y1;
    if (panel.door) {
      if (mountOf(d.type) === 'none') continue;
      if (ROUND_CUTOUT.has(d.type)) {
        // round hole: drilled at its centre
        xs.push((b.x1 + b.x2) / 2);
        ys.push((b.y1 + b.y2) / 2);
      } else {
        // square cut-out (meter, HMI, other parts): its edges
        xs.push(b.x1, b.x2);
        ys.push(b.y1, b.y2);
      }
    } else if (def.body === 'duct') {
      if (across) ys.push(b.y1, b.y2);
      else xs.push(b.x1, b.x2);
    } else if (def.body === 'rail') {
      if (across) ys.push((b.y1 + b.y2) / 2);
      else xs.push((b.x1 + b.x2) / 2);
    }
  }
  const chain = (v: number[], end: number) => {
    const out: number[] = [];
    for (const n of [0, ...v.map((a) => Math.round(a)).filter((a) => a > 0 && a < end), end].sort((a, b) => a - b)) {
      if (!out.length || n - out[out.length - 1] >= 1) out.push(n);
    }
    return out.length > 2 ? out : [];
  };
  return { xs: chain(xs, panel.widthMm), ys: chain(ys, panel.heightMm) };
}
