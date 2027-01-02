import type { Project } from '../types';
import { deleteMeta, getMeta, setMeta } from './projectDb';
import { looksLikeProject, NewerFormatError, parseProject, serializeProject } from './projectFile';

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
  /** Stamp of this version of the file: its project's save time (the file's own for a hand-made one). */
  at: string;
}

/** A .json file of the folder that should be a project but cannot be opened, and why. */
export interface BadFile {
  fileName: string;
  reason: string;
}

/** What is at a file name: nothing, a project, or something else that must not be overwritten. */
export type FileAtName = { kind: 'free' } | { kind: 'project'; file: FolderProject } | { kind: 'other' };

const stampOf = (project: Project, file: File) => project.updatedAt ?? new Date(file.lastModified).toISOString();

/**
 * Look at one file of the folder. Throws when it is there but cannot be read now (locked by a
 * sync program, not downloaded yet) or comes from a newer app: nothing may be written then.
 */
export async function readAtName(dir: DirHandle, fileName: string): Promise<FileAtName> {
  let file: File;
  try {
    file = await (await dir.getFileHandle(fileName)).getFile();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotFoundError') return { kind: 'free' };
    if (err instanceof DOMException && err.name === 'TypeMismatchError') return { kind: 'other' };
    throw err;
  }
  const json = await file.text();
  if (!json.trim()) return { kind: 'free' };
  try {
    const project = parseProject(json);
    return { kind: 'project', file: { fileName, project, at: stampOf(project, file) } };
  } catch (err) {
    if (err instanceof NewerFormatError) throw err;
    return { kind: 'other' };
  }
}

/** Every project file in the folder, and those that are damaged (other .json files are ignored). */
export async function listFolderProjects(dir: DirHandle): Promise<{ files: FolderProject[]; bad: BadFile[] }> {
  const files: FolderProject[] = [];
  const bad: BadFile[] = [];
  for await (const entry of dir.values()) {
    if (entry.kind !== 'file' || !entry.name.toLowerCase().endsWith('.json')) continue;
    let json: string | null = null;
    try {
      const file = await (entry as FileSystemFileHandle).getFile();
      json = await file.text();
      const project = parseProject(json);
      files.push({ fileName: entry.name, project, at: stampOf(project, file) });
    } catch (err) {
      if (json !== null && (!json.trim() || isOtherJson(json))) continue;
      bad.push({ fileName: entry.name, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  return { files, bad };
}

/** Valid JSON that was never a project. */
function isOtherJson(json: string): boolean {
  try {
    return !looksLikeProject(JSON.parse(json));
  } catch {
    return false;
  }
}

export async function writeProjectFile(dir: DirHandle, fileName: string, project: Project): Promise<void> {
  const handle = await dir.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();
  await writable.write(serializeProject(project));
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
