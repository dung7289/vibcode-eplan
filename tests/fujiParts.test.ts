import { beforeEach, describe, expect, it } from 'vitest';
import { FUJI_DRIVES, FUJI_SERIES, fujiDrive, fujiParts, type FujiSeries } from '../src/data/fujiParts';
import { builtinParts, cataloguesFor } from '../src/data/builtinParts';
import { partFront } from '../src/data/partFronts';
import { textWidth } from '../src/data/frontDraw';
import { SYMBOL_BY_TYPE } from '../src/data/symbolLibrary';
import { findPart, partDeviceType, partLetter, partSymbols } from '../src/partLibrary';
import { schematicParts, syncLayout } from '../src/layoutSync';
import { useStore } from '../src/store';
import type { Project, SymbolInstance } from '../src/types';

const START = { DI: 0, DQ: 0, AI: 64, AQ: 64 };
const of = (series: FujiSeries) => FUJI_DRIVES.filter((d) => d.series === series);
const EHVAC = of('eHVAC');
const ACE = of('Ace');
const ACE_E3 = of('AceE3');
const byKw = (kw: number, list = EHVAC) => list.find((d) => d.kw === kw)!;
const symbols = () => useStore.getState().project.schematicSheets.flatMap((s) => s.symbols);

describe('thư viện biến tần Fuji', () => {
  it('đủ mã từ 0,75 tới 55 kW, mã không trùng với thư viện khác', () => {
    expect(EHVAC.map((d) => d.kw)).toEqual([0.75, 1.1, 2.2, 3, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55]);
    // The last one is a 75 kW drive, for 55 kW at heavy duty.
    expect(ACE.map((d) => d.kw)).toEqual([0.75, 1.5, 2.2, 3, 5.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75]);
    expect(ACE.at(-1)!.spec).toBe('55kW 112A HD');
    // The E3 generation ends at 37 kW.
    expect(ACE_E3.map((d) => d.kw)).toEqual([0.75, 1.5, 2.2, 3, 5.5, 11, 15, 18.5, 22, 30, 37]);
    expect(fujiDrive('FUJI.FRN0044E3S-4G')).toMatchObject({ kw: 22, amps: 44, w: 220, h: 270, d: 203 });
    const keys = builtinParts().map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const d of EHVAC) expect(d.order).toMatch(/^FRN\d{4}F2E-4G$/);
    for (const d of ACE) expect(d.order).toMatch(/^FRN\d{4}E2S-4GB$/);
    for (const d of ACE_E3) expect(d.order).toMatch(/^FRN\d{4}E3S-4G$/);
  });

  it('hình mặt trước nằm gọn trong kích thước thật', () => {
    for (const p of fujiParts()) {
      const g = p.graphic!;
      expect([g.w, g.h]).toEqual([p.widthMm, p.heightMm]);
      expect(partFront(p.key)).toMatchObject({ w: p.widthMm, h: p.heightMm });
      const inside = (x: number, y: number) => x >= -0.01 && x <= g.w + 0.01 && y >= -0.01 && y <= g.h + 0.01;
      const bad: string[] = [];
      for (const l of g.lines) for (let i = 0; i < l.length; i += 2) if (!inside(l[i], l[i + 1])) bad.push(`line ${l}`);
      for (const [x, y, r] of g.arcs) if (!(inside(x - r, y - r) && inside(x + r, y + r))) bad.push(`arc ${x},${y},${r}`);
      for (const t of g.texts) if (!inside(t.x, t.y) || !inside(t.x + textWidth(t.s, t.h), t.y)) bad.push(`text "${t.s}"`);
      expect(bad, p.orderNr).toEqual([]);
    }
  });

  it('kéo vào sơ đồ: khối động lực và cổng điều khiển, cùng mã, đúng chân của hãng', () => {
    for (const p of fujiParts()) {
      const drive = fujiDrive(p.key)!;
      const { control } = FUJI_SERIES[drive.series];
      const list = partSymbols(p, 200, 200, '-T1', START);
      expect(list.map((s) => s.type)).toEqual(['vfd', control]);
      for (const s of list) {
        expect([s.tag, s.part, s.x % 20, s.y % 20]).toEqual(['-T1', p.key, 0, 0]);
      }
      expect(list.map((s) => s.spec)).toEqual([drive.spec, FUJI_SERIES[drive.series].name]);
      expect([partDeviceType(p), partLetter(p)]).toEqual(['vfd', 'T']);
      // Every control terminal of the symbol is one of the drive.
      const names = p.connections.map((c) => c.designation);
      expect(new Set(names).size).toBe(names.length);
      for (const pin of SYMBOL_BY_TYPE[control].pins) expect(names).toContain(pin.label);
      expect(p.connections.filter((c) => c.group === 'Điều khiển')).toHaveLength(SYMBOL_BY_TYPE[control].pins.length);
      expect(names.includes('DB')).toBe(drive.w <= 250);
      expect(names.includes('R0')).toBe(drive.w >= 250);
    }
  });

  it('chọn mã hãng: biến tần chỉ hiện biến tần', () => {
    const keys = (type: string) => cataloguesFor(type).flatMap((c) => c.groups.flatMap((g) => g.parts.map((p) => p.key)));
    for (const type of ['vfd', 'vfd_control']) expect(keys(type).filter((k) => fujiDrive(k))).toEqual(FUJI_DRIVES.map((d) => d.key));
    expect(keys('vfd_ehvac')).toEqual(EHVAC.map((d) => d.key));
    expect(keys('vfd_ace')).toEqual(ACE.map((d) => d.key));
    expect(keys('vfd_ace_e3')).toEqual(ACE_E3.map((d) => d.key));
    for (const type of ['mccb', 'plc_io', 'soft_starter']) expect(keys(type).some((k) => fujiDrive(k)), type).toBe(false);
  });
});

describe('Fuji trong bản vẽ', () => {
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

  it('gán mã cho biến tần có sẵn: công suất và cổng điều khiển theo cùng', () => {
    const base = { rotation: 0 as const, tag: '-T1', spec: '7.5kW' };
    useStore.getState().insertSymbols(sheetId, [
      { ...base, type: 'vfd', x: 200, y: 200 },
      { ...base, type: 'vfd_control', x: 400, y: 200, spec: 'G120C' },
    ] as Omit<SymbolInstance, 'id'>[]);
    for (const [d, spec, name] of [[byKw(30), '30kW 60A', 'FRENIC-eHVAC'], [byKw(30, ACE), '30kW 59A', 'FRENIC-Ace E2'], [byKw(22, ACE_E3), '22kW 44A', 'FRENIC-Ace E3']] as const) {
      useStore.getState().assignPart({ kind: 'symbol', sheetId, id: symbols()[0].id }, d.key);
      expect(symbols().map((s) => [s.part, s.spec])).toEqual([[d.key, spec], [d.key, name]]);
    }
  });

  it('sang layout: mỗi biến tần một khối đúng kích thước', () => {
    const drives = [byKw(2.2), byKw(55, ACE)];
    drives.forEach((d, i) => useStore.getState().insertPart(sheetId, d.key, 200 + i * 700, 200));
    const project = useStore.getState().project;
    expect(schematicParts(project.schematicSheets).size).toBe(2);
    const panel = syncLayout(project, undefined, project.panelSheets[0].id).panelSheets[0];
    expect(panel.devices.filter((x) => fujiDrive(x.part))).toHaveLength(2);
    for (const d of drives) {
      const dev = panel.devices.find((x) => x.part === d.key)!;
      expect([dev.type, dev.widthMm, dev.heightMm], d.order).toEqual(['vfd', d.w, d.h]);
      expect(findPart(project, dev.part)?.orderNr).toBe(d.order);
    }
  });
});
