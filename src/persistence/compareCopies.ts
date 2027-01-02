/**
 * Which copy of a project is the one to keep when it is both in this browser and in the
 * folder (shared with other computers by OneDrive, a network drive…)?
 *
 * - 'local': the file is the version this computer last read or wrote: write over it.
 * - 'folder': another computer saved it since, and nothing changed here: take the file.
 * - 'conflict': changed on both sides: neither may be overwritten without asking.
 *
 * Stamps are compared for being different, not for being later: clocks of two computers differ.
 */
export interface CopyState {
  /** Stamp of the file now in the folder. */
  diskAt: string;
  /** Stamp of the file when this computer last read or wrote it (unknown: never, or an older app version). */
  folderAt?: string;
  /** Stamp of the version the work here is based on. */
  localAt?: string;
  /** Edited here since `localAt`. */
  changed: boolean;
}

export function compareCopies({ diskAt, folderAt, localAt, changed }: CopyState): 'local' | 'folder' | 'conflict' {
  if (diskAt === folderAt || diskAt === localAt) return 'local';
  // Saved by an older app version, which did not remember the stamp: an older file is just one
  // that was not written for a while.
  if (folderAt === undefined) return localAt !== undefined && diskAt < localAt ? 'local' : 'conflict';
  return changed || localAt !== folderAt ? 'conflict' : 'folder';
}
