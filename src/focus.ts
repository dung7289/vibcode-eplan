import { useEffect, useRef } from 'react';
import { create } from 'zustand';

/**
 * "Show me this": a symbol or panel device the view should scroll to (search results, report rows).
 * `n` grows on every request, so asking twice for the same item scrolls again.
 */
export interface FocusTarget {
  /** Centre of the item in drawing units (diagram px, panel mm). */
  x: number;
  y: number;
  /** Page it is on (schematic sheet or panel id). */
  page: string;
  n: number;
}

interface FocusBus {
  target: FocusTarget | null;
  focus: (t: Omit<FocusTarget, 'n'>) => void;
}

export const useFocus = create<FocusBus>((set) => ({
  target: null,
  focus: (t) => set((s) => ({ target: { ...t, n: (s.target?.n ?? 0) + 1 } })),
}));

/**
 * Canvas side: when a focus request for `page` arrives (and the canvas has its size), centre the
 * view on it, zooming in to at least `minScale`.
 */
export function useFocusView(
  page: string,
  size: { width: number; height: number },
  unit: number,
  minScale: number,
  setView: (fn: (v: { scale: number; x: number; y: number }) => { scale: number; x: number; y: number }) => void,
) {
  const target = useFocus((s) => s.target);
  const done = useRef(0);
  useEffect(() => {
    if (!target || target.page !== page || target.n === done.current) return;
    if (size.width < 100 || size.height < 100) return;
    done.current = target.n;
    setView((v) => {
      const scale = Math.max(v.scale, minScale);
      return { scale, x: size.width / 2 - target.x * unit * scale, y: size.height / 2 - target.y * unit * scale };
    });
  }, [target, page, size.width, size.height, unit, minScale, setView]);
}
