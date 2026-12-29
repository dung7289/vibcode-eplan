import { SYMBOL_BY_TYPE } from './data/symbolLibrary';
import { frameColumnAt } from './paper';
import { findPart } from './partLibrary';
import { parseAddress, sameAddress } from './plcAddress';
import type { PlcIo, Project } from './types';
import { oneLine } from './text';

/**
 * PLC address list (EPLAN "PLC assignment list"): one row per address of the project, from
 * the PLC cards' points and the PLC point symbols drawn on the pages.
 */

export type PlcRowStatus = 'used' | 'spare' | 'unlinked' | 'duplicate';

export const STATUS_LABEL: Record<PlcRowStatus, string> = {
  used: 'Đã dùng',
  spare: 'Dự phòng',
  unlinked: 'Chưa gắn card',
  duplicate: 'Trùng địa chỉ',
};

export interface PlcRow {
  key: string;
  address: string;
  io: PlcIo;
  /** Card tag (-K1) and its description / order number. */
  card: string;
  cardSpec: string;
  orderNr: string;
  /** Terminal on the card: "X12:4". */
  terminal: string;
  /** Channel as the manufacturer writes it: "DQ a.1". */
  channel: string;
  /** Function text ("ÁP LỰC THẤP"). */
  note: string;
  /** Wire numbers on the point and its PLC symbols. */
  wires: string[];
  /** Where it is drawn: card point and PLC symbols, "/1.5". */
  refs: string[];
  status: PlcRowStatus;
  /** Symbol that holds the function text (card point, else the PLC symbol) and its page. */
  sheetId: string;
  symbolId: string;
}

const IO_ORDER: PlcIo[] = ['DI', 'DQ', 'AI', 'AQ'];

/** "X10:7" → "7": terminal number without a legacy plug prefix. */
function pointNr(spec: string): string {
  return /^.+:([^:]+)$/.exec(spec)?.[1] ?? spec;
}

function norm(a: string): string {
  return a.replace(/[%\s]/g, '').toUpperCase();
}

export function plcAddressRows(project: Project): PlcRow[] {
  const rows: PlcRow[] = [];
  const byPoint = new Map<string, PlcRow>();
  const wiresOn = new Map<string, Set<string>>();
  const refOf = new Map<string, string>();

  project.schematicSheets.forEach((sh, i) => {
    for (const w of sh.wires) {
      if (!w.number) continue;
      for (const e of [w.from, w.to]) {
        const set = wiresOn.get(e.symbolId) ?? new Set<string>();
        set.add(w.number);
        wiresOn.set(e.symbolId, set);
      }
    }
    for (const s of sh.symbols) {
      const def = SYMBOL_BY_TYPE[s.type];
      if (def) refOf.set(s.id, `/${i + 1}.${frameColumnAt(s.x + (s.width ?? def.width) / 2, sh.paper)}`);
    }
  });

  // Card points.
  for (const sh of project.schematicSheets) {
    const byId = new Map(sh.symbols.map((s) => [s.id, s]));
    for (const p of sh.symbols) {
      if (!p.box || !p.io || !p.address) continue;
      const box = byId.get(p.box);
      const row: PlcRow = {
        key: p.id,
        address: p.address,
        io: p.io,
        card: p.tag,
        cardSpec: oneLine(box?.spec ?? ''),
        orderNr: findPart(project, box?.part)?.orderNr ?? '',
        terminal: p.plug ? `${p.plug}:${pointNr(p.spec)}` : pointNr(p.spec),
        channel: p.funcText ?? '',
        note: p.note ?? '',
        wires: [...(wiresOn.get(p.id) ?? [])],
        refs: [refOf.get(p.id) ?? ''],
        status: 'spare',
        sheetId: sh.id,
        symbolId: p.id,
      };
      rows.push(row);
      byPoint.set(p.id, row);
    }
  }

  // PLC point symbols: added to their card point's row, else a row of their own.
  for (const sh of project.schematicSheets) {
    for (const s of sh.symbols) {
      const def = SYMBOL_BY_TYPE[s.type];
      if (!def?.plcPoint || !s.spec.trim()) continue;
      const row = rows.find((r) => byPoint.has(r.key) && r.card === s.tag && sameAddress(r.address, s.spec));
      const wires = [...(wiresOn.get(s.id) ?? [])];
      if (row) {
        row.refs.push(refOf.get(s.id) ?? '');
        for (const w of wires) if (!row.wires.includes(w)) row.wires.push(w);
        row.status = 'used';
        continue;
      }
      rows.push({
        key: s.id,
        address: s.spec.trim(),
        io: parseAddress(s.spec)?.io ?? def.plcPoint,
        card: s.tag,
        cardSpec: '',
        orderNr: '',
        terminal: '',
        channel: '',
        note: s.note ?? '',
        wires,
        refs: [refOf.get(s.id) ?? ''],
        status: 'unlinked',
        sheetId: sh.id,
        symbolId: s.id,
      });
    }
  }

  for (const r of rows) if (r.status === 'spare' && r.wires.length) r.status = 'used';
  // The same address on two card points: a real addressing mistake.
  const count = new Map<string, number>();
  for (const r of rows) if (byPoint.has(r.key)) count.set(norm(r.address), (count.get(norm(r.address)) ?? 0) + 1);
  for (const r of rows) if (byPoint.has(r.key) && (count.get(norm(r.address)) ?? 0) > 1) r.status = 'duplicate';

  const sortKey = (r: PlcRow) => {
    const a = parseAddress(r.address);
    return [IO_ORDER.indexOf(a?.io ?? r.io), a ? a.byte : 1e9, a?.bit ?? 0];
  };
  return rows.sort((x, y) => {
    const a = sortKey(x);
    const b = sortKey(y);
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || x.address.localeCompare(y.address) || x.card.localeCompare(y.card);
  });
}
