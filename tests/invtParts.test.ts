import { beforeEach, describe, expect, it } from 'vitest';
import { INVT_DRIVES, INVT_SERIES, invtDrive, invtParts, type InvtSeries } from '../src/data/invtParts';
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
const of = (series: InvtSeries) => INVT_DRIVES.filter((d) => d.series === series);
const SERIES = Object.keys(INVT_SERIES) as InvtSeries[];
const FULL = [0.75, 1.5, 2.2, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55];

describe('thư viện biến tần INVT', () => {
  it('đủ mã tới 55 kW, công suất khớp với mã, mã không trùng với thư viện khác', () => {
    expect(of('GD200A').map((d) => d.kw)).toEqual(FULL);
    expect(of('GD20').map((d) => d.kw)).toEqual(FULL);
    // The series starts at 1.5 kW.
    expect(of('GD270').map((d) => d.kw)).toEqual(FULL.slice(1));
    const keys = builtinParts().map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    const FORM = { GD200A: /^GD200A-\w{4}(\/\w{4})?-4$/, GD20: /^GD20-\w{3}G-4$/, GD270: /^GD270-\w{3}-4$/ };
    const short = (kw: number) => (kw === 0.75 ? 0.7 : kw === 18.5 ? 18 : kw);
    for (const d of INVT_DRIVES) {
      expect(d.order).toMatch(FORM[d.series]);
      // The number in the code is the power: "5R5G/7R5P" = 5.5 kW heavy, 7.5 kW light.
      const kw = d.order.slice(d.series.length, -2).match(/[\dR]{3}/g)!.map((s) => Number(s.replace('R', '.')));
      expect(kw, d.order).toEqual([d.kw, ...(d.light ? [d.light[0]] : [])].map(short));
    }
    // For fans and pumps a GD200A gives what the next one gives at heavy duty.
    const a = of('GD200A');
    a.slice(3, -1).forEach((d, i) => expect(d.light, d.order).toEqual([a[i + 4].kw, a[i + 4].amps].map((v, k) => (k && d.kw === 37 ? 92 : v))));
    // A larger drive gives more current and is not smaller.
    for (const series of SERIES)
      of(series).slice(1).forEach((d, i) => {
        const before = of(series)[i];
        expect(d.amps > before.amps && d.w * d.h >= before.w * before.h, d.order).toBe(true);
      });
  });

  it('lỗ bắt nằm trong vỏ và có trên hình', () => {
    for (const d of INVT_DRIVES) {
      expect(d.fix[0] < d.w && d.fix[1] < d.h && (d.low ?? 0) < d.w, d.order).toBe(true);
      if (d.series !== 'GD270' || d.kw < 11 || d.kw > 45) continue;
      const [x, y] = [(d.w - d.fix[0]) / 2, (d.h - d.fix[1]) / 2];
      const arcs = invtParts().find((p) => p.key === d.key)!.graphic!.arcs;
      for (const [cx, cy] of [[x, y], [d.w - x, y], [x, d.h - y], [d.w - x, d.h - y]])
        expect(arcs.some((a) => Math.hypot(a[0] - cx, a[1] - cy) < 0.05 && a[2] === d.hole / 2), `${d.order} ${cx},${cy}`).toBe(true);
    }
  });

  it('hình mặt trước nằm gọn trong kích thước thật', () => {
    for (const p of invtParts()) {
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
    for (const p of invtParts()) {
      const drive = invtDrive(p.key)!;
      const { control, name } = INVT_SERIES[drive.series];
      const list = partSymbols(p, 200, 200, '-T1', START);
      expect(list.map((s) => [s.type, s.tag, s.part, s.spec])).toEqual([
        ['vfd', '-T1', p.key, drive.spec],
        [control, '-T1', p.key, name],
      ]);
      expect([partDeviceType(p), partLetter(p)]).toEqual(['vfd', 'T']);
      const names = p.connections.map((c) => c.designation);
      expect(new Set(names).size).toBe(names.length);
      const { pins } = SYMBOL_BY_TYPE[control];
      expect(p.connections.filter((c) => c.group === 'Điều khiển').map((c) => c.designation)).toEqual(pins.map((pin) => pin.label));
      // GD200A: up to 30 kW a brake resistor on PB, above that a brake unit and a DC reactor.
      const dc = ['P1', '(+)', '(-)', 'PB'].filter((n) => names.includes(n));
      if (drive.series === 'GD200A') expect(dc, drive.order).toEqual(drive.kw <= 30 ? ['(+)', '(-)', 'PB'] : ['P1', '(+)', '(-)']);
      else expect(dc, drive.order).toEqual(drive.series === 'GD20' && drive.kw <= 2.2 ? ['(+)', 'PB'] : ['(+)', '(-)', 'PB']);
    }
  });

  it('chọn mã hãng: hiện ở biến tần, không hiện ở thiết bị khác', () => {
    const keys = (type: string) => cataloguesFor(type).flatMap((c) => c.groups.flatMap((g) => g.parts.map((p) => p.key)));
    const own = INVT_DRIVES.map((d) => d.key).sort();
    for (const type of ['vfd', 'vfd_control']) {
      expect(keys(type).filter((k) => invtDrive(k)).sort()).toEqual(own);
      expect(keys(type).every((k) => driveInfo(k)), type).toBe(true);
    }
    for (const series of SERIES) expect(keys(INVT_SERIES[series].control)).toEqual(of(series).map((d) => d.key));
    for (const type of ['vfd_ace', 'mccb', 'plc_io', 'soft_starter']) expect(keys(type).some((k) => invtDrive(k)), type).toBe(false);
  });
});

describe('INVT trong bản vẽ', () => {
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
    const drives = SERIES.flatMap((series) => [of(series)[1], of(series).at(-1)!]);
    drives.forEach((d, i) => useStore.getState().insertPart(sheetId, d.key, 200 + i * 700, 200));
    const project = useStore.getState().project;
    expect(schematicParts(project.schematicSheets).size).toBe(drives.length);
    const panel = syncLayout(project, undefined, project.panelSheets[0].id).panelSheets[0];
    expect(panel.devices.filter((x) => invtDrive(x.part)).map((x) => [x.part, x.type, x.widthMm, x.heightMm])).toEqual(drives.map((d) => [d.key, 'vfd', d.w, d.h]));
  });
});
