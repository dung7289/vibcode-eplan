import type { Project } from '../types';

/**
 * Projects kept in the browser (IndexedDB): every change is saved here automatically, so a
 * refresh or closing the tab loses nothing. One record per project, plus a few settings
 * (last open project, the linked project folder).
 */

export interface StoredProject {
  id: string;
  name: string;
  updatedAt: string;
  project: Project;
  /** Name of this project's file in the linked folder, once it has been written there. */
  fileName?: string;
  /**
   * Time stamp of that file when this computer last read or wrote it. A different stamp in
   * the folder means another computer saved the project since (see compareCopies).
   */
  folderAt?: string;
}

const DB_NAME = 've-dien';
const PROJECTS = 'projects';
const META = 'meta';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PROJECTS)) db.createObjectStore(PROJECTS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function run<T>(store: string, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = op(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function listStoredProjects(): Promise<StoredProject[]> {
  return run<StoredProject[]>(PROJECTS, 'readonly', (s) => s.getAll());
}

export function getStoredProject(id: string): Promise<StoredProject | undefined> {
  return run<StoredProject | undefined>(PROJECTS, 'readonly', (s) => s.get(id));
}

export function putStoredProject(record: StoredProject): Promise<IDBValidKey> {
  return run(PROJECTS, 'readwrite', (s) => s.put(record));
}

export function deleteStoredProject(id: string): Promise<undefined> {
  return run(PROJECTS, 'readwrite', (s) => s.delete(id));
}

export function getMeta<T>(key: string): Promise<T | undefined> {
  return run<T | undefined>(META, 'readonly', (s) => s.get(key));
}

export function setMeta(key: string, value: unknown): Promise<IDBValidKey> {
  return run(META, 'readwrite', (s) => s.put(value, key));
}

export function deleteMeta(key: string): Promise<undefined> {
  return run(META, 'readwrite', (s) => s.delete(key));
}
