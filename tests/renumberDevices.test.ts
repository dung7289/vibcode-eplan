import { describe, expect, it } from 'vitest';
import { renumberDeviceTags } from '../src/numbering';
import type { Project, SchematicSheet, SymbolInstance } from '../src/types';

let n = 0;
const sym = (type: string, tag: string, x: number, y: number): SymbolInstance => ({ id: `s${++n}`, type, x, y, rotation: 0, tag, spec: '' });
const sheet = (symbols: SymbolInstance[]): SchematicSheet => ({ id: `p${++n}`, name: 'Trang', symbols, wires: [] });
const project = (...sheets: SchematicSheet[]): Project => ({ name: 'T', schematicSheets: sheets, panelSheets: [] }) as unknown as Project;
const tags = (p: Project, page = 0) => p.schematicSheets[page].symbols.map((s) => s.tag);

describe('renumberDeviceTags', () => {
  it('xếp theo vị trí cuộn hút, không theo tiếp điểm', () => {
    // power circuit on the left: main contacts of -KA, then -KB; coils further right: -KB first
    const p = project(
      sheet([
        sym('contactor_3p', '-K11', 100, 100),
        sym('contactor_3p', '-K12', 400, 100),
        sym('contactor_coil', '-K12', 1000, 600),
        sym('contactor_coil', '-K11', 1400, 600),
        sym('contactor_no', '-K11', 1000, 400),
      ]),
    );
    expect(tags(renumberDeviceTags(p))).toEqual(['-K2', '-K1', '-K1', '-K2', '-K2']);
  });

  it('trái qua phải theo cột, trong một cột từ trên xuống', () => {
    const p = project(
      sheet([
        sym('relay_coil', '-K7', 1400, 300),
        sym('relay_coil', '-K8', 200, 700),
        sym('relay_coil', '-K9', 200, 300),
        sym('mcb_1p', '-Q5', 900, 200),
        sym('mcb_1p', '-Q6', 300, 200),
      ]),
    );
    expect(tags(renumberDeviceTags(p))).toEqual(['-K3', '-K2', '-K1', '-Q2', '-Q1']);
  });

  it('cuộn hút ở trang sau thì tiếp điểm trang trước theo số của cuộn hút', () => {
    const p = project(
      sheet([sym('contactor_3p', '-K21', 100, 100), sym('contactor_3p', '-K22', 400, 100)]),
      sheet([sym('contactor_coil', '-K22', 200, 400), sym('contactor_coil', '-K21', 800, 400)]),
    );
    const out = renumberDeviceTags(p);
    expect(tags(out, 0)).toEqual(['-K2', '-K1']);
    expect(tags(out, 1)).toEqual(['-K1', '-K2']);
  });
});
