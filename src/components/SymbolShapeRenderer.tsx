import type { ComponentProps } from 'react';
import Konva from 'konva';
import { Circle, Line, Rect, Text } from 'react-konva';
import type { SymbolShape } from '../types';

const STROKE_WIDTH = 1.4;

type TextProps = ComponentProps<typeof Text>;

/**
 * Text inside a turned symbol, kept readable from the bottom or the right of the sheet
 * (IEC / EPLAN): where the symbol's turn would put it upside down (180°) or reading
 * top-down (90°), it is turned half round about its own middle, and a left / right
 * alignment swaps so it stays at the same end of its box (pin numbers by their lead).
 */
export function UprightText({ turn, ...props }: TextProps & { turn: number }) {
  const own = props.rotation ?? 0;
  const total = (((turn + own) % 360) + 360) % 360;
  if (total !== 90 && total !== 180) return <Text {...props} />;
  const probe = new Konva.Text({
    text: props.text,
    fontSize: props.fontSize,
    fontFamily: props.fontFamily,
    fontStyle: props.fontStyle,
    width: props.width,
    height: props.height,
    lineHeight: props.lineHeight,
    wrap: props.wrap,
    ellipsis: props.ellipsis,
  });
  const w = probe.width();
  const h = probe.height();
  probe.destroy();
  const a = (own * Math.PI) / 180;
  const x = (props.x ?? 0) + (w / 2) * Math.cos(a) - (h / 2) * Math.sin(a);
  const y = (props.y ?? 0) + (w / 2) * Math.sin(a) + (h / 2) * Math.cos(a);
  const align = props.width === undefined ? props.align : props.align === 'right' ? 'left' : props.align === 'center' ? 'center' : 'right';
  return <Text {...props} x={x} y={y} offsetX={w / 2} offsetY={h / 2} rotation={own + 180} align={align} />;
}

export function SymbolShapeRenderer({ shapes, stroke, turn = 0 }: { shapes: SymbolShape[]; stroke: string; turn?: number }) {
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
          <UprightText
            key={i}
            turn={turn}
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
