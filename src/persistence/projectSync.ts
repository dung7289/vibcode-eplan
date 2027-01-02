import { create } from 'zustand';
import { saveProjectToFile } from './projectFile';
import { v4 as uuid } from 'uuid';
import { useStore } from '../store';
import type { Project } from '../types';
import {
  deleteStoredProject,
  getMeta,
  getStoredProject,
  listStoredProjects,
  putStoredProject,
  setMeta,
  type StoredProject,
} from './projectDb';
import { compareCopies } from './compareCopies';
import {
  fileNameFor,
  folderPermission,
  folderSupported,
  getLinkedFolder,
  listFolderProjects,
  pickFolder,
  readAtName,
  removeProjectFile,
  requestFolderPermission,
  unlinkFolder,
  writeProjectFile,
  type BadFile,
  type DirHandle,
  type FolderProject,
} from './projectFolder';

/**
 * Keeps the open project saved: to the browser on every change (after a short pause), and
 * to its .json file in the linked project folder when the browser allows it. Ctrl+S / "Lưu"
 * saves at once and, being a click, can also re-allow the folder after a browser restart.
 */

export type FolderState = 'unsupported' | 'none' | 'prompt' | 'granted';

interface SaveStatus {
  saving: boolean;
  savedAt: string | null;
  /** Where the last save went. */
  savedToFolder: boolean;
  error: string | null;
  folderState: FolderState;
  folderName: string | null;
  /** File of the open project in the folder. */
  fileName: string | null;
  ready: boolean;
  /** The browser promised to keep this site's data (not wiped when the disk is short of space). */
  persisted: boolean | null;
  /** Bumped when a .json backup is downloaded (the reminder reads the time from localStorage). */
  backupTick: number;
  /** The open project was opened in another tab: this one stops saving until taken back. */
  takenOver: boolean;
  /** The open project was changed here and on another computer: the user chooses (see FolderConflictDialog). */
  conflict: FolderConflict | null;
  /** Something done without being asked, told next to the save state ("loaded the newer version…"). */
  notice: string | null;
}

export interface FolderConflict {
  fileName: string;
  /** Save time of each version. */
  folderAt: string;
  localAt: string;
}

export const useSaveStatus = create<SaveStatus>(() => ({
  saving: false,
  savedAt: null,
  savedToFolder: false,
  error: null,
  folderState: folderSupported() ? 'none' : 'unsupported',
  folderName: null,
  fileName: null,
  ready: false,
  persisted: null,
  backupTick: 0,
  takenOver: false,
  conflict: null,
  notice: null,
}));

const LAST_PROJECT = 'lastProjectId';
const DELAY_MS = 600;

let folder: DirHandle | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let queue: Promise<void> = Promise.resolve();
/** Project object last loaded / saved: no need to save it again. */
let clean: Project | null = null;

function status(patch: Partial<SaveStatus>) {
  useSaveStatus.setState(patch);
}

// ---- One tab per project ----
// The tab that opens a project last owns it: the others stop saving (see TabTakenOverlay).

const tabId = uuid();
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('ve-dien-tabs') : null;

type TabMessage = { type: 'open' | 'saved'; id: string; tab: string };

function announce(type: TabMessage['type'], id: string | undefined) {
  if (id) channel?.postMessage({ type, id, tab: tabId } satisfies TabMessage);
}

channel?.addEventListener('message', (e: MessageEvent<TabMessage>) => {
  const m = e.data;
  if (!m || m.tab === tabId || m.id !== useStore.getState().project.id) return;
  if (m.type === 'open' && !useSaveStatus.getState().takenOver) {
    // Keep what was waiting to be saved, then step aside.
    const pending = timer || useStore.getState().project !== clean;
    void (pending ? saveNow(false) : Promise.resolve()).finally(() => status({ takenOver: true }));
  } else if (m.type === 'saved' && useStore.getState().project === clean && !timer) {
    // The other tab saved what it had pending when this one opened the project: show it.
    void enqueue(async () => {
      const record = await getStoredProject(m.id);
      if (!record) return;
      const copy = await newestCopy(record);
      if (useStore.getState().project === clean) load(copy, false);
    });
  }
});

/** "Làm việc ở tab này": open the newest saved copy of the project here and make the other tab stop. */
export async function takeBackProject(): Promise<void> {
  const id = useStore.getState().project.id;
  const record = id ? await getStoredProject(id) : undefined;
  status({ takenOver: false });
  if (record) {
    load(await newestCopy(record));
  } else {
    announce('open', id);
  }
}

async function refreshFolderState() {
  folder = await getLinkedFolder();
  if (!folderSupported()) return status({ folderState: 'unsupported', folderName: null });
  if (!folder) return status({ folderState: 'none', folderName: null });
  const perm = await folderPermission(folder);
  status({ folderState: perm === 'granted' ? 'granted' : 'prompt', folderName: folder.name });
}

/** Name for this project's file: its own name, unless another file (or a damaged one) has it already. */
async function freeFileName(dir: DirHandle, project: Project, current: string | null): Promise<string> {
  const base = fileNameFor(project.name);
  for (let i = 1; i < 100; i++) {
    const name = i === 1 ? base : base.replace(/\.json$/, ` (${i}).json`);
    if (current && name.toLowerCase() === current.toLowerCase()) return current;
    if ((await readAtName(dir, name)).kind === 'free') return name;
  }
  return `${project.id}.json`;
}

/** The project's file in the folder: where it was last, or wherever another computer renamed it to. */
async function findFile(dir: DirHandle, id: string, fileName: string | undefined): Promise<FolderProject | null> {
  if (fileName) {
    const at = await readAtName(dir, fileName);
    if (at.kind === 'project' && at.file.project.id === id) return at.file;
  }
  const same = (await listFolderProjects(dir)).files.filter((f) => f.project.id === id);
  return same.sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

type FolderWrite =
  | { kind: 'none' }
  | { kind: 'written' }
  /** Changed on another computer: nothing was written. */
  | { kind: 'folder' | 'conflict'; file: FolderProject };

/**
 * Write `record` to its file, unless the file holds a version this computer has not seen.
 * `base`: the version the record was made from, and whether it was edited since.
 */
async function writeToFolder(record: StoredProject, gesture: boolean, base: { localAt?: string; changed: boolean }): Promise<FolderWrite> {
  if (!folder) return { kind: 'none' };
  let ok = (await folderPermission(folder)) === 'granted';
  if (!ok && gesture) ok = await requestFolderPermission(folder);
  status({ folderState: ok ? 'granted' : 'prompt' });
  if (!ok) return { kind: 'none' };
  const file = await findFile(folder, record.id, record.fileName);
  if (file) {
    const which = compareCopies({ diskAt: file.at, folderAt: record.folderAt, ...base });
    if (which !== 'local') return { kind: which, file };
  }
  // Keep the file's name (even one chosen by hand) unless the project was renamed in the app.
  const renamed = !file || file.project.name !== record.name;
  const name = renamed ? await freeFileName(folder, record.project, file?.fileName ?? null) : file.fileName;
  await writeProjectFile(folder, name, { ...record.project, updatedAt: record.updatedAt });
  // Renamed project: the file follows its name.
  if (file && file.fileName !== name) await removeProjectFile(folder, file.fileName).catch(() => {});
  record.fileName = name;
  record.folderAt = record.updatedAt;
  return { kind: 'written' };
}

async function save(project: Project, gesture: boolean) {
  if (!project.id || useSaveStatus.getState().takenOver) return;
  status({ saving: true });
  try {
    const before = await getStoredProject(project.id);
    const changed = project !== clean;
    const now = new Date().toISOString();
    // Saved again without a change: still the same version (a new stamp would look like an edit
    // to the other computers).
    const updatedAt = changed || !before ? now : before.updatedAt;
    const record: StoredProject = {
      id: project.id,
      name: project.name,
      updatedAt,
      project: { ...project, updatedAt },
      fileName: before?.fileName,
      folderAt: before?.folderAt,
    };
    let result: FolderWrite = { kind: 'none' };
    try {
      result = await writeToFolder(record, gesture, { localAt: before ? before.updatedAt : project.updatedAt, changed });
    } catch (err) {
      status({ error: `Không ghi được vào thư mục: ${err instanceof Error ? err.message : err}` });
    }
    if (result.kind === 'folder') {
      if (useStore.getState().project === project) {
        // Nothing of ours to save: show what the other computer saved.
        load(await takeFile(result.file), false);
        status({ saving: false, savedAt: result.file.at, savedToFolder: true, error: null, notice: TOOK_NEWER });
        return;
      }
      result = { kind: 'none' }; // edited while the folder was read: the save that follows decides
    }
    await putStoredProject(record);
    await setMeta(LAST_PROJECT, project.id);
    announce('saved', project.id);
    const toFolder = result.kind === 'written';
    if (useStore.getState().project.id === project.id) {
      if (useStore.getState().project === project) clean = project;
      status({
        fileName: record.fileName ?? null,
        conflict: result.kind === 'conflict' ? conflictOf(result.file, updatedAt) : toFolder ? null : useSaveStatus.getState().conflict,
      });
    }
    status({ saving: false, savedAt: now, savedToFolder: toFolder, notice: null, ...(toFolder ? { error: null } : {}) });
    if (!folder) status({ error: null });
  } catch (err) {
    status({ saving: false, error: `Không lưu được: ${err instanceof Error ? err.message : err}` });
  }
}

const TOOK_NEWER = 'Đã mở bản mới hơn do máy khác lưu trong thư mục';

const conflictOf = (file: FolderProject, localAt: string): FolderConflict => ({ fileName: file.fileName, folderAt: file.at, localAt });

/** The folder's version becomes the one kept in the browser. */
async function takeFile(file: FolderProject): Promise<Copy> {
  const { project, fileName, at } = file;
  await putStoredProject({ id: project.id!, name: project.name, updatedAt: at, project, fileName, folderAt: at });
  return { project, fileName, conflict: null };
}

function enqueue(job: () => Promise<void>): Promise<void> {
  queue = queue.then(job, job);
  return queue;
}

/** Save the open project now (Ctrl+S / "Lưu"). Call from a click or key press to re-allow the folder. */
export function saveNow(gesture = true): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  const project = useStore.getState().project;
  return enqueue(() => save(project, gesture));
}

/** Finish any pending save before switching project. */
async function flush() {
  if (timer || useStore.getState().project !== clean) await saveNow(false);
  else await queue;
}

/** A project ready to be opened. */
interface Copy {
  project: Project;
  fileName: string | null;
  conflict: FolderConflict | null;
}

function load({ project, fileName, conflict }: Copy, claim = true) {
  const { project: shown, activeSheetId, activePanelId } = useStore.getState();
  useStore.getState().loadProject(project);
  clean = useStore.getState().project;
  // The same project again (a newer version of it): stay on the page being looked at.
  if (shown.id === clean.id) {
    if (clean.schematicSheets.some((s) => s.id === activeSheetId)) useStore.setState({ activeSheetId });
    if (clean.panelSheets.some((p) => p.id === activePanelId)) useStore.setState({ activePanelId });
  }
  status({ fileName, conflict, notice: null });
  void setMeta(LAST_PROJECT, clean.id);
  if (claim) announce('open', clean.id);
}

/**
 * The copy of a project to open: the folder's when another computer saved it since and nothing
 * is waiting here, else the browser's (with the conflict to settle, when both changed).
 */
async function newestCopy(record: StoredProject): Promise<Copy> {
  const local: Copy = { project: record.project, fileName: record.fileName ?? null, conflict: null };
  if (!folder || (await folderPermission(folder)) !== 'granted') return local;
  try {
    const file = await findFile(folder, record.id, record.fileName);
    if (!file) return local;
    const which = compareCopies({ diskAt: file.at, folderAt: record.folderAt, localAt: record.updatedAt, changed: false });
    if (which === 'folder') return await takeFile(file);
    if (which === 'conflict') local.conflict = conflictOf(file, record.updatedAt);
  } catch {
    // The file cannot be read now: the browser copy is still there.
  }
  return local;
}

/** Back in this window: another computer may have saved the open project meanwhile. */
async function checkFolder() {
  const idle = () => !timer && useStore.getState().project === clean && !useSaveStatus.getState().takenOver && !useSaveStatus.getState().conflict;
  if (!folder || !idle()) return;
  const id = clean?.id;
  const record = id ? await getStoredProject(id) : undefined;
  if (!record) return;
  const copy = await newestCopy(record);
  if (!idle() || clean?.id !== id) return;
  if (copy.conflict) status({ conflict: copy.conflict });
  else if (copy.project !== record.project) {
    load(copy, false);
    status({ savedAt: copy.project.updatedAt ?? null, savedToFolder: true, notice: TOOK_NEWER });
  }
}

/**
 * Settle a conflict. The version not chosen is kept as a project of its own, so nothing drawn on
 * either computer is lost.
 */
export function resolveConflict(keep: 'folder' | 'local'): Promise<void> {
  return enqueue(async () => {
    const { conflict } = useSaveStatus.getState();
    const mine = useStore.getState().project;
    if (!conflict || !folder || !mine.id) return;
    const before = await getStoredProject(mine.id);
    const file = await findFile(folder, mine.id, conflict.fileName);
    if (file && keep === 'folder') {
      await addCopy(mine, `${mine.name} (bản của máy này ${shortTime(conflict.localAt)})`);
      load(await takeFile(file), false);
      status({ savedAt: file.at, savedToFolder: true, error: null });
      return;
    }
    if (file) {
      await addCopy(file.project, `${file.project.name} (bản trong thư mục ${shortTime(file.at)})`);
      // That version is now seen and kept: ours may replace it.
      if (before) await putStoredProject({ ...before, fileName: file.fileName, folderAt: file.at });
    }
    status({ conflict: null });
    await save(mine, true);
  });
}

/** "02-01 14h05": usable in a file name. */
function shortTime(iso: string): string {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, '0');
  return Number.isNaN(d.getTime()) ? '' : `${two(d.getDate())}-${two(d.getMonth() + 1)} ${two(d.getHours())}h${two(d.getMinutes())}`;
}

/** Store `source` as a new project, in the browser and in the folder when it may be written. */
async function addCopy(source: Project, name: string): Promise<void> {
  const updatedAt = new Date().toISOString();
  const project: Project = { ...structuredClone(source), id: uuid(), name, updatedAt };
  const record: StoredProject = { id: project.id!, name, updatedAt, project };
  await putStoredProject(record);
  if (folder && (await folderPermission(folder)) === 'granted') {
    const fileName = await freeFileName(folder, project, null);
    await writeProjectFile(folder, fileName, project);
    await putStoredProject({ ...record, fileName, folderAt: updatedAt });
  }
}

let started = false;

/** Ask the browser not to wipe the projects kept in it when the disk runs short of space. */
async function keepStorage() {
  const storage = navigator.storage;
  if (!storage?.persisted) return;
  let ok = await storage.persisted();
  if (!ok && storage.persist) ok = await storage.persist();
  status({ persisted: ok });
}

const BACKUP_KEY = (id: string) => `ve-dien:backup:${id}`;

/** When a .json copy of project `id` was last downloaded (null: never). */
export function lastBackup(id: string | undefined): string | null {
  if (!id) return null;
  try {
    return localStorage.getItem(BACKUP_KEY(id));
  } catch {
    return null;
  }
}

/** "Xuất JSON": download a copy of the open project and remember when (for the backup reminder). */
export function exportBackup(project: Project): void {
  saveProjectToFile(project);
  if (!project.id) return;
  try {
    localStorage.setItem(BACKUP_KEY(project.id), new Date().toISOString());
  } catch {
    // private mode: the reminder just keeps showing
  }
  status({ backupTick: useSaveStatus.getState().backupTick + 1 });
}

/** Open the last project and start saving changes automatically. Call once at start-up. */
export async function initProjectSync() {
  if (started) return;
  started = true;
  void keepStorage().catch(() => status({ persisted: false }));
  try {
    await refreshFolderState();
    const lastId = await getMeta<string>(LAST_PROJECT);
    const record = lastId ? await getStoredProject(lastId) : undefined;
    if (record) {
      load(await newestCopy(record));
    } else {
      clean = useStore.getState().project;
    }
  } catch (err) {
    status({ error: `Không mở được bộ nhớ trình duyệt: ${err instanceof Error ? err.message : err}` });
  }
  status({ ready: true });

  useStore.subscribe((state, prev) => {
    if (state.project === prev.project || state.project === clean || useSaveStatus.getState().takenOver) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const latest = useStore.getState().project;
      if (latest === clean) return; // only opened, not changed
      void enqueue(() => save(latest, false));
    }, DELAY_MS);
  });
  // Leaving the tab: save what is pending right away.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer) void saveNow(false);
  });
  window.addEventListener('focus', () => void enqueue(() => checkFolder().catch(() => {})));
}

// ---- Project manager ----

export interface ProjectEntry {
  id: string;
  name: string;
  updatedAt: string;
  inBrowser: boolean;
  fileName: string | null;
  sheets: number;
  panels: number;
}

/** Projects in the browser and in the linked folder, newest first (one row per project); `bad`: files that cannot be opened. */
export async function listProjects(): Promise<{ projects: ProjectEntry[]; bad: BadFile[] }> {
  await refreshFolderState();
  const rows = new Map<string, ProjectEntry>();
  let bad: BadFile[] = [];
  for (const r of await listStoredProjects()) {
    rows.set(r.id, {
      id: r.id,
      name: r.name,
      updatedAt: r.updatedAt,
      inBrowser: true,
      fileName: null,
      sheets: r.project.schematicSheets.length,
      panels: r.project.panelSheets.length,
    });
  }
  if (folder && useSaveStatus.getState().folderState === 'granted') {
    const found = await listFolderProjects(folder);
    bad = found.bad;
    for (const f of found.files) {
      const id = f.project.id ?? `file:${f.fileName}`;
      const updatedAt = f.at;
      const row = rows.get(id);
      if (row) {
        if (!row.fileName || updatedAt > row.updatedAt) row.fileName = f.fileName;
        if (updatedAt > row.updatedAt) Object.assign(row, { updatedAt, name: f.project.name });
      } else {
        rows.set(id, {
          id,
          name: f.project.name,
          updatedAt,
          inBrowser: false,
          fileName: f.fileName,
          sheets: f.project.schematicSheets.length,
          panels: f.project.panelSheets.length,
        });
      }
    }
  }
  return { projects: [...rows.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), bad };
}

/** The project in file `fileName` of the folder; throws (with a message for the user) when it cannot be opened. */
async function projectInFolder(dir: DirHandle, fileName: string): Promise<FolderProject> {
  const at = await readAtName(dir, fileName);
  if (at.kind !== 'project') throw new Error(`Không mở được "${fileName}": file đã bị xóa hoặc bị hỏng.`);
  return at.file;
}

export async function openProject(entry: ProjectEntry): Promise<void> {
  await flush();
  const record = entry.inBrowser ? await getStoredProject(entry.id) : undefined;
  if (record) {
    load(await newestCopy({ ...record, fileName: record.fileName ?? entry.fileName ?? undefined }));
    return;
  }
  if (!folder || !entry.fileName) return;
  const { project, fileName, at } = await projectInFolder(folder, entry.fileName);
  load({ project, fileName, conflict: null }); // loadProject gives a file without id one
  // Keep a browser copy, and remember which file it belongs to.
  const p = useStore.getState().project;
  await enqueue(async () => {
    await putStoredProject({ id: p.id!, name: p.name, updatedAt: at, project: p, fileName, folderAt: at });
    // A file written by hand / an older version: store its new id in it.
    if (!project.id && folder) await writeProjectFile(folder, fileName, { ...p, updatedAt: at });
  });
}

/** Start an empty project; `init`: name and title block information chosen in "Dự án mới". */
export async function newProject(init?: Partial<Pick<Project, 'name' | 'titleInfo' | 'titleBlockId' | 'titleBlocks'>>): Promise<void> {
  await flush();
  useStore.getState().resetProject();
  if (init) {
    const clean = Object.fromEntries(Object.entries(init).filter(([, v]) => v !== undefined));
    useStore.setState((s) => ({ project: { ...s.project, ...clean } }));
  }
  status({ fileName: null, takenOver: false, conflict: null });
  await saveNow(false);
}

/** The copy of project `id` already kept on this computer, if any (to ask before a file replaces it). */
export async function storedProjectInfo(id: string | undefined): Promise<{ name: string; updatedAt: string; fileName?: string } | null> {
  if (!id) return null;
  const r = await getStoredProject(id);
  return r ? { name: r.name, updatedAt: r.updatedAt, fileName: r.fileName } : null;
}

/**
 * Open a project from a .json file chosen with "Mở file JSON" (e.g. sent by a colleague).
 * `asCopy`: the file becomes a new project beside the one with the same id on this computer,
 * instead of replacing it (an old backup must not silently overwrite newer work).
 */
export async function importProject(project: Project, asCopy = false): Promise<void> {
  await flush();
  if (asCopy) project = { ...project, id: uuid(), name: `${project.name} (bản sao)` };
  useStore.getState().loadProject(project);
  const p = useStore.getState().project;
  status({ takenOver: false, conflict: null });
  announce('open', p.id);
  const existing = await getStoredProject(p.id!);
  status({ fileName: existing?.fileName ?? null });
  await saveNow(false);
}

export async function duplicateProject(entry: ProjectEntry): Promise<void> {
  await flush();
  const record = await getStoredProject(entry.id);
  let source: Project | undefined;
  if (record) source = (await newestCopy(record)).project;
  else if (folder && entry.fileName) source = (await projectInFolder(folder, entry.fileName)).project;
  if (source) await addCopy(source, `${source.name} (bản sao)`);
}

/** Remove a project from the browser and, if asked, its file from the folder. Not the open one. */
export async function deleteProject(entry: ProjectEntry, alsoFile: boolean): Promise<void> {
  if (entry.inBrowser) await deleteStoredProject(entry.id);
  if (alsoFile && folder && entry.fileName) await removeProjectFile(folder, entry.fileName);
}

// ---- Folder ----

/** Choose the project folder (click), then save the open project into it. */
export async function chooseFolder(): Promise<void> {
  folder = await pickFolder();
  status({ folderState: 'granted', folderName: folder.name, error: null });
  await saveNow(true);
}

/** Re-allow the linked folder after a browser restart (click). */
export async function allowFolder(): Promise<boolean> {
  if (!folder) return false;
  const ok = await requestFolderPermission(folder);
  status({ folderState: ok ? 'granted' : 'prompt' });
  if (ok) await saveNow(true);
  return ok;
}

export async function forgetFolder(): Promise<void> {
  await unlinkFolder();
  folder = null;
  status({ folderState: folderSupported() ? 'none' : 'unsupported', folderName: null, fileName: null, savedToFolder: false });
}

/**
 * Write every browser project into the folder (after linking it the first time). One that
 * another computer changed there is left alone (`skipped`): opening it settles which to keep.
 */
export async function copyAllToFolder(): Promise<{ written: number; skipped: string[] }> {
  const out = { written: 0, skipped: [] as string[] };
  if (!folder || !(await requestFolderPermission(folder))) return out;
  await saveNow(true);
  for (const r of await listStoredProjects()) {
    if (r.id === useStore.getState().project.id) {
      if (useSaveStatus.getState().savedToFolder) out.written++;
      else out.skipped.push(r.name);
      continue;
    }
    const record = { ...r };
    const result = await writeToFolder(record, true, { localAt: r.updatedAt, changed: false });
    if (result.kind === 'written') {
      await putStoredProject(record);
      out.written++;
    } else if (result.kind === 'conflict') out.skipped.push(r.name);
    else if (result.kind === 'folder') await takeFile(result.file); // newer there, nothing new here
  }
  return out;
}
