import { create } from 'zustand';

/**
 * "Click to place": a symbol picked in the palette with one click stays on the pointer, and
 * every click on the page puts one more copy there (interruption points, T junctions…),
 * until Esc, a right click, or a click on the same palette item.
 */
interface PlacingState {
  type: string | null;
  setType: (type: string | null) => void;
  toggle: (type: string) => void;
}

export const usePlacing = create<PlacingState>((set, get) => ({
  type: null,
  setType: (type) => set({ type }),
  toggle: (type) => set({ type: get().type === type ? null : type }),
}));
