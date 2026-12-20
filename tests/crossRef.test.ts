import { describe, expect, it } from 'vitest';
import { buildCrossRefs } from '../src/crossRef';
import type { SchematicSheet, SymbolInstance } from '../src/types';

let n = 0;
const sym = (type: string, tag: string, x: number, extra: Partial<SymbolInstance> = {}): SymbolInstance => ({
  id: `s${++n}`,
  type,
  x,
  y: 200,
  rotation: 0,
  tag,
  spec: '',
  ...extra,
});
const sheet = (symbols: SymbolInstance[]): SchematicSheet => ({ id: `p${++n}`, name: 'Trang', symbols, wires: [] });

describe('buildCrossRefs', () => {
  it('tiếp điểm trỏ về trang.cột của cuộn hút', () => {
    const coil = sym('contactor_coil', '-K1', 100);
    const no = sym('contactor_no', '-K1', 600);
    const refs = buildCrossRefs([sheet([]), sheet([coil, no])]);
    const c = refs.contacts.get(no.id)!;
    expect(c.problem).toBeUndefined();
    expect(c.coil?.page).toBe(2);
    expect(c.coil?.ref).toMatch(/^\/2\.\d+$/);
    expect(refs.coilList.map((x) => x.tag)).toEqual(['-K1']);
    expect(refs.coils.size).toBe(1);
  });

  it('báo thiếu cuộn hút, trừ tiếp điểm rơ le nhiệt', () => {
    const no = sym('contactor_no', '-K2', 100);
    const th = sym('thermal_nc', '-F2', 300);
    const refs = buildCrossRefs([sheet([no, th])]);
    expect(refs.contacts.get(no.id)?.problem).toBe('Chưa có cuộn hút -K2');
    expect(refs.contacts.get(th.id)?.problem).toBeUndefined();
  });

  it('báo trùng cặp tiếp điểm', () => {
    const coil = sym('contactor_coil', '-K1', 100);
    const a = sym('contactor_no', '-K1', 300);
    const b = sym('contactor_no', '-K1', 500);
    const refs = buildCrossRefs([sheet([coil, a, b])]);
    expect(refs.contacts.get(a.id)?.problem).toBeUndefined();
    expect(refs.contacts.get(b.id)?.problem).toMatch(/^Trùng cặp 13-14 với \/1\.\d+$/);
  });

  it('báo dùng quá số tiếp điểm của thiết bị', () => {
    const coil = sym('contactor_coil', '-K1', 100);
    const a = sym('contactor_no', '-K1', 300);
    const b = sym('contactor_no', '-K1', 500, { pinLabels: ['23', '24'] });
    const refs = buildCrossRefs([sheet([coil, a, b])]);
    expect(refs.contacts.get(b.id)?.problem).toBe('-K1 chỉ có 1 NO (đã dùng 2)');
    expect(refs.coils.get('-K1') ?? [...refs.coils.values()][0]).toBeTruthy();
  });

  it('thiết bị khai báo thêm tiếp điểm phụ thì không báo lỗi', () => {
    const coil = sym('contactor_coil', '-K1', 100, { auxContacts: { no: 2, nc: 2 } });
    const a = sym('contactor_no', '-K1', 300);
    const b = sym('contactor_no', '-K1', 500, { pinLabels: ['23', '24'] });
    const refs = buildCrossRefs([sheet([coil, a, b])]);
    expect(refs.contacts.get(b.id)?.problem).toBeUndefined();
  });
});
