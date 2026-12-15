import { memo } from 'react';
import type { CadEntity, CadLayer, CadLineType } from '../../types/cad';
import { dimensionGeometry, rectCorners, textWidth } from '../../utils/cadGeometry';

/**
 * One CAD entity as SVG, drawn inside a group whose transform maps mm (Y up) to the screen:
 * strokes keep 1 px whatever the zoom, texts are turned back upright.
 */

export const DASH: Record<CadLineType, string | undefined> = {
  CONTINUOUS: undefined,
  DASHED: '8 5',
  CENTER: '18 4 4 4',
};

/** Colour on the canvas: white/black (ACI 7) follow the background. */
export function inkOf(color: string | undefined, dark: boolean): string {
  const c = (color ?? '#ffffff').toLowerCase();
  if (c === '#ffffff' || c === '#fff') return dark ? '#f2f2f2' : '#111111';
  if (c === '#000000' || c === '#000') return dark ? '#f2f2f2' : '#111111';
  // Pure yellow / cyan are unreadable on white.
  if (!dark && (c === '#ffff00' || c === '#00ffff' || c === '#00ff00')) return c === '#ffff00' ? '#b59b00' : c === '#00ffff' ? '#0891b2' : '#16a34a';
  return color!;
}

const pts = (p: { x: number; y: number }[]) => p.map((q) => `${q.x},${q.y}`).join(' ');

function SvgText(props: { x: number; y: number; text: string; height: number; rotation?: number; color: string; anchor?: 'start' | 'middle'; bold?: boolean }) {
  const { x, y, text, height, rotation = 0, color, anchor = 'start', bold } = props;
  return (
    <text
      transform={`translate(${x},${y}) rotate(${rotation}) scale(1,-1)`}
      fontSize={height / 0.72}
      fill={color}
      stroke="none"
      textAnchor={anchor}
      fontFamily="Arial, 'Segoe UI', sans-serif"
      fontWeight={bold ? 600 : undefined}
      style={{ whiteSpace: 'pre' }}
    >
      {text}
    </text>
  );
}

export interface EntityStyle {
  stroke: string;
  dash?: string;
  width?: number;
  /** Screen px per mm: hides texts that would be unreadably small. */
  zoom: number;
}

export function CadEntitySvg({ e, s }: { e: CadEntity; s: EntityStyle }) {
  const common = {
    stroke: s.stroke,
    strokeWidth: s.width ?? 1,
    strokeDasharray: s.dash,
    fill: 'none',
    vectorEffect: 'non-scaling-stroke' as const,
  };
  switch (e.type) {
    case 'line':
      return <line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} {...common} />;
    case 'polyline':
      return e.closed ? <polygon points={pts(e.points)} {...common} /> : <polyline points={pts(e.points)} {...common} />;
    case 'circle':
      return <circle cx={e.cx} cy={e.cy} r={e.r} {...common} />;
    case 'arc': {
      const a0 = (e.startAngle * Math.PI) / 180;
      const a1 = (e.endAngle * Math.PI) / 180;
      const span = ((((e.endAngle - e.startAngle) % 360) + 360) % 360) || 360;
      if (span >= 359.999) return <circle cx={e.cx} cy={e.cy} r={e.r} {...common} />;
      const p0 = { x: e.cx + e.r * Math.cos(a0), y: e.cy + e.r * Math.sin(a0) };
      const p1 = { x: e.cx + e.r * Math.cos(a1), y: e.cy + e.r * Math.sin(a1) };
      return <path d={`M${p0.x},${p0.y} A${e.r},${e.r} 0 ${span > 180 ? 1 : 0} 1 ${p1.x},${p1.y}`} {...common} />;
    }
    case 'rect':
      return <polygon points={pts(rectCorners(e.x, e.y, e.width, e.height, e.rotation))} {...common} />;
    case 'text':
      if (e.height * s.zoom < 1.2) return null;
      return <SvgText x={e.x} y={e.y} text={e.text} height={e.height} rotation={e.rotation} color={s.stroke} />;
    case 'dimension': {
      const g = dimensionGeometry(e);
      return (
        <g>
          <line x1={g.ext1[0].x} y1={g.ext1[0].y} x2={g.ext1[1].x} y2={g.ext1[1].y} {...common} strokeDasharray={undefined} />
          <line x1={g.ext2[0].x} y1={g.ext2[0].y} x2={g.ext2[1].x} y2={g.ext2[1].y} {...common} strokeDasharray={undefined} />
          <line x1={g.dimLine[0].x} y1={g.dimLine[0].y} x2={g.dimLine[1].x} y2={g.dimLine[1].y} {...common} strokeDasharray={undefined} />
          {g.arrows.map((a, i) => (
            <polygon key={i} points={pts(a)} fill={s.stroke} stroke="none" />
          ))}
          {g.textHeight * s.zoom >= 1.2 && <SvgText x={g.textAt.x} y={g.textAt.y} text={g.label} height={g.textHeight} rotation={g.textAngle} color={s.stroke} anchor="middle" />}
        </g>
      );
    }
    case 'device_block': {
      const c = rectCorners(e.x, e.y, e.width, e.height, e.rotation);
      const mx = (c[0].x + c[2].x) / 2;
      const my = (c[0].y + c[2].y) / 2;
      const sideways = e.rotation % 180 !== 0;
      const w = sideways ? e.height : e.width;
      const h = sideways ? e.width : e.height;
      // Tag as large as fits (max 5 mm); hidden when the device is too narrow to hold it.
      const th = Math.min(5, h / 4, (w * 0.9) / (Math.max(2, e.deviceTag.length) * 0.78));
      const showTag = th >= 1.2 && th * s.zoom >= 5;
      const lh = Math.min(2.5, th * 0.6);
      const showLabel = showTag && h > th * 3.2 && textWidth(e.label, lh) <= w * 0.95 && lh * s.zoom >= 5;
      const ink = s.width && s.width > 1 ? s.stroke : e.color ?? e.categoryColor;
      return (
        <g>
          <polygon points={pts(c)} fill={e.categoryColor} fillOpacity={0.22} stroke={ink} strokeWidth={s.width ?? 1.2} vectorEffect="non-scaling-stroke" />
          {showTag && <SvgText x={mx} y={my - th / 2 + (showLabel ? lh * 0.8 : 0)} text={e.deviceTag} height={th} color={ink} anchor="middle" bold />}
          {showLabel && <SvgText x={mx} y={my - th / 2 - lh * 1.2} text={e.label} height={lh} color={ink} anchor="middle" />}
        </g>
      );
    }
  }
}

/** All entities of visible layers; memoised so moving the mouse does not redraw them. */
export const CadEntities = memo(function CadEntities(props: { entities: CadEntity[]; layers: CadLayer[]; dark: boolean; zoom: number }) {
  const { entities, layers, dark, zoom } = props;
  const byName = new Map(layers.map((l) => [l.name, l]));
  return (
    <g>
      {entities.map((e) => {
        const l = byName.get(e.layer);
        if (l && !l.visible) return null;
        return <CadEntitySvg key={e.id} e={e} s={{ stroke: inkOf(e.color ?? l?.color, dark), dash: DASH[l?.lineType ?? 'CONTINUOUS'], zoom }} />;
      })}
    </g>
  );
});
