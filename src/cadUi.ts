import { create } from 'zustand';

/** Which workspace the app shows: the diagram/layout editor, or the 2D CAD drawing. */
export type AppMode = 'main' | 'cad';

interface CadUi {
  mode: AppMode;
  setMode: (mode: AppMode) => void;
}

export const useCadUi = create<CadUi>((set) => ({
  mode: 'main',
  setMode: (mode) => set({ mode }),
}));
