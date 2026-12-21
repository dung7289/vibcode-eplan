import { beforeAll, describe, expect, it } from 'vitest';
import { useStore } from '../src/store';
import { applyProjectTemplate } from '../src/projectTemplates';
import { renumberWires } from '../src/numbering';
import type { Project } from '../src/types';

// "Tủ bơm" template: DOL circuit -Q1 → -K1 → -F1 → -M1 on the "Động lực" page.
let project: Project;
beforeAll(() => {
  applyProjectTemplate('pump');
  project = renumberWires(useStore.getState().project);
});

const wiresOf = (p: Project, name: string) => {
  const sh = p.schematicSheets.find((s) => s.name === name)!;
  const tag = new Map(sh.symbols.map((s) => [s.id, s.tag]));
  return sh.wires.map((w) => ({ n: w.number, a: tag.get(w.from.symbolId), pa: w.from.pinId, b: tag.get(w.to.symbolId), pb: w.to.pinId }));
};

describe('số dây động lực theo pha', () => {
  it('đoạn -Q1 → -K1 là L1-1, L2-1, L3-1, đoạn sau đánh tiếp', () => {
    const wires = wiresOf(project, 'Động lực');
    const between = (x: string, y: string) =>
      wires.filter((w) => (w.a === x && w.b === y) || (w.a === y && w.b === x)).map((w) => w.n).sort();
    const qk = between('-Q1', '-K1');
    expect(qk).toHaveLength(3);
    const n = qk[0].split('-')[1];
    expect(qk).toEqual([`L1-${n}`, `L2-${n}`, `L3-${n}`]);
    const kf = between('-K1', '-F1');
    expect(kf).toHaveLength(3);
    const m = kf[0].split('-')[1];
    expect(m).not.toBe(n);
    expect(kf).toEqual([`L1-${m}`, `L2-${m}`, `L3-${m}`]);
  });

  it('dây điều khiển vẫn theo quy tắc số dây thường', () => {
    const control = wiresOf(project, 'Điều khiển').map((w) => w.n);
    expect(control.some((n) => /^L\d-\d+$/.test(n))).toBe(false);
  });

  it('tắt tuỳ chọn thì dây động lực đánh như dây thường', () => {
    const off = renumberWires({ ...project, numbering: { tagPattern: '-{P}{N}', wirePattern: '{N}', powerByPhase: false } });
    expect(wiresOf(off, 'Động lực').some((w) => /^L\d-\d+$/.test(w.n))).toBe(false);
  });

  it('MCCB ra cầu đấu (không có động cơ) vẫn đánh L1-x, hai bên cầu đấu cùng số', () => {
    const sym = (id: string, type: string, tag: string, y: number, spec = '') => ({ id, type, x: 200, y, rotation: 0, tag, spec });
    const wire = (id: string, a: string, ap: string, b: string, bp: string) => ({
      id, number: '', from: { symbolId: a, pinId: ap }, to: { symbolId: b, pinId: bp }, cableType: '', color: '',
    });
    const symbols = [
      sym('q', 'mccb', '-Q1', 100),
      sym('t1', 'terminal', '-X1', 300, '12'),
      sym('t2', 'terminal', '-X1', 300, '15'),
      sym('t3', 'terminal', '-X1', 300, '18'),
      sym('k', 'contactor_no', '-K1', 500),
    ];
    const wires = [
      wire('a', 'q', 'p2', 't1', 'p1'),
      wire('b', 'q', 'p4', 't2', 'p1'),
      wire('c', 'q', 'p6', 't3', 'p1'),
      wire('d', 't1', 'p2', 'k', 'p1'),
      wire('e', 'k', 'p2', 'q', 'p1'),
    ];
    const p = renumberWires({ ...project, schematicSheets: [{ id: 's', name: 'Cấp nguồn', symbols, wires }] });
    const n = Object.fromEntries(p.schematicSheets[0].wires.map((w) => [w.id, w.number]));
    const k = n.a.split('-')[1];
    expect([n.a, n.b, n.c]).toEqual([`L1-${k}`, `L2-${k}`, `L3-${k}`]);
    expect(n.d).toBe(n.a);
  });

  it('dây động lực vẽ mới và chép ra tự lấy số L1-x (không cần đánh số lại)', () => {
    const sym = (id: string, type: string, tag: string, x: number, y: number) => ({ id, type, x, y, rotation: 0, tag, spec: '' });
    const page = { id: 'pw', name: 'Mới', symbols: [sym('q', 'mccb', '-Q9', 100, 100), sym('k', 'contactor_3p', '-K9', 100, 300)], wires: [] };
    useStore.setState({ project: { ...project, schematicSheets: [page] }, activeSheetId: 'pw', activeTab: 'wiring', autoConnect: false });
    const st = useStore.getState();
    for (const n of [2, 4, 6]) {
      st.startWire({ symbolId: 'q', pinId: `p${n}` });
      useStore.getState().finishWire('pw', { symbolId: 'k', pinId: `p${n - 1}` });
    }
    const drawn = useStore.getState().project.schematicSheets[0].wires.map((w) => w.number).sort();
    expect(drawn).toEqual(['L1-1', 'L2-1', 'L3-1']);
    // Copy the whole circuit: the copy is a new segment, L1-2 …
    useStore.setState({ selectedIds: ['q', 'k'], selection: null });
    useStore.getState().duplicateSelection();
    const all = useStore.getState().project.schematicSheets[0].wires.map((w) => w.number).sort();
    expect(all).toEqual(['L1-1', 'L1-2', 'L2-1', 'L2-2', 'L3-1', 'L3-2']);
  });
});
