import { create } from 'zustand';
import { useStore } from './store';
import type { Project } from './types';

/**
 * Undo / redo of the project (diagram, layout, settings): the project before every change is
 * kept. Changes close together in time (a drag, typing in a field, a change and the cable
 * sizing that follows it) make one step. Opening another project starts a new history.
 */
const LIMIT = 100;
/** Changes less than this apart (ms) are one step. */
const MERGE_MS = 600;

interface History {
  past: Project[];
  future: Project[];
}

export const useHistory = create<History>(() => ({ past: [], future: [] }));

let lastChange = 0;
/** Set while undo / redo puts a project back, so that change is not recorded. */
let restoring = false;
/** The project of the last recorded change, and whether that change started a new step. */
let seen: Project | null = null;
let seenIsStep = false;

useStore.subscribe((state, prev) => {
  if (state.project === prev.project || restoring) return;
  if (state.project.id !== prev.project.id) {
    useHistory.setState({ past: [], future: [] });
    lastChange = 0;
    return;
  }
  // The layout sync and the cable sizing change the project from inside a store listener, so
  // the same new project is reported twice: first for their follow-up, then for the change that
  // caused it. Only the second one knows the project before the whole change.
  if (state.project === seen) {
    if (!seenIsStep) return;
    useHistory.setState({ past: [...useHistory.getState().past.slice(0, -1), prev.project] });
    return;
  }
  seen = state.project;
  const now = Date.now();
  const merge = now - lastChange < MERGE_MS;
  lastChange = now;
  seenIsStep = !merge;
  if (merge) {
    if (useHistory.getState().future.length) useHistory.setState({ future: [] });
    return;
  }
  const past = [...useHistory.getState().past, prev.project].slice(-LIMIT);
  useHistory.setState({ past, future: [] });
});

function restore(project: Project) {
  restoring = true;
  try {
    const s = useStore.getState();
    const exists = (id: string) =>
      project.schematicSheets.some((sh) => sh.id === id) || project.panelSheets.some((p) => p.id === id);
    useStore.setState({
      project,
      // Keep the page in view when it is still there; the selection may no longer exist.
      activeSheetId: exists(s.activeSheetId) ? s.activeSheetId : project.schematicSheets[0].id,
      activePanelId: exists(s.activePanelId) ? s.activePanelId : project.panelSheets[0].id,
      selection: null,
      selectedIds: [],
      pendingWire: null,
    });
  } finally {
    restoring = false;
    lastChange = 0;
    seen = null;
  }
}

export function undo(): void {
  const { past, future } = useHistory.getState();
  const prev = past[past.length - 1];
  if (!prev) return;
  const current = useStore.getState().project;
  useHistory.setState({ past: past.slice(0, -1), future: [current, ...future] });
  restore(prev);
}

export function redo(): void {
  const { past, future } = useHistory.getState();
  const next = future[0];
  if (!next) return;
  const current = useStore.getState().project;
  useHistory.setState({ past: [...past, current], future: future.slice(1) });
  restore(next);
}

/** Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) outside text fields (they keep their own undo) and dialogs. */
export function onUndoKey(e: KeyboardEvent): void {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
  // A dialog is open: the drawing behind it must not change unseen.
  if (document.querySelector('.modal-backdrop')) return;
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) {
    e.preventDefault();
    undo();
  } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
    e.preventDefault();
    redo();
  }
}
