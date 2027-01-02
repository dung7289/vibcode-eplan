import { beforeEach, describe, expect, it } from 'vitest';
import { ABB_DRIVES, ABB_SERIES, abbDrive, abbParts } from '../src/data/abbParts';
import { SCHNEIDER_DRIVES, SCHNEIDER_SERIES, schneiderDrive, schneiderParts, type SchneiderSeries } from '../src/data/schneiderParts';
import { driveInfo } from '../src/data/drives';
import { builtinParts, cataloguesFor } from '../src/data/builtinParts';
import { partFront } from '../src/data/partFronts';
import { textWidth } from '../src/data/frontDraw';
import { SYMBOL_BY_TYPE } from '../src/data/symbolLibrary';
import { partDeviceType, partLetter, partSymbols } from '../src/partLibrary';
import { schematicParts, syncLayout } from '../src/layoutSync';
import { useStore } from '../src/store';
import type { Project } from '../src/types';

const START = { DI: 0, DQ: 0, AI: 64, AQ: 64 };
const of = (series: SchneiderSeries) => SCHNEIDER_DRIVES.filter((d) => d.series === series);
const SERIES = Object.keys(SCHNEIDER_SERIES) as SchneiderSeries[];
const parts = () => [...schneiderParts(), ...abbParts()];
const isOwn = (key: string) => !!schneiderDrive(key) || !!abbDrive(key);
const FULL = [0.75, 1.5, 2.2, 3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160];

describe('thư viện biến tần Schneider, ABB', () => {
  it('Schneider: đủ dải tới 160 kW (ATV212 tới 75 kW), công suất khớp với mã', () => {
    expect(of('ATV630').map((d) => d.kw)).toEqual(FULL);
    expect(of('ATV610').map((d) => d.kw)).toEqual(FULL);
    // 22 kW in two housings.
    expect(of('ATV212').map((d) => d.kw)).toEqual([...FULL.slice(0, 11), 22, ...FULL.slice(11, 16)]);
    for (const d of SCHNEIDER_DRIVES) {
      // U07 = 0.75, U15 = 1.5, D18 = 18.5, C11 = 110; the ATV212 writes 075 for 0.75.
      const [, unit, digits] = /^ATV(?:630|610|212H)([UDC0])(\d\d)N4S?$/.exec(d.order)!;
      const kw = { 0: 0.01, U: 0.1, D: 1, C: 10 }[unit as '0' | 'U' | 'D' | 'C'] * Number(digits);
      expect(Math.abs(kw - d.kw) / d.kw, d.order).toBeLessThan(0.07);
    }
  });

  it('ABB: đủ dải tới 200 kW, dòng khớp với mã', () => {
    expect(ABB_DRIVES.map((d) => d.kw)).toEqual([0.75, 1.1, ...FULL.slice(1), 200]);
    for (const d of ABB_DRIVES) {
      const amps = Number(/^ACS580-01-(\d+A\d?)-4$/.exec(d.order)![1].replace('A', '.'));
      // The code is the current rounded up, at most 1 A above it.
      expect(amps >= d.amps && amps - d.amps <= 1, d.order).toBe(true);
    }
  });

  it('mã không trùng, máy lớn hơn thì dòng lớn hơn', () => {
    const keys = builtinParts().map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const list of [...SERIES.map(of), ABB_DRIVES])
      list.slice(1).forEach((d, i) => expect(d.amps > list[i].amps || d.kw === list[i].kw, d.order).toBe(true));
    for (const d of [...of('ATV630'), ...of('ATV610'), ...ABB_DRIVES]) expect(d.heavy![0] < d.kw && d.heavy![1] < d.amps, d.order).toBe(true);
    for (const d of [...SCHNEIDER_DRIVES, ...ABB_DRIVES]) if (d.fix) expect(d.fix[0] < d.w && d.fix[1] < d.h, d.order).toBe(true);
  });

  it('hình mặt trước nằm gọn trong kích thước thật', () => {
    for (const p of parts()) {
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
    for (const p of parts()) {
      const { control, name, spec } = driveInfo(p.key)!;
      const list = partSymbols(p, 200, 200, '-T1', START);
      expect(list.map((s) => [s.type, s.tag, s.part, s.spec])).toEqual([
        ['vfd', '-T1', p.key, spec],
        [control, '-T1', p.key, name],
      ]);
      expect([partDeviceType(p), partLetter(p)]).toEqual(['vfd', 'T']);
      const names = p.connections.map((c) => c.designation);
      expect(new Set(names).size, p.orderNr).toBe(names.length);
      expect(p.connections.filter((c) => c.group === 'Điều khiển').map((c) => c.designation)).toEqual(SYMBOL_BY_TYPE[control].pins.map((pin) => pin.label));
    }
  });

  it('chọn mã hãng: hiện ở biến tần, không hiện ở thiết bị khác', () => {
    const keys = (type: string) => cataloguesFor(type).flatMap((c) => c.groups.flatMap((g) => g.parts.map((p) => p.key)));
    const own = parts().map((p) => p.key).sort();
    for (const type of ['vfd', 'vfd_control']) expect(keys(type).filter(isOwn).sort()).toEqual(own);
    for (const series of SERIES) expect(keys(SCHNEIDER_SERIES[series].control)).toEqual(of(series).map((d) => d.key));
    expect(keys(ABB_SERIES.ACS580.control)).toEqual(ABB_DRIVES.map((d) => d.key));
    for (const type of ['vfd_ace', 'mccb', 'plc_io', 'soft_starter']) expect(keys(type).some(isOwn), type).toBe(false);
  });
});

describe('Schneider, ABB trong bản vẽ', () => {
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

  it('sang layout: mỗi biến tần một khối đúng kích thước', () => {
    const drives = [...SERIES.map(of), [...ABB_DRIVES]].flatMap((list) => [list[1], list.at(-1)!]);
    drives.forEach((d, i) => useStore.getState().insertPart(sheetId, d.key, 200 + i * 700, 200));
    const project = useStore.getState().project;
    expect(schematicParts(project.schematicSheets).size).toBe(drives.length);
    const panel = syncLayout(project, undefined, project.panelSheets[0].id).panelSheets[0];
    expect(panel.devices.filter((x) => x.part && isOwn(x.part)).map((x) => [x.part, x.type, x.widthMm, x.heightMm])).toEqual(drives.map((d) => [d.key, 'vfd', d.w, d.h]));
  });
});
