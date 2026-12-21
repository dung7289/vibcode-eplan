import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../src/store';
import type { SchematicSheet, SymbolInstance } from '../src/types';
import type { CircuitMacro } from '../src/macros';

// A device box -1A1 (GD270) with pins R, S, T, COM; a loose point named S1 lying in it but
// not yet a member (tag -X1); and a numbered terminal strip -X2:1 outside.
const sym = (id: string, type: string, tag: string, x: number, y: number, spec: string, extra: Partial<SymbolInstance> = {}): SymbolInstance => ({
  id, type, x, y, rotation: 0, tag, spec, ...extra,
});
const symbols: SymbolInstance[] = [
  sym('box', 'black_box_free', '-1A1', 100, 100, 'GD270', { width: 400, height: 120 }),
  sym('r', 'devpoint_u', '-1A1', 120, 100, 'R', { box: 'box' }),
  sym('s', 'devpoint_u', '-1A1', 160, 100, 'S', { box: 'box' }),
  sym('t', 'devpoint_u', '-1A1', 200, 100, 'T', { box: 'box' }),
  sym('com', 'devpoint_d', '-1A1', 300, 180, 'COM', { box: 'box' }),
  sym('s1', 'devpoint_u', '-X1', 360, 100, 'S1'),
  sym('x', 'terminal', '-X2', 700, 300, '1'),
];

const specs = (sh: SchematicSheet) => sh.symbols.filter((s) => s.type !== 'black_box_free').map((s) => s.spec).sort();

beforeEach(() => {
  const s = useStore.getState();
  const page: SchematicSheet = { id: 'p1', name: 'Trang 1', symbols, wires: [] };
  useStore.setState({ project: { ...s.project, schematicSheets: [page] }, activeSheetId: 'p1', activeTab: 'wiring' });
});

describe('chép giữ nguyên tên chân', () => {
  it('nhân bản trang: chân thiết bị giữ R, S, T, COM, S1', () => {
    useStore.getState().duplicateSheet('p1');
    const copy = useStore.getState().project.schematicSheets[1];
    const sp = specs(copy);
    for (const n of ['R', 'S', 'T', 'COM', 'S1']) expect(sp).toContain(n);
    // The box got a new tag and its pins follow it.
    const box = copy.symbols.find((s) => s.type === 'black_box_free')!;
    expect(box.tag).not.toBe('-1A1');
    for (const p of copy.symbols.filter((s) => s.box === box.id)) expect(p.tag).toBe(box.tag);
  });

  it('chèn mạch mẫu: chân thiết bị giữ tên, hàng kẹp số tiếp tục', () => {
    const macro: CircuitMacro = { id: 'm', name: 'GD270', symbols, wires: [] };
    useStore.getState().insertMacro('p1', macro, { x: 100, y: 600 });
    const sh = useStore.getState().project.schematicSheets[0];
    const added = sh.symbols.filter((s) => !symbols.some((o) => o.id === s.id));
    const sp = added.filter((s) => s.type !== 'black_box_free').map((s) => s.spec);
    for (const n of ['R', 'S', 'T', 'COM', 'S1']) expect(sp).toContain(n);
    // The numbered strip -X2 counts on: the copy of -X2:1 is -X2:2.
    expect(added.find((s) => s.type === 'terminal')!.spec).toBe('2');
  });
});
