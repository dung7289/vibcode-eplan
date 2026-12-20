import { beforeAll, describe, expect, it } from 'vitest';
import { useStore } from '../src/store';
import { applyProjectTemplate } from '../src/projectTemplates';
import { applyPowerCables, autoStartMode, sizeProject, tracePowerCircuits } from '../src/powerCable';
import { buildCrossRefs } from '../src/crossRef';
import { cableCores, computeAccessories, conductorSection } from '../src/accessories';
import { estimateSheetRows, estimateJson } from '../src/export/estimate';
import { nextRevMark, withRevisions } from '../src/revisions';
import type { Project } from '../src/types';

// One real project: the "Tủ bơm" template (DOL circuit -Q1 → -K1 → -F1 → -M1 7.5kW).
let project: Project;
beforeAll(() => {
  applyProjectTemplate('pump');
  project = useStore.getState().project;
});

describe('dự án mẫu tủ bơm', () => {
  it('có 4 trang và mạch khởi động trực tiếp', () => {
    expect(project.schematicSheets.map((s) => s.name)).toEqual(['Cấp nguồn', 'Động lực', 'Điều khiển', 'PLC']);
    const tags = project.schematicSheets[1].symbols.map((s) => s.tag);
    expect(tags).toEqual(expect.arrayContaining(['-Q1', '-K1', '-F1', '-M1']));
    expect(project.panelSheets[0].widthMm).toBe(800);
    expect(project.panelSheets[0].devices.length).toBeGreaterThan(0);
  });

  it('tham chiếu chéo không có lỗi', () => {
    const refs = buildCrossRefs(project.schematicSheets);
    const problems = [...refs.contacts.values()].filter((c) => c.problem);
    expect(problems).toEqual([]);
    expect(refs.coilList.map((c) => c.tag)).toContain('-K1');
  });
});

describe('tính cáp động lực', () => {
  it('dò được mạch động cơ -M1 và chọn cáp theo 7.5kW', () => {
    const circuits = tracePowerCircuits(project);
    expect(circuits).toHaveLength(1);
    const c = circuits[0];
    expect(c.motor.tag).toBe('-M1');
    expect(autoStartMode(c)).toBe('direct');
    const roles = c.devices.map((d) => d.role).sort();
    expect(roles).toEqual(expect.arrayContaining(['breaker', 'contactor', 'thermal']));
    const [{ r }] = sizeProject(project);
    expect(r.row?.kw).toBeGreaterThanOrEqual(7.5);
    expect(r.fieldCable).toMatch(/mm2$/);
    expect(r.coreCable).toMatch(/^1x[\d.]+mm2$/);
  });

  it('applyPowerCables ghi cáp vào dây động lực, dây điều khiển giữ mặc định', () => {
    const next = applyPowerCables(project);
    const [{ r }] = sizeProject(project);
    const power = next.schematicSheets[1].wires.filter((w) => w.cableAuto);
    expect(power.length).toBeGreaterThan(0);
    for (const w of power) expect([r.fieldCable, r.coreCable]).toContain(w.cableType);
    expect(applyPowerCables(next)).toBe(next);
  });
});

describe('vật tư phụ và tiên lượng', () => {
  it('đọc tiết diện và số lõi', () => {
    expect(conductorSection('1x1.5mm2')).toBe(1.5);
    expect(conductorSection('4x2.5mm2')).toBe(2.5);
    expect(conductorSection('CVV 2x1,5')).toBe(1.5);
    expect(cableCores('3x6+1x4mm2')).toBe(4);
    expect(cableCores('1x1mm2')).toBe(1);
  });

  it('có dây, đầu cos, nhãn, chặn DIN', () => {
    const rows = computeAccessories(applyPowerCables(project));
    const groups = new Set(rows.map((r) => r.group));
    for (const g of ['wire', 'lug', 'label', 'din']) expect(groups.has(g as never)).toBe(true);
    for (const r of rows) {
      // a cable without a length in the Cáp table counts 0 m and says so
      if (r.qty === 0) expect(r.note).toMatch(/chưa nhập chiều dài/);
      else expect(r.qty).toBeGreaterThan(0);
      expect(Number.isInteger(r.qty)).toBe(true);
      expect(r.formula.startsWith('=')).toBe(true);
    }
  });

  it('bảng tiên lượng kết thúc bằng dòng cộng hạng mục', () => {
    const rows = estimateSheetRows(project);
    const last = rows[rows.length - 1];
    expect(last[1]).toBe('THM');
    expect(String(last[7])).toMatch(/^=SUMIF\(A6:A\d+,">0",H6:H\d+\)$/);
    const items = rows.filter((r) => r[1] === 'TT');
    expect(items.length).toBeGreaterThan(0);
    for (const r of items) {
      // devices: a count; accessories: the quantity formula rounded up
      if (typeof r[5] === 'string') expect(r[5]).toMatch(/^=ROUNDUP\(/);
      else expect(r[5]).toBeGreaterThan(0);
      expect(String(r[7])).toMatch(/^=F\d+\*G\d+$/);
    }
    expect(items.some((r) => String(r[5]).startsWith('=ROUNDUP('))).toBe(true);
    const json = JSON.parse(estimateJson(project));
    expect(json.items.length).toBeGreaterThan(0);
    for (const it of json.items) expect(typeof it.qty).toBe('number');
  });
});

describe('sửa đổi (revision)', () => {
  it('nextRevMark', () => {
    expect(nextRevMark(undefined)).toBe('A');
    expect(nextRevMark('A')).toBe('B');
    expect(nextRevMark('Z')).toBe('AA');
    expect(nextRevMark('01')).toBe('02');
    expect(nextRevMark('b')).toBe('c');
    expect(nextRevMark('R9')).toBe('R10');
  });

  it('withRevisions điền và xoá ô sửa đổi của khung tên', () => {
    const revs = [
      { id: '1', rev: 'A', date: '01/12/2026', desc: 'Phát hành lần đầu', by: 'X' },
      { id: '2', rev: 'B', date: '15/12/2026', desc: 'Đổi cáp', by: 'X' },
    ];
    const a = withRevisions(project, revs);
    expect(a.titleInfo?.REVISION).toBe('B');
    expect(a.titleInfo?.REVISION_DATE).toBe('15/12/2026');
    const b = withRevisions({ ...project, ...a }, []);
    expect(b.titleInfo?.REVISION).toBeUndefined();
  });
});
