import { create } from 'zustand';

/**
 * "Click to place": a symbol picked in the palette with one click stays on the pointer, and
 * every click on the page puts one more copy there (interruption points, T junctions…),
 * until Esc, a right click, or a click on the same palette item.
 */
interface PlacingState {
  type: string | null;
  /** Rotation of the symbol on the pointer (Tab turns it 90°). */
  rotation: number;
  rotate: () => void;
  setType: (type: string | null) => void;
  toggle: (type: string) => void;
}

export const usePlacing = create<PlacingState>((set, get) => ({
  type: null,
  rotation: 0,
  rotate: () => set({ rotation: (get().rotation + 90) % 360 }),
  setType: (type) => set({ type, rotation: 0 }),
  toggle: (type) => set({ type: get().type === type ? null : type, rotation: 0 }),
}));
