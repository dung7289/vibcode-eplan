import { describe, expect, it } from 'vitest';
import { useStore } from '../src/store';
import { checkProject } from '../src/reports';
import type { SymbolInstance } from '../src/types';

const sym = (id: string, type: string, tag: string, x: number, pinLabels?: string[]): SymbolInstance => ({
  id, type, x, y: 100, rotation: 0, tag, spec: '', pinLabels,
});
const issuesFor = (symbols: SymbolInstance[]) =>
  checkProject({ ...useStore.getState().project, schematicSheets: [{ id: 's', name: 'T', symbols, wires: [] }] }).filter(
    (i) => i.rule === 'Trùng mã thiết bị' || i.rule === 'Trùng tiếp điểm',
  );

describe('công tắc / nút ấn nhiều khối tiếp điểm', () => {
  it('công tắc xoay vẽ 2 lần (13-14 và 23-24) không phải lỗi', () => {
    expect(issuesFor([sym('a', 'selector_switch', '-1S3', 100), sym('b', 'selector_switch', '-1S3', 300, ['23', '24'])])).toEqual([]);
  });

  it('cùng một khối tiếp điểm 2 lần thì báo trùng tiếp điểm', () => {
    const out = issuesFor([sym('a', 'selector_switch', '-1S3', 100), sym('b', 'selector_switch', '-1S3', 300)]);
    expect(out).toHaveLength(1);
    expect(out[0].rule).toBe('Trùng tiếp điểm');
    expect(out[0].text).toContain('13-14');
    expect(out[0].text).toContain('23-24');
  });

  it('thiết bị thường cùng mã vẫn báo trùng mã', () => {
    const out = issuesFor([sym('a', 'motor', '-M1', 100), sym('b', 'motor', '-M1', 300)]);
    expect(out.map((i) => i.rule)).toEqual(['Trùng mã thiết bị']);
  });
});
