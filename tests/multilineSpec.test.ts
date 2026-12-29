import { describe, expect, it } from 'vitest';
import { schematicParts } from '../src/layoutSync';
import { schematicPageToCadEntities } from '../src/utils/dxfEngine';
import { oneLine, textLines } from '../src/text';
import type { SchematicSheet } from '../src/types';

const page: SchematicSheet = {
  id: 'p1',
  name: 'p1',
  symbols: [{ id: 'h1', type: 'lamp', x: 200, y: 200, rotation: 0, tag: '-1H1', spec: 'ĐỎ\nDừng' }],
  wires: [],
};

describe('công dụng thiết bị ghi trên nhiều dòng', () => {
  it('DXF: mỗi dòng là một dòng chữ riêng', () => {
    const texts = schematicPageToCadEntities(page).flatMap((e) => (e.type === 'text' ? [e] : []));
    const red = texts.find((t) => t.text === 'ĐỎ');
    const stop = texts.find((t) => t.text === 'Dừng');
    expect(red && stop).toBeTruthy();
    expect(stop!.y).toBeLessThan(red!.y);
  });

  it('DXF: hộp đen (chữ nằm trong khung) cũng tách dòng', () => {
    const box = { id: 'b1', type: 'black_box_free', x: 200, y: 200, rotation: 0, tag: '-1A1', spec: 'GD270\nBơm 1', width: 200, height: 120 };
    const texts = schematicPageToCadEntities({ ...page, symbols: [box] }).flatMap((e) => (e.type === 'text' ? [e.text] : []));
    expect(texts).toEqual(expect.arrayContaining(['GD270', 'Bơm 1']));
  });

  it('layout tủ và bảng vật tư: gộp lại một dòng', () => {
    expect(schematicParts([page]).get('-1H1')!.spec).toBe('ĐỎ Dừng');
  });

  it('dòng trống ở cuối không vẽ', () => {
    expect(textLines('ĐỎ\r\nDừng\n')).toEqual(['ĐỎ', 'Dừng']);
    expect(textLines('')).toEqual([]);
    expect(oneLine('ĐỎ \n Dừng\n')).toBe('ĐỎ Dừng');
  });
});
