import { describe, expect, it } from 'vitest';
import { nextName, nextSimilarName, previewName } from '../src/numbering';

const ctx = { letter: 'K', page: 3, column: 5 };

describe('nextName', () => {
  it('đếm tiếp theo số lớn nhất cùng tiền tố', () => {
    expect(nextName('-{P}{N}', ctx, new Set())).toBe('-K1');
    expect(nextName('-{P}{N}', ctx, new Set(['-K1', '-K4', '-Q9']))).toBe('-K5');
  });

  it('theo trang và đệm số 0', () => {
    expect(nextName('-{P}{S}{NN}', ctx, new Set(['-K301']))).toBe('-K302');
    expect(nextName('-{S}{P}{N}', ctx, new Set(['-2K7']))).toBe('-3K1');
  });

  it('không có {N}: thêm chữ a, b… khi trùng', () => {
    expect(nextName('{S}.{C}', ctx, new Set())).toBe('3.5');
    expect(nextName('{S}.{C}', ctx, new Set(['3.5']))).toBe('3.5a');
    expect(nextName('{S}.{C}', ctx, new Set(['3.5', '3.5a']))).toBe('3.5b');
  });

  it('previewName cho các tên liên tiếp', () => {
    expect(previewName('-{P}{N}', ctx)).toEqual(['-K1', '-K2', '-K3']);
    expect(previewName('{N}', ctx, 2)).toEqual(['1', '2']);
  });

  it('nextSimilarName không trùng tên đã dùng', () => {
    const used = new Set(['-K1', '-K2']);
    const n = nextSimilarName('-K1', used);
    expect(used.has(n)).toBe(false);
  });
});
