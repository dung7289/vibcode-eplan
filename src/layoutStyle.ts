import { create } from 'zustand';

/**
 * How panel layout devices are drawn: 'technical' (pale boxes, light to print, as before) or
 * 'realistic' (vector drawing that looks like the real device: shaded body, screws, lever…).
 * A view setting of this computer, not of the project.
 */
export type LayoutStyle = 'technical' | 'realistic';

const KEY = 'vedien.layoutStyle';

export const useLayoutStyle = create<{ style: LayoutStyle; setStyle: (s: LayoutStyle) => void }>((set) => ({
  style: localStorage.getItem(KEY) === 'realistic' ? 'realistic' : 'technical',
  setStyle: (style) => {
    localStorage.setItem(KEY, style);
    set({ style });
  },
}));
