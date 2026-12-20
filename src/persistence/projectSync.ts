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
import {
  fileNameFor,
  folderPermission,
  folderSupported,
  getLinkedFolder,
  listFolderProjects,
  pickFolder,
  removeProjectFile,
  requestFolderPermission,
  unlinkFolder,
  writeProjectFile,
  type DirHandle,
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
      if (record && useStore.getState().project === clean) load((await newestCopy(record)).project, record.fileName ?? null, false);
    });
  }
});

/** "Làm việc ở tab này": open the newest saved copy of the project here and make the other tab stop. */
export async function takeBackProject(): Promise<void> {
  const id = useStore.getState().project.id;
  const record = id ? await getStoredProject(id) : undefined;
  status({ takenOver: false });
  if (record) {
    const { project, fileName } = await newestCopy(record);
    load(project, fileName);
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

/** Name for this project's file: its own name, unless another project's file has it already. */
async function freeFileName(dir: DirHandle, project: Project, current: string | null): Promise<string> {
  const base = fileNameFor(project.name);
  for (let i = 1; i < 100; i++) {
    const name = i === 1 ? base : base.replace(/\.json$/, ` (${i}).json`);
    if (current && name.toLowerCase() === current.toLowerCase()) return current;
    try {
      const file = await (await dir.getFileHandle(name)).getFile();
      const other = JSON.parse(await file.text()) as Project;
      if (other.id === project.id) return name;
    } catch {
      return name; // no such file (or unreadable): free to use
    }
  }
  return `${project.id}.json`;
}

async function writeToFolder(record: StoredProject, gesture: boolean, renamed: boolean): Promise<boolean> {
  if (!folder) return false;
  let ok = (await folderPermission(folder)) === 'granted';
  if (!ok && gesture) ok = await requestFolderPermission(folder);
  status({ folderState: ok ? 'granted' : 'prompt' });
  if (!ok) return false;
  // Keep the file's name (even one chosen by hand) unless the project was renamed in the app.
  const name = record.fileName && !renamed ? record.fileName : await freeFileName(folder, record.project, record.fileName ?? null);
  await writeProjectFile(folder, name, record.project);
  // Renamed project: the file follows its name.
  if (record.fileName && record.fileName !== name) await removeProjectFile(folder, record.fileName).catch(() => {});
  record.fileName = name;
  status({ fileName: name });
  return true;
}

async function save(project: Project, gesture: boolean) {
  if (!project.id || useSaveStatus.getState().takenOver) return;
  status({ saving: true });
  try {
    const before = await getStoredProject(project.id);
    const updatedAt = new Date().toISOString();
    const record: StoredProject = {
      id: project.id,
      name: project.name,
      updatedAt,
      project: { ...project, updatedAt },
      fileName: before?.fileName,
    };
    let toFolder = false;
    try {
      toFolder = await writeToFolder(record, gesture, !!before && before.name !== project.name);
    } catch (err) {
      status({ error: `Không ghi được vào thư mục: ${err instanceof Error ? err.message : err}` });
    }
    await putStoredProject(record);
    await setMeta(LAST_PROJECT, project.id);
    announce('saved', project.id);
    if (useStore.getState().project === project) clean = project;
    status({ saving: false, savedAt: updatedAt, savedToFolder: toFolder, ...(toFolder ? { error: null } : {}) });
    if (!folder) status({ error: null });
  } catch (err) {
    status({ saving: false, error: `Không lưu được: ${err instanceof Error ? err.message : err}` });
  }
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

function load(project: Project, fileName: string | null, claim = true) {
  useStore.getState().loadProject(project);
  clean = useStore.getState().project;
  status({ fileName });
  void setMeta(LAST_PROJECT, clean.id);
  if (claim) announce('open', clean.id);
}

/** Newest of the browser copy and the folder file of a project. */
async function newestCopy(record: StoredProject): Promise<{ project: Project; fileName: string | null }> {
  let project = record.project;
  if (folder && record.fileName && (await folderPermission(folder)) === 'granted') {
    try {
      const file = await (await folder.getFileHandle(record.fileName)).getFile();
      const onDisk = JSON.parse(await file.text()) as Project;
      if (onDisk.id === record.id && (onDisk.updatedAt ?? '') > (project.updatedAt ?? '')) project = onDisk;
    } catch {
      // File moved or deleted outside the app: the browser copy is still there.
    }
  }
  return { project, fileName: record.fileName ?? null };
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
      const { project, fileName } = await newestCopy(record);
      load(project, fileName);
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
      void enqueue(() => save(latest, false));
    }, DELAY_MS);
  });
  // Leaving the tab: save what is pending right away.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer) void saveNow(false);
  });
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

/** Projects in the browser and in the linked folder, newest first (one row per project). */
export async function listProjects(): Promise<ProjectEntry[]> {
  await refreshFolderState();
  const rows = new Map<string, ProjectEntry>();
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
    for (const f of await listFolderProjects(folder)) {
      const id = f.project.id ?? `file:${f.fileName}`;
      const updatedAt = f.project.updatedAt ?? new Date(f.lastModified).toISOString();
      const row = rows.get(id);
      if (row) {
        row.fileName = f.fileName;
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
  return [...rows.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function openProject(entry: ProjectEntry): Promise<void> {
  await flush();
  const record = entry.inBrowser ? await getStoredProject(entry.id) : undefined;
  let hadId = true;
  if (record) {
    const { project, fileName } = await newestCopy({ ...record, fileName: record.fileName ?? entry.fileName ?? undefined });
    load(project, fileName);
  } else if (folder && entry.fileName) {
    const file = await (await folder.getFileHandle(entry.fileName)).getFile();
    const project = JSON.parse(await file.text()) as Project;
    hadId = !!project.id;
    load(project, entry.fileName); // loadProject gives a file without id one
  } else {
    return;
  }
  // Keep a browser copy, and remember which file it belongs to.
  const p = useStore.getState().project;
  await enqueue(async () => {
    const before = await getStoredProject(p.id!);
    await putStoredProject({
      id: p.id!,
      name: p.name,
      updatedAt: p.updatedAt ?? new Date().toISOString(),
      project: p,
      fileName: entry.fileName ?? before?.fileName,
    });
  });
  // A file written by hand / an older version: store its new id in it.
  if (!hadId) await saveNow(false);
}

/** Start an empty project; `init`: name and title block information chosen in "Dự án mới". */
export async function newProject(init?: Partial<Pick<Project, 'name' | 'titleInfo' | 'titleBlockId' | 'titleBlocks'>>): Promise<void> {
  await flush();
  useStore.getState().resetProject();
  if (init) {
    const clean = Object.fromEntries(Object.entries(init).filter(([, v]) => v !== undefined));
    useStore.setState((s) => ({ project: { ...s.project, ...clean } }));
  }
  status({ fileName: null, takenOver: false });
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
  status({ takenOver: false });
  announce('open', p.id);
  const existing = await getStoredProject(p.id!);
  status({ fileName: existing?.fileName ?? null });
  await saveNow(false);
}

export async function duplicateProject(entry: ProjectEntry): Promise<void> {
  await flush();
  const record = await getStoredProject(entry.id);
  let source = record?.project;
  if (!source && folder && entry.fileName) {
    source = JSON.parse(await (await (await folder.getFileHandle(entry.fileName)).getFile()).text()) as Project;
  }
  if (!source) return;
  const updatedAt = new Date().toISOString();
  const copy: Project = { ...structuredClone(source), id: uuid(), name: `${source.name} (bản sao)`, updatedAt };
  await putStoredProject({ id: copy.id!, name: copy.name, updatedAt, project: copy });
  if (folder && (await folderPermission(folder)) === 'granted') {
    const name = await freeFileName(folder, copy, null);
    await writeProjectFile(folder, name, copy);
    await putStoredProject({ id: copy.id!, name: copy.name, updatedAt, project: copy, fileName: name });
  }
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

/** Write every browser project into the folder (after linking it the first time). */
export async function copyAllToFolder(): Promise<number> {
  if (!folder || !(await requestFolderPermission(folder))) return 0;
  await flush();
  let n = 0;
  for (const r of await listStoredProjects()) {
    const name = await freeFileName(folder, r.project, r.fileName ?? null);
    await writeProjectFile(folder, name, r.project);
    await putStoredProject({ ...r, fileName: name });
    if (r.id === useStore.getState().project.id) status({ fileName: name });
    n++;
  }
  return n;
}
