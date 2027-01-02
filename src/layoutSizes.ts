import { create } from 'zustand';
import type { CSSProperties } from 'react';

/** Sizes (px) of the panes around the canvas, changed by dragging the splitters; kept between visits. */
export interface PaneSizes {
  tree: number;
  palette: number;
  props: number;
  bottom: number;
  cadSide: number;
  cadProps: number;
}
export type PaneKey = keyof PaneSizes;

export const DEFAULT_SIZES: PaneSizes = { tree: 200, palette: 220, props: 240, bottom: 220, cadSide: 250, cadProps: 250 };
export const SIZE_LIMITS: Record<PaneKey, [min: number, max: number]> = {
  tree: [140, 480],
  palette: [150, 560],
  props: [180, 640],
  bottom: [80, 900],
  cadSide: [160, 560],
  cadProps: [180, 640],
};

const STORAGE_KEY = 'eplan-lite.pane-sizes';

function load(): PaneSizes {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<PaneSizes>;
    const out = { ...DEFAULT_SIZES };
    for (const k of Object.keys(DEFAULT_SIZES) as PaneKey[]) {
      const v = raw[k];
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = clampSize(k, v);
    }
    return out;
  } catch {
    return { ...DEFAULT_SIZES };
  }
}

export function clampSize(k: PaneKey, v: number): number {
  const [min, max] = SIZE_LIMITS[k];
  return Math.round(Math.min(max, Math.max(min, v)));
}

interface PaneStore {
  sizes: PaneSizes;
  setSize: (k: PaneKey, v: number) => void;
  reset: (k: PaneKey) => void;
}

export const usePaneSizes = create<PaneStore>((set, get) => ({
  sizes: load(),
  setSize: (k, v) => set({ sizes: { ...get().sizes, [k]: clampSize(k, v) } }),
  reset: (k) => set({ sizes: { ...get().sizes, [k]: DEFAULT_SIZES[k] } }),
}));

usePaneSizes.subscribe((s) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s.sizes));
  } catch {
    /* private mode: sizes just are not kept */
  }
});

// ---- panes folded away to give their room to the drawing (kept between visits)

const COLLAPSED_KEY = 'eplan-lite.panes-collapsed';

function loadCollapsed(): Partial<Record<PaneKey, boolean>> {
  try {
    const raw = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '{}') as Partial<Record<PaneKey, boolean>>;
    return Object.fromEntries((Object.keys(DEFAULT_SIZES) as PaneKey[]).filter((k) => raw[k] === true).map((k) => [k, true]));
  } catch {
    return {};
  }
}

interface CollapseStore {
  collapsed: Partial<Record<PaneKey, boolean>>;
  setCollapsed: (k: PaneKey, on: boolean) => void;
}

export const usePaneCollapse = create<CollapseStore>((set, get) => ({
  collapsed: loadCollapsed(),
  setCollapsed: (k, on) => {
    set({ collapsed: { ...get().collapsed, [k]: on } });
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify(get().collapsed));
    } catch {
      /* private mode: just not kept */
    }
  },
}));

/** Class names for the app's root: the stylesheet hides the folded panes (they stay mounted). */
export const collapseClasses = (c: Partial<Record<PaneKey, boolean>>): string =>
  (Object.keys(DEFAULT_SIZES) as PaneKey[])
    .filter((k) => c[k])
    .map((k) => ` fold-${k}`)
    .join('');

/** CSS variables the stylesheet reads for the pane widths/heights. */
export function paneVars(s: PaneSizes): CSSProperties {
  return {
    '--w-tree': `${s.tree}px`,
    '--w-palette': `${s.palette}px`,
    '--w-props': `${s.props}px`,
    '--h-bottom': `${s.bottom}px`,
    '--w-cad-side': `${s.cadSide}px`,
    '--w-cad-props': `${s.cadProps}px`,
  } as CSSProperties;
}
