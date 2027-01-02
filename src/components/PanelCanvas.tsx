import { useEffect, useMemo, useRef, useState } from 'react';
import { IconButton } from './icons';
import { useFocusView } from '../focus';
import { RailTemplateDialog } from './RailTemplateDialog';
import { Group, Layer, Line, Rect, Stage, Text } from 'react-konva';
import type Konva from 'konva';
import { useStore } from '../store';
import { DEVICE_BY_TYPE, deviceBox } from '../data/deviceLibrary';
import { DeviceNode } from './DeviceNode';
import { boxHit, isTypingTarget, normRect, useCanvasPointer } from './useCanvasPointer';
import { registerStage } from '../canvasRefs';
import { useLayoutStyle } from '../layoutStyle';
import type { DeviceInstance, PanelDim, PanelSheet, PartGraphic } from '../types';
import { dimGeometry, dimText, placeDim, resolveDim, snapPoint, snapPoints, type Pt, type SnapPt } from '../panelDims';
import { isStaged, schematicTags } from '../layoutSync';
import { boardSpot, withBoards } from '../s7Boards';
import { isS7Board, s7Module } from '../data/s71200Parts';
import { panelSections } from '../panelSections';
import { doorCutoutToCadDocument, downloadText, exportCadDocumentToDxf, safeFileName } from '../utils/dxfEngine';
import { findPart, useGlobalParts } from '../partLibrary';
import { arrangeOnDin, arrangeOnDoor, layoutDimensions, restack, type StackMove } from '../panelArrange';

const PX_PER_MM = 1;
/** Bodies drawn by their own rule (stretched to any length, notes): never a part's drawing. */
const NO_GRAPHIC = new Set(['duct', 'rail', 'line', 'text']);
const GRID_MM = 50;

/** Edges and centre of a box along one axis: [start, middle, end]. */
function axisMarks(a1: number, a2: number): number[] {
  return [a1, (a1 + a2) / 2, a2];
}

interface GroupDrag {
  leadId: string;
  ids: Set<string>;
  dx: number;
  dy: number;
}

export function PanelCanvas({ panel }: { panel: PanelSheet }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [view, setView] = useState({ scale: 0.8, x: 20, y: 20 });

  const realistic = useLayoutStyle((s) => s.style === 'realistic');
  const setLayoutStyle = useLayoutStyle((s) => s.setStyle);
  const selectedIds = useStore((s) => s.selectedIds);
  const select = useStore((s) => s.select);
  const selectMany = useStore((s) => s.selectMany);
  const addDevice = useStore((s) => s.addDevice);
  const moveDevices = useStore((s) => s.moveDevices);
  const rotateDevices = useStore((s) => s.rotateDevices);
  const removeDevices = useStore((s) => s.removeDevices);
  const updateDevice = useStore((s) => s.updateDevice);
  const schematicSheets = useStore((s) => s.project.schematicSheets);
  const projectParts = useStore((s) => s.project.partLibrary);
  const globalParts = useGlobalParts((s) => s.parts);
  /** Part key → its real front view (the project's copy of the part first, else the shared library's). */
  const graphics = useMemo(() => {
    const m = new Map<string, PartGraphic>();
    for (const p of globalParts) if (p.graphic) m.set(p.key, p.graphic);
    for (const p of projectParts ?? []) if (p.graphic) m.set(p.key, p.graphic);
    return m;
  }, [projectParts, globalParts]);
  const orderNrs = useMemo(() => new Map([...globalParts, ...(projectParts ?? [])].map((p) => [p.key, p.orderNr])), [projectParts, globalParts]);
  const tagsInSchematic = useMemo(() => schematicTags(schematicSheets), [schematicSheets]);
  const clipboard = useStore((s) => s.clipboard);
  const copySelection = useStore((s) => s.copySelection);
  const paste = useStore((s) => s.paste);
  const duplicateSelection = useStore((s) => s.duplicateSelection);
  const duplicatePanel = useStore((s) => s.duplicatePanel);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const [drag, setDrag] = useState<GroupDrag | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [showDims, setShowDims] = useState(false);
  const [showTemplate, setShowTemplate] = useState(false);
  // measure tool: click point 1, point 2, then where the dimension line goes
  const [measure, setMeasure] = useState(false);
  const [mPts, setMPts] = useState<SnapPt[]>([]);
  const [hover, setHover] = useState<(SnapPt & { snapped: boolean }) | null>(null);
  const [aligned, setAligned] = useState(false);
  const [selDim, setSelDim] = useState<string | null>(null);
  const userDims = useMemo(() => panel.dims ?? [], [panel.dims]);
  const dimSnaps = useMemo(() => (measure ? snapPoints(panel) : []), [measure, panel]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(t);
  }, [note]);

  function setDevices(devices: DeviceInstance[]) {
    useStore.setState((s) => ({
      project: { ...s.project, panelSheets: s.project.panelSheets.map((p) => (p.id === panel.id ? { ...p, devices } : p)) },
    }));
  }

  function setPanelDims(dims: PanelDim[]) {
    useStore.setState((s) => ({
      project: { ...s.project, panelSheets: s.project.panelSheets.map((p) => (p.id === panel.id ? { ...p, dims } : p)) },
    }));
  }

  /** Pointer position for the measure tool: snapped, and square to the first point with Shift. */
  function measurePoint(clientX: number, clientY: number, shift: boolean) {
    const raw = pointer.toLocal(clientX, clientY);
    const p = snapPoint({ x: raw.x / PX_PER_MM, y: raw.y / PX_PER_MM }, dimSnaps, 10 / view.scale / PX_PER_MM);
    const a = mPts[0];
    if (shift && a && mPts.length === 1) {
      const sx = Math.abs(p.x - a.x) > Math.abs(p.y - a.y);
      // squared off the snap point: no longer a point of that device
      if (sx ? p.y !== a.y : p.x !== a.x) p.ref = undefined;
      if (sx) p.y = a.y;
      else p.x = a.x;
    }
    return p;
  }

  function measureClick(clientX: number, clientY: number, shift: boolean, ctrl: boolean) {
    const p = measurePoint(clientX, clientY, shift);
    if (mPts.length < 2) {
      if (mPts.length === 1 && p.x === mPts[0].x && p.y === mPts[0].y) return;
      setMPts([...mPts, p]);
      return;
    }
    const [a, b] = mPts;
    const placed = placeDim(a, b, p, ctrl);
    const dim: PanelDim = { id: crypto.randomUUID(), ax: a.x, ay: a.y, bx: b.x, by: b.y, ...placed };
    if (a.ref) dim.aRef = a.ref;
    if (b.ref) dim.bRef = b.ref;
    setPanelDims([...userDims, dim]);
    setMPts([]);
    const tied = a.ref || b.ref ? ' (bám theo thiết bị khi di chuyển / đổi cỡ)' : '';
    setNote(`Đã ghi kích thước ${dimText(dimGeometry(dim).value)} mm${tied}. Bấm tiếp để đo, Esc để thoát.`);
  }

  function toggleMeasure(on: boolean) {
    setMeasure(on);
    setMPts([]);
    setHover(null);
    setSelDim(null);
    if (on) select(null);
  }

  /** Puts the selected (or still waiting) DIN devices on the panel's DIN rails. */
  function autoArrange() {
    const ids = useStore.getState().selectedIds.filter((id) => panel.devices.some((d) => d.id === id));
    if (panel.door) {
      const res = arrangeOnDoor(panel, ids, (d) => {
        const def = DEVICE_BY_TYPE[d.type];
        return !!def && isStaged(d, def, panel);
      });
      if (res.placed) setDevices(res.devices);
      setNote(
        [
          res.placed ? `Đã xếp ${res.placed} thiết bị lên mặt cửa.` : 'Không còn thiết bị mặt tủ nào chờ xếp lên cửa.',
          res.notFit.length ? `Hết chỗ cho: ${res.notFit.join(', ')}.` : '',
          res.other ? `${res.other} thiết bị không lắp trên cửa: chọn chúng rồi bấm "Đưa về tấm lắp".` : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
      return;
    }
    const res = arrangeOnDin(panel, ids, (d) => {
      const def = DEVICE_BY_TYPE[d.type];
      return !!def && isStaged(d, def, panel);
    });
    if (!res.rails) {
      setNote('Tủ chưa có thanh DIN nằm ngang: kéo "Thanh DIN rail" vào tủ trước.');
      return;
    }
    if (res.placed) setDevices(res.devices);
    const parts = [
      res.placed ? `Đã xếp ${res.placed} thiết bị lên ${res.rails} thanh DIN.` : ids.length ? 'Không có thiết bị lắp DIN nào trong các thiết bị đang chọn.' : 'Không còn thiết bị lắp DIN nào ở khu chờ.',
      res.notFit.length ? `Hết chỗ cho: ${res.notFit.join(', ')} (thêm hoặc kéo dài thanh DIN).` : '',
      res.other ? `${res.other} thiết bị lắp trên tấm/cửa (MCCB, biến tần, đèn, đồng hồ, board chưa có khe CPU trống…) cần tự đặt.` : '',
    ];
    setNote(parts.filter(Boolean).join(' '));
  }

  function stack(move: StackMove) {
    const ids = useStore.getState().selectedIds;
    if (!ids.length) return;
    setDevices(restack(panel.devices, ids, move));
  }

  const pointer = useCanvasPointer(containerRef, view, setView, (rect, crossing, additive) => {
    // Drawing units are px; PX_PER_MM converts the marquee to mm.
    const r = { x1: rect.x1 / PX_PER_MM, y1: rect.y1 / PX_PER_MM, x2: rect.x2 / PX_PER_MM, y2: rect.y2 / PX_PER_MM };
    const hits = panel.devices
      .filter((d) => {
        const def = DEVICE_BY_TYPE[d.type];
        return def && boxHit(r, deviceBox(d, def), crossing);
      })
      .map((d) => d.id);
    selectMany(additive ? [...new Set([...selectedIds, ...hits])] : hits);
  });

  const liveDevices = useMemo(
    () =>
      drag ? panel.devices.map((d) => (drag.ids.has(d.id) ? { ...d, xMm: d.xMm + drag.dx, yMm: d.yMm + drag.dy } : d)) : panel.devices,
    [panel.devices, drag],
  );

  /** Signal boards last: they lie on their CPU, whichever was added first. */
  const drawOrder = useMemo(() => {
    const isBoard = (d: DeviceInstance) => isS7Board(s7Module(d.part));
    return liveDevices.some(isBoard) ? [...liveDevices.filter((d) => !isBoard(d)), ...liveDevices.filter(isBoard)] : liveDevices;
  }, [liveDevices]);

  /** Boxes (mm) that a dragged device lines up with: the other devices and the panel itself. */
  const snapTargets = useMemo(() => {
    if (!drag) return [];
    const boxes = panel.devices
      .filter((d) => !drag.ids.has(d.id) && DEVICE_BY_TYPE[d.type])
      .map((d) => deviceBox(d, DEVICE_BY_TYPE[d.type]));
    boxes.push({ x1: 0, y1: 0, x2: panel.widthMm, y2: panel.heightMm });
    return boxes;
  }, [drag, panel.devices, panel.widthMm, panel.heightMm]);

  /** Moves the lead device's top-left so an edge or centre lands on another device's edge or centre. */
  function snapLead(device: DeviceInstance, xMm: number, yMm: number) {
    // A signal board over an S7-1200 CPU goes into its slot.
    if (device.part && !device.rotation) {
      const slot = boardSpot({ devices: panel.devices.filter((d) => d.id !== device.id && !drag?.ids.has(d.id)) }, device.part, xMm, yMm);
      if (slot) return slot;
    }
    const def = DEVICE_BY_TYPE[device.type];
    let x = Math.round(xMm);
    let y = Math.round(yMm);
    if (!def) return { x, y };
    const box = deviceBox({ ...device, xMm: x, yMm: y }, def);
    const reach = 6 / view.scale / PX_PER_MM;
    let bestX = reach;
    let bestY = reach;
    let sx = 0;
    let sy = 0;
    const mx = axisMarks(box.x1, box.x2);
    const my = axisMarks(box.y1, box.y2);
    for (const t of snapTargets) {
      for (const tx of axisMarks(t.x1, t.x2)) {
        for (const m of mx) {
          const d = tx - m;
          if (Math.abs(d) < Math.abs(bestX)) {
            bestX = d;
            sx = d;
          }
        }
      }
      for (const ty of axisMarks(t.y1, t.y2)) {
        for (const m of my) {
          const d = ty - m;
          if (Math.abs(d) < Math.abs(bestY)) {
            bestY = d;
            sy = d;
          }
        }
      }
    }
    x += sx;
    y += sy;
    return { x, y };
  }

  /** Blue guide lines from the dragged device to every device it lines up with. */
  const guides = useMemo(() => {
    if (!drag) return [];
    const lead = liveDevices.find((d) => d.id === drag.leadId);
    const def = lead && DEVICE_BY_TYPE[lead.type];
    if (!lead || !def) return [];
    const box = deviceBox(lead, def);
    const lines: number[][] = [];
    for (const t of snapTargets) {
      for (const tx of axisMarks(t.x1, t.x2)) {
        if (axisMarks(box.x1, box.x2).some((m) => Math.abs(m - tx) < 0.5)) {
          lines.push([tx, Math.min(box.y1, t.y1) - 10, tx, Math.max(box.y2, t.y2) + 10]);
        }
      }
      for (const ty of axisMarks(t.y1, t.y2)) {
        if (axisMarks(box.y1, box.y2).some((m) => Math.abs(m - ty) < 0.5)) {
          lines.push([Math.min(box.x1, t.x1) - 10, ty, Math.max(box.x2, t.x2) + 10, ty]);
        }
      }
    }
    return lines;
  }, [drag, liveDevices, snapTargets]);

  /** Devices from the wiring diagram not yet placed in the panel (waiting to its right). */
  const stagedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const d of panel.devices) {
      const def = DEVICE_BY_TYPE[d.type];
      if (def && d.fromSchematic && isStaged(d, def, panel)) ids.add(d.id);
    }
    return ids;
  }, [panel]);
  const stagingArea = useMemo(() => {
    if (!stagedIds.size) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const d of panel.devices) {
      if (!stagedIds.has(d.id)) continue;
      const b = deviceBox(d, DEVICE_BY_TYPE[d.type]);
      x1 = Math.min(x1, b.x1); y1 = Math.min(y1, b.y1); x2 = Math.max(x2, b.x2); y2 = Math.max(y2, b.y2);
    }
    return { x: x1 - 20, y: y1 - 45, width: x2 - x1 + 40, height: y2 - y1 + 85 };
  }, [panel.devices, stagedIds]);

  /** Scale and position that show the whole panel (the staging area is left out). */
  const fitPanel = (width: number, height: number) => {
    const scale = Math.min(4, Math.max(0.05, Math.min((width - 60) / panel.widthMm, (height - 90) / panel.heightMm)));
    return { scale, x: (width - panel.widthMm * scale) / 2, y: 60 };
  };
  const fitRef = useRef(fitPanel);
  fitRef.current = fitPanel;
  const fittedRef = useRef(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const next = { width: el.clientWidth, height: el.clientHeight };
      setSize(next);
      if (!fittedRef.current && next.width > 100 && next.height > 100) {
        fittedRef.current = true;
        setView(fitRef.current(next.width, next.height));
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);
  // search results / report rows: scroll to the item asked for
  useFocusView(panel.id, size, PX_PER_MM, 1.5, setView);

  useEffect(() => {
    return () => registerStage(`panel:${panel.id}`, null);
  }, [panel.id]);

  const pointerRef = pointer.pointer;
  const stackRef = useRef(stack);
  stackRef.current = stack;
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (isTypingTarget(e)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (e.key === 'Escape') {
        if (measure && mPts.length) setMPts([]);
        else if (measure) toggleMeasure(false);
        else {
          setSelDim(null);
          select(null);
        }
      } else if (e.key === 'Tab' && !ctrl && !e.altKey && selectedIds.length) {
        // Tab: turn the selected devices 90°.
        e.preventDefault();
        rotateDevices(panel.id, selectedIds);
      } else if (!ctrl && !e.altKey && key === 'm') {
        toggleMeasure(!measure);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selDim) {
        setPanelDims(userDims.filter((d) => d.id !== selDim));
        setSelDim(null);
      } else if (ctrl && key === 'a') {
        e.preventDefault();
        selectMany(panel.devices.map((d) => d.id));
      } else if (ctrl && key === 'c') {
        copySelection();
      } else if (ctrl && key === 'x') {
        if (!selectedIds.length) return;
        copySelection();
        removeDevices(panel.id, selectedIds);
      } else if (ctrl && key === 'v') {
        e.preventDefault();
        const p = pointerRef.current;
        paste(p ? { x: p.x / PX_PER_MM, y: p.y / PX_PER_MM } : null);
      } else if (ctrl && key === 'd') {
        e.preventDefault();
        duplicateSelection();
      } else if (ctrl && (e.key === ']' || e.key === '[' || e.code === 'BracketRight' || e.code === 'BracketLeft') && selectedIds.length) {
        // Ctrl+] / Ctrl+[: one layer up / down; with Shift: to the top / bottom.
        e.preventDefault();
        const up = e.key === ']' || e.key === '}' || e.code === 'BracketRight';
        stackRef.current(e.shiftKey ? (up ? 'top' : 'bottom') : up ? 'up' : 'down');
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length) {
        removeDevices(panel.id, selectedIds);
      } else if (e.key.startsWith('Arrow') && selectedIds.length) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        moveDevices(panel.id, selectedIds, dx, dy);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, panel.id, panel.devices, select, selectMany, removeDevices, moveDevices, rotateDevices, copySelection, paste, duplicateSelection, pointerRef, measure, mPts, selDim, userDims]);

  function handleWheel(e: Konva.KonvaEventObject<WheelEvent>) {
    e.evt.preventDefault();
    const stage = e.target.getStage();
    if (!stage) return;
    const oldScale = view.scale;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;
    const mousePointTo = { x: (pointer.x - view.x) / oldScale, y: (pointer.y - view.y) / oldScale };
    const direction = e.evt.deltaY > 0 ? -1 : 1;
    const newScale = Math.min(4, Math.max(0.2, direction > 0 ? oldScale * 1.1 : oldScale / 1.1));
    setView({ scale: newScale, x: pointer.x - mousePointTo.x * newScale, y: pointer.y - mousePointTo.y * newScale });
  }

  const sections = panelSections(panel);
  const gridLines = [];
  for (let x = 0; x <= panel.widthMm; x += GRID_MM) {
    gridLines.push(<Line key={`v${x}`} points={[x * PX_PER_MM, 0, x * PX_PER_MM, panel.heightMm * PX_PER_MM]} stroke="#eef0f3" strokeWidth={1} />);
  }
  for (let y = 0; y <= panel.heightMm; y += GRID_MM) {
    gridLines.push(<Line key={`h${y}`} points={[0, y * PX_PER_MM, panel.widthMm * PX_PER_MM, y * PX_PER_MM]} stroke="#eef0f3" strokeWidth={1} />);
  }

  const dims = useMemo(() => {
    if (!showDims) return null;
    const { xs, ys } = layoutDimensions(panel, (d) => {
      const def = DEVICE_BY_TYPE[d.type];
      return !def || isStaged(d, def, panel);
    });
    const fs = Math.max(10, 12 / view.scale);
    const sw = 1 / view.scale;
    const out: React.ReactNode[] = [];
    const yLine = panel.heightMm + 30;
    for (let i = 0; i + 1 < xs.length; i++) {
      const [a, b] = [xs[i], xs[i + 1]];
      out.push(<Line key={`xd${i}`} points={[a, yLine, b, yLine]} stroke="#0f766e" strokeWidth={sw} />);
      out.push(<Line key={`xt${i}`} points={[a, panel.heightMm + 4, a, yLine + 6]} stroke="#0f766e" strokeWidth={sw} />);
      // đoạn hẹp: không xuống dòng, đặt so le trên/dưới đường kích thước để nhãn không đè nhau
      const label = String(Math.round(b - a));
      const narrow = b - a < fs * 0.6 * label.length + 4;
      const ty = narrow && i % 2 === 1 ? yLine + 3 : yLine - fs - 2;
      out.push(
        <Text key={`xv${i}`} x={(a + b) / 2 - 50} y={ty} width={100} align="center" wrap="none" text={label} fontSize={fs} fill="#0f766e" />,
      );
    }
    if (xs.length) out.push(<Line key="xend" points={[xs[xs.length - 1], panel.heightMm + 4, xs[xs.length - 1], yLine + 6]} stroke="#0f766e" strokeWidth={sw} />);
    const xLine = panel.widthMm + 30;
    for (let i = 0; i + 1 < ys.length; i++) {
      const [a, b] = [ys[i], ys[i + 1]];
      out.push(<Line key={`yd${i}`} points={[xLine, a, xLine, b]} stroke="#0f766e" strokeWidth={sw} />);
      out.push(<Line key={`yt${i}`} points={[panel.widthMm + 4, a, xLine + 6, a]} stroke="#0f766e" strokeWidth={sw} />);
      out.push(<Text key={`yv${i}`} x={xLine + 4} y={(a + b) / 2 - fs / 2} text={String(Math.round(b - a))} fontSize={fs} fill="#0f766e" />);
    }
    if (ys.length) out.push(<Line key="yend" points={[panel.widthMm + 4, ys[ys.length - 1], xLine + 6, ys[ys.length - 1]]} stroke="#0f766e" strokeWidth={sw} />);
    if (!out.length) {
      out.push(
        <Text
          key="none"
          x={0}
          y={panel.heightMm + 12}
          text={panel.door ? 'Chưa có thiết bị nào trên cửa' : 'Chưa có thanh DIN / máng điện để ghi kích thước'}
          fontSize={fs}
          fill="#0f766e"
        />,
      );
    }
    return out;
  }, [showDims, panel, view.scale]);

  /** The placed dimensions (and the one being placed), drawn in blue; not printed: the PDF draws its own. */
  const fsDim = Math.max(6, 12 / view.scale);
  const swDim = 1 / view.scale;
  function drawDim(d: Omit<PanelDim, 'id'> & { id: string }, color: string, onPick?: () => void) {
    const g = dimGeometry(d);
    const ang = (Math.atan2(g.p2.y - g.p1.y, g.p2.x - g.p1.x) * 180) / Math.PI;
    // keep the text readable: never upside down
    const rot = ang > 90 ? ang - 180 : ang <= -90 ? ang + 180 : ang;
    const mid = { x: (g.p1.x + g.p2.x) / 2, y: (g.p1.y + g.p2.y) / 2 };
    const ah = 6 / view.scale;
    const len = Math.hypot(g.p2.x - g.p1.x, g.p2.y - g.p1.y) || 1;
    const u = { x: (g.p2.x - g.p1.x) / len, y: (g.p2.y - g.p1.y) / len };
    const head = (p: Pt, s: number) => [
      p.x + s * u.x * ah - u.y * ah * 0.35,
      p.y + s * u.y * ah + u.x * ah * 0.35,
      p.x,
      p.y,
      p.x + s * u.x * ah + u.y * ah * 0.35,
      p.y + s * u.y * ah - u.x * ah * 0.35,
    ];
    return (
      <Group
        key={d.id}
        onMouseDown={(e) => {
          if (!onPick || e.evt.button !== 0) return;
          e.cancelBubble = true;
          onPick();
        }}
      >
        {g.ext.map(([p, q], i) => (
          <Line key={i} points={[p.x, p.y, q.x, q.y]} stroke={color} strokeWidth={swDim} dash={[4 / view.scale, 3 / view.scale]} hitStrokeWidth={0} />
        ))}
        <Line points={[g.p1.x, g.p1.y, g.p2.x, g.p2.y]} stroke={color} strokeWidth={swDim * 1.3} hitStrokeWidth={10 / view.scale} />
        <Line points={head(g.p1, 1)} stroke={color} strokeWidth={swDim * 1.3} hitStrokeWidth={0} />
        <Line points={head(g.p2, -1)} stroke={color} strokeWidth={swDim * 1.3} hitStrokeWidth={0} />
        <Text
          x={mid.x}
          y={mid.y}
          rotation={rot}
          offsetX={60}
          offsetY={fsDim + 2 / view.scale}
          width={120}
          align="center"
          wrap="none"
          text={dimText(g.value)}
          fontSize={fsDim}
          fontStyle="bold"
          fill={color}
        />
      </Group>
    );
  }

  const preview = (() => {
    if (!measure || !hover) return null;
    if (mPts.length === 1) {
      const a = mPts[0];
      return { kind: 'a' as const, ax: a.x, ay: a.y, bx: hover.x, by: hover.y, pos: 0, id: 'preview' };
    }
    if (mPts.length === 2) {
      const [a, b] = mPts;
      return { id: 'preview', ax: a.x, ay: a.y, bx: b.x, by: b.y, ...placeDim(a, b, hover, aligned) };
    }
    return null;
  })();

  const measureHint = (() => {
    if (!measure) return null;
    const base = 'ĐO KÍCH THƯỚC · tự bắt góc, cạnh, tâm thiết bị · Shift: thẳng ngang/đứng · Ctrl: đo theo đường chéo · Esc: thoát';
    if (mPts.length === 0) return `Bấm điểm thứ nhất. ${base}`;
    if (mPts.length === 1 && hover) {
      const dx = Math.abs(hover.x - mPts[0].x);
      const dy = Math.abs(hover.y - mPts[0].y);
      return `ΔX = ${dimText(dx)} · ΔY = ${dimText(dy)} · Dài = ${dimText(Math.hypot(dx, dy))} mm — bấm điểm thứ hai. ${base}`;
    }
    return `Đưa chuột tới chỗ đặt đường kích thước rồi bấm. ${base}`;
  })();

  const marquee = pointer.marquee;
  const marqueeBox = marquee ? normRect(marquee) : null;
  const crossing = marquee ? marquee.x2 < marquee.x1 : false;

  return (
    <div
      ref={containerRef}
      className="canvas-host"
      style={{ cursor: pointer.cursor ?? (measure ? 'crosshair' : undefined) }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const partKey = e.dataTransfer.getData('part-key');
        if (partKey) {
          // Manufacturer part at its real size, centred on the drop.
          const at = pointer.toLocal(e.clientX, e.clientY);
          const part = findPart(useStore.getState().project, partKey);
          const w = part?.widthMm ?? 50;
          const h = part?.heightMm ?? 80;
          useStore.getState().addPartDevice(panel.id, partKey, Math.round(at.x / PX_PER_MM - w / 2), Math.round(at.y / PX_PER_MM - h / 2));
          return;
        }
        const type = e.dataTransfer.getData('device-type');
        if (!type) return;
        const pos = pointer.toLocal(e.clientX, e.clientY);
        const def = DEVICE_BY_TYPE[type];
        if (!def) return;
        addDevice(panel.id, type, Math.round(pos.x / PX_PER_MM - def.widthMm / 2), Math.round(pos.y / PX_PER_MM - def.heightMm / 2));
      }}
    >
      <div className="canvas-tools">
        <IconButton icon="copy" label="Copy (Ctrl+C)" tip="Copy các thiết bị đang chọn" disabled={!selectedIds.length} onClick={copySelection} />
        <IconButton icon="paste" label="Dán (Ctrl+V)" tip="Dán thiết bị đã copy; Ctrl+V dán tại con trỏ chuột" disabled={clipboard?.kind !== 'devices'} onClick={() => paste(null)} />
        <IconButton icon="duplicate" label="Nhân bản (Ctrl+D)" tip="Nhân bản thiết bị đang chọn" disabled={!selectedIds.length} onClick={duplicateSelection} />
        <IconButton icon="copyPanel" label="Copy tủ" tip="Tạo tủ mới giống hệt tủ này" onClick={() => duplicatePanel(panel.id)} />
        <IconButton icon="fit" label="Vừa tủ" tip="Xem vừa toàn bộ tủ trên màn hình" onClick={() => setView(fitPanel(size.width, size.height))} />
        <span className="canvas-tools-sep" />
        <IconButton
          icon="zap"
          label={panel.door ? 'Tự xếp mặt cửa' : 'Tự xếp lên DIN'}
          tip={
            panel.door
              ? 'Xếp đèn báo, nút nhấn, đồng hồ lên mặt cửa thành hàng, đồng hồ ở trên. Đang chọn thiết bị: xếp các thiết bị đó; không chọn: xếp các thiết bị ở khu chờ.'
              : 'Xếp thiết bị lắp DIN (MCB, contactor, rơ le, PLC, nguồn, cầu đấu…) lên các thanh DIN trong tủ, từ trên xuống, trái sang phải. Đang chọn thiết bị: xếp các thiết bị đó; không chọn: xếp các thiết bị ở khu chờ.'
          }
          onClick={autoArrange}
        />
        {!panel.door && (
          <IconButton
            icon="rails"
            label="Khung ray & máng"
            tip="Tạo nhanh máng điện quanh tấm lắp và giữa các hàng, mỗi hàng một thanh DIN, theo kích thước tủ"
            onClick={() => setShowTemplate(true)}
          />
        )}
        {showTemplate && <RailTemplateDialog panel={panel} onClose={() => setShowTemplate(false)} onDone={setNote} />}
        <IconButton
          icon="eye"
          className={realistic ? 'active' : ''}
          aria-pressed={realistic}
          label={realistic ? 'Kiểu vẽ: Thực tế' : 'Kiểu vẽ: Kỹ thuật'}
          tip="Đổi giữa hình thiết bị giống thật (có màu, đổ bóng, vít, cần gạt) và hình nét kỹ thuật. PDF in đúng kiểu đang hiện."
          onClick={() => setLayoutStyle(realistic ? 'technical' : 'realistic')}
        />
        <IconButton
          icon="ruler"
          className={showDims ? 'active' : ''}
          aria-pressed={showDims}
          label={showDims ? 'Kích thước tự động: đang hiện' : 'Kích thước tự động: đang ẩn'}
          tip={panel.door ? 'Hiện kích thước lỗ khoét trên cửa: lỗ tròn ghi tâm, lỗ vuông ghi mép' : 'Hiện kích thước máng điện (mép tới mép) và tâm thanh DIN'}
          onClick={() => setShowDims(!showDims)}
        />
        {panel.door && (
          <IconButton
            icon="scissors"
            label="DXF khoét lỗ"
            tip="Xuất bản vẽ khoét lỗ cửa thành file DXF cho máy CNC / laser: lớp CUTOUT chỉ có các lỗ (tròn, chữ nhật), gốc ở góc dưới-trái cửa. Trang khoét lỗ (có bảng lỗ) cũng có trong Xuất PDF."
            onClick={() => {
              const name = useStore.getState().project.name;
              downloadText(exportCadDocumentToDxf(doorCutoutToCadDocument(panel)), `${safeFileName(`${name}-${panel.name}-khoet-lo`)}.dxf`);
            }}
          />
        )}
        <IconButton
          icon="measure"
          className={measure ? 'active' : ''}
          aria-pressed={measure}
          label="Đo kích thước (M)"
          tip="Bấm điểm 1, điểm 2, rồi bấm chỗ đặt đường kích thước. Tự bắt góc/cạnh/tâm thiết bị. Kích thước được lưu và in ra PDF. Bấm vào một kích thước rồi Delete để xoá."
          onClick={() => toggleMeasure(!measure)}
        />
        {userDims.length > 0 && (
          <IconButton
            icon="eraser"
            badge={userDims.length}
            label={`Xoá đo (${userDims.length})`}
            tip="Xoá mọi kích thước đã ghi trên tủ này"
            onClick={() => {
              setPanelDims([]);
              setSelDim(null);
            }}
          />
        )}
        <span className="canvas-tools-sep" />
        <IconButton icon="toTop" label="Lên trên cùng (Ctrl+Shift+])" tip="Đưa thiết bị đang chọn lên lớp trên cùng" disabled={!selectedIds.length} onClick={() => stack('top')} />
        <IconButton icon="up" label="Lên một lớp (Ctrl+])" tip="Đưa thiết bị đang chọn lên một lớp" disabled={!selectedIds.length} onClick={() => stack('up')} />
        <IconButton icon="down" label="Xuống một lớp (Ctrl+[)" tip="Đưa thiết bị đang chọn xuống một lớp" disabled={!selectedIds.length} onClick={() => stack('down')} />
        <IconButton icon="toBottom" label="Xuống dưới cùng (Ctrl+Shift+[)" tip="Đưa thiết bị đang chọn xuống lớp dưới cùng" disabled={!selectedIds.length} onClick={() => stack('bottom')} />
      </div>
      <div className="canvas-hint">
        {measureHint && !note
          ? measureHint
          : note
          ? note
          : selDim
          ? 'Đã chọn một kích thước · Delete: xoá · Esc: bỏ chọn'
          : selectedIds.length > 1
          ? `Đã chọn ${selectedIds.length} thiết bị · kéo để di chuyển cả nhóm · phím mũi tên (Shift: 10 mm) · Ctrl+C / Ctrl+V / Ctrl+D · Delete`
          : 'Kéo vùng trống: quét chọn · Chuột giữa hoặc Space+kéo: di chuyển màn hình'}
      </div>
      <Stage
        ref={(node) => registerStage(`panel:${panel.id}`, node)}
        width={size.width}
        height={size.height}
        scaleX={view.scale}
        scaleY={view.scale}
        x={view.x}
        y={view.y}
        onWheel={handleWheel}
        onMouseDown={(e) => {
          // measuring: left clicks place points, only panning (middle button / Space) goes through
          if (measure && e.evt.button === 0 && !pointer.cursor) return;
          pointer.onMouseDown(e);
        }}
        onMouseMove={(e) => {
          pointer.onMouseMove(e);
          if (measure) {
            setHover(measurePoint(e.evt.clientX, e.evt.clientY, e.evt.shiftKey));
            setAligned(e.evt.ctrlKey || e.evt.metaKey);
          }
        }}
        onMouseLeave={() => {
          pointer.onMouseLeave();
          setHover(null);
        }}
        onContextMenu={(e) => {
          if (!measure) return;
          e.evt.preventDefault();
          setMPts([]);
        }}
        onClick={(e) => {
          if (pointer.consumeClick() || e.evt.button !== 0) return;
          if (measure) {
            setNote(null);
            measureClick(e.evt.clientX, e.evt.clientY, e.evt.shiftKey, e.evt.ctrlKey || e.evt.metaKey);
            return;
          }
          if (e.target === e.target.getStage()) setSelDim(null);
          if (e.target === e.target.getStage() && !(e.evt.ctrlKey || e.evt.shiftKey)) select(null);
        }}
      >
        <Layer listening={false}>
          <Rect x={0} y={0} width={panel.widthMm * PX_PER_MM} height={panel.heightMm * PX_PER_MM} fill="#ffffff" stroke="#999" strokeWidth={2} />
          <Group name="grid-layer">{gridLines}</Group>
          {sections.length > 0 && (
            <Group>
              {/* walls between the sections (each one its own enclosure) and their names */}
              {sections.slice(1).map((sec) => (
                <Rect key={sec.id} x={sec.x - 3} y={0} width={6} height={panel.heightMm} fill="#e5e7eb" stroke="#6b7280" strokeWidth={1.5} />
              ))}
              {sections.map((sec) => (
                <Text
                  key={`n${sec.id}`}
                  x={sec.x}
                  y={-24}
                  width={sec.widthMm}
                  align="center"
                  text={`${sec.name} (${sec.widthMm})`}
                  fontSize={16}
                  fontStyle="bold"
                  fill="#374151"
                />
              ))}
            </Group>
          )}
          {panel.door && (
            <Group>
              {/* each section has its own door: hinges on the left, handle on the right, printed with it */}
              {(sections.length ? sections : [{ id: 'one', x: 0, widthMm: panel.widthMm }]).map((sec) => (
                <Group key={sec.id}>
                  {[0.15, 0.85].map((f) => (
                    <Rect key={f} x={sec.x - 6 + (sec.x ? 6 : 0)} y={panel.heightMm * f - 30} width={8} height={60} fill="#d1d5db" stroke="#6b7280" strokeWidth={1} />
                  ))}
                  <Rect x={sec.x + sec.widthMm - 40} y={panel.heightMm / 2 - 60} width={18} height={120} cornerRadius={6} fill="#e5e7eb" stroke="#6b7280" strokeWidth={1} />
                </Group>
              ))}
              <Text x={8} y={8} text="MẶT CỬA (nhìn từ ngoài)" fontSize={14} fill="#9ca3af" />
            </Group>
          )}
        </Layer>
        {stagingArea && (
          <Layer listening={false} name="edit-aid">
            <Rect {...stagingArea} stroke="#dc2626" strokeWidth={1.5 / view.scale} dash={[8 / view.scale, 5 / view.scale]} fill="rgba(220,38,38,0.03)" />
            <Text
              x={stagingArea.x + 8}
              y={stagingArea.y + 8}
              text={`KHU CHỜ BỐ TRÍ · ${stagedIds.size} thiết bị từ sơ đồ mạch chưa đặt vào tủ`}
              fontSize={14}
              fontStyle="bold"
              fill="#dc2626"
            />
          </Layer>
        )}
        <Layer listening={!measure}>
          {drawOrder.map((device) => {
            const def = DEVICE_BY_TYPE[device.type];
            if (!def) return null;
            const original = panel.devices.find((d) => d.id === device.id) ?? device;
            return (
              <DeviceNode
                key={device.id}
                device={device}
                def={def}
                pxPerMm={PX_PER_MM}
                graphic={device.part && !NO_GRAPHIC.has(def.body ?? '') ? graphics.get(device.part) : undefined}
                orderNr={device.part ? (orderNrs.get(device.part) ?? findPart(useStore.getState().project, device.part)?.orderNr) : undefined}
                selected={selectedSet.has(device.id)}
                single={selectedIds.length === 1 && selectedIds[0] === device.id}
                staged={stagedIds.has(device.id)}
                orphan={!!device.fromSchematic && !tagsInSchematic.has(device.tag)}
                snap={(x, y) => snapLead(original, x, y)}
                onResize={(widthMm, heightMm) => updateDevice(panel.id, device.id, { widthMm, heightMm })}
                onSelect={(additive) => {
                  if (!additive) {
                    select({ kind: 'device', id: device.id });
                    return;
                  }
                  const cur = useStore.getState().selectedIds;
                  selectMany(cur.includes(device.id) ? cur.filter((id) => id !== device.id) : [...cur, device.id]);
                }}
                onDragStart={() => {
                  const cur = useStore.getState().selectedIds;
                  const ids = cur.includes(device.id) ? cur : [device.id];
                  if (!cur.includes(device.id)) select({ kind: 'device', id: device.id });
                  setDrag({ leadId: device.id, ids: withBoards(panel.devices, ids), dx: 0, dy: 0 });
                }}
                onDragMove={(xMm, yMm) => {
                  const dx = xMm - original.xMm;
                  const dy = yMm - original.yMm;
                  setDrag((d) => (d && d.leadId === device.id && (d.dx !== dx || d.dy !== dy) ? { ...d, dx, dy } : d));
                }}
                onDragEnd={(xMm, yMm) => {
                  const ids = drag?.leadId === device.id ? [...drag.ids] : [device.id];
                  setDrag(null);
                  moveDevices(panel.id, ids, xMm - original.xMm, yMm - original.yMm);
                }}
              />
            );
          })}
        </Layer>
        {showDims && dims && (
          <Layer listening={false} name="edit-aid">
            {dims}
          </Layer>
        )}
        {(userDims.length > 0 || measure) && (
          <Layer name="edit-aid" listening={!measure}>
            {userDims.map((d) =>
              // tied points follow their devices, also while they are being dragged
              drawDim(resolveDim(d, { widthMm: panel.widthMm, heightMm: panel.heightMm, devices: liveDevices }), d.id === selDim ? '#ea580c' : '#1d4ed8', () => {
                select(null);
                setSelDim(d.id);
              }),
            )}
            {preview && drawDim(preview, '#7c3aed')}
            {measure &&
              mPts.map((p, i) => <Rect key={i} x={p.x - 3 / view.scale} y={p.y - 3 / view.scale} width={6 / view.scale} height={6 / view.scale} fill="#7c3aed" />)}
            {measure && hover && (
              <Rect
                x={hover.x - 5 / view.scale}
                y={hover.y - 5 / view.scale}
                width={10 / view.scale}
                height={10 / view.scale}
                stroke={hover.snapped ? '#16a34a' : '#7c3aed'}
                strokeWidth={1.5 / view.scale}
              />
            )}
          </Layer>
        )}
        {guides.length > 0 && (
          <Layer listening={false}>
            {guides.map((p, i) => (
              <Line key={i} points={p.map((v) => v * PX_PER_MM)} stroke="#2563eb" strokeWidth={1 / view.scale} dash={[6 / view.scale, 4 / view.scale]} />
            ))}
          </Layer>
        )}
        {marqueeBox && (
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
