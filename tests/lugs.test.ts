import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../src/store';
import { applyProjectTemplate } from '../src/projectTemplates';
import { BUILTIN_MACROS } from '../src/macros';
import { accessorySettings, computeAccessories } from '../src/accessories';
import { cableConductors, chooseLug, computePowerLugs } from '../src/lugs';
import { terminalByModel, terminalByPart } from '../src/data/terminals';
import { ABB_DRIVES } from '../src/data/abbParts';
import { lsParts } from '../src/data/lsParts';
import { SCHNEIDER_DRIVES } from '../src/data/schneiderParts';
import { powerCableSettings } from '../src/powerCable';
import type { SymbolInstance } from '../src/types';

const st = () => useStore.getState();
const EMPTY = structuredClone(st().project);
const project = () => st().project;
const counts = () => Object.fromEntries(computePowerLugs(project()).rows.map((r) => [r.code, r.qty]));
const symbol = (tag: string) => project().schematicSheets.flatMap((s) => s.symbols).find((s) => s.tag === tag)!;
function edit(tag: string, patch: Partial<SymbolInstance>) {
  const sheet = project().schematicSheets.find((s) => s.symbols.some((x) => x.tag === tag))!;
  st().updateSymbol(sheet.id, symbol(tag).id, patch);
}

beforeEach(() => {
  st().loadProject(structuredClone(EMPTY));
});

describe('đọc cáp và chọn đầu cos', () => {
  it('số lõi và tiết diện của cáp', () => {
    expect(cableConductors('3x10+1x6mm2')).toEqual({ phase: { n: 1, mm2: 10 }, pe: { n: 1, mm2: 6 } });
    expect(cableConductors('2 cáp 3x6+1x4mm2')).toEqual({ phase: { n: 2, mm2: 6 }, pe: { n: 2, mm2: 4 } });
    expect(cableConductors('2x(3x120+1x95)')).toEqual({ phase: { n: 2, mm2: 120 }, pe: { n: 2, mm2: 95 } });
    expect(cableConductors('1x2,5mm2')?.phase).toEqual({ n: 1, mm2: 2.5 });
    expect(cableConductors('')).toBeNull();
  });

  it('loại cos theo cực đấu và cỡ dây', () => {
    const plate = { kind: 'plate', stud: 4, source: '' } as const;
    const bolt = { kind: 'screw', stud: 8, source: '' } as const;
    expect(chooseLug(10, { kind: 'clamp', source: '' }, 'fork').code).toBe('E10-12');
    expect(chooseLug(2.5, plate, 'fork').code).toBe('SV2-4');
    expect(chooseLug(4, plate, 'ring').code).toBe('RV5.5-4');
    expect(chooseLug(4, plate, 'ferrule').code).toBe('E4009');
    // a stud never takes a fork or a ferrule
    expect(chooseLug(4, bolt, 'fork').code).toBe('RV5.5-8');
    expect(chooseLug(4, bolt, 'ferrule').code).toBe('RV5.5-8');
    expect(chooseLug(35, bolt, 'fork').code).toBe('SC35-8');
  });

  it('cực đấu theo mã LS', () => {
    expect(terminalByModel('MC-9b', null)).toMatchObject({ stud: 4, maxWidth: 9.6 });
    expect(terminalByModel('MC-75a', null)).toMatchObject({ kind: 'screw', stud: 8, maxWidth: 17 });
    expect(terminalByModel('ABN53c', 50)?.stud).toBe(5);
    expect(terminalByModel('ABN103c', 100)?.stud).toBe(8);
    for (const p of lsParts()) expect(terminalByPart(p.key, false), p.orderNr).toBeTruthy();
    for (const [type, size] of [['0002', 4], ['0029', 5], ['0044', 6]] as const) expect(terminalByPart(`FUJI.FRN${type}E3S-4G`, false), type).toMatchObject({ stud: size, assumed: false });
  });

  it('cực đấu của biến tần Schneider, ABB', () => {
    for (const d of [...SCHNEIDER_DRIVES, ...ABB_DRIVES]) expect(terminalByPart(d.key, false), d.order).toBeTruthy();
    expect(terminalByPart('SE.ATV630D90N4', false)).toMatchObject({ kind: 'clamp', assumed: false });
    expect(terminalByPart('SE.ATV630C11N4', false)).toMatchObject({ kind: 'screw', stud: 10, maxWidth: 24, assumed: false });
    expect(terminalByPart('SE.ATV610C16N4', false)).toMatchObject({ stud: 10, assumed: true });
    // the two housings of the 22 kW ATV212
    expect(terminalByPart('SE.ATV212HD22N4S', false)?.stud).toBe(6);
    expect(terminalByPart('SE.ATV212HD22N4', false)?.stud).toBe(10);
    expect(terminalByPart('ABB.ACS580-01-363A-4', false)?.kind).toBe('clamp');
    expect(terminalByPart('ABB.ACS580-01-106A-4', true)?.kind).toBe('clamp');
    expect(terminalByPart('ABB.ACS580-01-145A-4', true)).toMatchObject({ kind: 'screw', stud: 8, assumed: true });
  });
});

describe('bảng đầu cos của dự án', () => {
  it('mạch khởi động trực tiếp 7,5 kW', () => {
    applyProjectTemplate('pump');
    // Q1 and M1 on M5 screws, K1 and F1 clamps, the earth core of the motor cable at both ends
    expect(counts()).toEqual({ 'E10-12': 6, 'SC10-5': 6, 'RV5.5-5': 1, 'RV5.5-6': 1 });
    const r = computePowerLugs(project(), 10);
    expect(r.plugged).toBe(3);
    expect(r.terminals.find((t) => t.tags.includes('-K1'))?.model).toBe('chưa ghi mã (mạch 7,5 kW)');
    expect(r.notes).toHaveLength(1);
    expect(r.rows.find((x) => x.code === 'SC10-5')?.order).toBe(7);
  });

  it('rơ le nhiệt lắp rời thì có dây khởi - rơ le', () => {
    applyProjectTemplate('pump');
    st().setLugs({ plugRelay: false });
    expect(counts()['E10-12']).toBe(12);
  });

  it('chọn khởi LS thì cos theo cỡ vít của khởi', () => {
    applyProjectTemplate('pump');
    edit('-K1', { spec: 'MC-18b' });
    expect(counts()).toMatchObject({ 'SC10-4': 3, 'E10-12': 3 });
    // 10 mm² lugs are not sold with an M4 hole
    expect(computePowerLugs(project()).warnings.some((w) => w.includes('-K1'))).toBe(true);
  });

  it('tự chọn cực đấu', () => {
    applyProjectTemplate('pump');
    const q = computePowerLugs(project()).terminals.find((t) => t.tags.includes('-Q1'))!;
    st().setLugs({ terminals: { [q.key]: 'M8' } });
    expect(counts()).toMatchObject({ 'SC10-8': 3, 'SC10-5': 3 });
    expect(computePowerLugs(project()).terminals.find((t) => t.key === q.key)).toMatchObject({ manual: true });
  });

  it('sao / tam giác: hai cáp đến động cơ', () => {
    applyProjectTemplate('pump');
    const s = powerCableSettings(project());
    st().setPowerCable({ ...s, modes: { [symbol('-M1').id]: 'yd' } });
    const r = computePowerLugs(project());
    const at = (tag: string) => r.rows.reduce((n, x) => n + (x.places.find((p) => p.tag === tag)?.n ?? 0), 0);
    // 2 × 3 phases + 2 earth cores
    expect(at('-M1')).toBe(8);
    expect(at('PE')).toBe(2);
  });

  it('sao / tam giác vẽ hai khởi vào cùng cọc động cơ: mỗi khởi một cáp', () => {
    applyProjectTemplate('pump');
    const p = structuredClone(project());
    const sheet = p.schematicSheets.find((s) => s.symbols.some((x) => x.tag === '-M1'))!;
    const id = (tag: string) => sheet.symbols.find((x) => x.tag === tag)!.id;
    const [f1, m1, k1] = [id('-F1'), id('-M1'), id('-K1')];
    // -K2 beside -K1, from the same supply straight to the motor
    sheet.symbols.push({ ...sheet.symbols.find((x) => x.id === k1)!, id: 'k2', tag: '-K2', x: 900 });
    const swap = (e: { symbolId: string; pinId: string }) => (e.symbolId === k1 ? { ...e, symbolId: 'k2' } : { ...e });
    const isPower = (w: (typeof sheet.wires)[number], a: string, b: string) => [w.from.symbolId, w.to.symbolId].sort().join() === [a, b].sort().join();
    for (const w of sheet.wires.filter((x) => isPower(x, id('-Q1'), k1))) sheet.wires.push({ ...w, id: `a${w.id}`, from: swap(w.from), to: swap(w.to) });
    const motorWires = sheet.wires.filter((x) => isPower(x, f1, m1));
    const relayWires = sheet.wires.filter((x) => isPower(x, k1, f1));
    const end = (w: (typeof sheet.wires)[number], s: string) => (w.from.symbolId === s ? w.from : w.to);
    motorWires.forEach((w, i) => sheet.wires.push({ ...w, id: `b${w.id}`, from: { ...end(relayWires[i], k1), symbolId: 'k2' }, to: end(w, m1) }));
    st().loadProject(p);
    st().setPowerCable({ ...powerCableSettings(project()), modes: { [m1]: 'yd' } });
    const r = computePowerLugs(project());
    const at = (tag: string) => r.rows.reduce((n, x) => n + (x.places.find((q) => q.tag === tag)?.n ?? 0), 0);
    expect(at('-M1')).toBe(8);
    expect(at('-K2')).toBe(6);
  });

  it('biến tần chưa nối đất thì nhắc', () => {
    st().insertMacro(project().schematicSheets[0].id, BUILTIN_MACROS.find((m) => m.id === 'builtin-vfd')!);
    const r = computePowerLugs(project());
    expect(r.terminals.map((t) => t.device)).toContain('Biến tần');
    expect(r.warnings.some((w) => w.startsWith('-T1') && w.includes('tiếp địa'))).toBe(true);
  });

  it('vật tư phụ khớp bảng đầu cos, không đếm hai lần', () => {
    applyProjectTemplate('pump');
    const { sparePct } = accessorySettings(project());
    const lugs = computeAccessories(project()).filter((a) => a.group === 'lug');
    for (const r of computePowerLugs(project(), sparePct).rows) expect(lugs.find((l) => l.id === `lug:${r.code}`)?.qty).toBe(r.order);
    // the rest: 6 control wires, two ferrules each
    expect(lugs.filter((l) => l.id === 'lug:E1008').map((l) => l.calc)).toEqual([expect.stringMatching(/^12 /)]);
  });
});
