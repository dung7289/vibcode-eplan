import type { Project } from '../types';
import { deleteMeta, getMeta, setMeta } from './projectDb';
import { isValidProject } from './projectFile';

/**
 * A project folder on the computer (File System Access API, Chrome / Edge): every project
 * is one .json file in it, written in place without a download dialog. Put the folder in
 * OneDrive / Google Drive to back it up and open it on another machine.
 */

// Parts of the API that TypeScript's DOM types don't include yet.
type PermissionMode = { mode: 'readwrite' };
interface DirHandle extends FileSystemDirectoryHandle {
  queryPermission(opts: PermissionMode): Promise<PermissionState>;
  requestPermission(opts: PermissionMode): Promise<PermissionState>;
}

const FOLDER_KEY = 'projectFolder';

export function folderSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

export async function getLinkedFolder(): Promise<DirHandle | null> {
  if (!folderSupported()) return null;
  return (await getMeta<DirHandle>(FOLDER_KEY)) ?? null;
}

/** Ask the user for a folder (needs a click). */
export async function pickFolder(): Promise<DirHandle> {
  const picker = (window as unknown as { showDirectoryPicker(o: object): Promise<DirHandle> }).showDirectoryPicker;
  const handle = await picker.call(window, { id: 've-dien-projects', mode: 'readwrite' });
  await setMeta(FOLDER_KEY, handle);
  return handle;
}

export function unlinkFolder(): Promise<undefined> {
  return deleteMeta(FOLDER_KEY);
}

/** 'granted', or 'prompt' when the browser wants a click to allow the folder again (after a restart). */
export function folderPermission(dir: DirHandle): Promise<PermissionState> {
  return dir.queryPermission({ mode: 'readwrite' });
}

/** Must run inside a click / key press. */
export async function requestFolderPermission(dir: DirHandle): Promise<boolean> {
  if ((await dir.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
  return (await dir.requestPermission({ mode: 'readwrite' })) === 'granted';
}

export interface FolderProject {
  fileName: string;
  project: Project;
  lastModified: number;
}

/** Every valid project file in the folder (other .json files are ignored). */
export async function listFolderProjects(dir: DirHandle): Promise<FolderProject[]> {
  const out: FolderProject[] = [];
  for await (const entry of dir.values()) {
    if (entry.kind !== 'file' || !entry.name.toLowerCase().endsWith('.json')) continue;
    try {
      const file = await (entry as FileSystemFileHandle).getFile();
      const parsed = JSON.parse(await file.text());
      if (isValidProject(parsed)) out.push({ fileName: entry.name, project: parsed, lastModified: file.lastModified });
    } catch {
      // Not a project file: skip it.
    }
  }
  return out;
}

export async function writeProjectFile(dir: DirHandle, fileName: string, project: Project): Promise<void> {
  const handle = await dir.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();
  await writable.write(JSON.stringify(project, null, 2));
  await writable.close();
}

export async function removeProjectFile(dir: DirHandle, fileName: string): Promise<void> {
  await dir.removeEntry(fileName);
}

/** "Trạm bơm: tủ 1" → "Trạm bơm- tủ 1.json" (characters Windows doesn't allow are replaced). */
export function fileNameFor(name: string): string {
  const base = name.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  return `${base || 'Du an'}.json`;
}

export type { DirHandle };
