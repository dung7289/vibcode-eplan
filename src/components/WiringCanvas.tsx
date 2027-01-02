import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconButton } from './icons';
import { useFocusView } from '../focus';
import { Circle, Group, Layer, Line, Rect, Stage, Text } from 'react-konva';
import type Konva from 'konva';
import { useStore } from '../store';
import { SYMBOL_BY_TYPE, SYMBOL_GRID, defOf } from '../data/symbolLibrary';
import { boxOf, isDevicePoint, terminalDevice, withBoxContents } from '../blackBox';
import { getPinAbsolute, routeWire, snapSymbolPosition } from '../geometry';
import { findAutoPairs, pairKey, placedPins, symbolBox } from '../autoConnect';
import { wireNets } from '../connections';
import { buildCrossRefs, type Place } from '../crossRef';
import { SymbolNode } from './SymbolNode';
import { WirePreview } from './WirePreview';
import { SheetFrame } from './SheetFrame';
import { DEFAULT_PAPER, PAPER_SIZES, frameGeom, type FrameGeom } from '../paper';
import { pageValues, sheetTemplate } from '../titleBlock';
import { boxHit, isTypingTarget, normRect, useCanvasPointer } from './useCanvasPointer';
import { registerStage } from '../canvasRefs';
import { importEma } from '../import/emaImport';
import { SaveMacroDialog } from './MacroPalette';
import { findMacro } from '../macros';
import { usePlacing } from '../placing';
import { isThroughTerminal, snapTerminalToWire, stripTagsToHide, terminalsAcross, wireSegments } from '../terminalInsert';
import type { SchematicSheet, Wire, WireEndpoint } from '../types';

const GRID_SIZE = SYMBOL_GRID;
const WIRE_INK = '#1a1a1a';

function fitView(width: number, height: number, g: FrameGeom) {
  const scale = Math.min((width - 40) / g.w, (height - 40) / g.h);
  return { scale, x: (width - g.w * scale) / 2, y: 20 };
}

/** Place the wire number EPLAN style: written vertically along the longest vertical segment. */
function wireNumberLabel(points: number[]) {
  let best: { x: number; y1: number; y2: number } | null = null;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const [x1, y1, x2, y2] = points.slice(i, i + 4);
    if (Math.abs(x1 - x2) < 0.5 && (!best || Math.abs(y2 - y1) > Math.abs(best.y2 - best.y1))) best = { x: x1, y1, y2 };
  }
  if (best && Math.abs(best.y2 - best.y1) >= 30) {
    return { x: best.x - 13, y: (best.y1 + best.y2) / 2 + 30, rotation: -90 };
  }
  // Mostly horizontal wire: write the number above its longest horizontal segment.
  let h = { x1: points[0], x2: points[2], y: points[1] };
  for (let i = 0; i + 3 < points.length; i += 2) {
    const [x1, y1, x2, y2] = points.slice(i, i + 4);
    if (Math.abs(y1 - y2) < 0.5 && Math.abs(x2 - x1) > Math.abs(h.x2 - h.x1)) h = { x1, x2, y: y1 };
  }
  return { x: (h.x1 + h.x2) / 2 - 30, y: h.y - 13, rotation: 0 };
}

type Dir = 'U' | 'D' | 'L' | 'R';

/**
 * EPLAN draws a connection dot wherever wires branch (a T or cross where they are joined).
 * A point gets a dot when wires leave it in 3 or more different directions.
 */
function junctionDots(routes: number[][]): { x: number; y: number }[] {
  const key = (x: number, y: number) => `${Math.round(x)},${Math.round(y)}`;
  const candidates = new Map<string, { x: number; y: number }>();
  for (const pts of routes) {
    for (let i = 0; i + 1 < pts.length; i += 2) candidates.set(key(pts[i], pts[i + 1]), { x: pts[i], y: pts[i + 1] });
  }
  const dots: { x: number; y: number }[] = [];
  for (const p of candidates.values()) {
    const dirs = new Set<Dir>();
    for (const pts of routes) {
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const [x1, y1, x2, y2] = pts.slice(i, i + 4);
        const vertical = Math.abs(x1 - x2) < 0.5;
        const horizontal = Math.abs(y1 - y2) < 0.5;
        if (vertical && Math.abs(p.x - x1) < 0.5) {
          const lo = Math.min(y1, y2);
          const hi = Math.max(y1, y2);
          if (p.y < lo - 0.5 || p.y > hi + 0.5) continue;
          if (p.y > lo + 0.5) dirs.add('U');
          if (p.y < hi - 0.5) dirs.add('D');
        } else if (horizontal && Math.abs(p.y - y1) < 0.5) {
          const lo = Math.min(x1, x2);
          const hi = Math.max(x1, x2);
          if (p.x < lo - 0.5 || p.x > hi + 0.5) continue;
          if (p.x > lo + 0.5) dirs.add('L');
          if (p.x < hi - 0.5) dirs.add('R');
        }
      }
    }
    if (dirs.size >= 3) dots.push(p);
  }
  return dots;
}

/** Symbols being dragged together: `lead` is the one under the mouse; all move by dx, dy. */
interface GroupDrag {
  leadId: string;
  ids: Set<string>;
  dx: number;
  dy: number;
}

const EMPTY_PINS = new Set<string>();
const noop = () => {};

/** A symbol not on the page yet: on the pointer, or where a dragged line will put it. */
function GhostSymbol({ type, x, y, rotation, contactImageY }: { type: string; x: number; y: number; rotation: number; contactImageY: number }) {
  return (
    <SymbolNode
      symbol={{ id: 'placing-ghost', type, x, y, rotation, tag: '', spec: '' }}
      def={SYMBOL_BY_TYPE[type]}
      contactImageY={contactImageY}
      selected={false}
      activePinKey={null}
      connectedPins={EMPTY_PINS}
      snapPosition={(px, py) => ({ x: px, y: py })}
      onSelect={noop}
      onDragStart={noop}
      onDragMove={noop}
      onDragEnd={noop}
      onPinClick={noop}
    />
  );
}

export function WiringCanvas({ sheet }: { sheet: SchematicSheet }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [view, setView] = useState({ scale: 0.5, x: 20, y: 20 });
  const fittedRef = useRef(false);
  const geom = frameGeom(sheet.paper);
  const geomRef = useRef(geom);
  geomRef.current = geom;
  const setSheetPaper = useStore((s) => s.setSheetPaper);
  const allSheetIds = useStore((s) => s.project.schematicSheets.map((sh) => sh.id).join(','));
  const macroInputRef = useRef<HTMLInputElement>(null);
  const [saveMacro, setSaveMacro] = useState(false);
  /** Symbol picked in the palette for "click to place", and where its preview follows the pointer. */
  const placing = usePlacing((s) => s.type);
  const placingRot = usePlacing((s) => s.rotation);
  const placingDef = placing ? SYMBOL_BY_TYPE[placing] : undefined;
  const [ghostAt, setGhostAt] = useState<{ x: number; y: number } | null>(null);

  const projectName = useStore((s) => s.project.name);
  const sheetIndex = useStore((s) => s.project.schematicSheets.findIndex((sh) => sh.id === sheet.id));
  const sheetCount = useStore((s) => s.printPages ?? s.project.schematicSheets.length);
  const selection = useStore((s) => s.selection);
  const selectedIds = useStore((s) => s.selectedIds);
  const select = useStore((s) => s.select);
  const selectMany = useStore((s) => s.selectMany);
  const pendingWire = useStore((s) => s.pendingWire);
  const addSymbol = useStore((s) => s.addSymbol);
  const moveSymbols = useStore((s) => s.moveSymbols);
  const rotateSymbols = useStore((s) => s.rotateSymbols);
  const updateSymbol = useStore((s) => s.updateSymbol);
  const removeSymbols = useStore((s) => s.removeSymbols);
  const removeWire = useStore((s) => s.removeWire);
  const startWire = useStore((s) => s.startWire);
  const finishWire = useStore((s) => s.finishWire);
  const cancelWire = useStore((s) => s.cancelWire);
  const autoConnect = useStore((s) => s.autoConnect);
  const setAutoConnect = useStore((s) => s.setAutoConnect);
  const clipboard = useStore((s) => s.clipboard);
  const copySelection = useStore((s) => s.copySelection);
  const paste = useStore((s) => s.paste);
  const duplicateSelection = useStore((s) => s.duplicateSelection);
  const duplicateSheet = useStore((s) => s.duplicateSheet);

  const allSheets = useStore((s) => s.project.schematicSheets);
  const xrefs = useMemo(() => buildCrossRefs(allSheets), [allSheets]);
  const goTo = useCallback((to: Place) => {
    const st = useStore.getState();
    if (st.activeSheetId !== to.sheetId) st.setActiveSheet(to.sheetId);
    st.select({ kind: 'symbol', id: to.symbolId });
  }, []);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  /** Connection points on a black box of their own tag: the box shows the tag, they don't. */
  const inBoxOfSameTag = useMemo(
    () =>
      new Set(
        sheet.symbols
          .filter((sym) => (isDevicePoint(sym) && boxOf(sheet.symbols, sym)?.tag === sym.tag) || terminalDevice(sheet.symbols, sym))
          .map((sym) => sym.id),
      ),
    [sheet.symbols],
  );

  /** Terminal strips in a row show their name (-X1) once, at the lowest number. */
  const stripHidden = useMemo(() => stripTagsToHide(sheet.symbols), [sheet.symbols]);
  const insertTerminals = useStore((s) => s.insertTerminals);
  const segments = useMemo(() => wireSegments(sheet.symbols, sheet.wires), [sheet.symbols, sheet.wires]);
  /** With a terminal on the pointer, a line dragged across wires puts one on each of them. */
  const rowType = isThroughTerminal(placing) ? placing : null;
  /** The row goes on with the strip (-X2…) of the selected terminal, when it is the same kind of strip. */
  const rowStrip = useMemo(() => {
    const sel = selectedIds.length ? sheet.symbols.find((sym) => sym.id === selectedIds[selectedIds.length - 1]) : undefined;
    const def = sel ? SYMBOL_BY_TYPE[sel.type] : undefined;
    if (!sel || !def?.autoNumberSpec || def.defaultTag !== placingDef?.defaultTag || terminalDevice(sheet.symbols, sel)) return undefined;
    return sel.tag.trim() || undefined;
  }, [selectedIds, sheet.symbols, placingDef]);
  const rowPlacements = (type: string, line: { x1: number; y1: number; x2: number; y2: number }) =>
    terminalsAcross(line, segments, GRID_SIZE, type, usePlacing.getState().rotation);

  const [stage, setStage] = useState<Konva.Stage | null>(null);
  /** Live offset of the symbols being dragged (snapped), for wires/guides that follow them. */
  const [drag, setDrag] = useState<GroupDrag | null>(null);
  const snapTargetRef = useRef<WireEndpoint | null>(null);
  const onSnapTarget = useCallback((t: WireEndpoint | null) => {
    snapTargetRef.current = t;
  }, []);
  const stageRefCallback = useCallback((node: Konva.Stage | null) => setStage(node), []);

  const pointer = useCanvasPointer(containerRef, view, setView, (rect, crossing, additive) => {
    if (rowType) {
      const placements = rowPlacements(rowType, rect);
      if (placements.length) insertTerminals(sheet.id, placements, rowStrip);
      // A click with an unsteady hand: still a click.
      else if (Math.hypot(rect.x2 - rect.x1, rect.y2 - rect.y1) < GRID_SIZE) placeSymbolAt(rowType, { x: rect.x1, y: rect.y1 });
      return;
    }
    const hits = sheet.symbols
      .filter((sym) => {
        const def = defOf(sym);
        return def && boxHit(rect, symbolBox(sym, def), crossing);
      })
      .map((sym) => sym.id);
    selectMany(additive ? [...new Set([...selectedIds, ...hits])] : hits);
  });

  const liveSymbols = useMemo(
    () =>
      drag ? sheet.symbols.map((s) => (drag.ids.has(s.id) ? { ...s, x: s.x + drag.dx, y: s.y + drag.dy } : s)) : sheet.symbols,
    [sheet.symbols, drag],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const next = { width: el.clientWidth, height: el.clientHeight };
      setSize(next);
      if (!fittedRef.current && next.width > 100 && next.height > 100) {
        fittedRef.current = true;
        setView(fitView(next.width, next.height, geomRef.current));
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);
  // search results / report rows: scroll to the item asked for
  useFocusView(sheet.id, size, 1, 1.2, setView);

  const connectedPins = useMemo(() => {
    const set = new Set<string>();
    for (const w of sheet.wires) {
      set.add(`${w.from.symbolId}:${w.from.pinId}`);
      set.add(`${w.to.symbolId}:${w.to.pinId}`);
    }
    return set;
  }, [sheet.wires]);

  const today = useMemo(() => new Date().toLocaleDateString('vi-VN'), []);
  const titleBlocks = useStore((s) => s.project.titleBlocks);
  const titleBlockId = useStore((s) => s.project.titleBlockId);
  const titleInfo = useStore((s) => s.project.titleInfo);
  const titleTemplate = useMemo(
    () => sheetTemplate({ titleBlocks, titleBlockId }, sheet),
    [titleBlocks, titleBlockId, sheet],
  );
  const titleValuesOfSheet = useMemo(() => pageValues(titleInfo, projectName, sheet.name, sheetIndex, sheetCount, today), [titleInfo, projectName, sheet.name, sheetIndex, sheetCount, today]);

  /** While dragging with autoconnect on: the auto wires the drop would produce. */
  const dragAutoPairs = useMemo(() => {
    if (!drag || !autoConnect) return null;
    return findAutoPairs(liveSymbols, sheet.wires, new Set(sheet.blockedAutoPairs ?? []));
  }, [drag, autoConnect, liveSymbols, sheet.wires, sheet.blockedAutoPairs]);

  const routedWires = useMemo(() => {
    const out: { wire: Wire; points: number[] }[] = [];
    const keep = dragAutoPairs ? new Set(dragAutoPairs.map((p) => p.key)) : null;
    for (const wire of sheet.wires) {
      // An auto wire whose pins no longer line up disappears on drop: hide it already.
      if (wire.auto && keep && !keep.has(pairKey(wire.from, wire.to))) continue;
      const fromSym = liveSymbols.find((s) => s.id === wire.from.symbolId);
      const toSym = liveSymbols.find((s) => s.id === wire.to.symbolId);
      if (!fromSym || !toSym) continue;
      const fromDef = defOf(fromSym);
      const toDef = defOf(toSym);
      const fromPin = fromDef?.pins.find((p) => p.id === wire.from.pinId);
      const toPin = toDef?.pins.find((p) => p.id === wire.to.pinId);
      if (!fromPin || !toPin) continue;
      const a = getPinAbsolute(fromSym, fromDef!, fromPin);
      const b = getPinAbsolute(toSym, toDef!, toPin);
      out.push({ wire, points: routeWire(a, b) });
    }
    return out;
  }, [sheet.wires, liveSymbols, dragAutoPairs]);

  const dots = useMemo(() => junctionDots(routedWires.map((r) => r.points)), [routedWires]);

  // Wires joined through a T / angle share one number: write it on each longer piece only
  // (or on the longest piece), not on every short stub around the connection point.
  const labelled = useMemo(() => {
    const nets = wireNets(liveSymbols, routedWires.map((r) => r.wire));
    const length = (pts: number[]) => {
      let l = 0;
      for (let i = 0; i + 3 < pts.length; i += 2) l += Math.abs(pts[i + 2] - pts[i]) + Math.abs(pts[i + 3] - pts[i + 1]);
      return l;
    };
    const groups = new Map<string, { id: string; len: number }[]>();
    for (const r of routedWires) {
      const k = nets.get(r.wire.id) ?? r.wire.id;
      groups.set(k, [...(groups.get(k) ?? []), { id: r.wire.id, len: length(r.points) }]);
    }
    const out = new Set<string>();
    for (const g of groups.values()) {
      const long = g.filter((x) => x.len >= 60);
      if (g.length === 1 || long.length === 0) out.add(g.reduce((a, b) => (b.len > a.len ? b : a)).id);
      else for (const x of long) out.add(x.id);
    }
    return out;
  }, [routedWires, liveSymbols]);

  const livePins = useMemo(() => placedPins(liveSymbols), [liveSymbols]);

  /** Drag feedback: new auto connections (green, dashed) and pin alignment guides (blue). */
  const dragFeedback = useMemo(() => {
    if (!drag) return null;
    const pinAt = new Map(livePins.map((p) => [`${p.symbolId}:${p.pinId}`, p]));
    const existing = new Set(sheet.wires.map((w) => pairKey(w.from, w.to)));
    const newLinks: number[][] = [];
    for (const p of dragAutoPairs ?? []) {
      if (existing.has(p.key)) continue;
      const a = pinAt.get(`${p.from.symbolId}:${p.from.pinId}`);
      const b = pinAt.get(`${p.to.symbolId}:${p.to.pinId}`);
      if (a && b) newLinks.push([a.x, a.y, b.x, b.y]);
    }
    const guides: number[][] = [];
    const own = livePins.filter((p) => p.symbolId === drag.leadId);
    const others = livePins.filter((p) => !drag.ids.has(p.symbolId));
    for (const p of own) {
      let v: (typeof others)[number] | null = null;
      let h: (typeof others)[number] | null = null;
      for (const o of others) {
        if (Math.abs(o.x - p.x) < 0.5 && (!v || Math.abs(o.y - p.y) < Math.abs(v.y - p.y))) v = o;
        if (Math.abs(o.y - p.y) < 0.5 && (!h || Math.abs(o.x - p.x) < Math.abs(h.x - p.x))) h = o;
      }
      if (v) guides.push([p.x, p.y, v.x, v.y]);
      if (h) guides.push([p.x, p.y, h.x, h.y]);
    }
    return { newLinks, guides };
  }, [drag, livePins, dragAutoPairs, sheet.wires]);

  /** End points the pending wire can snap to (every pin except its start). */
  const wireTargets = useMemo(() => {
    if (!pendingWire) return [];
    return livePins.filter((p) => !(p.symbolId === pendingWire.from.symbolId && p.pinId === pendingWire.from.pinId));
  }, [pendingWire, livePins]);
  const wireStart = pendingWire
    ? livePins.find((p) => p.symbolId === pendingWire.from.symbolId && p.pinId === pendingWire.from.pinId)
    : undefined;

  // Make the stage available to PDF export (and keep it registered across StrictMode re-runs).
  useEffect(() => {
    if (!stage) return;
    const key = `wiring:${sheet.id}`;
    registerStage(key, stage);
    return () => registerStage(key, null);
  }, [stage, sheet.id]);

  const pointerRef = pointer.pointer;
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isTypingTarget(e)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (e.key === 'Escape') {
        if (usePlacing.getState().type) usePlacing.getState().setType(null);
        else if (useStore.getState().pendingWire) cancelWire();
        else select(null);
        return;
      }
      if (e.key === 'Tab' && !ctrl && !e.altKey) {
        // Tab: turn the symbol on the pointer, or the selected symbols, 90°.
        if (usePlacing.getState().type) {
          e.preventDefault();
          usePlacing.getState().rotate();
        } else if (selectedIds.length) {
          e.preventDefault();
          rotateSymbols(sheet.id, selectedIds);
        }
        return;
      }
      if (ctrl && key === 'a') {
        e.preventDefault();
        selectMany(sheet.symbols.map((s) => s.id));
      } else if (ctrl && key === 'c') {
        copySelection();
      } else if (ctrl && key === 'x') {
        if (!selectedIds.length) return;
        copySelection();
        removeSymbols(sheet.id, selectedIds);
      } else if (ctrl && key === 'v') {
        e.preventDefault();
        paste(pointerRef.current);
      } else if (ctrl && key === 'd') {
        e.preventDefault();
        duplicateSelection();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length) removeSymbols(sheet.id, selectedIds);
        else if (selection?.kind === 'wire') removeWire(sheet.id, selection.id);
      } else if (e.key.startsWith('Arrow') && selectedIds.length) {
        e.preventDefault();
        const step = GRID_SIZE * (e.shiftKey ? 5 : 1);
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        moveSymbols(sheet.id, selectedIds, dx, dy);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selection,
    selectedIds,
    sheet.id,
    sheet.symbols,
    select,
    selectMany,
    removeSymbols,
    removeWire,
    moveSymbols,
    rotateSymbols,
    cancelWire,
    copySelection,
    paste,
    duplicateSelection,
    pointerRef,
  ]);

  function handleWheel(e: Konva.KonvaEventObject<WheelEvent>) {
    e.evt.preventDefault();
    const stage = e.target.getStage();
    if (!stage) return;
    const oldScale = view.scale;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;
    const mousePointTo = { x: (pointer.x - view.x) / oldScale, y: (pointer.y - view.y) / oldScale };
    const direction = e.evt.deltaY > 0 ? -1 : 1;
    const newScale = Math.min(4, Math.max(0.15, direction > 0 ? oldScale * 1.1 : oldScale / 1.1));
    setView({ scale: newScale, x: pointer.x - mousePointTo.x * newScale, y: pointer.y - mousePointTo.y * newScale });
  }

  const gridLines = [];
  const cols = Math.floor(geom.w / GRID_SIZE);
  const rows = Math.floor(geom.h / GRID_SIZE);
  for (let i = 0; i <= cols; i++) {
    gridLines.push(<Line key={`v${i}`} points={[i * GRID_SIZE, 0, i * GRID_SIZE, rows * GRID_SIZE]} stroke="#eef0f3" strokeWidth={1} />);
  }
  for (let j = 0; j <= rows; j++) {
    gridLines.push(<Line key={`h${j}`} points={[0, j * GRID_SIZE, cols * GRID_SIZE, j * GRID_SIZE]} stroke="#eef0f3" strokeWidth={1} />);
  }

  const marquee = pointer.marquee;
  const marqueeBox = marquee ? normRect(marquee) : null;
  const crossing = marquee ? marquee.x2 < marquee.x1 : false;
  const canPaste = clipboard?.kind === 'symbols';

  /** Put a symbol from the palette down at `pos` (drawing coordinates), centred on it. */
  function placeSymbolAt(type: string, pos: { x: number; y: number }) {
    const def = SYMBOL_BY_TYPE[type];
    if (!def) return;
    // A terminal dropped on (or next to) a wire goes onto it and cuts it.
    const rot = usePlacing.getState().type === type ? usePlacing.getState().rotation : 0;
    if (def.autoNumberSpec) {
      const onWire = snapTerminalToWire(type, pos, segments, GRID_SIZE, rot);
      if (onWire) {
        insertTerminals(sheet.id, [onWire]);
        return;
      }
    }
    const snapped = snapSymbolPosition(def, rot, pos.x - def.width / 2, pos.y - def.height / 2, GRID_SIZE);
    addSymbol(sheet.id, type, snapped.x, snapped.y, rot);
  }
  const ghost =
    placingDef && ghostAt
      ? snapSymbolPosition(placingDef, placingRot, ghostAt.x - placingDef.width / 2, ghostAt.y - placingDef.height / 2, GRID_SIZE)
      : null;

  let hint = '';
  if (rowType && placingDef)
    hint = `Đang đặt "${placingDef.label}": giữ chuột kéo cắt ngang các dây, mỗi dây tự có một cầu đấu (dải ${rowStrip ?? placingDef.defaultTag}, số tăng dần) · bấm để đặt từng cái · Esc hoặc chuột phải để thôi`;
  else if (placingDef)
    hint = `Đang đặt "${placingDef.label}": bấm lên bản vẽ để đặt, bấm tiếp để đặt thêm · Tab xoay 90° · Esc hoặc chuột phải để thôi`;
  else if (pendingWire) hint = 'Đang nối dây: bấm vào chân đích (tự bắt điểm gần nhất) · Esc để hủy';
  else if (selectedIds.length > 1)
    hint = `Đã chọn ${selectedIds.length} thiết bị · kéo để di chuyển cả nhóm · phím mũi tên · Tab xoay 90° · Ctrl+C / Ctrl+V / Ctrl+D · Delete`;

  return (
    <div
      ref={containerRef}
      className="canvas-host"
      style={{ cursor: pointer.cursor ?? (placingDef ? 'crosshair' : undefined) }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const macroId = e.dataTransfer.getData('macro-id');
        const macro = macroId ? findMacro(macroId) : undefined;
        if (macro) {
          // Circuit macro: its top-left at the drop, on the grid.
          const at = pointer.toLocal(e.clientX, e.clientY);
          useStore.getState().insertMacro(sheet.id, macro, { x: Math.round(at.x / GRID_SIZE) * GRID_SIZE, y: Math.round(at.y / GRID_SIZE) * GRID_SIZE });
          return;
        }
        const partKey = e.dataTransfer.getData('part-key');
        if (partKey) {
          // Manufacturer part: its symbols (or a black box with all its connection points), top-left at the drop.
          const at = pointer.toLocal(e.clientX, e.clientY);
          useStore.getState().insertPart(sheet.id, partKey, Math.round(at.x / GRID_SIZE) * GRID_SIZE, Math.round(at.y / GRID_SIZE) * GRID_SIZE);
          return;
        }
        const type = e.dataTransfer.getData('symbol-type');
        if (type) placeSymbolAt(type, pointer.toLocal(e.clientX, e.clientY));
      }}
    >
      <div className="canvas-tools">
        <IconButton icon="copy" label="Copy (Ctrl+C)" tip="Copy các thiết bị đang chọn" disabled={!selectedIds.length} onClick={copySelection} />
        <IconButton icon="paste" label="Dán (Ctrl+V)" tip="Ctrl+V dán tại con trỏ chuột. Dán sang trang khác: giữ nguyên vị trí" disabled={!canPaste} onClick={() => paste(null)} />
        <IconButton icon="duplicate" label="Nhân bản (Ctrl+D)" tip="Nhân bản thiết bị đang chọn" disabled={!selectedIds.length} onClick={duplicateSelection} />
        <IconButton icon="copyPage" label="Copy trang" tip="Tạo trang mới (cuối dự án) giống hệt trang này; tên thiết bị và số dây đánh lại theo quy tắc" onClick={() => duplicateSheet(sheet.id)} />
        <IconButton
          icon="saveMacro"
          label="Lưu mạch mẫu"
          tip="Lưu các ký hiệu đang chọn (cùng dây nối giữa chúng) thành mạch mẫu, dùng lại ở mọi dự án"
          disabled={!selectedIds.length}
          onClick={() => setSaveMacro(true)}
        />
        {saveMacro && <SaveMacroDialog sheetId={sheet.id} ids={selectedIds} onClose={() => setSaveMacro(false)} />}
        <IconButton
          icon="importFile"
          label="Nhập macro EPLAN (.ema)"
          tip="Đặt các thiết bị trong macro vào trang này (tên, số chân, vị trí theo mm)"
          onClick={() => macroInputRef.current?.click()}
        />
        <input
          ref={macroInputRef}
          type="file"
          accept=".ema,.xml"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              const { symbols } = importEma(await file.text());
              if (!symbols.length) {
                window.alert('Macro không có thiết bị nào để nhập.');
                return;
              }
              useStore.getState().insertSymbols(sheet.id, symbols);
            } catch (err) {
              window.alert(`Không nhập được macro: ${err instanceof Error ? err.message : String(err)}`);
            }
          }}
        />
        <span className="tools-sep" />
        <IconButton
          icon="link"
          className={autoConnect ? 'on' : ''}
          aria-pressed={autoConnect}
          label={`Tự nối dây: ${autoConnect ? 'Bật' : 'Tắt'}`}
          tip="Tự động nối hai chân đối diện nhau trên cùng một đường thẳng (như EPLAN autoconnect)"
          onClick={() => setAutoConnect(!autoConnect)}
        />
        <IconButton icon="fit" label="Vừa trang" tip="Xem vừa toàn bộ trang trên màn hình" onClick={() => setView(fitView(size.width, size.height, geom))} />
        <span className="tools-sep" />
        <span className="paper-picker" data-tip="Khổ giấy" data-tip-desc="Khổ giấy và chiều của trang này (in và xuất PDF đúng khổ)">
          Khổ
          <select
            value={geom.paper.size}
            onChange={(e) => {
              const paper = { ...geom.paper, size: e.target.value as FrameGeom['paper']['size'] };
              setSheetPaper([sheet.id], paper);
              setView(fitView(size.width, size.height, frameGeom(paper)));
            }}
          >
            {PAPER_SIZES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            value={geom.paper.orientation}
            onChange={(e) => {
              const paper = { ...geom.paper, orientation: e.target.value as FrameGeom['paper']['orientation'] };
              setSheetPaper([sheet.id], paper);
              setView(fitView(size.width, size.height, frameGeom(paper)));
            }}
          >
            <option value="landscape">Ngang</option>
            <option value="portrait">Dọc</option>
          </select>
          <IconButton
            icon="layers"
            label="Áp dụng cho mọi trang"
            tip="Dùng khổ giấy này cho mọi trang của dự án"
            onClick={() => setSheetPaper(allSheetIds.split(','), sheet.paper ?? DEFAULT_PAPER)}
          />
        </span>
      </div>
      <div className="canvas-hint">
        {hint || 'Kéo vùng trống: quét chọn (sang phải: nằm trọn · sang trái: chạm) · Chuột giữa hoặc Space+kéo: di chuyển màn hình'}
      </div>
      <Stage
        ref={stageRefCallback}
        width={size.width}
        height={size.height}
        scaleX={view.scale}
        scaleY={view.scale}
        x={view.x}
        y={view.y}
        onWheel={handleWheel}
        onMouseDown={pointer.onMouseDown}
        onMouseMove={(e) => {
          pointer.onMouseMove(e);
          if (placingDef) setGhostAt(pointer.toLocal(e.evt.clientX, e.evt.clientY));
        }}
        onMouseLeave={() => {
          pointer.onMouseLeave();
          setGhostAt(null);
        }}
        onContextMenu={(e) => {
          if (!usePlacing.getState().type) return;
          e.evt.preventDefault();
          usePlacing.getState().setType(null);
        }}
        onClick={(e) => {
          if (pointer.consumeClick() || e.evt.button !== 0) return;
          const placeType = usePlacing.getState().type;
          if (placeType) {
            placeSymbolAt(placeType, pointer.toLocal(e.evt.clientX, e.evt.clientY));
            return;
          }
          const onEmpty = e.target === e.target.getStage();
          if (pendingWire) {
            // Snap: a click near a connection point finishes the wire there.
            const target = snapTargetRef.current;
            if (target) finishWire(sheet.id, target);
            else if (onEmpty) cancelWire();
            return;
          }
          if (onEmpty && !(e.evt.ctrlKey || e.evt.shiftKey)) select(null);
        }}
      >
        <Layer listening={false} name="grid-layer">
          <Rect x={0} y={0} width={geom.w} height={geom.h} fill="#ffffff" shadowColor="#000" shadowBlur={8} shadowOpacity={0.15} />
          {gridLines}
        </Layer>
        <Layer listening={false}>
          <SheetFrame geom={geom} template={titleTemplate} values={titleValuesOfSheet} />
        </Layer>
        {/* With a terminal on the pointer, the cut line may start anywhere: on a wire or a symbol too. */}
        <Layer listening={!rowType}>
          {routedWires.map(({ wire, points }) => {
            const label = wireNumberLabel(points);
            const isSelected = selection?.kind === 'wire' && selection.id === wire.id;
            const ink = isSelected ? '#2563eb' : WIRE_INK;
            return (
              <Group key={wire.id}>
                <Line
                  points={points}
                  stroke={ink}
                  strokeWidth={isSelected ? 2.5 : 1.4}
                  hitStrokeWidth={10}
                  onClick={(e) => {
                    // let the stage finish the wire / place the picked symbol
                    if (useStore.getState().pendingWire || usePlacing.getState().type || e.evt.button !== 0) return;
                    e.cancelBubble = true;
                    select({ kind: 'wire', id: wire.id });
                  }}
                />
                {wire.number && labelled.has(wire.id) && (
                  <Text
                    text={wire.number}
                    x={label.x}
                    y={label.y}
                    rotation={label.rotation}
                    width={60}
                    align="center"
                    fontSize={10}
                    fontFamily="Arial"
                    fill={ink}
                    listening={false}
                  />
                )}
              </Group>
            );
          })}
          {dots.map((d) => (
            <Circle key={`${d.x},${d.y}`} x={d.x} y={d.y} radius={3} fill={WIRE_INK} listening={false} />
          ))}
        </Layer>
        {dragFeedback && (
          <Layer listening={false}>
            {dragFeedback.guides.map((pts, i) => (
              <Line key={`g${i}`} points={pts} stroke="#38bdf8" strokeWidth={1} dash={[3, 4]} />
            ))}
            {dragFeedback.newLinks.map((pts, i) => (
              <Line key={`n${i}`} points={pts} stroke="#16a34a" strokeWidth={2} dash={[6, 4]} />
            ))}
          </Layer>
        )}
        <Layer listening={!rowType}>
          {liveSymbols.map((symbol) => {
            const def = defOf(symbol);
            if (!def) return null;
            const original = sheet.symbols.find((s) => s.id === symbol.id) ?? symbol;
            return (
              <SymbolNode
                key={symbol.id}
                symbol={symbol}
                def={def}
                hideTag={inBoxOfSameTag.has(symbol.id) || stripHidden.has(symbol.id)}
                contactImageY={geom.contactImageY}
                onResize={(width, height) => updateSymbol(sheet.id, symbol.id, { width, height })}
                selected={selectedSet.has(symbol.id)}
                activePinKey={pendingWire ? `${pendingWire.from.symbolId}:${pendingWire.from.pinId}` : null}
                connectedPins={connectedPins}
                contactRef={xrefs.contacts.get(symbol.id)}
                mirror={xrefs.coils.get(symbol.id)}
                onGo={goTo}
                potentialRef={xrefs.potentials.get(symbol.id)}
                snapPosition={(x, y) => snapSymbolPosition(def, symbol.rotation, x, y, GRID_SIZE)}
                onSelect={(additive) => {
                  if (useStore.getState().pendingWire || usePlacing.getState().type) return; // click is finishing a wire / placing
                  if (!additive) {
                    select({ kind: 'symbol', id: symbol.id });
                    return;
                  }
                  const cur = useStore.getState().selectedIds;
                  selectMany(cur.includes(symbol.id) ? cur.filter((id) => id !== symbol.id) : [...cur, symbol.id]);
                }}
                onDragStart={() => {
                  // Dragging a selected symbol moves the whole selection; an unselected one moves alone.
                  const cur = useStore.getState().selectedIds;
                  const ids = cur.includes(symbol.id) ? cur : [symbol.id];
                  if (!cur.includes(symbol.id)) select({ kind: 'symbol', id: symbol.id });
                  // A black box carries what is inside it.
                  setDrag({ leadId: symbol.id, ids: new Set(withBoxContents(sheet.symbols, ids)), dx: 0, dy: 0 });
                }}
                onDragMove={(x, y) => {
                  const dx = x - original.x;
                  const dy = y - original.y;
                  setDrag((d) => (d && d.leadId === symbol.id && (d.dx !== dx || d.dy !== dy) ? { ...d, dx, dy } : d));
                }}
                onDragEnd={(x, y) => {
                  const snapped = snapSymbolPosition(def, symbol.rotation, x, y, GRID_SIZE);
                  const ids = drag?.leadId === symbol.id ? [...drag.ids] : [symbol.id];
                  setDrag(null);
                  moveSymbols(sheet.id, ids, snapped.x - original.x, snapped.y - original.y);
                }}
                onPinClick={(pinId) => {
                  if (usePlacing.getState().type) return; // the stage click places the picked symbol
                  if (!pendingWire) {
                    startWire({ symbolId: symbol.id, pinId });
                  } else {
                    finishWire(sheet.id, { symbolId: symbol.id, pinId });
                  }
                }}
              />
            );
          })}
        </Layer>
        {placingDef && ghost && !(rowType && marquee) && (
          <Layer listening={false} opacity={0.45}>
            <GhostSymbol type={placingDef.type} x={ghost.x} y={ghost.y} rotation={placingRot} contactImageY={geom.contactImageY} />
          </Layer>
        )}
        {pendingWire && wireStart && (
          <WirePreview stage={stage} from={wireStart} pins={wireTargets} grid={GRID_SIZE} onTarget={onSnapTarget} />
        )}
        {marquee && rowType && (
          <Layer listening={false}>
            <Line points={[marquee.x1, marquee.y1, marquee.x2, marquee.y2]} stroke="#dc2626" strokeWidth={1.5 / view.scale} dash={[6 / view.scale, 4 / view.scale]} />
            {rowPlacements(rowType, marquee).map((p) => (
              <Group key={`${p.x},${p.y}`}>
                <GhostSymbol type={p.type} x={p.x} y={p.y} rotation={p.rotation} contactImageY={geom.contactImageY} />
                <Circle x={p.x + SYMBOL_BY_TYPE[p.type].width / 2} y={p.y + SYMBOL_BY_TYPE[p.type].height / 2} radius={8} stroke="#dc2626" strokeWidth={1.5} />
              </Group>
            ))}
          </Layer>
        )}
        {marqueeBox && !rowType && (
          <Layer listening={false}>
            <Rect
              {...marqueeBox}
              stroke="#2563eb"
              strokeWidth={1 / view.scale}
              dash={crossing ? [6 / view.scale, 4 / view.scale] : undefined}
              fill={crossing ? 'rgba(22,163,74,0.08)' : 'rgba(37,99,235,0.08)'}
            />
          </Layer>
        )}
      </Stage>
    </div>
  );
}
