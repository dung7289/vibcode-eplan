import { useEffect, useRef, useState } from 'react';
import type Konva from 'konva';

export interface View {
  scale: number;
  x: number;
  y: number;
}

export interface MarqueeRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Marquee rectangle normalised to x/y/width/height. */
export function normRect(r: MarqueeRect) {
  return { x: Math.min(r.x1, r.x2), y: Math.min(r.y1, r.y2), width: Math.abs(r.x2 - r.x1), height: Math.abs(r.y2 - r.y1) };
}

/** Box test for marquee selection: `crossing` = touching is enough, else fully inside. */
export function boxHit(
  r: MarqueeRect,
  box: { x1: number; y1: number; x2: number; y2: number },
  crossing: boolean,
): boolean {
  const n = normRect(r);
  const rx2 = n.x + n.width;
  const ry2 = n.y + n.height;
  if (crossing) return box.x2 >= n.x && box.x1 <= rx2 && box.y2 >= n.y && box.y1 <= ry2;
  return box.x1 >= n.x && box.x2 <= rx2 && box.y1 >= n.y && box.y2 <= ry2;
}

/** True when a key press is meant for a text field or the settings dialog, not the drawing. */
export function isTypingTarget(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || !!document.querySelector('.modal-backdrop');
}

/**
 * Mouse handling shared by the drawing canvases (EPLAN-like):
 * - left-drag on empty space: marquee. Dragging to the right selects what is fully inside
 *   (solid frame); dragging to the left also selects what it touches (dashed frame).
 * - middle-drag, or Space + left-drag: pan the view.
 * Also tracks the pointer (in drawing coordinates) so paste can land at the cursor.
 */
export function useCanvasPointer(
  containerRef: React.RefObject<HTMLDivElement | null>,
  view: View,
  setView: React.Dispatch<React.SetStateAction<View>>,
  onMarquee: (rect: MarqueeRect, crossing: boolean, additive: boolean) => void,
) {
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);
  const [panning, setPanning] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const onMarqueeRef = useRef(onMarquee);
  onMarqueeRef.current = onMarquee;
  const suppressClickRef = useRef(false);
  const spaceRef = useRef(false);
  const [spaceDown, setSpaceDown] = useState(false);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || isTypingTarget(e)) return;
      e.preventDefault();
      if (!spaceRef.current) {
        spaceRef.current = true;
        setSpaceDown(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      spaceRef.current = false;
      setSpaceDown(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  function toLocal(clientX: number, clientY: number) {
    const el = containerRef.current;
    const v = viewRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return { x: (clientX - rect.left - v.x) / v.scale, y: (clientY - rect.top - v.y) / v.scale };
  }

  function onMouseDown(e: Konva.KonvaEventObject<MouseEvent>) {
    const evt = e.evt;
    suppressClickRef.current = false;
    const startX = evt.clientX;
    const startY = evt.clientY;
    const moved = (ev: MouseEvent) => Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) > 4;

    if (evt.button === 1 || (evt.button === 0 && spaceRef.current)) {
      evt.preventDefault();
      const v0 = viewRef.current;
      setPanning(true);
      const move = (ev: MouseEvent) => {
        if (moved(ev)) suppressClickRef.current = true;
        setView((v) => ({ ...v, x: v0.x + ev.clientX - startX, y: v0.y + ev.clientY - startY }));
      };
      const up = () => {
        setPanning(false);
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      return;
    }

    if (evt.button !== 0 || e.target !== e.target.getStage()) return;
    const a = toLocal(startX, startY);
    let rect: MarqueeRect | null = null;
    const move = (ev: MouseEvent) => {
      if (!rect && !moved(ev)) return;
      // Set before mouseup: Konva fires the stage click before our window mouseup runs.
      suppressClickRef.current = true;
      const b = toLocal(ev.clientX, ev.clientY);
      rect = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
      setMarquee(rect);
    };
    const up = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      if (!rect) return;
      setMarquee(null);
      onMarqueeRef.current(rect, rect.x2 < rect.x1, ev.shiftKey || ev.ctrlKey || ev.metaKey);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  function onMouseMove(e: Konva.KonvaEventObject<MouseEvent>) {
    pointerRef.current = toLocal(e.evt.clientX, e.evt.clientY);
  }

  /** Call at the top of the stage click handler: true = this click ended a marquee/pan, ignore it. */
  function consumeClick(): boolean {
    const s = suppressClickRef.current;
    suppressClickRef.current = false;
    return s;
  }

  return {
    marquee,
    /** CSS cursor for the canvas host. */
    cursor: panning ? 'grabbing' : spaceDown ? 'grab' : undefined,
    onMouseDown,
    onMouseMove,
    onMouseLeave: () => {
      pointerRef.current = null;
    },
    consumeClick,
    /** Last pointer position over the canvas in drawing coordinates, null when outside. */
    pointer: pointerRef,
    toLocal,
  };
}
