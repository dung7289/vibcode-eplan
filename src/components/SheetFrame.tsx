import { useState } from 'react';
import { Group, Image as KonvaImage, Line, Rect, Text } from 'react-konva';
import { cellImage, fillText, type TitleValues } from '../titleBlock';
import { PX_PER_MM, type FrameGeom } from '../paper';
import type { TitleBlockCell, TitleBlockTemplate } from '../types';

// EPLAN-style page frame: column strip along the top and bottom, title block across the
// bottom. 5 px = 1 mm, so the 20 px grid is EPLAN's 4 mm grid. Size from the page's paper.
export { PX_PER_MM } from '../paper';

const INK = '#1a1a1a';

interface Props {
  geom: FrameGeom;
  template: TitleBlockTemplate;
  values: TitleValues;
}

const imageCache = new Map<string, HTMLImageElement>();

/** Picture from a data URL, loaded once and shared. */
function useImage(src: string | undefined): HTMLImageElement | undefined {
  const [, redraw] = useState(0);
  if (!src) return undefined;
  let img = imageCache.get(src);
  if (!img) {
    img = new window.Image();
    img.src = src;
    imageCache.set(src, img);
  }
  if (!img.complete) img.addEventListener('load', () => redraw((n) => n + 1), { once: true });
  return img.complete ? img : undefined;
}

function CellImage({ src, x, y, w, h }: { src: string; x: number; y: number; w: number; h: number }) {
  const img = useImage(src);
  if (!img || !img.width) return null;
  const pad = 2 * PX_PER_MM;
  const k = Math.min((w - 2 * pad) / img.width, (h - 2 * pad) / img.height);
  const iw = img.width * k;
  const ih = img.height * k;
  return <KonvaImage image={img} x={x + (w - iw) / 2} y={y + (h - ih) / 2} width={iw} height={ih} />;
}

/** One title block cell, drawn at (ox, oy) px. */
export function TitleCell({
  cell,
  values,
  ox,
  oy,
  scale = { sx: 1, sy: 1, fs: 1 },
}: {
  cell: TitleBlockCell;
  values: TitleValues;
  ox: number;
  oy: number;
  scale?: { sx: number; sy: number; fs: number };
}) {
  const x = ox + cell.x * PX_PER_MM * scale.sx;
  const y = oy + cell.y * PX_PER_MM * scale.sy;
  const w = cell.w * PX_PER_MM * scale.sx;
  const h = cell.h * PX_PER_MM * scale.sy;
  const fs = scale.fs;
  const caption = cell.caption ? fillText(cell.caption, values) : '';
  const capH = caption ? 18 * fs : 0;
  const pic = cellImage(cell.image, values);
  const style = [cell.italic ? 'italic' : '', cell.bold ? 'bold' : ''].filter(Boolean).join(' ') || 'normal';
  return (
    <Group>
      {cell.border !== false && <Rect x={x} y={y} width={w} height={h} stroke={INK} strokeWidth={1} />}
      {pic.src && <CellImage src={pic.src} x={x} y={y} w={w} h={h} />}
      {caption && <Text x={x + 6} y={y + 5} width={w - 12} text={caption} fontSize={10 * fs} fontFamily="Arial" fill="#555" wrap="none" ellipsis />}
      <Text
        x={x + 6}
        y={y + capH}
        width={Math.max(1, w - 12)}
        height={Math.max(1, h - capH)}
        text={pic.hidesText ? '' : fillText(cell.text, values)}
        fontSize={cell.size * PX_PER_MM * fs}
        fontFamily="Arial"
        fontStyle={style}
        textDecoration={cell.underline ? 'underline' : ''}
        fill={INK}
        align={cell.align ?? 'center'}
        verticalAlign="middle"
        wrap="word"
      />
    </Group>
  );
}

export function SheetFrame({ geom, template, values }: Props) {
  const { left, top, right, bottom, drawBottom, colW, columns: COLUMNS, strip: STRIP } = geom;
  // Corner title block: the lower column strip runs along the frame's bottom edge and the
  // title block sits right above it, in the corner of the drawing area.
  const corner = !!template.corner;
  const stripBottom = corner ? bottom : drawBottom;
  const titleTop = corner ? bottom - STRIP - geom.titleH : drawBottom;

  const columns = [];
  for (let i = 0; i < COLUMNS; i++) {
    const x = left + i * colW;
    if (i > 0) {
      columns.push(<Line key={`ct${i}`} points={[x, top, x, top + STRIP]} stroke={INK} strokeWidth={1} />);
      columns.push(<Line key={`cb${i}`} points={[x, stripBottom - STRIP, x, stripBottom]} stroke={INK} strokeWidth={1} />);
    }
    for (const y of [top, stripBottom - STRIP]) {
      columns.push(
        <Text key={`n${i}-${y}`} x={x} y={y + 6} width={colW} align="center" text={String(i)} fontSize={13} fontFamily="Arial" fill={INK} />,
      );
    }
  }

  return (
    <Group listening={false}>
      <Rect x={0} y={0} width={geom.w} height={geom.h} stroke="#bbb" strokeWidth={1} />
      <Rect x={left} y={top} width={right - left} height={bottom - top} stroke={INK} strokeWidth={2} />
      <Line points={[left, top + STRIP, right, top + STRIP]} stroke={INK} strokeWidth={1} />
      <Line points={[left, stripBottom - STRIP, right, stripBottom - STRIP]} stroke={INK} strokeWidth={1} />
      {!corner && <Line points={[left, drawBottom, right, drawBottom]} stroke={INK} strokeWidth={2} />}
      {columns}
      {template.cells.map((c) => (
        <TitleCell key={c.id} cell={c} values={values} ox={left} oy={titleTop} scale={geom.tb} />
      ))}
    </Group>
  );
}
