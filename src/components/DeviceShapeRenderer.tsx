import { Circle, Line, Rect } from 'react-konva';
import { UprightText } from './SymbolShapeRenderer';
import type { DeviceShape } from '../types';

/**
 * Pale version of a colour (mixed with white), so panel layouts print light instead of black.
 * Anything that is not #rgb / #rrggbb (transparent, rgba…) is returned unchanged.
 */
export function softColor(color: string | undefined, amount = 0.6): string | undefined {
  if (!color) return color;
  let hex = color.trim();
  if (/^#[0-9a-f]{3}$/i.test(hex)) hex = '#' + [...hex.slice(1)].map((c) => c + c).join('');
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return color;
  const mix = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(v + (255 - v) * amount)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

/** Renders device detail shapes whose coordinates are in percent of the footprint's w/h. `soft`: pale colours. */
export function DeviceShapeRenderer({ shapes, w, h, soft, turn = 0 }: { shapes: DeviceShape[]; w: number; h: number; soft?: boolean; turn?: number }) {
  const minDim = Math.min(w, h);
  const tone = (c: string | undefined) => (soft ? softColor(c) : c);
  return (
    <>
      {shapes.map((shape, i) => {
        if (shape.kind === 'rect') {
          return (
            <Rect
              key={i}
              x={(shape.xPct / 100) * w}
              y={(shape.yPct / 100) * h}
              width={(shape.wPct / 100) * w}
              height={(shape.hPct / 100) * h}
              cornerRadius={shape.radiusPct ? (shape.radiusPct / 100) * minDim : 0}
              fill={tone(shape.fill ?? '#333')}
            />
          );
        }
        if (shape.kind === 'circle') {
          return (
            <Circle
              key={i}
              x={(shape.xPct / 100) * w}
              y={(shape.yPct / 100) * h}
              radius={(shape.rPct / 100) * minDim}
              fill={tone(shape.fill ?? '#333')}
            />
          );
        }
        if (shape.kind === 'line') {
          const points = shape.pointsPct.map((v, idx) => (idx % 2 === 0 ? (v / 100) * w : (v / 100) * h));
          return (
            <Line
              key={i}
              points={points}
              closed={shape.closed}
              fill={shape.closed ? tone(shape.fill) : undefined}
              stroke={tone(shape.stroke ?? '#333')}
              strokeWidth={Math.max(1, minDim * 0.015)}
            />
          );
        }
        return (
          <UprightText
            key={i}
            turn={turn}
            x={(shape.xPct / 100) * w}
            y={(shape.yPct / 100) * h}
            text={shape.text}
            fontSize={shape.fontSizePct ? (shape.fontSizePct / 100) * minDim : 10}
            fill={soft ? '#1f2430' : '#fff'}
          />
        );
      })}
    </>
  );
}
