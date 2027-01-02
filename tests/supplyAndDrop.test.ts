import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../src/store';
import { BUILTIN_MACROS } from '../src/macros';
import { cableList, checkProject } from '../src/reports';
import { powerCableSettings, sizePower, sizeProject, tracePowerCircuits } from '../src/powerCable';
import { dropPct, motorDrop, supplyDrop } from '../src/voltageDrop';
import { parseProject } from '../src/persistence/projectFile';
import { bomSections, plcSections, wireSections } from '../src/export/reportPages';
import type { SymbolInstance } from '../src/types';

const st = () => useStore.getState();
const sheet = (i = 0) => st().project.schematicSheets[i];
const DOL = /trực tiếp/i;
/** A direct-start feeder with this motor on page `i`; the ratings of its devices removed. */
function feeder(kw: string, i = 0, x = 200) {
  const before = new Set(sheet(i).symbols.map((s) => s.id));
  st().insertMacro(sheet(i).id, BUILTIN_MACROS.find((m) => DOL.test(m.name))!, { x, y: 300 });
  const added = sheet(i).symbols.filter((s) => !before.has(s.id));
  for (const s of added) if (/mccb|mcb|contactor_3p|thermal|^motor$/.test(s.type)) st().updateSymbol(sheet(i).id, s.id, { spec: s.type === 'motor' ? kw : '' });
  return added;
}
const isBreaker = (s: SymbolInstance) => /^(mccb|mcb)/.test(s.type);
const inPins = ['p1', 'p3', 'p5'];
/** What is drawn at the supply side of each breaker, replaced by start points of these names. */
function feedFrom(i: number, breaker: SymbolInstance, names = ['1L1', '1L2', '1L3']) {
  for (const w of sheet(i).wires.filter((w) => [w.from, w.to].some((e) => e.symbolId === breaker.id && inPins.includes(e.pinId)))) st().removeWire(sheet(i).id, w.id);
  names.forEach((tag, n) => join(i, place(i, 'potential', 200 + 40 * n, 40, tag), 'p1', breaker, inPins[n]));
}
function place(i: number, type: string, x: number, y: number, tag: string, spec = '') {
  const before = new Set(sheet(i).symbols.map((s) => s.id));
  st().addSymbol(sheet(i).id, type, x, y);
  const s = sheet(i).symbols.find((s) => !before.has(s.id))!;
  st().updateSymbol(sheet(i).id, s.id, { tag, spec });
  return s;
}
function join(i: number, a: SymbolInstance, pa: string, b: SymbolInstance, pb: string) {
  st().startWire({ symbolId: a.id, pinId: pa });
  st().finishWire(sheet(i).id, { symbolId: b.id, pinId: pb });
}
const wireAt = (i: number, s: SymbolInstance, pin: string) => sheet(i).wires.find((w) => [w.from, w.to].some((e) => e.symbolId === s.id && e.pinId === pin))!;

/** Main breaker on page 1 → 1L1, 1L2, 1L3 → a feeder on page 2 and one on page 3. */
function panel(kw1: string, kw2: string, main = '') {
  st().addSchematicSheet();
  st().addSchematicSheet();
  const q0 = place(0, 'mccb', 400, 400, '-Q0', main);
  ['1L1', '1L2', '1L3'].forEach((tag, n) => join(0, q0, `p${2 * n + 2}`, place(0, 'potential_end_v', 400 + 80 * n, 800, tag), 'p1'));
  const a = feeder(kw1, 1);
  const b = feeder(kw2, 2);
  feedFrom(1, a.find(isBreaker)!);
  feedFrom(2, b.find(isBreaker)!);
  return { q0, a, b };
}

beforeEach(() => st().resetProject());

describe('cáp nguồn tổng', () => {
  it('cộng dòng các động cơ ở trang khác, lấy điện từ cùng 1L1, 1L2, 1L3', () => {
    const { q0 } = panel('22kW', '22kW');
    const { supplies } = sizePower(st().project);
    expect(supplies).toHaveLength(1);
    const [x] = supplies;
    expect(x.s.feeders).toHaveLength(2);
    expect(x.s.mains.map((m) => m.sym.id)).toEqual([q0.id]);
    const one = sizeProject(st().project)[0].r;
    expect(x.motorA).toBeGreaterThan(70);
    expect(x.cable).not.toBe(one.cable);
    // the busbar wire below the main breaker carries the whole panel
    expect(wireAt(0, q0, 'p2').cableType).toBe(x.coreCable);
  });

  it('mỗi mạch vẫn chỉ có thiết bị của nó', () => {
    const { q0 } = panel('22kW', '5.5kW');
    for (const c of tracePowerCircuits(st().project)) {
      expect(c.devices.filter((d) => d.role === 'breaker')).toHaveLength(1);
      expect(c.devices.some((d) => d.sym.id === q0.id)).toBe(false);
      expect(c.devices.every((d) => d.sheetId === c.sheetId)).toBe(true);
    }
  });

  it('tính hệ số đồng thời và tải khác, và còn nguyên sau khi lưu mở', () => {
    panel('22kW', '22kW');
    const [x] = sizePower(st().project).supplies;
    st().setPowerCable({ ...powerCableSettings(st().project), dropLimit: 3, supplies: { [x.settingsKey]: { demand: 0.5, otherA: 10, lenM: 40 } } });
    const check = () => {
      const [y] = sizePower(st().project).supplies;
      expect(y.totalA).toBeCloseTo(x.motorA * 0.5 + 10);
      expect(y.lenM).toBe(40);
    };
    check();
    st().loadProject(parseProject(JSON.stringify(st().project)));
    check();
    expect(powerCableSettings(st().project).dropLimit).toBe(3);
  });

  it('báo át tổng nhỏ hơn dòng tổng', () => {
    panel('22kW', '22kW', '50A');
    expect(checkProject(st().project).some((i) => i.rule === 'Nguồn tổng' && i.text.includes('-Q0'))).toBe(true);
  });

  it('dây thanh cái gõ tay không bị đổi', () => {
    const { q0 } = panel('22kW', '22kW');
    st().updateWire(sheet().id, wireAt(0, q0, 'p2').id, { cableType: '1x50mm2' });
    st().setPowerCable({ ...powerCableSettings(st().project) });
    expect(wireAt(0, q0, 'p2').cableType).toBe('1x50mm2');
  });
});

describe('một át cấp hai động cơ', () => {
  it('dây chung theo tổng dòng, báo khi át không đủ', () => {
    const a = feeder('15kW');
    const k1 = a.find((s) => s.type === 'contactor_3p')!;
    const k2 = place(0, 'contactor_3p', 1000, 400, '-K9');
    const m2 = place(0, 'motor', 1000, 900, '-M9', '15kW');
    const q = a.find(isBreaker)!;
    inPins.forEach((p, n) => {
      join(0, k1, p, k2, p);
      join(0, k2, `p${2 * n + 2}`, m2, `p${n + 1}`);
    });
    const alone = sizeProject(st().project).find((x) => x.c.motor.id === m2.id)!.r;
    st().setPowerCable({ ...powerCableSettings(st().project) });
    const circuits = tracePowerCircuits(st().project);
    expect(circuits.every((c) => c.devices.find((d) => d.role === 'breaker')!.shared)).toBe(true);
    const mm2 = (s: string) => Number(/x(\d+(?:\.\d+)?)mm2/.exec(s)?.[1]);
    // breaker → first contactor: both motors; second contactor → its motor: one
    expect(mm2(wireAt(0, q, 'p2').cableType!)).toBeGreaterThan(mm2(alone.coreCable));
    st().updateSymbol(sheet().id, q.id, { spec: '40A' });
    expect(checkProject(st().project).some((i) => i.rule === 'Mạch động lực' && /tổng/i.test(i.text))).toBe(true);
  });
});

describe('sụt áp', () => {
  it('theo công thức IEC 60364-5-52', () => {
    // √3 · 41 · 100 · (0,0225/25 · 0,8 + 0,00008 · 0,6) / 400
    expect(dropPct(41, 100, 25, 1)).toBeCloseTo(1.363, 2);
    expect(dropPct(41, 100, 25, 2)).toBeCloseTo(dropPct(41, 100, 25, 1) / 2);
    // star-delta pair: line current / √3 in each winding, out and back
    expect(dropPct(41, 100, 25, 2, 'yd')).toBeCloseTo((dropPct(41, 100, 25, 1) * 2) / 3);
  });

  it('chỉ ra cỡ cáp đạt, dùng cỡ đó thì hết báo và giữ chiều dài', () => {
    const motor = feeder('22kW').find((s) => s.type === 'motor')!;
    const drop = () => motorDrop(st().project, tracePowerCircuits(st().project)[0], cableList(st().project))!;
    expect(drop().pct).toBeUndefined(); // no length yet
    st().setCableLength(drop().key!, 500);
    const first = drop();
    expect(first.over).toBe(true);
    expect(first.better).toMatch(/mm2$/);
    expect(checkProject(st().project).some((i) => i.rule === 'Sụt áp')).toBe(true);
    st().setMotorCable(motor.id, first.better!);
    const now = drop();
    expect(now.lengthM).toBe(500);
    expect(now.cable).toBe(first.better);
    expect(now.over).toBe(false);
    expect(checkProject(st().project).some((i) => i.rule === 'Sụt áp')).toBe(false);
  });

  it('tính cho cáp nguồn tổng khi có chiều dài', () => {
    panel('22kW', '22kW');
    const [x] = sizePower(st().project).supplies;
    expect(supplyDrop(st().project, x).pct).toBeUndefined();
    st().setPowerCable({ ...powerCableSettings(st().project), supplies: { [x.settingsKey]: { lenM: 1000 } } });
    expect(supplyDrop(st().project, sizePower(st().project).supplies[0]).over).toBe(true);
  });
});

describe('bảng thêm vào PDF', () => {
  it('bảng vật tư, danh sách dây, địa chỉ PLC', () => {
    expect([...wireSections(st().project), ...plcSections(st().project)]).toEqual([]);
    feeder('22kW');
    st().addDevice(st().project.panelSheets[0].id, 'mcb', 10, 10);
    const rows = (s: { rows: unknown[] }[]) => s.reduce((n, x) => n + x.rows.length, 0);
    expect(rows(wireSections(st().project))).toBeGreaterThan(5);
    expect(rows(bomSections(st().project))).toBeGreaterThan(0);
  });
});
