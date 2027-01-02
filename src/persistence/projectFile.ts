import { v4 as uuid } from 'uuid';
import type { Project } from '../types';

/**
 * Format of the .json project file. Raise it when an older app could no longer read (or would
 * damage) a new file: it then refuses the file instead of opening it half-empty.
 */
export const FORMAT_VERSION = 1;

/** Text of a project's .json file, stamped with the format version. */
export function serializeProject(project: Project): string {
  return JSON.stringify({ ...project, formatVersion: FORMAT_VERSION }, null, 2);
}

export function saveProjectToFile(project: Project): void {
  downloadText(serializeProject(project), `${project.name || 'du-an'}.json`, 'application/json');
}

/** Download `text` as file `name` (characters Windows does not allow become _). */
export function downloadText(text: string, name: string, type = 'text/plain'): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const dot = name.lastIndexOf('.');
  const base = (dot > 0 ? name.slice(0, dot) : name).replace(/[<>:"/\\|?*]+/g, '_').trim() || 'file';
  a.download = base + (dot > 0 ? name.slice(dot) : '');
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoked later: some browsers (Firefox) still read the link after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The file is a project, but from a newer app: it must be neither opened nor overwritten. */
export class NewerFormatError extends Error {}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const damaged = (what: string) => new Error(`File dự án bị hỏng hoặc thiếu dữ liệu: ${what}.`);

/** Is this JSON meant to be a project (maybe a damaged one), not some other .json file? */
export function looksLikeProject(value: unknown): boolean {
  return isObj(value) && ('schematicSheets' in value || 'panelSheets' in value);
}

/** A list of a page: left out of the file = empty (hand-made files), anything else but a list = damaged. */
function listOf(page: Obj, key: string, where: string): Obj[] {
  const list = page[key];
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || !list.every(isObj)) throw damaged(`${where}, phần "${key}"`);
  return list;
}

const text = (v: unknown) => (v === undefined || v === null ? '' : String(v));

function checkSymbol(s: Obj, where: string): Obj {
  if (typeof s.id !== 'string' || typeof s.type !== 'string' || !isNum(s.x) || !isNum(s.y)) {
    throw damaged(`${where}, ký hiệu ${text(s.tag) || text(s.id) || '(không tên)'}`);
  }
  return { ...s, rotation: isNum(s.rotation) ? s.rotation : 0, tag: text(s.tag), spec: text(s.spec) };
}

function checkWire(w: Obj, where: string): Obj {
  const end = (e: unknown) => isObj(e) && typeof e.symbolId === 'string' && typeof e.pinId === 'string';
  if (typeof w.id !== 'string' || !end(w.from) || !end(w.to)) throw damaged(`${where}, dây ${text(w.number) || text(w.id) || '(chưa số)'}`);
  return { ...w, number: text(w.number), cableType: text(w.cableType), color: text(w.color) };
}

function checkDevice(d: Obj, where: string): Obj {
  if (typeof d.id !== 'string' || typeof d.type !== 'string' || !isNum(d.xMm) || !isNum(d.yMm)) {
    throw damaged(`${where}, thiết bị ${text(d.tag) || text(d.id) || '(không tên)'}`);
  }
  return { ...d, rotation: isNum(d.rotation) ? d.rotation : 0, tag: text(d.tag), spec: text(d.spec) };
}

const LISTS = ['titleBlocks', 'revisions', 'layoutIgnore', 'partLibrary'];
const OBJECTS = ['numbering', 'powerCable', 'titleInfo', 'cableLengths', 'accessories', 'lugs', 'cadDocument'];

/**
 * Check a project read from a file before it is opened: what a hand-made file may leave out is
 * filled in, real damage is reported in words (an unchecked file would fail half-way through
 * opening). Throws an Error with a message for the user.
 */
export function checkProjectData(value: unknown): Project {
  if (!isObj(value) || !Array.isArray(value.schematicSheets) || !Array.isArray(value.panelSheets) || typeof value.name !== 'string') {
    throw new Error('File không đúng định dạng dự án.');
  }
  if (isNum(value.formatVersion) && value.formatVersion > FORMAT_VERSION) {
    throw new NewerFormatError(
      `Dự án "${value.name}" được lưu bằng phiên bản phần mềm mới hơn. Hãy cập nhật phần mềm trên máy này rồi mở lại.`,
    );
  }
  const project: Obj = { ...value };
  for (const key of [...LISTS, ...OBJECTS, 'id', 'updatedAt']) {
    const v = project[key];
    if (v === undefined) continue;
    const ok = LISTS.includes(key) ? Array.isArray(v) : OBJECTS.includes(key) ? isObj(v) : typeof v === 'string';
    if (v === null) delete project[key];
    else if (!ok) throw damaged(`phần "${key}"`);
  }
  project.schematicSheets = value.schematicSheets.map((sh: unknown, i) => {
    const where = `trang sơ đồ ${i + 1}`;
    if (!isObj(sh)) throw damaged(where);
    return {
      ...sh,
      id: text(sh.id) || uuid(),
      name: text(sh.name) || `Trang ${i + 1}`,
      symbols: listOf(sh, 'symbols', where).map((s) => checkSymbol(s, where)),
      wires: listOf(sh, 'wires', where).map((w) => checkWire(w, where)),
    };
  });
  project.panelSheets = value.panelSheets.map((p: unknown, i) => {
    const where = `trang layout ${i + 1}`;
    if (!isObj(p)) throw damaged(where);
    if (!isNum(p.widthMm) || !isNum(p.heightMm) || p.widthMm <= 0 || p.heightMm <= 0) throw damaged(`${where}, kích thước tủ`);
    return {
      ...p,
      id: text(p.id) || uuid(),
      name: text(p.name) || `Tủ điện ${i + 1}`,
      devices: listOf(p, 'devices', where).map((d) => checkDevice(d, where)),
    };
  });
  return project as unknown as Project;
}

/** Project in the text of a .json file; throws an Error with a message for the user. */
export function parseProject(json: string): Project {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new Error('Không thể đọc file JSON (file bị cắt cụt hoặc hỏng).');
  }
  return checkProjectData(value);
}

export async function loadProjectFromFile(file: File): Promise<Project> {
  let json: string;
  try {
    json = await file.text();
  } catch {
    throw new Error('Không thể đọc file.');
  }
  return parseProject(json);
}
