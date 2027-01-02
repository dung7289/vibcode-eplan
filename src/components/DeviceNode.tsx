import { useRef, useState } from 'react';
import { Ellipse, Group, Line, Rect } from 'react-konva';
import type Konva from 'konva';
import type { DeviceDef, DeviceInstance, PartGraphic } from '../types';
import { deviceSize, plcModuleLabel } from '../data/deviceLibrary';
import { DeviceShapeRenderer, softColor } from './DeviceShapeRenderer';
import { UprightText } from './SymbolShapeRenderer';
import { PartGraphicShape } from './PartGraphicShape';
import { RealisticBody } from './RealisticDevice';
import { isS7Board, s7Module } from '../data/s71200Parts';
import { useLayoutStyle } from '../layoutStyle';
import { fitText } from './fitText';

interface Props {
  device: DeviceInstance;
  def: DeviceDef;
  pxPerMm: number;
  selected: boolean;
  /** Only this device is selected: show the resize handle (resizable devices). */
  single?: boolean;
  /** Device from the wiring diagram still waiting outside the panel: red DT label. */
  staged?: boolean;
  /** Tag no longer in the wiring diagram. */
  orphan?: boolean;
  /** Snap a dragged top-left position (mm) to guides; returns the position to use. */
  snap?: (xMm: number, yMm: number) => { x: number; y: number };
  /** `additive`: Ctrl/Shift held, add to / remove from the selection. */
  onSelect: (additive: boolean) => void;
  onDragStart: () => void;
  onDragMove: (xMm: number, yMm: number) => void;
  onDragEnd: (xMm: number, yMm: number) => void;
  /** New size in mm from the resize handle. */
  onResize?: (widthMm: number, heightMm: number) => void;
  /** Real front of the device's manufacturer part (its DXF or EPLAN macro), drawn instead of the box. */
  graphic?: PartGraphic;
  /** Order number of that part: all that is written under the tag. */
  orderNr?: string;
}

const OUTLINE = '#1f2430';

export function DeviceNode(props: Props) {
  const { device, def, pxPerMm, selected, single, staged, orphan, snap, onSelect, onDragStart, onDragMove, onDragEnd, onResize, graphic, orderNr } = props;
  const groupRef = useRef<Konva.Group>(null);
  const realistic = useLayoutStyle((s) => s.style === 'realistic');
  const [liveSize, setLiveSize] = useState<{ w: number; h: number } | null>(null);
  const size = deviceSize(device, def);
  const w = (liveSize?.w ?? size.widthMm) * pxPerMm;
  const h = (liveSize?.h ?? size.heightMm) * pxPerMm;
  const cx = w / 2;
  const cy = h / 2;
  const labelFontSize = Math.max(9, Math.min(12, w / 8));
  const posOf = (node: Konva.Node) => ({ x: (node.x() - cx) / pxPerMm, y: (node.y() - cy) / pxPerMm });
  const hasTag = !!def.tagPrefix || !!device.fromSchematic;
  const tagColor = orphan ? '#9ca3af' : staged ? '#dc2626' : '#1f2430';
  const stroke = selected ? '#2563eb' : OUTLINE;

  /** Keeps the lead device on the guides while it is dragged. */
  function snapNode(node: Konva.Node) {
    const p = posOf(node);
    const s = snap ? snap(p.x, p.y) : { x: Math.round(p.x), y: Math.round(p.y) };
    node.position({ x: s.x * pxPerMm + cx, y: s.y * pxPerMm + cy });
    return s;
  }

  // As wide as the tag itself: a wider box would take the clicks meant for the next device.
  const tagWidth = fitText(device.tag, w * 3, labelFontSize, 'bold').width;
  // A signal board lies inside its CPU: its tag goes on the board, below it is the CPU's own text.
  // Under the tag only the order number: the description is for the BOM. A device without a part
  // keeps its name, three lines at most.
  const caption = orderNr || device.name || device.spec;
  const onBoard = isS7Board(s7Module(device.part));
  const boardFont = Math.min(labelFontSize, Math.max(5, w / 3));
  const boardTagWidth = fitText(device.tag, w * 3, boardFont, 'bold').width + 2;
  const technical = graphic ? (
    <>
      {/* White under the drawing: the device hides the rail and the plate behind it. */}
      <Rect width={w} height={h} fill="#ffffff" stroke={selected ? '#2563eb' : undefined} strokeWidth={2} />
      <PartGraphicShape graphic={graphic} w={w} h={h} />
    </>
  ) : (
    <Body def={def} device={device} w={w} h={h} pxPerMm={pxPerMm} stroke={stroke} selected={selected} />
  );

  return (
    <Group
      ref={groupRef}
      name={staged ? 'edit-aid' : undefined}
      x={device.xMm * pxPerMm + cx}
      y={device.yMm * pxPerMm + cy}
      offsetX={cx}
      offsetY={cy}
      rotation={device.rotation}
      draggable
      onClick={(e: Konva.KonvaEventObject<MouseEvent>) => {
        if (e.evt.button !== 0) return;
        onSelect(e.evt.ctrlKey || e.evt.shiftKey || e.evt.metaKey);
      }}
      onTap={() => onSelect(false)}
      onDragStart={(e: Konva.KonvaEventObject<DragEvent>) => {
        if ((e.target as Konva.Node) !== groupRef.current) return;
        onDragStart();
      }}
      onDragMove={(e: Konva.KonvaEventObject<DragEvent>) => {
        if ((e.target as Konva.Node) !== groupRef.current) return;
        const p = snapNode(e.target);
        onDragMove(p.x, p.y);
      }}
      onDragEnd={(e: Konva.KonvaEventObject<DragEvent>) => {
        if ((e.target as Konva.Node) !== groupRef.current) return;
        const p = snapNode(e.target);
        onDragEnd(p.x, p.y);
      }}
    >
      {realistic ? <RealisticBody def={def} device={device} w={w} h={h} k={pxPerMm} selected={selected} fallback={technical} /> : technical}
      {hasTag && device.tag && onBoard && (
        <Group x={(w - boardTagWidth) / 2} y={(h - boardFont) / 2 - 1} listening={false}>
          <Rect width={boardTagWidth} height={boardFont + 2} fill="#ffffff" stroke={OUTLINE} strokeWidth={0.4} />
          <UprightText turn={device.rotation} text={device.tag} x={0} y={1} width={boardTagWidth} align="center" fontSize={boardFont} fontStyle="bold" fill={tagColor} />
        </Group>
      )}
      {hasTag && device.tag && !onBoard && (
        <UprightText turn={device.rotation} text={device.tag} x={(w - tagWidth) / 2} y={h + 3} width={tagWidth} align="center" fontSize={labelFontSize} fontStyle="bold" fill={tagColor} />
      )}
      {hasTag && !onBoard && caption && (
        <UprightText
          turn={device.rotation}
          text={caption}
          x={-2}
          y={h + 3 + labelFontSize + 2}
          width={w + 4}
          height={orderNr ? undefined : (labelFontSize - 1) * 3 + 1}
          ellipsis={!orderNr}
          wrap="word"
          align="center"
          fontSize={labelFontSize - 1}
          fill="#6b7280"
        />
      )}
      {!hasTag && def.body === 'duct' && device.spec && (
        <UprightText turn={device.rotation} text={device.spec} x={0} y={0} width={w} height={h} align="center" verticalAlign="middle" fontSize={Math.min(12, Math.min(w, h) * 0.4)} fill="#4b5563" listening={false} />
      )}
      {def.resizable && single && onResize && (
        <Rect
          x={w - 5}
          y={h - 5}
          width={10}
          height={10}
          fill="#ffffff"
          stroke="#2563eb"
          strokeWidth={1.5}
          draggable
          onMouseEnter={(e) => {
            const c = e.target.getStage()?.container();
            if (c) c.style.cursor = 'nwse-resize';
          }}
          onMouseLeave={(e) => {
            const c = e.target.getStage()?.container();
            if (c) c.style.cursor = '';
          }}
          onDragStart={(e) => {
            e.cancelBubble = true;
          }}
          onDragMove={(e) => {
            e.cancelBubble = true;
            const nw = Math.max(5, Math.round((e.target.x() + 5) / pxPerMm));
            const nh = Math.max(def.body === 'line' ? 2 : 5, Math.round((e.target.y() + 5) / pxPerMm));
            setLiveSize({ w: nw, h: nh });
          }}
          onDragEnd={(e) => {
            e.cancelBubble = true;
            const nw = Math.max(5, Math.round((e.target.x() + 5) / pxPerMm));
            const nh = Math.max(def.body === 'line' ? 2 : 5, Math.round((e.target.y() + 5) / pxPerMm));
            setLiveSize(null);
            onResize(nw, nh);
          }}
        />
      )}
    </Group>
  );
}

function Body({
  def,
  device,
  w,
  h,
  pxPerMm,
  stroke,
  selected,
}: {
  def: DeviceDef;
  device: DeviceInstance;
  w: number;
  h: number;
  pxPerMm: number;
  stroke: string;
  selected: boolean;
}) {
  const sw = selected ? 2.5 : 1;
  // Invisible fill keeps outline shapes clickable inside.
  const hitFill = 'rgba(255,255,255,0.01)';
  switch (def.body) {
    case 'rect':
      return <Rect width={w} height={h} fill={hitFill} stroke={stroke} strokeWidth={selected ? 2.5 : 1.5} />;
    case 'ellipse':
      return <Ellipse x={w / 2} y={h / 2} radiusX={w / 2} radiusY={h / 2} fill={hitFill} stroke={stroke} strokeWidth={selected ? 2.5 : 1.5} />;
    case 'line':
      return (
        <>
          <Rect width={w} height={h} fill={hitFill} />
          <Line points={[0, h / 2, w, h / 2]} stroke={stroke} strokeWidth={selected ? 2.5 : 1.5} />
        </>
      );
    case 'text':
      return (
        <>
          <Rect width={w} height={h} fill={hitFill} stroke={selected ? '#2563eb' : undefined} strokeWidth={1} dash={[4, 3]} />
          <UprightText turn={device.rotation} text={device.spec || 'Ghi chú'} width={w} height={h} verticalAlign="middle" fontSize={Math.max(6, h * 0.6)} fill={OUTLINE} wrap="none" />
        </>
      );
    case 'duct':
      return <Duct w={w} h={h} pxPerMm={pxPerMm} color={def.color} stroke={stroke} sw={sw} />;
    case 'rail':
      return <Rail w={w} h={h} pxPerMm={pxPerMm} color={def.color} stroke={stroke} sw={sw} />;
    default:
      return (
        <>
          {/* Pale fill and details: the layout prints light, outlines stay sharp. */}
          <Rect width={w} height={h} fill={softColor(def.color)} stroke={stroke} strokeWidth={sw} cornerRadius={Math.min(w, h) * 0.06} />
          <DeviceShapeRenderer shapes={def.type === 'plc' ? plcShapes(def.draw, device) : def.draw} w={w} h={h} soft turn={device.rotation} />
        </>
      );
  }
}

/** PLC drawing with the 'CPU' label replaced by the module kind (DI, DO, DI/DO, AI…). */
function plcShapes(shapes: DeviceDef['draw'], device: DeviceInstance): DeviceDef['draw'] {
  const label = plcModuleLabel(`${device.name ?? ''} ${device.spec}`);
  if (label === 'CPU') return shapes;
  const wide = label.length > 3;
  return shapes.map((s) => {
    if (s.kind === 'text' && s.text === 'CPU') {
      return { ...s, text: label, xPct: wide ? 9 : s.xPct, fontSizePct: (s.fontSizePct ?? 12) * Math.min(1, 4.4 / label.length) };
    }
    // Label background (rect behind the text): widen it for DI/DO, AI/AO.
    if (wide && s.kind === 'rect' && s.yPct === 30) return { ...s, xPct: 6, wPct: 52 };
    return s;
  });
}

/** Slotted wiring duct: fingers every 12 mm on both long sides, real size (not stretched). */
function Duct({ w, h, pxPerMm, color, stroke, sw }: { w: number; h: number; pxPerMm: number; color: string; stroke: string; sw: number }) {
  const along = w >= h;
  const len = along ? w : h;
  const depth = along ? h : w;
  const pitch = 12 * pxPerMm;
  const finger = depth * 0.28;
  const lines: number[][] = [];
  for (let t = pitch; t < len - 2; t += pitch) {
    if (along) {
      lines.push([t, 0, t, finger], [t, h - finger, t, h]);
    } else {
      lines.push([0, t, finger, t], [w - finger, t, w, t]);
    }
  }
  return (
    <>
      <Rect width={w} height={h} fill={softColor(color, 0.5)} stroke={stroke} strokeWidth={sw} />
      {along ? (
        <>
          <Line points={[0, finger, w, finger]} stroke="#9ca3af" strokeWidth={0.8} />
          <Line points={[0, h - finger, w, h - finger]} stroke="#9ca3af" strokeWidth={0.8} />
        </>
      ) : (
        <>
          <Line points={[finger, 0, finger, h]} stroke="#9ca3af" strokeWidth={0.8} />
          <Line points={[w - finger, 0, w - finger, h]} stroke="#9ca3af" strokeWidth={0.8} />
        </>
      )}
      {lines.map((p, i) => (
        <Line key={i} points={p} stroke="#9ca3af" strokeWidth={0.8} />
      ))}
    </>
  );
}

/** DIN rail (top hat): slots 15 mm long every 25 mm along its length. */
function Rail({ w, h, pxPerMm, color, stroke, sw }: { w: number; h: number; pxPerMm: number; color: string; stroke: string; sw: number }) {
  const along = w >= h;
  const len = along ? w : h;
  const depth = along ? h : w;
  const slots = [];
  for (let t = 5 * pxPerMm; t + 15 * pxPerMm <= len - 2; t += 25 * pxPerMm) {
    const sl = 15 * pxPerMm;
    const sd = depth * 0.18;
    slots.push(
      along ? (
        <Rect key={t} x={t} y={h / 2 - sd / 2} width={sl} height={sd} fill="#c4c8ce" cornerRadius={sd / 2} />
      ) : (
        <Rect key={t} x={w / 2 - sd / 2} y={t} width={sd} height={sl} fill="#c4c8ce" cornerRadius={sd / 2} />
      ),
    );
  }
  const lip = depth * 0.15;
  return (
    <>
      <Rect width={w} height={h} fill={softColor(color, 0.5)} stroke={stroke} strokeWidth={sw} />
      {along ? (
        <>
          <Line points={[0, lip, w, lip]} stroke="#8b929c" strokeWidth={0.8} />
          <Line points={[0, h - lip, w, h - lip]} stroke="#8b929c" strokeWidth={0.8} />
        </>
      ) : (
        <>
          <Line points={[lip, 0, lip, h]} stroke="#8b929c" strokeWidth={0.8} />
          <Line points={[w - lip, 0, w - lip, h]} stroke="#8b929c" strokeWidth={0.8} />
        </>
      )}
      {slots}
    </>
  );
}
