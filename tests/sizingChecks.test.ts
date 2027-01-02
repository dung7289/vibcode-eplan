import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../src/store';
import { SYMBOL_BY_TYPE } from '../src/data/symbolLibrary';
import { BUILTIN_MACROS } from '../src/macros';
import { cableList, cableTotals, checkProject, parallelCables } from '../src/reports';
import { computeAccessories, conductorSection } from '../src/accessories';
import { NO_CABLE, NO_WIRE, powerCableSettings, sizeProject } from '../src/powerCable';
import { computePowerLugs } from '../src/lugs';

const st = () => useStore.getState();
const sheet = (i = 0) => st().project.schematicSheets[i];
const macro = (re: RegExp) => BUILTIN_MACROS.find((m) => re.test(m.name))!;
const insert = (re: RegExp, i = 0, x = 200) => st().insertMacro(sheet(i).id, macro(re), { x, y: 100 });
function spec(re: RegExp, text: string) {
  for (const s of sheet().symbols) if (re.test(s.type)) st().updateSymbol(sheet().id, s.id, { spec: text });
}
/** One feeder with the given motor; no ratings on its devices. */
function feeder(re: RegExp, kw: string) {
  insert(re);
  spec(/mccb|mcb|contactor_3p|thermal/, '');
  spec(/^motor$/, kw);
}
const result = () => sizeProject(st().project)[0].r;
const DOL = /trực tiếp/i;
/** The same feeder, its motor started star-delta (two cables). */
function starDelta(kw: string) {
  feeder(DOL, kw);
  const motor = sheet().symbols.find((s) => s.type === 'motor')!;
  st().setPowerCable({ ...powerCableSettings(st().project), modes: { [motor.id]: 'yd' } });
}

beforeEach(() => st().resetProject());

describe('cáp đi song song', () => {
  it('đọc số sợi song song', () => {
    expect(parallelCables('2 cáp 3x25+1x16mm2')).toEqual({ n: 2, one: '3x25+1x16mm2' });
    expect(parallelCables('2x(1x120)mm2')).toEqual({ n: 2, one: '1x120mm2' });
    expect(parallelCables('2x(3xM185+1xM150)mm2')).toEqual({ n: 2, one: '3xM185+1xM150mm2' });
    expect(parallelCables('2 cáp 2x(3x120+1x95)mm2')).toEqual({ n: 4, one: '3x120+1x95mm2' });
    expect(parallelCables('1x1mm2')).toEqual({ n: 1, one: '1x1mm2' });
    // pairs of a signal cable are not parallel cables
    expect(parallelCables('2x(2x0.75)').n).toBe(1);
  });

  it('đọc tiết diện của dây đi đôi', () => {
    expect(conductorSection('2x(1x120)mm2')).toBe(120);
    expect(conductorSection('2x(1xM150)mm2')).toBe(150);
    expect(conductorSection('4x2x0.5')).toBe(0.5);
  });

  it('sao/tam giác 45 kW: 100 m dự phòng 10% là 220 m', () => {
    starDelta('45kW');
    const cables = cableList(st().project);
    expect(cables).toHaveLength(1);
    expect(cables[0].count).toBe(2);
    st().setCableLength(cables[0].key, 100);
    const [total] = cableTotals(cableList(st().project));
    expect(total.type).toBe('3x25+1x16mm2');
    const row = computeAccessories(st().project).find((r) => r.name.includes('3x25+1x16mm2'))!;
    expect(row.qty).toBe(220);
  });
});

describe('cảnh báo mạch động lực', () => {
  it('mạch đúng bảng không có cảnh báo', () => {
    for (const [kw, a, k, t] of [['7.5kW', '25A', '25A', '12-18A'], ['0.75kW', '6A', '9A', '1.6-2.5A'], ['37kW', '100A', '95A', '63-80A'], ['75kW', '250A', '185A', '90-150A']]) {
      st().resetProject();
      feeder(DOL, kw);
      spec(/mccb|mcb/, a);
      spec(/contactor_3p/, k);
      spec(/thermal/, t);
      expect([kw, result().faults]).toEqual([kw, []]);
      expect(result().row!.kw).toBeGreaterThanOrEqual(parseFloat(kw));
    }
  });

  it('rơ le nhiệt sai dải', () => {
    feeder(DOL, '7.5kW');
    spec(/thermal/, '1-1.6A');
    expect(result().faults.join()).toMatch(/1-1.6A quá nhỏ.*15\.5A.*12-18A/);
    spec(/thermal/, '30-40A');
    expect(result().faults.join()).toMatch(/30-40A quá lớn/);
    expect(checkProject(st().project).some((i) => i.rule === 'Mạch động lực' && i.level === 'warn')).toBe(true);
  });

  it('sao/tam giác: nhận cả dòng pha và dòng dây', () => {
    starDelta('45kW');
    for (const [t, ok] of [['37-50A', true], ['80-104A', true], ['12-18A', false], ['110-140A', false]] as const) {
      spec(/thermal/, t);
      expect([t, result().faults.length === 0]).toEqual([t, ok]);
    }
  });

  it('át quá lớn so với động cơ', () => {
    feeder(DOL, '7.5kW');
    spec(/mccb|mcb/, '100A');
    expect(result().faults.join()).toMatch(/100A quá lớn.*25A/);
    expect(result().row).not.toBeNull();
  });

  it('vượt bảng: không điền cáp, báo lỗi; gõ tay thì hết báo thiếu cáp', () => {
    feeder(DOL, '500kW');
    expect(result()).toMatchObject({ row: null, motorRow: null, overTable: true, fieldCable: '' });
    const own = () => sheet().wires.filter((w) => [NO_CABLE, NO_WIRE].includes(w.cableType));
    expect(own().length).toBeGreaterThan(0);
    expect(sheet().wires.some((w) => w.cableAuto && ![NO_CABLE, NO_WIRE].includes(w.cableType))).toBe(false);
    expect(checkProject(st().project).find((i) => i.rule === 'Mạch động lực')).toMatchObject({ level: 'error' });
    expect(computePowerLugs(st().project).warnings.join()).toMatch(/vượt bảng/);
    expect(cableList(st().project).map((c) => c.type)).toEqual([NO_CABLE]);
    for (const w of own()) st().updateWire(sheet().id, w.id, { cableType: '3x(1x300)mm2' });
    expect(checkProject(st().project).find((i) => i.rule === 'Mạch động lực')).toMatchObject({ level: 'warn' });
    expect(computePowerLugs(st().project).warnings.join()).not.toMatch(/vượt bảng/);
    // back in the table: a cable typed by hand stays, the rest is filled again
    spec(/^motor$/, '7.5kW');
    expect(own()).toEqual([]);
  });

  it('át 2000A cho 7.5 kW không kéo theo cáp 400 kW', () => {
    feeder(DOL, '7.5kW');
    spec(/mccb|mcb/, '2000A');
    expect(result()).toMatchObject({ row: null, overTable: true });
    expect(result().faults.join()).toMatch(/2000A vượt bảng/);
  });
});

describe('trùng số dây giữa các trang', () => {
  const isPlain = (n: string) => !!n && !/^\d*(L|N|PE|U|V|W)/.test(n);
  const dup = () => checkProject(st().project).filter((i) => i.rule === 'Trùng số dây');
  const plain = (i: number) => sheet(i).wires.find((w) => isPlain(w.number))!;

  it('báo khi hai trang dùng chung một số cho hai mạch', () => {
    insert(DOL);
    st().addSchematicSheet();
    insert(DOL, 1);
    expect(dup()).toEqual([]);
    st().updateWire(sheet(1).id, plain(1).id, { number: plain(0).number });
    const found = dup().filter((i) => /trang 1 .*trang 2 /.test(i.text));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ level: 'error', sheetId: sheet(1).id });
  });

  it('cùng mạch nối tiếp sang trang khác (điểm ngắt, cùng cầu đấu) thì không báo', () => {
    // lamp → terminal (→ interruption point) on two pages, both wires numbered 7
    const page = (i: number, terminal: string, line?: string) => {
      const make = (id: string, type: string, tag: string, spec: string) => ({ id: `${id}${i}`, type, tag, spec, x: 400, y: 400, rotation: 0 });
      const end = (id: string, type: string, pin: number) => ({ symbolId: `${id}${i}`, pinId: SYMBOL_BY_TYPE[type].pins[pin].id });
      const wire = (id: string, from: object, to: object) => ({ id: `${id}${i}`, number: '7', from, to, cableType: '1x1mm2', color: '' });
      return {
        ...sheet(),
        id: `page${i}`,
        symbols: [make('h', 'lamp', `-H${i}`, ''), make('x', 'terminal', '-X1', terminal), ...(line ? [make('l', 'potential_end_v', line, '')] : [])],
        wires: [wire('a', end('h', 'lamp', 0), end('x', 'terminal', 0)), ...(line ? [wire('b', end('x', 'terminal', 1), end('l', 'potential_end_v', 0))] : [])],
      };
    };
    const found = (...pages: object[]) => checkProject({ ...st().project, schematicSheets: pages } as never).filter((i) => i.rule === 'Trùng số dây').length;
    expect(found(page(1, '1'), page(2, '2'))).toBe(1);
    expect(found(page(1, '5'), page(2, '5'))).toBe(0);
    expect(found(page(1, '1', '7'), page(2, '2', '7'))).toBe(0);
    expect(found(page(1, '1', '7'), page(2, '2', '8'))).toBe(1);
  });
});
