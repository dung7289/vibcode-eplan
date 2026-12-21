import { describe, expect, it } from 'vitest';
import { useStore } from '../src/store';
import { checkProject, terminalDiagram } from '../src/reports';
import { endpointLabel } from '../src/geometry';
import { SYMBOL_BY_TYPE } from '../src/data/symbolLibrary';
import { schematicParts } from '../src/layoutSync';
import type { SchematicSheet, SymbolInstance } from '../src/types';

// Biến tần -1A1 (hộp đen) có cầu đấu R, S bên trong, mã -X1 do kéo từ thư viện vào.
const sym = (id: string, type: string, tag: string, x: number, y: number, spec: string, extra: Partial<SymbolInstance> = {}): SymbolInstance => ({
  id, type, x, y, rotation: 0, tag, spec, ...extra,
});
const page = (id: string, boxTag: string): SchematicSheet => ({
  id,
  name: id,
  symbols: [
    sym(`${id}box`, 'black_box_free', boxTag, 100, 100, 'GD270', { width: 400, height: 120 }),
    sym(`${id}r`, 'terminal', '-X1', 140, 140, 'R', { box: `${id}box` }),
    sym(`${id}s`, 'terminal', '-X1', 180, 140, 'S', { box: `${id}box` }),
    sym(`${id}x`, 'terminal', '-X5', 700, 300, '1'),
  ],
  wires: [],
});
const project = (...sheets: SchematicSheet[]) => ({ ...useStore.getState().project, schematicSheets: sheets });

describe('cầu đấu trong thiết bị (hộp đen)', () => {
  it('copy thiết bị sang trang khác: không báo trùng số kẹp cầu đấu của thiết bị', () => {
    const issues = checkProject(project(page('p1', '-1A1'), page('p2', '-2A1'))).filter((i) => i.rule === 'Trùng số kẹp');
    // Chỉ dãy cầu đấu thật -X5:1 vẽ 2 lần mới là lỗi.
    expect(issues.map((i) => i.text.split(' ')[0])).toEqual(['-X5:1']);
  });

  it('cùng số trong một thiết bị vẫn báo trùng, ghi theo mã thiết bị', () => {
    const p = page('p1', '-1A1');
    p.symbols.push(sym('dup', 'terminal', '', 220, 140, 'R', { box: 'p1box' }));
    const issues = checkProject(project(p)).filter((i) => i.rule === 'Trùng số kẹp' || i.rule === 'Thiếu mã');
    expect(issues).toHaveLength(1);
    expect(issues[0].text).toMatch(/^-1A1:R dùng 2 lần/);
  });

  it('không cần tên dãy, nhãn đầu dây theo thiết bị, không vào bảng hàng kẹp / bố trí', () => {
    const p = page('p1', '-1A1');
    expect(endpointLabel(p.symbols, 'p1r', 'p1', SYMBOL_BY_TYPE)).toBe('-1A1:R');
    const strips = terminalDiagram(project(p)).map((s) => s.tag);
    expect(strips).toEqual(['-X5']);
    expect([...schematicParts([p]).keys()]).not.toContain('-X1');
  });
});
