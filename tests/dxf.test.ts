import { describe, expect, it } from 'vitest';
import { aciToHex, decodeDxfBytes, exportCadDocumentToDxf, hexToAci, parseDxfToCadDocument } from '../src/utils/dxfEngine';
import type { CadDocument } from '../src/types/cad';

const doc: CadDocument = {
  name: 'Thử',
  units: 'mm',
  activeLayer: '0',
  layers: [
    { name: '0', color: '#ffffff', visible: true, locked: false, lineType: 'CONTINUOUS' },
    { name: 'KHUNG', color: '#ff0000', visible: true, locked: false, lineType: 'DASHED' },
  ],
  entities: [
    { id: 'l', type: 'line', layer: 'KHUNG', x1: 0, y1: 0, x2: 800, y2: 0 },
    { id: 'c', type: 'circle', layer: '0', cx: 100, cy: 50, r: 11 },
    { id: 'a', type: 'arc', layer: '0', cx: 0, cy: 0, r: 20, startAngle: 0, endAngle: 90 },
    { id: 'p', type: 'polyline', layer: '0', closed: true, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 }] },
    { id: 't', type: 'text', layer: '0', x: 5, y: 5, text: 'Tủ điện Ø22', height: 3.5 },
  ],
};

describe('DXF', () => {
  it('xuất rồi đọc lại giữ hình và lớp', () => {
    const { doc: back } = parseDxfToCadDocument(exportCadDocumentToDxf(doc), 'Thử');
    expect(back.layers.map((l) => l.name)).toEqual(expect.arrayContaining(['0', 'KHUNG']));
    expect(back.layers.find((l) => l.name === 'KHUNG')?.lineType).toBe('DASHED');
    const line = back.entities.find((e) => e.type === 'line');
    expect(line).toMatchObject({ layer: 'KHUNG', x1: 0, y1: 0, x2: 800, y2: 0 });
    expect(back.entities.find((e) => e.type === 'circle')).toMatchObject({ cx: 100, cy: 50, r: 11 });
    const arc = back.entities.find((e) => e.type === 'arc');
    expect(arc).toMatchObject({ r: 20, startAngle: 0, endAngle: 90 });
    const poly = back.entities.find((e) => e.type === 'polyline');
    expect(poly).toMatchObject({ closed: true });
    expect(poly && 'points' in poly ? poly.points.length : 0).toBe(3);
    const text = back.entities.find((e) => e.type === 'text');
    expect(text && 'text' in text ? text.text : '').toBe('Tủ điện Ø22');
  });

  it('giải mã ký tự đặc biệt của AutoCAD', () => {
    const dxf = [
      '0', 'SECTION', '2', 'ENTITIES',
      '0', 'TEXT', '8', '0', '10', '1', '20', '2', '40', '2.5', '1', '%%c22 \\U+0110\\U+1EA6U',
      '0', 'ENDSEC', '0', 'EOF', '',
    ].join('\n');
    const { doc: d } = parseDxfToCadDocument(dxf);
    const t = d.entities.find((e) => e.type === 'text');
    expect(t && 'text' in t ? t.text : '').toBe('Ø22 ĐẦU');
  });

  it('decodeDxfBytes: UTF-8 và windows-1252', () => {
    expect(decodeDxfBytes(new TextEncoder().encode('Đầu cos'))).toBe('Đầu cos');
    expect(decodeDxfBytes(new Uint8Array([0x44, 0xe9, 0x62, 0x75, 0x74]))).toBe('Début');
  });

  it('màu ACI ↔ hex', () => {
    expect(aciToHex(1)).toBe('#ff0000');
    expect(hexToAci('#ff0000')).toBe(1);
    expect(hexToAci(aciToHex(5))).toBe(5);
  });
});
