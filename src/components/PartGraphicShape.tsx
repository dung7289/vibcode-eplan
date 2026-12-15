import { Shape } from 'react-konva';
import type Konva from 'konva';
import type { PartGraphic } from '../types';

/** Lines and arcs of a graphic as one path, built once per graphic. */
const paths = new WeakMap<PartGraphic, Path2D>();

function pathOf(g: PartGraphic): Path2D {
  let p = paths.get(g);
  if (p) return p;
  p = new Path2D();
  for (const l of g.lines) {
    p.moveTo(l[0], l[1]);
    for (let i = 2; i < l.length; i += 2) p.lineTo(l[i], l[i + 1]);
  }
  for (const [cx, cy, r, s, e] of g.arcs) {
    const a = (s * Math.PI) / 180;
    p.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
    p.arc(cx, cy, r, a, (e * Math.PI) / 180);
  }
  paths.set(g, p);
  return p;
}

/** Placement of a graphic in a w × h box: kept in proportion, centred. */
export function graphicFit(g: Pick<PartGraphic, 'w' | 'h'>, w: number, h: number) {
  const s = Math.min(w / g.w, h / g.h);
  return { s, x: (w - g.w * s) / 2, y: (h - g.h * s) / 2 };
}

/**
 * The real front of a device (maker's DXF or EPLAN macro), drawn into its w × h box.
 * Native canvas drawing: a single path however many lines the drawing has.
 */
export function PartGraphicShape({ graphic, w, h, color = '#1f2430' }: { graphic: PartGraphic; w: number; h: number; color?: string }) {
  return (
    <Shape
      width={w}
      height={h}
      listening={false}
      perfectDrawEnabled={false}
      sceneFunc={(context: Konva.Context, shape: Konva.Shape) => {
        const c = context._context;
        const fit = graphicFit(graphic, w, h);
        if (!(fit.s > 0)) return;
        const zoom = Math.abs(shape.getAbsoluteScale().x) * fit.s || 1;
        c.save();
        c.translate(fit.x, fit.y);
        c.scale(fit.s, fit.s);
        // About 0.8 px on screen, never thinner than 0.12 mm (print).
        c.lineWidth = Math.max(0.12 / fit.s, 0.8 / zoom);
        c.lineJoin = 'round';
        c.lineCap = 'round';
        c.strokeStyle = color;
        c.stroke(pathOf(graphic));
        if (graphic.texts.length) {
          c.fillStyle = color;
          c.textBaseline = 'alphabetic';
          // Device pixels per mm (more when printing to PDF).
          const px = zoom * (context.canvas?.getPixelRatio?.() ?? 1);
          for (const t of graphic.texts) {
            // Too small to read at this zoom: left out (also keeps big drawings quick).
            if (t.h * px < 3) continue;
            c.save();
            c.translate(t.x, t.y);
            if (t.r) c.rotate((t.r * Math.PI) / 180);
            // Fonts drawn 10× and scaled down: tiny font sizes are not drawn well.
            c.scale(0.1, 0.1);
            c.font = `${t.h * 10}px Arial, sans-serif`;
            const rows = t.s.split('\n');
            rows.forEach((row, i) => c.fillText(row, 0, i * t.h * 12));
            c.restore();
          }
        }
        c.restore();
      }}
    />
  );
}
