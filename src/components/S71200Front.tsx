import { Shape } from 'react-konva';
import type Konva from 'konva';
import type { S7Module } from '../data/s71200Parts';
import { paintS71200 } from '../data/s71200Fronts';

/** Shaded front of an S7-1200 module (doors closed) in its w × h box. */
export function S71200Front({ module, w, h }: { module: S7Module; w: number; h: number }) {
  return (
    <Shape
      width={w}
      height={h}
      listening={false}
      perfectDrawEnabled={false}
      sceneFunc={(context: Konva.Context, shape: Konva.Shape) => {
        const c = context._context;
        const [sx, sy] = [w / module.w, h / module.h];
        if (!(sx > 0 && sy > 0)) return;
        // Device pixels per mm (more when printing to PDF): texts under 3 px are left out.
        const px = Math.abs(shape.getAbsoluteScale().x) * sx * (context.canvas?.getPixelRatio?.() ?? 1);
        c.save();
        c.scale(sx, sy);
        paintS71200(c, module, 3 / (px || 1));
        c.restore();
      }}
    />
  );
}
