import { describe, expect, it } from 'vitest';
import { boardPlaces, S7_MODULES, s7Module, s71200Parts } from '../src/data/s71200Parts';
import { findPart, partSymbols, withProjectPart } from '../src/partLibrary';
import { boardSpot, withBoards } from '../src/s7Boards';
import { arrangeOnDin } from '../src/panelArrange';
import { textWidth } from '../src/data/s71200Fronts';
import { checkProject } from '../src/reports';
import type { DeviceInstance, LibraryPart, PanelSheet, Project } from '../src/types';

const part = (order: string): LibraryPart => s71200Parts().find((p) => p.orderNr === order)!;
/** "X10:4 DI a.0" … of one plug, "n.c." included. */
const plug = (order: string, id: string) =>
  part(order)
    .connections.filter((c) => c.group === id)
    .map((c) => `${c.designation} ${c.text}`);
const channels = (order: string, io: string) =>
  part(order)
    .connections.filter((c) => c.io === io && c.channel !== undefined)
    .map((c) => c.channel!)
    .sort((a, b) => a - b);
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);

const cpu = '6ES7214-1AG40-0XB0';
const board = '6ES7223-0BD30-0XB0';
const device = (id: string, order: string, xMm: number, yMm: number): DeviceInstance => ({
  id, type: 'plc', xMm, yMm, rotation: 0, tag: `-${id}`, spec: '', part: `SIE.${order}`, widthMm: part(order).widthMm, heightMm: part(order).heightMm,
});
const panel = (devices: DeviceInstance[]): PanelSheet => ({ id: 'p', name: 'Tủ', widthMm: 800, heightMm: 600, devices });
const project = (devices: DeviceInstance[]): Project => ({ name: 't', schematicSheets: [], panelSheets: [panel(devices)] }) as unknown as Project;

describe('thư viện Siemens S7-1200 có sẵn', () => {
  it('đủ các loại module, mã không trùng', () => {
    expect(new Set(S7_MODULES.map((m) => m.order)).size).toBe(S7_MODULES.length);
    for (const g of ['CPU', 'DI', 'DO', 'DI/DO', 'AI', 'AO', 'AI/AO', 'Truyền thông RS232/RS485']) {
      expect(S7_MODULES.some((m) => m.group === g), g).toBe(true);
    }
    for (const m of S7_MODULES) expect(m.order).toMatch(/^6ES7\d{3}-\d[A-Z]{2}\d{2}-\dXB0$/);
  });

  it('số kênh đúng như ghi trong mô tả', () => {
    const kinds = { DI: 'DI', DO: 'DQ', AI: 'AI', AO: 'AQ' } as const;
    for (const m of S7_MODULES) {
      for (const [word, io] of Object.entries(kinds)) {
        const n = new RegExp(`(\\d+)${word}\\b`).exec(m.description);
        expect(channels(m.order, io), `${m.order} ${word}`).toEqual(upTo(n ? Number(n[1]) : 0));
      }
    }
  });

  it('mỗi chân một số riêng trong giắc của nó', () => {
    for (const p of s71200Parts()) {
      const ids = p.connections.map((c) => `${c.group}:${c.designation}`);
      expect(new Set(ids).size, p.orderNr).toBe(ids.length);
    }
  });

  it('chân đấu khớp file EDZ của Siemens', () => {
    expect(plug('6ES7212-1AE40-0XB0', 'X12')).toEqual(['1 3L+', '2 3M', '3 DQ a.0', '4 DQ a.1', '5 DQ a.2', '6 DQ a.3', '7 DQ a.4', '8 DQ a.5']);
    expect(plug('6ES7221-1BF32-0XB0', 'X11')).toEqual(['1 n.c.', '2 n.c.', '3 2M', '4 DI a.4', '5 DI a.5', '6 DI a.6', '7 DI a.7']);
    expect(plug('6ES7223-1PH32-0XB0', 'X13').slice(2)).toEqual(['3 2L', '4 DQ a.4', '5 DQ a.5', '6 DQ a.6', '7 DQ a.7']);
    expect(plug('6ES7241-1CH30-1XB0', 'X20')).toEqual(['1 M', '2 TA', '3 T/RA', '4 T/RB', '5 TB', '6 RTS']);
  });

  it('hình mặt trước nằm gọn trong kích thước thật', () => {
    for (const p of s71200Parts()) {
      const g = p.graphic!;
      expect([g.w, g.h]).toEqual([p.widthMm, p.heightMm]);
      const inside = (x: number, y: number) => x >= -0.01 && x <= g.w + 0.01 && y >= -0.01 && y <= g.h + 0.01;
      for (const l of g.lines) for (let i = 0; i < l.length; i += 2) expect(inside(l[i], l[i + 1]), `${p.orderNr} ${l}`).toBe(true);
      for (const [x, y, r] of g.arcs) expect(inside(x - r, y - r) && inside(x + r, y + r), `${p.orderNr} arc ${x},${y}`).toBe(true);
      for (const t of g.texts) {
        const w = textWidth(t.s, t.h);
        const [ex, ey] = t.r ? [t.x, t.y - w] : [t.x + w, t.y];
        expect(inside(t.x, t.y) && inside(ex, ey), `${p.orderNr} "${t.s}"`).toBe(true);
      }
    }
  });

  it('kéo vào sơ đồ: chép vào dự án, có địa chỉ PLC, bỏ chân không nối', () => {
    const empty = project([]);
    const key = `SIE.${cpu}`;
    expect(findPart(empty, key)?.orderNr).toBe(cpu);
    expect(withProjectPart(empty, key).partLibrary).toHaveLength(1);
    const symbols = partSymbols(part(cpu), 0, 0, '-1K1', { DI: 0, DQ: 0, AI: 64, AQ: 64 });
    const at = symbols.map((s) => s.address).filter(Boolean);
    expect(at).toContain('I1.5');
    expect(at).toContain('Q1.1');
    expect(at).toContain('IW66');
    expect(new Set(at).size).toBe(at.length);
    expect(symbols.some((s) => /n\.c/.test(s.funcText ?? ''))).toBe(false);
  });
});

describe('board gắn trên CPU S7-1200', () => {
  it('thả gần CPU thì vào đúng khe, không báo chồng lấn', () => {
    const c = device('K1', cpu, 100, 100);
    const [place] = boardPlaces(s7Module(c.part), s7Module(`SIE.${board}`));
    const spot = boardSpot(panel([c]), `SIE.${board}`, 125, 118)!;
    expect(spot).toEqual({ x: 100 + place.x, y: 100 + place.y });
    const overlap = (d: DeviceInstance[]) => checkProject(project(d)).filter((i) => i.rule === 'Chồng lấn thiết bị');
    expect(overlap([c, device('K2', board, spot.x, spot.y)])).toHaveLength(0);
    // a module on top of the CPU is still an overlap
    expect(overlap([c, device('K3', '6ES7221-1BF32-0XB0', 120, 120)])).toHaveLength(1);
  });

  it('G2 có hai khe; khe đã dùng thì sang khe kia; board đời cũ không vừa CPU G2', () => {
    const c = device('K1', '6ES7214-1AH50-0XB0', 0, 0);
    const key = 'SIE.6ES7223-7BF50-0XB0';
    const a = boardSpot(panel([c]), key, 44, 30)!;
    const b = boardSpot(panel([c, device('K2', '6ES7223-7BF50-0XB0', a.x, a.y)]), key, 44, 30)!;
    expect(b.x).toBeGreaterThan(a.x + 14);
    expect(boardSpot(panel([c]), `SIE.${board}`, 20, 30)).toBeUndefined();
    expect(boardSpot(panel([c]), key, 300, 30)).toBeUndefined();
  });

  it('dời CPU thì board trong khe đi theo; xếp lên thanh DIN thì board vào khe CPU', () => {
    const c = device('K1', cpu, 1000, 100);
    const [place] = boardPlaces(s7Module(c.part), s7Module(`SIE.${board}`));
    const b = device('K2', board, 1000 + place.x, 100 + place.y);
    const loose = device('K3', board, 1300, 100);
    expect([...withBoards([c, b, loose], [c.id])].sort()).toEqual([c.id, b.id].sort());
    expect([...withBoards([c, b], [b.id])]).toEqual([b.id]);

    const rail = { id: 'rail', type: 'din_rail', xMm: 20, yMm: 200, rotation: 0, tag: '', widthMm: 700, heightMm: 35 } as DeviceInstance;
    const waiting = (d: DeviceInstance) => d.xMm >= 800;
    for (const own of [b, loose]) {
      const res = arrangeOnDin(panel([rail, own, c]), [], waiting);
      const at = (d: DeviceInstance) => res.devices.find((x) => x.id === d.id)!;
      expect([res.placed, res.other, res.notFit.length]).toEqual([2, 0, 0]);
      expect(at(c).xMm).toBeLessThan(700);
      expect(at(own).xMm - at(c).xMm).toBeCloseTo(place.x);
      expect(at(own).yMm - at(c).yMm).toBeCloseTo(place.y);
    }
    // no CPU: the board stays where it waits
    expect(arrangeOnDin(panel([rail, loose]), [], waiting)).toMatchObject({ placed: 0, other: 1 });
  });
});
