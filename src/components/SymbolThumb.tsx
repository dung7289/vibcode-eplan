import type { SymbolDef, SymbolShape } from '../types';

/** Bounding box of a symbol's drawing and pins, in its own coordinates. */
function symbolBounds(def: SymbolDef) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const s of def.draw) {
    if (s.kind === 'line') for (let i = 0; i + 1 < s.points.length; i += 2) add(s.points[i], s.points[i + 1]);
    else if (s.kind === 'circle') {
      add(s.x - s.radius, s.y - s.radius);
      add(s.x + s.radius, s.y + s.radius);
    } else if (s.kind === 'rect') {
      add(s.x, s.y);
      add(s.x + s.width, s.y + s.height);
    } else {
      const fs = s.fontSize ?? 10;
      const w = s.width ?? s.text.length * fs * 0.6;
      add(s.x, s.y);
      add(s.x + w, s.y + fs);
    }
  }
  for (const p of def.pins) add(p.x, p.y);
  if (!isFinite(x0)) return { x: 0, y: 0, w: def.width || 20, h: def.height || 20 };
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}

function Shape({ s }: { s: SymbolShape }) {
  const dash = 'dash' in s && s.dash ? s.dash.join(' ') : undefined;
  if (s.kind === 'line') {
    const pts = [];
    for (let i = 0; i + 1 < s.points.length; i += 2) pts.push(`${s.points[i]},${s.points[i + 1]}`);
    const Tag = s.closed ? 'polygon' : 'polyline';
    return <Tag points={pts.join(' ')} fill={s.fill ? 'currentColor' : 'none'} strokeDasharray={dash} />;
  }
  if (s.kind === 'circle') {
    return <circle cx={s.x} cy={s.y} r={s.radius} fill={s.fill ? 'currentColor' : 'none'} strokeDasharray={dash} />;
  }
  if (s.kind === 'rect') {
    return (
      <rect x={s.x} y={s.y} width={s.width} height={s.height} fill={s.fill ? 'currentColor' : 'none'} strokeDasharray={dash} />
    );
  }
  const fs = s.fontSize ?? 10;
  const anchor = s.align === 'center' ? 'middle' : s.align === 'right' ? 'end' : 'start';
  const x = s.align === 'center' ? s.x + (s.width ?? 0) / 2 : s.align === 'right' ? s.x + (s.width ?? 0) : s.x;
  return (
    <text
      x={x}
      y={s.y + fs * 0.85}
      fontSize={fs}
      fontFamily="Arial"
      fontWeight={s.bold ? 'bold' : 'normal'}
      textAnchor={anchor}
      fill="currentColor"
      stroke="none"
    >
      {s.text}
    </text>
  );
}

/** Small SVG preview of a symbol, scaled to fit its box (used by the palette's picture view). */
export function SymbolThumb({ def }: { def: SymbolDef }) {
  const b = symbolBounds(def);
  const pad = Math.max(b.w, b.h) * 0.08 + 2;
  // Keep thin symbols (a single line, a dot) from being blown up to fill the whole tile.
  const side = Math.max(b.w, b.h, 30) + pad * 2;
  const vx = b.x + b.w / 2 - side / 2;
  const vy = b.y + b.h / 2 - side / 2;
  return (
    <svg
      className="symbol-thumb"
      viewBox={`${vx} ${vy} ${side} ${side}`}
      stroke="currentColor"
      strokeWidth={Math.max(1.4, side / 45)}
      strokeLinejoin="round"
      strokeLinecap="round"
      fill="none"
    >
      {def.draw.map((s, i) => (
        <Shape key={i} s={s} />
      ))}
    </svg>
  );
}
