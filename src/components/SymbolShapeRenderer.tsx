import { Circle, Line, Rect, Text } from 'react-konva';
import type { SymbolShape } from '../types';

const STROKE_WIDTH = 1.4;

export function SymbolShapeRenderer({ shapes, stroke }: { shapes: SymbolShape[]; stroke: string }) {
  return (
    <>
      {shapes.map((shape, i) => {
        if (shape.kind === 'line') {
          return (
            <Line
              key={i}
              points={shape.points}
              stroke={stroke}
              strokeWidth={STROKE_WIDTH}
              closed={shape.closed}
              dash={shape.dash}
              fill={shape.fill ? stroke : undefined}
              lineJoin="round"
            />
          );
        }
        if (shape.kind === 'circle') {
          return (
            <Circle
              key={i}
              x={shape.x}
              y={shape.y}
              radius={shape.radius}
              stroke={stroke}
              strokeWidth={STROKE_WIDTH}
              dash={shape.dash}
              fill={shape.fill ? stroke : undefined}
            />
          );
        }
        if (shape.kind === 'rect') {
          return (
            <Rect
              key={i}
              x={shape.x}
              y={shape.y}
              width={shape.width}
              height={shape.height}
              stroke={stroke}
              strokeWidth={STROKE_WIDTH}
              dash={shape.dash}
              fill={shape.fill ? stroke : undefined}
            />
          );
        }
        return (
          <Text
            key={i}
            x={shape.x}
            y={shape.y}
            text={shape.text}
            width={shape.width}
            align={shape.align}
            fontSize={shape.fontSize ?? 10}
            fontFamily="Arial"
            fontStyle={shape.bold ? 'bold' : 'normal'}
            fill={stroke}
          />
        );
      })}
    </>
  );
}
