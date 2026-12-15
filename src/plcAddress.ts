import type { PlcIo, Project, SymbolInstance } from './types';

/**
 * PLC addresses of device connection points, Siemens style as EPLAN writes them:
 * digital I0.0 / Q0.0 (byte.bit, 8 channels a byte), analog IW64 / QW64 (one word = 2 bytes
 * a channel). A card's addresses are its start byte per kind + the point's channel.
 */
export type PlcStarts = Record<PlcIo, number>;

/** Where a CPU's own channels start (S7-1200: I0.0, Q0.0, IW64, QW64). */
export const DEFAULT_STARTS: PlcStarts = { DI: 0, DQ: 0, AI: 64, AQ: 64 };

export const IO_LABEL: Record<PlcIo, string> = {
  DI: 'Vào số (DI)',
  DQ: 'Ra số (DQ)',
  AI: 'Vào tương tự (AI)',
  AQ: 'Ra tương tự (AQ)',
};

export function plcAddress(io: PlcIo, channel: number, start: number): string {
  if (io === 'DI' || io === 'DQ') return `${io === 'DI' ? 'I' : 'Q'}${start + Math.floor(channel / 8)}.${channel % 8}`;
  return `${io === 'AI' ? 'IW' : 'QW'}${start + 2 * channel}`;
}

/** Kind and byte of an address: "I3.2" → DI 3, "QW66" → AQ 66 (the % and E/A spellings too). */
export function parseAddress(address: string | undefined): { io: PlcIo; byte: number; bit?: number } | null {
  const m = /^\s*%?([IEQA])(W)?\s*(\d+)(?:\.(\d))?\s*$/i.exec(address ?? '');
  if (!m) return null;
  const input = /[IE]/i.test(m[1]);
  if (m[2]) return { io: input ? 'AI' : 'AQ', byte: Number(m[3]) };
  if (m[4] === undefined) return null;
  return { io: input ? 'DI' : 'DQ', byte: Number(m[3]), bit: Number(m[4]) };
}

/** Every device point of the project with an address. */
function addressedPoints(project: Project): SymbolInstance[] {
  return project.schematicSheets.flatMap((sh) => sh.symbols.filter((s) => s.address));
}

/** First free start of each kind after the addresses already used in the project. */
export function nextStarts(project: Project, skipBox?: string): PlcStarts {
  const next: PlcStarts = { ...DEFAULT_STARTS };
  const used: Partial<Record<PlcIo, number>> = {};
  for (const s of addressedPoints(project)) {
    if (skipBox && s.box === skipBox) continue;
    const a = parseAddress(s.address);
    if (a) used[a.io] = Math.max(used[a.io] ?? -Infinity, a.byte);
  }
  for (const io of ['DI', 'DQ', 'AI', 'AQ'] as PlcIo[]) {
    const u = used[io];
    if (u !== undefined) next[io] = io === 'DI' || io === 'DQ' ? u + 1 : u + 2;
  }
  return next;
}

/** Start of each kind of a card now: from the address of its points (channel subtracted). */
export function boxStarts(points: SymbolInstance[]): Partial<PlcStarts> {
  const starts: Partial<PlcStarts> = {};
  for (const p of points) {
    if (!p.io || p.channel === undefined) continue;
    const a = parseAddress(p.address);
    if (!a || a.io !== p.io) continue;
    const start = p.io === 'DI' || p.io === 'DQ' ? a.byte - Math.floor(p.channel / 8) : a.byte - 2 * p.channel;
    starts[p.io] = Math.min(starts[p.io] ?? Infinity, start);
  }
  return starts;
}

/** "%i 0.0" → "I0.0": addresses compared without %, spaces or case. */
export function sameAddress(a: string | undefined, b: string | undefined): boolean {
  const n = (t: string | undefined) => (t ?? '').replace(/[%\s]/g, '').toUpperCase();
  return !!a && n(a) !== '' && n(a) === n(b);
}

/** Card point (device point in a black box) a PLC point symbol stands for: same tag and address. */
export function linkedCardPoint(project: Project, symbol: SymbolInstance): { point: SymbolInstance; sheetId: string } | undefined {
  if (!symbol.tag || !symbol.spec) return undefined;
  for (const sh of project.schematicSheets) {
    for (const s of sh.symbols) {
      if (s.box && s.io && s.tag === symbol.tag && sameAddress(s.address, symbol.spec)) return { point: s, sheetId: sh.id };
    }
  }
  return undefined;
}
