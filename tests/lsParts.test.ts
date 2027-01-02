import { beforeEach, describe, expect, it } from 'vitest';
import { LS_DEVICES, lsDevice, lsParts } from '../src/data/lsParts';
import { cataloguesFor } from '../src/data/builtinParts';
import { textWidth } from '../src/data/frontDraw';
import { SYMBOL_BY_TYPE } from '../src/data/symbolLibrary';
import { DEVICE_BY_TYPE } from '../src/data/deviceLibrary';
import { buildCrossRefs, freeContactPairs } from '../src/crossRef';
import { findPart, partDeviceType, partLetter, partSymbols } from '../src/partLibrary';
import { schematicParts, syncLayout } from '../src/layoutSync';
import { useStore } from '../src/store';
import type { Project, SymbolInstance } from '../src/types';

const START = { DI: 0, DQ: 0, AI: 64, AQ: 64 };
const byModel = (re: RegExp) => LS_DEVICES.find((d) => re.test(d.order))!;
const part = (key: string) => lsParts().find((p) => p.key === key)!;
const symbols = () => useStore.getState().project.schematicSheets.flatMap((s) => s.symbols);

describe('thư viện LS có sẵn', () => {
  it('đủ MCCB, MCB, contactor, rơ le nhiệt; mã không trùng; từ 250A trở xuống', () => {
    expect(new Set(LS_DEVICES.map((d) => d.key)).size).toBe(LS_DEVICES.length);
    for (const kind of ['mccb', 'mcb', 'contactor', 'thermal']) expect(LS_DEVICES.some((d) => d.kind === kind), kind).toBe(true);
    for (const d of LS_DEVICES) {
      expect(d.amps, d.order).toBeGreaterThan(0);
      expect(d.amps, d.order).toBeLessThanOrEqual(250);
    }
  });

  it('hình mặt trước nằm gọn trong kích thước thật', () => {
    for (const p of lsParts()) {
      const g = p.graphic!;
      expect([g.w, g.h]).toEqual([p.widthMm, p.heightMm]);
      const inside = (x: number, y: number) => x >= -0.01 && x <= g.w + 0.01 && y >= -0.01 && y <= g.h + 0.01;
      const bad: string[] = [];
      for (const l of g.lines) for (let i = 0; i < l.length; i += 2) if (!inside(l[i], l[i + 1])) bad.push(`line ${l}`);
      for (const [x, y, r, a0, a1] of g.arcs) if (a0 === undefined || a1 - a0 >= 359 ? !(inside(x - r, y - r) && inside(x + r, y + r)) : !inside(x, y)) bad.push(`arc ${x},${y},${r}`);
      for (const t of g.texts) {
        const w = textWidth(t.s, t.h);
        const [ex, ey] = t.r ? [t.x, t.y - w] : [t.x + w, t.y];
        if (!inside(t.x, t.y) || !inside(ex, ey)) bad.push(`text "${t.s}"`);
      }
      expect(bad, p.orderNr).toEqual([]);
    }
  });

  it('kéo vào sơ đồ: đúng ký hiệu, cùng mã thiết bị, đúng số cực', () => {
    for (const d of LS_DEVICES) {
      const p = part(d.key);
      const list = partSymbols(p, 200, 200, '-X1', START);
      expect(list.length, d.order).toBe(d.kind === 'contactor' || d.kind === 'thermal' ? 2 : 1);
      for (const s of list) {
        const def = SYMBOL_BY_TYPE[s.type];
        expect(def, `${d.order} ${s.type}`).toBeDefined();
        expect([s.tag, s.part]).toEqual(['-X1', d.key]);
        expect([s.x % 20, s.y % 20]).toEqual([0, 0]);
      }
      expect(list[0].spec).toBe(d.spec);
      // Pole 1 always on the same line: parts dropped below each other connect pole to pole.
      expect(list[0].x + SYMBOL_BY_TYPE[list[0].type].pins[0].x, d.order).toBe(220);
      if (d.kind === 'mccb' || d.kind === 'mcb') expect(SYMBOL_BY_TYPE[list[0].type].pins, d.order).toHaveLength(2 * d.poles);
      expect(DEVICE_BY_TYPE[partDeviceType(p)], d.order).toBeDefined();
      expect(partLetter(p)).toBe({ mccb: 'Q', mcb: 'Q', contactor: 'K', thermal: 'F' }[d.kind]);
    }
  });

  it('chọn mã hãng: chỉ hiện đúng loại và đúng số cực', () => {
    const keys = (type: string) => cataloguesFor(type).flatMap((c) => c.groups.flatMap((g) => g.parts.map((p) => lsDevice(p.key))));
    expect(keys('mcb_2p').every((d) => d?.kind === 'mcb' && d.poles === 2)).toBe(true);
    expect(keys('mccb').every((d) => d?.kind === 'mccb' && d.poles === 3)).toBe(true);
    expect(keys('contactor_coil').every((d) => d?.kind === 'contactor')).toBe(true);
    expect(keys('thermal_nc').every((d) => d?.kind === 'thermal')).toBe(true);
    expect(keys('plc_io').every((d) => d === undefined)).toBe(true);
    for (const type of ['mcb_1p', 'mcb_2p', 'mcb_3p', 'mcb_4p', 'mccb', 'mccb_2p', 'mccb_4p', 'mcb', 'mccb_small', 'contactor_small', 'thermal_relay']) {
      expect(keys(type).length, type).toBeGreaterThan(0);
    }
  });
});

describe('LS trong bản vẽ', () => {
  let sheetId = '';
  beforeEach(() => {
    const st = useStore.getState();
    const project: Project = {
      ...st.project,
      partLibrary: [],
      schematicSheets: st.project.schematicSheets.slice(0, 1).map((s) => ({ ...s, symbols: [], wires: [] })),
      panelSheets: st.project.panelSheets.slice(0, 1).map((p) => ({ ...p, devices: [] })),
    };
    useStore.setState({ project });
    sheetId = project.schematicSheets[0].id;
  });

  it('contactor: tiếp điểm phụ theo số in trên thiết bị, hết thì đánh số tiếp', () => {
    const d = byModel(/^MC-9b/);
    useStore.getState().insertPart(sheetId, d.key, 200, 200);
    const coil = symbols().find((s) => s.type === 'contactor_coil')!;
    const sheets = useStore.getState().project.schematicSheets;
    expect(freeContactPairs(sheets, coil.tag, 'no', undefined, d.no.length + 1).slice(0, -1)).toEqual(d.no);
    const more = freeContactPairs(sheets, coil.tag, 'no', undefined, d.no.length + 1).at(-1)![0];
    expect([...d.no, ...d.nc].flat().map((n) => n[0])).not.toContain(more[0]);
    expect(freeContactPairs(sheets, coil.tag, 'nc', undefined, d.nc.length)).toEqual(d.nc);
    const info = [...buildCrossRefs(sheets).coils.values()][0];
    expect([info.capacity.no, info.capacity.nc]).toEqual([d.no.length, d.nc.length]);
  });

  it('gán mã hãng cho tiếp điểm chính thì cuộn hút theo cùng; bỏ gán thì cả hai bỏ', () => {
    const base = { rotation: 0 as const, tag: '-K1', spec: '' };
    useStore.getState().insertSymbols(sheetId, [
      { ...base, type: 'contactor_3p', x: 200, y: 200 },
      { ...base, type: 'contactor_coil', x: 400, y: 200, spec: '24VDC' },
    ] as Omit<SymbolInstance, 'id'>[]);
    const main = () => symbols().find((s) => s.type === 'contactor_3p')!;
    const coil = () => symbols().find((s) => s.type === 'contactor_coil')!;
    const d = byModel(/^MC-32a/);
    useStore.getState().assignPart({ kind: 'symbol', sheetId, id: main().id }, d.key);
    expect([main().part, coil().part, main().spec, coil().spec]).toEqual([d.key, d.key, d.spec, '24VDC']);
    expect(coil().auxContacts).toEqual({ no: d.no.length, nc: d.nc.length, pairs: { no: d.no, nc: d.nc } });
    useStore.getState().assignPart({ kind: 'symbol', sheetId, id: coil().id }, undefined);
    expect([main().part, coil().part, coil().auxContacts]).toEqual([undefined, undefined, undefined]);
  });

  it('sang layout: một thiết bị một khối, đúng kích thước và mã', () => {
    const orders = [byModel(/^ABN103c/), byModel(/^MC-9b/), byModel(/^MT-32/)];
    orders.forEach((d, i) => useStore.getState().insertPart(sheetId, d.key, 200 + i * 300, 200));
    const project = useStore.getState().project;
    expect(schematicParts(project.schematicSheets).size).toBe(3);
    const panel = syncLayout(project, undefined, project.panelSheets[0].id).panelSheets[0];
    for (const d of orders) {
      const dev = panel.devices.find((x) => x.part === d.key)!;
      expect([dev.widthMm, dev.heightMm], d.order).toEqual([d.w, d.h]);
      expect(findPart(project, dev.part)?.orderNr).toBe(d.order);
    }
  });
});
