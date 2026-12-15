import { useEffect, useState } from 'react';
import { Circle, Layer, Line } from 'react-konva';
import type Konva from 'konva';
import { routeWire } from '../geometry';
import type { PlacedPin } from '../autoConnect';
import type { WireEndpoint } from '../types';

/** Pins within this many screen pixels of the cursor capture it. */
const SNAP_SCREEN_PX = 18;

interface Props {
  stage: Konva.Stage | null;
  from: { x: number; y: number };
  /** Candidate end points (the start pin already left out). */
  pins: PlacedPin[];
  grid: number;
  /** Receives the pin the cursor is snapped to (or null), for the click that finishes the wire. */
  onTarget: (target: WireEndpoint | null) => void;
}

/**
 * Rubber-band wire while connecting: follows the cursor, jumps onto the nearest
 * connection point ("bắt điểm") and shows it with a green ring.
 * Owns its own mouse state so the rest of the sheet doesn't re-render on every move.
 */
export function WirePreview({ stage, from, pins, grid, onTarget }: Props) {
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [target, setTarget] = useState<PlacedPin | null>(null);

  useEffect(() => {
    if (!stage) return;
    const onMove = () => {
      const p = stage.getRelativePointerPosition();
      if (!p) return;
      const radius = SNAP_SCREEN_PX / stage.scaleX();
      let best: PlacedPin | null = null;
      let bestD = radius;
      for (const pin of pins) {
        const d = Math.hypot(pin.x - p.x, pin.y - p.y);
        if (d <= bestD) {
          best = pin;
          bestD = d;
        }
      }
      setTarget((prev) => (prev?.symbolId === best?.symbolId && prev?.pinId === best?.pinId ? prev : best));
      onTarget(best ? { symbolId: best.symbolId, pinId: best.pinId } : null);
      setCursor({ x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid });
    };
    stage.on('mousemove.wirepreview touchmove.wirepreview', onMove);
    return () => {
      stage.off('.wirepreview');
      onTarget(null);
    };
  }, [stage, pins, grid, onTarget]);

  const end = target ?? cursor;
  if (!end) return null;
  return (
    <Layer listening={false}>
      <Line points={routeWire(from, end)} stroke="#2563eb" strokeWidth={1.4} dash={[6, 4]} />
      {target && <Circle x={target.x} y={target.y} radius={7} stroke="#16a34a" strokeWidth={2} />}
      {target && <Circle x={target.x} y={target.y} radius={2.5} fill="#16a34a" />}
    </Layer>
  );
}
