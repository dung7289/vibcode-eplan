import { useRef, useState } from 'react';
import { Circle, Group, Line, Rect, Text } from 'react-konva';
import type Konva from 'konva';
import type { Pin, SymbolDef, SymbolInstance } from '../types';
import type { MirrorRow, Place, PotentialInfo } from '../crossRef';
import { SymbolShapeRenderer, UprightText } from './SymbolShapeRenderer';
import { getPinLabel } from '../geometry';
import { useStore } from '../store';
import { linkedCardPoint } from '../plcAddress';
import { fitText } from './fitText';
import { textLines } from '../text';

/** Contact: where its coil is ("/2.3", click to go there) and what is wrong with it. */
export interface ContactRef {
  coil?: Place;
  problem?: string;
}

/** Coil: its contact image (EPLAN "Kontaktspiegel") drawn under it. */
export interface CoilMirror {
  rows: MirrorRow[];
  problems: string[];
}

interface Props {
  /** y of the coil contact images on this page (depends on the paper size). */
  contactImageY: number;
  contactRef?: ContactRef;
  mirror?: CoilMirror;
  /** Start / interruption point: the point of the same name it continues from / to. */
  potentialRef?: PotentialInfo;
  /** Jump to the page and symbol of a cross-reference. */
  onGo?: (to: Place) => void;
  symbol: SymbolInstance;
  def: SymbolDef;
  selected: boolean;
  activePinKey: string | null;
  connectedPins: Set<string>;
  /** Snap a top-left position (sheet coordinates) while dragging. */
  snapPosition: (x: number, y: number) => { x: number; y: number };
  /** `additive`: Ctrl/Shift held, add to / remove from the selection. */
  onSelect: (additive: boolean) => void;
  onDragStart: () => void;
  onDragMove: (x: number, y: number) => void;
  onDragEnd: (x: number, y: number) => void;
  onPinClick: (pinId: string) => void;
  /** Connection point on a black box that already shows the tag: don't repeat it. */
  hideTag?: boolean;
  /** Black box: new size from the corner handle (px, on the grid). */
  onResize?: (width: number, height: number) => void;
}

/**
 * Corner handle of a selected black box: drag it to resize the box in grid steps. A dashed
 * outline shows the new size while dragging; the size is set on release.
 */
function ResizeHandle({
  width,
  height,
  minWidth,
  minHeight,
  onResize,
}: {
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  onResize: (w: number, h: number) => void;
}) {
  const [live, setLive] = useState<{ w: number; h: number } | null>(null);
  const S = 10;
  const size = (x: number, y: number) => ({
    w: Math.max(minWidth, Math.round((x + S / 2) / GRID) * GRID),
    h: Math.max(minHeight, Math.round((y + S / 2) / GRID) * GRID),
  });
  return (
    <>
      {live && <Rect x={0} y={0} width={live.w} height={live.h} stroke={SELECTED} strokeWidth={1} dash={[4, 4]} listening={false} />}
      <Rect
        name="edit-aid"
        x={width - S / 2}
        y={height - S / 2}
        width={S}
        height={S}
        fill="#ffffff"
        stroke={SELECTED}
        strokeWidth={1.2}
        draggable
        onMouseEnter={(e) => setCursor(e, 'nwse-resize')}
        onMouseLeave={(e) => setCursor(e, '')}
        onDragStart={(e) => {
          e.cancelBubble = true;
        }}
        onDragMove={(e) => {
          e.cancelBubble = true;
          setLive(size(e.target.x(), e.target.y()));
        }}
        onDragEnd={(e) => {
          e.cancelBubble = true;
          const s = size(e.target.x(), e.target.y());
          e.target.position({ x: width - S / 2, y: height - S / 2 });
          setLive(null);
          if (s.w !== width || s.h !== height) onResize(s.w, s.h);
        }}
      />
    </>
  );
}

const INK = '#1a1a1a';
const SELECTED = '#2563eb';
const WARN = '#dc2626';
const LINK = '#1d4ed8';
const TAG_BLOCK_WIDTH = 120;
const SPEC_FONT = 10;
const SPEC_LINE_H = 12;
/** Contact image: row height, and gap between the bottom of the coil and the first row. */
const ROW_H = 12;
const NAME_FONT = 11;
const REF_FONT = 9;
/** Symbol grid (px), for black box sizes. */
const GRID = 20;

/**
 * One contact drawn sideways (as in EPLAN's contact image): leads and blade, plus the stop
 * of an NC contact. Main contacts are normally open, so they look like an NO contact.
 */
function contactGlyph(kind: MirrorRow['kind'], y: number, ink: string) {
  const w = 0.8;
  return (
    <>
      <Line points={[-10, y, -3, y]} stroke={ink} strokeWidth={w} />
      <Line points={[7, y, 14, y]} stroke={ink} strokeWidth={w} />
      {kind === 'nc' ? (
        <>
          <Line points={[7, y, 7, y + 4]} stroke={ink} strokeWidth={w} />
          <Line points={[-3, y, 9, y + 4]} stroke={ink} strokeWidth={w} />
        </>
      ) : (
        <Line points={[-3, y, 8, y - 5]} stroke={ink} strokeWidth={w} />
      )}
    </>
  );
}

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, font: string): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 6;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

/** "/2.3" → "2.3", as EPLAN writes it next to an interruption point. */
const bareRef = (p: Place) => `${p.page}.${p.column}`;

function setCursor(e: Konva.KonvaEventObject<MouseEvent>, cursor: string) {
  const c = e.target.getStage()?.container();
  if (c) c.style.cursor = cursor;
}

/**
 * The coil's contact image: one row per contact used in the drawings, "13 ─/─ 14  /2.5", the
 * reference saying on which page.column it is (free contacts: properties panel only).
 * It sits at the bottom of the page in the coil's column (EPLAN layout); click a
 * reference to go there, click elsewhere on it to select the coil.
 */
function ContactMirror({
  mirror,
  x,
  y,
  ink,
  onGo,
  onSelect,
}: {
  mirror: CoilMirror;
  x: number;
  y: number;
  ink: string;
  onGo?: (to: Place) => void;
  onSelect: () => void;
}) {
  // Only the contacts used in the drawings; the free ones are listed in the properties panel.
  const rows = mirror.rows.filter((r) => r.at);
  const height = rows.length * ROW_H;
  if (rows.length === 0 && mirror.problems.length === 0) return null;
  return (
    <Group
      x={x}
      y={y}
      onClick={(e) => {
        if (e.evt.button !== 0) return;
        e.cancelBubble = true;
        onSelect();
      }}
    >
      {/* click area */}
      <Rect x={-46} y={-ROW_H / 2} width={120} height={Math.max(height, ROW_H)} fill="rgba(0,0,0,0)" />
      {rows.map((row, i) => {
        const ry = i * ROW_H;
        const bad = !!row.problem;
        return (
          <Group key={i}>
            <Text x={-46} y={ry - 4} width={34} align="right" text={row.top} fontSize={8} fontFamily="Arial" fill={ink} />
            {contactGlyph(row.kind, ry, ink)}
            <Text x={17} y={ry - 4} width={18} text={row.bottom} fontSize={8} fontFamily="Arial" fill={ink} />
            {row.at && (
              <Text
                x={36}
                y={ry - 4}
                text={row.at.ref}
                fontSize={8}
                fontFamily="Arial"
                fill={bad ? WARN : ink}
                onMouseEnter={(e) => {
                  setCursor(e, 'pointer');
                  (e.target as Konva.Text).fill(bad ? WARN : LINK);
                }}
                onMouseLeave={(e) => {
                  setCursor(e, '');
                  (e.target as Konva.Text).fill(bad ? WARN : ink);
                }}
                onClick={(e) => {
                  e.cancelBubble = true;
                  if (row.at) onGo?.(row.at);
                }}
              />
            )}
          </Group>
        );
      })}
      {mirror.problems.length > 0 && (
        <Text
          name="edit-aid"
          x={-46}
          y={height}
          width={220}
          text={mirror.problems.map((p) => `⚠ ${p}`).join('\n')}
          fontSize={8}
          lineHeight={1.3}
          fontFamily="Arial"
          fill={WARN}
        />
      )}
    </Group>
  );
}

/**
 * Name and cross-reference of a start / interruption point, on one line as EPLAN writes
 * them: "1.8 / L1 ►─" in front of a start arrow, "─► L1 / 2.0" after an end arrow.
 */
function PotentialLabel({
  name,
  info,
  side,
  boxW,
  boxH,
  ink,
  onGo,
}: {
  name: string;
  info?: PotentialInfo;
  side: 'left' | 'right' | 'top' | 'bottom';
  boxW: number;
  boxH: number;
  ink: string;
  onGo?: (to: Place) => void;
}) {
  const partner = info?.partner;
  const refText = partner ? (side === 'left' ? `${bareRef(partner)} /` : `/ ${bareRef(partner)}`) : '';
  const nameW = textWidth(name, `bold ${NAME_FONT}px Arial`);
  const refW = refText ? textWidth(refText, `${REF_FONT}px Arial`) : 0;
  const gap = refText ? 4 : 0;
  const total = nameW + gap + refW;
  // x where the line starts, and its middle y, beside / above / under the arrow.
  const x0 = side === 'left' ? -boxW / 2 - 3 - total : side === 'right' ? boxW / 2 + 3 : -total / 2;
  const yMid = side === 'top' ? -boxH / 2 - 8 : side === 'bottom' ? boxH / 2 + 8 : 0;
  const nameX = side === 'left' ? x0 + refW + gap : x0;
  const refX = side === 'left' ? x0 : x0 + nameW + gap;
  return (
    <Group>
      <Text x={nameX} y={yMid - NAME_FONT / 2} text={name} fontSize={NAME_FONT} fontFamily="Arial" fontStyle="bold" fill={ink} />
      {partner && (
        <Text
          x={refX}
          y={yMid - REF_FONT / 2}
          text={refText}
          fontSize={REF_FONT}
          fontFamily="Arial"
          fill={ink}
          onMouseEnter={(e) => {
            setCursor(e, 'pointer');
            (e.target as Konva.Text).fill(LINK);
          }}
          onMouseLeave={(e) => {
            setCursor(e, '');
            (e.target as Konva.Text).fill(ink);
          }}
          onClick={(e) => {
            e.cancelBubble = true;
            onGo?.(partner);
          }}
        />
      )}
      {info?.problem && (
        <Text
          name="edit-aid"
          x={Math.min(x0, -60)}
          y={side === 'top' ? yMid - NAME_FONT - 10 : yMid + 8}
          width={Math.max(total, 120)}
          text={`⚠ ${info.problem}`}
          fontSize={8}
          fontFamily="Arial"
          fill={WARN}
        />
      )}
    </Group>
  );
}

/** Where to write a connection point designation so it sits beside the lead, EPLAN style. */
function pinLabelProps(pin: Pin, def: SymbolDef, label: string) {
  // Three letters fit in 22; a longer one gets room to the side instead of going on a second line.
  const w = Math.max(22, label.length * 7);
  if (pin.y <= 0) return { x: pin.x - w - 2, y: pin.y + 3, width: w, align: 'right' as const };
  if (pin.y >= def.height) return { x: pin.x - w - 2, y: pin.y - 11, width: w, align: 'right' as const };
  if (pin.x <= 0) return { x: pin.x + 2, y: pin.y - 11, width: w, align: 'left' as const };
  return { x: pin.x - w - 2, y: pin.y - 11, width: w, align: 'right' as const };
}

export function SymbolNode({
  symbol,
  def,
  selected,
  activePinKey,
  connectedPins,
  snapPosition,
  onSelect,
  onDragStart,
  onDragMove,
  onDragEnd,
  onPinClick,
  contactRef,
  mirror,
  potentialRef,
  onGo,
  hideTag,
  onResize,
  contactImageY,
}: Props) {
  const groupRef = useRef<Konva.Group>(null);
  const cx = def.width / 2;
  const cy = def.height / 2;
  const ink = selected ? SELECTED : INK;
  const sideways = symbol.rotation % 180 !== 0;
  const boxW = sideways ? def.height : def.width;
  const boxH = sideways ? def.width : def.height;

  // May be typed on several lines ("ĐỎ" / "Dừng").
  const blockSpec = !def.specInside && !def.potential && !hideTag ? textLines(symbol.spec).join('\n') : '';
  // Device point: only its number is written ("1"), as on the real device; the plug (X10) is
  // in its properties. Drawings from before kept it in the number ("X10:1").
  const dir = def.pins[0]?.dir;
  const edgePoint = def.devicePoint && (dir === 'U' || dir === 'D');
  // PLC point symbol: the card point it stands for (same tag + address), shown live.
  const linked = useStore((s) => (def.plcPoint ? linkedCardPoint(s.project, symbol)?.point : undefined));
  const plcNote = def.plcPoint ? (linked?.note ?? symbol.note) : undefined;
  const plcDesc = def.plcPoint ? linked?.funcText : undefined;
  const pointNr = def.devicePoint ? (/^.+:([^:]+)$/.exec(symbol.spec)?.[1] ?? symbol.spec) : symbol.spec;
  const noteW = fitText(symbol.note ?? '', 200, 9, 'italic').width;
  const funcW = fitText(symbol.funcText ?? '', 200, 9).width;
  const coilRef = contactRef?.coil;
  // Start / interruption points write name + reference on one line (PotentialLabel).
  const showBlock = !def.potential && !hideTag && !!(symbol.tag || blockSpec || coilRef);
  const specH = blockSpec ? 2 + SPEC_LINE_H * fitText(blockSpec, TAG_BLOCK_WIDTH, SPEC_FONT).lines : 0;
  const refY = 14 + specH;
  const blockH = refY + (coilRef ? 14 : 0);
  const side = def.tagSide ?? 'left';
  const box = !!def.resizable;
  // A black box carries its name above its top-left corner, as in EPLAN.
  const tagX = box
    ? -boxW / 2
    : side === 'right'
      ? 10
      : side === 'top' || side === 'bottom'
        ? -TAG_BLOCK_WIDTH / 2
        : -boxW / 2 - TAG_BLOCK_WIDTH - 6;
  const tagY = box
    ? -boxH / 2 - blockH - 2
    : side === 'right'
      ? -boxH / 2
      : side === 'top'
        ? -boxH / 2 - blockH - 2
        : side === 'bottom'
          ? boxH / 2 + 2
          : -Math.min(boxH / 2, 22);
  const tagAlign = box || side === 'right' ? 'left' : side === 'top' || side === 'bottom' ? 'center' : 'right';
  // Each line's box is only as wide as its text: a wider one would cover the next device.
  const blockLine = (text: string, fontSize: number, fontStyle?: string) => {
    const { width } = fitText(text, TAG_BLOCK_WIDTH, fontSize, fontStyle);
    const free = TAG_BLOCK_WIDTH - width;
    return { x: tagAlign === 'right' ? free : tagAlign === 'center' ? free / 2 : 0, width, align: tagAlign, text, fontSize, fontStyle } as const;
  };

  return (
    <>
    <Group
      ref={groupRef}
      x={symbol.x + cx}
      y={symbol.y + cy}
      draggable
      // Move in grid steps while dragging (pins stay on the 4 mm grid), like EPLAN.
      dragBoundFunc={(pos) => {
        const parent = groupRef.current?.getParent();
        if (!parent) return pos;
        const t = parent.getAbsoluteTransform();
        const local = t.copy().invert().point(pos);
        const s = snapPosition(local.x - cx, local.y - cy);
        return t.point({ x: s.x + cx, y: s.y + cy });
      }}
      onClick={(e: Konva.KonvaEventObject<MouseEvent>) => {
        if (e.evt.button !== 0) return;
        onSelect(e.evt.ctrlKey || e.evt.shiftKey || e.evt.metaKey);
      }}
      onTap={() => onSelect(false)}
      onDragStart={(e: Konva.KonvaEventObject<DragEvent>) => {
        if ((e.target as Konva.Node) === groupRef.current) onDragStart();
      }}
      onDragMove={(e: Konva.KonvaEventObject<DragEvent>) => {
        const node = groupRef.current;
        if (!node || (e.target as Konva.Node) !== node) return;
        onDragMove(node.x() - cx, node.y() - cy);
      }}
      onDragEnd={(e: Konva.KonvaEventObject<DragEvent>) => {
        const node = groupRef.current;
        if (!node || (e.target as Konva.Node) !== node) return;
        onDragEnd(node.x() - cx, node.y() - cy);
      }}
    >
      <Group offsetX={cx} offsetY={cy} rotation={symbol.rotation}>
        {/* invisible body so the whole symbol is easy to grab, not just its thin lines */}
        {box ? (
          <Rect x={0} y={0} width={def.width} height={def.height} fill="rgba(0,0,0,0)" />
        ) : (
          <Circle x={cx} y={cy} radius={Math.min(cx, cy)} fill="rgba(0,0,0,0)" />
        )}
        <SymbolShapeRenderer shapes={def.draw} stroke={ink} turn={symbol.rotation} />
        {def.specInside && symbol.spec && (
          <UprightText
            turn={symbol.rotation}
            x={def.specInside.x}
            y={def.specInside.y}
            width={def.specInside.width}
            align={def.specInside.align ?? 'left'}
            text={pointNr}
            fontSize={10}
            fontFamily="Arial"
            fill={ink}
          />
        )}
        {def.plcPoint && def.specInside && plcDesc && (
          // Card point description (DQ a.1) on the row above the address.
          <UprightText turn={symbol.rotation} x={0} y={def.specInside.y - 11} width={def.width} align="center" text={plcDesc} fontSize={9} fontFamily="Arial" fill={ink} />
        )}
        {def.plcPoint && def.specInside && plcNote && (
          // Function text (ÁP LỰC THẤP) on the row below the address.
          <UprightText
            turn={symbol.rotation}
            x={2}
            y={def.specInside.y + 12}
            width={def.width - 4}
            align="center"
            text={plcNote}
            fontSize={9}
            fontFamily="Arial"
            wrap="none"
            ellipsis
            fill={ink}
          />
        )}
        {edgePoint && symbol.address && (
          // PLC address under the number (top edge) / above it (bottom edge).
          <UprightText
            turn={symbol.rotation}
            x={cx + 6}
            y={dir === 'D' ? -4 : 13}
            text={symbol.address}
            fontSize={9}
            fontFamily="Arial"
            fill={ink}
          />
        )}
        {edgePoint && symbol.note && (
          // Function text typed by the user ("TỪ XA"), a column beside the description.
          <UprightText
            turn={symbol.rotation}
            x={cx + 8}
            y={dir === 'D' ? -8 : 25 + noteW}
            width={noteW}
            align={dir === 'D' ? 'left' : 'right'}
            rotation={-90}
            text={symbol.note}
            fontSize={9}
            fontFamily="Arial"
            fontStyle="italic"
            fill={ink}
          />
        )}
        {def.devicePoint && symbol.funcText && (
          // Function text (DI a.0, L+) runs from the point into the black box, read bottom-up.
          <UprightText
            turn={symbol.rotation}
            x={cx - 4.5}
            // Top edge: the text ends at the point; bottom edge: it starts at the point.
            y={def.pins[0]?.dir === 'D' ? cy - 3 : cy + 3 + funcW}
            width={funcW}
            align={def.pins[0]?.dir === 'D' ? 'left' : 'right'}
            rotation={-90}
            text={symbol.funcText}
            fontSize={9}
            fontFamily="Arial"
            fill={ink}
          />
        )}
        {def.pins.map((pin) => {
          // A linked PLC point shows the card's terminal number (4) at its first pin.
          const label = linked && pin.id === def.pins[0].id ? linked.spec : getPinLabel(symbol, def, pin.id);
          if (!label) return null;
          return <UprightText turn={symbol.rotation} key={`l-${pin.id}`} {...pinLabelProps(pin, def, label)} listening={false} text={label} fontSize={8} fontFamily="Arial" fill={ink} />;
        })}
        {def.pins.map((pin) => {
          const key = `${symbol.id}:${pin.id}`;
          const isActive = activePinKey === key;
          const connected = connectedPins.has(key);
          const visible = isActive || !connected;
          return (
            <Circle
              key={pin.id}
              name="pin-marker"
              x={pin.x}
              y={pin.y}
              radius={3.5}
              hitStrokeWidth={8}
              fill={isActive ? '#16a34a' : visible ? '#ffffff' : 'rgba(0,0,0,0)'}
              stroke={visible ? '#e11d48' : 'rgba(0,0,0,0)'}
              strokeWidth={1}
              onClick={(e) => {
                e.cancelBubble = true;
                onPinClick(pin.id);
              }}
              onTap={(e) => {
                e.cancelBubble = true;
                onPinClick(pin.id);
              }}
            />
          );
        })}
        {box && selected && onResize && def.resizable && (
          <ResizeHandle
            width={def.width}
            height={def.height}
            minWidth={def.resizable.minWidth}
            minHeight={def.resizable.minHeight}
            onResize={onResize}
          />
        )}
      </Group>
      {showBlock && (
        <Group x={tagX} y={tagY}>
          {symbol.tag && <Text {...blockLine(symbol.tag, 11, 'bold')} fontFamily="Arial" fill={ink} />}
          {blockSpec && (
            <Text {...blockLine(blockSpec, SPEC_FONT)} y={13} lineHeight={SPEC_LINE_H / SPEC_FONT} fontFamily="Arial" fill={ink} />
          )}
          {coilRef && (
            <Text
              {...blockLine(coilRef.ref, 9)}
              y={refY}
              fontFamily="Arial"
              fill={contactRef?.problem ? WARN : ink}
              onMouseEnter={(e) => {
                setCursor(e, 'pointer');
                (e.target as Konva.Text).fill(LINK);
              }}
              onMouseLeave={(e) => {
                setCursor(e, '');
                (e.target as Konva.Text).fill(contactRef?.problem ? WARN : ink);
              }}
              onClick={(e) => {
                e.cancelBubble = true;
                onGo?.(coilRef);
              }}
            />
          )}
          {contactRef?.problem && (
            <Text
              name="edit-aid"
              {...blockLine(`⚠ ${contactRef.problem}`, 8)}
              y={coilRef ? refY + 12 : refY}
              fontFamily="Arial"
              fill={WARN}
            />
          )}
        </Group>
      )}
      {def.potential && symbol.tag.trim() && (
        <PotentialLabel name={symbol.tag.trim()} info={potentialRef} side={side} boxW={boxW} boxH={boxH} ink={ink} onGo={onGo} />
      )}
    </Group>
    {/* Outside the symbol group: it stays at the bottom of the page and only follows the
        coil sideways (after a move is dropped). */}
    {mirror && (
      <ContactMirror mirror={mirror} x={symbol.x + cx} y={contactImageY} ink={ink} onGo={onGo} onSelect={() => onSelect(false)} />
    )}
    </>
  );
}
