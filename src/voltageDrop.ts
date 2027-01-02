import { conductorSection } from './accessories';
import { MOTOR_TABLES } from './data/motorTables';
import { circuitAmps, circuitMode, powerCableSettings, sizePower, vi, type PowerCircuit, type StartMode, type SupplyResult } from './powerCable';
import type { CableRow } from './reports';
import type { Project } from './types';

/**
 * Sụt áp trên cáp động lực theo IEC 60364-5-52, phụ lục G: ΔU = k·I·L·(R·cosφ + X·sinφ), đồng ở
 * nhiệt độ làm việc, cosφ 0,8. Chỉ tính được khi đã ghi chiều dài cáp.
 */
const RHO = 0.0225; // Ω·mm²/m
const REACTANCE = 0.00008; // Ω/m
const COS = 0.8;
const SIN = 0.6;
const VOLTS = 400;
export const DEFAULT_DROP_LIMIT = 5;

export const dropLimit = (project: Project) => powerCableSettings(project).dropLimit ?? DEFAULT_DROP_LIMIT;

/**
 * Voltage drop (%) at the end of `n` cables in parallel with phase cores of `mm2`.
 * Star-delta: the two cables carry the winding current (line / √3), out and back.
 */
export function dropPct(amps: number, lengthM: number, mm2: number, n: number, mode: StartMode = 'direct'): number {
  const k = mode === 'yd' ? 2 / Math.sqrt(3) / (n / 2) : Math.sqrt(3) / n;
  return ((k * amps * lengthM * ((RHO / mm2) * COS + REACTANCE * SIN)) / VOLTS) * 100;
}

export interface DropResult {
  /** Key of the cable in the cable list (its length is kept there); null when no such cable is drawn. */
  key: string | null;
  cable: string;
  lengthM?: number;
  pct?: number;
  over: boolean;
  /** Smallest cable of the selection table within the limit, when this one is not; '' = none is. */
  better?: string;
}

/** First bigger cable of the selection table that keeps the drop within the limit. */
function biggerCable(project: Project, mode: StartMode, amps: number, lengthM: number, mm2: number, limit: number): string {
  const n = mode === 'yd' ? 2 : 1;
  for (const r of MOTOR_TABLES[mode === 'yd' ? 'yd' : 'direct'][powerCableSettings(project).brand]) {
    const s = conductorSection(r.cable);
    if (s && s > mm2 && dropPct(amps, lengthM, s, n, mode) <= limit) return `${n === 2 ? '2 cáp ' : ''}${r.cable}mm2`;
  }
  return '';
}

/** Drop on the cable of one motor, as it is drawn (a cable typed by hand too). */
export function motorDrop(project: Project, c: PowerCircuit, cables: CableRow[]): DropResult | null {
  const row = cables.find((r) => r.symbolIds.includes(c.motor.id));
  if (!row) return null;
  const mode = circuitMode(project, c);
  const amps = circuitAmps(c);
  const mm2 = conductorSection(row.oneType);
  const out: DropResult = { key: row.key, cable: row.type, lengthM: row.length, over: false };
  if (amps === null || !mm2 || !row.length) return out;
  // a star-delta motor with one cable drawn and typed as one: count the pair anyway
  const n = mode === 'yd' ? Math.max(2, row.count) : row.count;
  const limit = dropLimit(project);
  out.pct = dropPct(amps, row.length, mm2, n, mode);
  out.over = out.pct > limit + 1e-9;
  if (out.over) out.better = biggerCable(project, mode, amps, row.length, mm2, limit);
  return out;
}

/** Drop on the supply cable of the panel, as chosen from the table. */
export function supplyDrop(project: Project, x: SupplyResult): DropResult {
  const mm2 = conductorSection(x.cable);
  const out: DropResult = { key: null, cable: x.cable, lengthM: x.lenM, over: false };
  if (!mm2 || !x.lenM || !x.totalA) return out;
  const limit = dropLimit(project);
  out.pct = dropPct(x.totalA, x.lenM, mm2, 1);
  out.over = out.pct > limit + 1e-9;
  if (out.over) out.better = biggerCable(project, 'direct', x.totalA, x.lenM, mm2, limit);
  return out;
}

const pctText = (n: number) => `${vi(n)}%`;

/** What is wrong with the drop, in words; null when it is within the limit or not known. */
export function dropProblem(project: Project, what: string, d: DropResult | null): string | null {
  if (!d?.over || d.pct === undefined) return null;
  return `Sụt áp đến ${what} khoảng ${pctText(d.pct)} (cáp ${d.cable}, ${vi(d.lengthM!)} m) vượt ${pctText(dropLimit(project))}: ${d.better ? `dùng ${d.better}` : 'không có cỡ nào trong bảng chọn đạt, hãy tính riêng'}`;
}

/** Every voltage drop over the limit, for the design check. */
export function dropIssues(project: Project, cables: CableRow[]): { text: string; sheetId: string; symbolId: string }[] {
  const { circuits, supplies } = sizePower(project);
  const out: { text: string; sheetId: string; symbolId: string }[] = [];
  for (const { c } of circuits) {
    const text = dropProblem(project, c.motor.tag || '(chưa tên)', motorDrop(project, c, cables));
    if (text) out.push({ text, sheetId: c.sheetId, symbolId: c.motor.id });
  }
  for (const s of supplies) {
    const text = dropProblem(project, 'tủ (cáp nguồn tổng)', supplyDrop(project, s));
    if (text) out.push({ text, sheetId: s.sheetId, symbolId: s.symbolId });
  }
  return out;
}
