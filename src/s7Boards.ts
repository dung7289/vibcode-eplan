import { boardPlaces, isS7Board, s7Module } from './data/s71200Parts';
import type { DeviceInstance, PanelSheet } from './types';

/** Is device `a` a signal board lying on the S7-1200 CPU `b`? That is where it belongs, no overlap. */
export function isBoardOnCpu(a: DeviceInstance, b: DeviceInstance): boolean {
  return isS7Board(s7Module(a.part)) && boardPlaces(s7Module(b.part), s7Module(a.part)).length > 0;
}

/** The CPU among `devices` that board `d` sits on (its centre lies on that CPU). */
export function hostCpu(devices: DeviceInstance[], d: DeviceInstance): DeviceInstance | undefined {
  const board = s7Module(d.part);
  if (!board || !isS7Board(board)) return undefined;
  const cx = d.xMm + board.w / 2;
  const cy = d.yMm + board.h / 2;
  return devices.find((c) => {
    const cpu = s7Module(c.part);
    return !!cpu && !c.rotation && boardPlaces(cpu, board).length > 0 && cx >= c.xMm && cx <= c.xMm + cpu.w && cy >= c.yMm && cy <= c.yMm + cpu.h;
  });
}

/** `ids` and the boards sitting on the CPUs among them: they move with their CPU. */
export function withBoards(devices: DeviceInstance[], ids: Iterable<string>): Set<string> {
  const out = new Set(ids);
  const cpus = devices.filter((d) => out.has(d.id) && s7Module(d.part));
  if (cpus.length) for (const d of devices) if (!out.has(d.id) && hostCpu(cpus, d)) out.add(d.id);
  return out;
}

/**
 * Where board `key` dropped at x, y (top-left, mm) snaps into a CPU under its centre: the
 * nearest free place of that CPU. undefined: not a board, or no fitting CPU there.
 */
export function boardSpot(panel: Pick<PanelSheet, 'devices'> | undefined, key: string, x: number, y: number): { x: number; y: number } | undefined {
  const board = s7Module(key);
  if (!panel || !board || !isS7Board(board)) return undefined;
  const cx = x + board.w / 2;
  const cy = y + board.h / 2;
  // Last drawn lies on top.
  for (const d of [...panel.devices].reverse()) {
    const cpu = s7Module(d.part);
    if (!cpu || d.rotation) continue;
    if (cx < d.xMm || cx > d.xMm + cpu.w || cy < d.yMm || cy > d.yMm + cpu.h) continue;
    const places = boardPlaces(cpu, board).map((p) => ({ x: d.xMm + p.x, y: d.yMm + p.y }));
    const free = places.filter(
      (p) => !panel.devices.some((o) => isS7Board(s7Module(o.part)) && Math.abs(o.xMm - p.x) < board.w / 2 && Math.abs(o.yMm - p.y) < board.h / 2),
    );
    if (free.length) return free.sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
  }
  return undefined;
}
