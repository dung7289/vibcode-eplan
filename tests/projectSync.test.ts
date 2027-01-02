import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredProject } from '../src/persistence/projectDb';
import type { Project } from '../src/types';

// Browser storage and project folder kept in memory; the folder is shared by "both computers".
const db = new Map<string, StoredProject>();
const disk = new Map<string, string>();
let permission: PermissionState = 'granted';

vi.mock('../src/persistence/projectDb', () => ({
  listStoredProjects: async () => [...db.values()].map((r) => structuredClone(r)),
  getStoredProject: async (id: string) => {
    await new Promise((r) => setTimeout(r, 2)); // no two saves in the same millisecond
    return structuredClone(db.get(id));
  },
  putStoredProject: async (r: StoredProject) => void db.set(r.id, structuredClone(r)),
  deleteStoredProject: async (id: string) => void db.delete(id),
  getMeta: async (key: string) => (key === 'projectFolder' ? dir : undefined),
  setMeta: async () => undefined,
  deleteMeta: async () => undefined,
}));

const fileHandle = (name: string) => ({
  kind: 'file' as const,
  name,
  getFile: async () => ({ text: async () => disk.get(name)!, lastModified: 0 }),
  createWritable: async () => {
    let text = '';
    return { write: async (t: string) => void (text += t), close: async () => void disk.set(name, text) };
  },
});
const dir = {
  name: 'chung',
  queryPermission: async () => permission,
  requestPermission: async () => (permission = 'granted'),
  getFileHandle: async (name: string, o?: { create?: boolean }) => {
    if (!disk.has(name)) {
      if (!o?.create) throw new DOMException('no file', 'NotFoundError');
      disk.set(name, '');
    }
    return fileHandle(name);
  },
  removeEntry: async (name: string) => void disk.delete(name),
  async *values() {
    for (const name of [...disk.keys()]) yield fileHandle(name);
  },
};
vi.stubGlobal('window', { showDirectoryPicker: async () => dir });

const sync = await import('../src/persistence/projectSync');
const { useStore } = await import('../src/store');

const onDisk = (name: string) => JSON.parse(disk.get(name)!) as Project;
const status = () => sync.useSaveStatus.getState();
const rename = (to: string) => useStore.setState((s) => ({ project: { ...s.project, schematicSheets: s.project.schematicSheets.map((x) => ({ ...x, name: to })) } }));
const pageName = (p: Project) => p.schematicSheets[0].name;
/** The other computer opens the file, renames the page and saves. */
const otherSaves = (file: string, page: string, at: string) => {
  const p = onDisk(file);
  disk.set(file, JSON.stringify({ ...p, updatedAt: at, schematicSheets: p.schematicSheets.map((x) => ({ ...x, name: page })) }));
};
const LATER = '2099-01-01T00:00:00.000Z';

describe('project folder shared by two computers', () => {
  beforeEach(async () => {
    permission = 'granted';
    await sync.chooseFolder(); // saves what the test before left open
    db.clear();
    disk.clear();
    await sync.newProject({ name: 'Tram bom' });
  });

  it('writes every change while nobody else touches the file', async () => {
    rename('A1');
    await sync.saveNow(false);
    rename('A2');
    await sync.saveNow(false);
    expect(pageName(onDisk('Tram bom.json'))).toBe('A2');
    expect(onDisk('Tram bom.json').formatVersion).toBe(1);
    expect([...disk.keys()]).toEqual(['Tram bom.json']);
    expect(status().conflict).toBeNull();
  });

  it('never writes over a version saved by the other computer, whatever its clock says', async () => {
    for (const at of [LATER, '2001-01-01T00:00:00.000Z']) {
      otherSaves('Tram bom.json', `May B ${at}`, at);
      rename('May A');
      await sync.saveNow(false);
      expect(pageName(onDisk('Tram bom.json'))).toBe(`May B ${at}`);
      expect(status().conflict?.folderAt).toBe(at);
      // Ours is safe in the browser meanwhile.
      expect(pageName(db.get(useStore.getState().project.id!)!.project)).toBe('May A');
      await sync.resolveConflict('local');
      expect(status().conflict).toBeNull();
    }
  });

  it('keeps both versions when the folder one is chosen', async () => {
    otherSaves('Tram bom.json', 'May B', LATER);
    rename('May A');
    await sync.saveNow(false);
    await sync.resolveConflict('folder');
    expect(pageName(useStore.getState().project)).toBe('May B');
    expect(pageName(onDisk('Tram bom.json'))).toBe('May B');
    expect([...db.values()].map((r) => pageName(r.project)).sort()).toEqual(['May A', 'May B']);
    expect(disk.size).toBe(2);
    rename('tiep');
    await sync.saveNow(false);
    expect(pageName(onDisk('Tram bom.json'))).toBe('tiep');
  });

  it('keeps both versions when the open one is chosen', async () => {
    otherSaves('Tram bom.json', 'May B', LATER);
    rename('May A');
    await sync.saveNow(false);
    await sync.resolveConflict('local');
    expect(pageName(useStore.getState().project)).toBe('May A');
    expect(pageName(onDisk('Tram bom.json'))).toBe('May A');
    expect([...disk.keys()].map((n) => pageName(onDisk(n))).sort()).toEqual(['May A', 'May B']);
  });

  it('opens the newer version when nothing changed here', async () => {
    otherSaves('Tram bom.json', 'May B', LATER);
    await sync.saveNow(true);
    expect(pageName(useStore.getState().project)).toBe('May B');
    expect(pageName(onDisk('Tram bom.json'))).toBe('May B');
    expect(status().conflict).toBeNull();
    expect(db.size).toBe(1);
  });

  it('compares before writing when the folder is allowed again after a restart', async () => {
    permission = 'prompt';
    rename('May A');
    await sync.saveNow(false); // browser only
    otherSaves('Tram bom.json', 'May B', LATER);
    await sync.allowFolder();
    expect(pageName(onDisk('Tram bom.json'))).toBe('May B');
    expect(status().conflict).not.toBeNull();
    await sync.resolveConflict('folder');
  });

  it('copying everything to the folder leaves versions changed elsewhere alone', async () => {
    const id = useStore.getState().project.id!;
    rename('May A');
    permission = 'prompt';
    await sync.saveNow(false);
    permission = 'granted';
    await sync.newProject({ name: 'Khac' });
    otherSaves('Tram bom.json', 'May B', LATER);
    const r = await sync.copyAllToFolder();
    expect(r.skipped).toEqual(['Tram bom']);
    expect(pageName(onDisk('Tram bom.json'))).toBe('May B');
    expect(pageName(db.get(id)!.project)).toBe('May A');
  });

  it('follows a file renamed by the other computer', async () => {
    const p = onDisk('Tram bom.json');
    disk.delete('Tram bom.json');
    disk.set('Tram moi.json', JSON.stringify({ ...p, name: 'Tram moi', updatedAt: LATER }));
    await sync.saveNow(true);
    expect(useStore.getState().project.name).toBe('Tram moi');
    expect([...disk.keys()]).toEqual(['Tram moi.json']);
  });

  it('does not write over a damaged file, and lists it', async () => {
    disk.set('Tram bom.json', '{"name":"Tram bom","schematicSheets":[{"id":');
    disk.set('khac.json', '{"a":1}');
    rename('May A');
    await sync.saveNow(false);
    expect(disk.get('Tram bom.json')).toContain('"schematicSheets":[{"id":');
    expect(pageName(onDisk('Tram bom (2).json'))).toBe('May A');
    expect((await sync.listProjects()).bad.map((b) => b.fileName)).toEqual(['Tram bom.json']);
  });

  it('does not write over a file of a newer app version', async () => {
    const newer = JSON.stringify({ ...onDisk('Tram bom.json'), formatVersion: 99 });
    disk.set('Tram bom.json', newer);
    rename('May A');
    await sync.saveNow(false);
    expect(disk.get('Tram bom.json')).toBe(newer);
    expect(status().error).toContain('phiên bản phần mềm mới hơn');
  });
});
