import { describe, expect, it } from 'vitest';
import { checkProjectData, parseProject, serializeProject } from '../src/persistence/projectFile';
import { useStore } from '../src/store';

const page = { id: 's1', name: 'T1', symbols: [], wires: [] };
const panel = { id: 'p1', name: 'Tủ', widthMm: 800, heightMm: 1000, devices: [] };
const base = { name: 'X', schematicSheets: [page], panelSheets: [panel] };
const broken = (patch: object) => () => checkProjectData({ ...base, ...patch });

describe('project file check', () => {
  it('round-trips a project', () => {
    const p = useStore.getState().project;
    expect(parseProject(serializeProject(p))).toEqual({ ...p, formatVersion: 1 });
  });

  it('opens hand-made files that leave lists out', () => {
    const p = checkProjectData({ name: 'X', schematicSheets: [{ name: 'T1' }], panelSheets: [{ widthMm: 600, heightMm: 800 }] });
    useStore.getState().loadProject(p);
    expect(useStore.getState().project.schematicSheets[0].symbols).toEqual([]);
    expect(p.schematicSheets[0].id).toBeTruthy();
    expect(p.panelSheets[0].devices).toEqual([]);
  });

  it('says what is damaged', () => {
    expect(() => parseProject('{"name":')).toThrow('cắt cụt');
    expect(() => checkProjectData({ a: 1 })).toThrow('không đúng định dạng');
    expect(broken({ schematicSheets: [page, null] })).toThrow('trang sơ đồ 2');
    expect(broken({ schematicSheets: [{ ...page, symbols: {} }] })).toThrow('"symbols"');
    expect(broken({ schematicSheets: [{ ...page, symbols: [{ id: 'a', type: 'motor', tag: '-M1', x: null, y: 0 }] }] })).toThrow('-M1');
    expect(broken({ schematicSheets: [{ ...page, wires: [{ id: 'w', number: '5' }] }] })).toThrow('dây 5');
    expect(broken({ panelSheets: [{ ...panel, widthMm: undefined }] })).toThrow('kích thước tủ');
    expect(broken({ revisions: 'x' })).toThrow('"revisions"');
    expect(broken({ formatVersion: 2 })).toThrow('phiên bản phần mềm mới hơn');
  });
});
