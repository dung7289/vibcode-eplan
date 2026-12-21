import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Splitter } from '../Splitter';
import type { ReactNode } from 'react';
import { v4 as uuid } from 'uuid';
import { useStore } from '../../store';
import { useCadUi } from '../../cadUi';
import type { CadBounds, CadDeviceBlock, CadDocument, CadEntity, CadLayer, CadLineType, CadPoint } from '../../types/cad';
import {
  arcFrom3,
  boundsCenter,
  cadToScreen,
  dist,
  entityInBox,
  findBestSnap,
  fitView,
  getCadBounds,
  getEntityBounds,
  hitTestCadEntity,
  offsetCadEntity,
  rotateCadEntity90,
  scaleCadEntity,
  screenToCad,
  translateCadEntity,
} from '../../utils/cadGeometry';
import type { CadView, SnapResult } from '../../utils/cadGeometry';
import { decodeDxfBytes, downloadBlob, downloadText, exportCadDocumentToDxf, parseDxfToCadDocument, safeFileName, schematicPageToCadEntities } from '../../utils/dxfEngine';
import { autoArrangeOnDin, cabinetTemplateEntities, deviceBlockFor, newCabinetDocument, schematicCabinetDevices, withCabinetLayers } from '../../utils/cabinetDimensions';
import type { CabinetDevice } from '../../utils/cabinetDimensions';
import { CadEntities, CadEntitySvg, DASH, inkOf } from './CadEntitySvg';

type Tool = 'select' | 'pan' | 'line' | 'polyline' | 'rect' | 'circle' | 'arc' | 'text' | 'dim' | 'move' | 'copy' | 'offset';

const HINT: Record<Tool, string[]> = {
  select: ['Bấm chọn đối tượng · kéo khung chọn (trái→phải: nằm trọn; phải→trái: chạm) · kéo đối tượng đã chọn để di chuyển'],
  pan: ['Kéo để di chuyển khung nhìn (hoặc giữ chuột giữa ở bất kỳ công cụ nào)'],
  line: ['Điểm đầu', 'Điểm tiếp theo (Esc / chuột phải: kết thúc)'],
  polyline: ['Điểm đầu', 'Điểm tiếp theo · bấm đúp / Enter: kết thúc · bấm vào điểm đầu: khép kín'],
  rect: ['Góc thứ nhất', 'Góc đối diện (hoặc gõ @rộng,cao)'],
  circle: ['Tâm', 'Điểm trên đường tròn (hoặc gõ bán kính)'],
  arc: ['Điểm đầu cung', 'Điểm trên cung', 'Điểm cuối cung'],
  text: ['Bấm vào vị trí đặt chữ'],
  dim: ['Điểm đo thứ nhất', 'Điểm đo thứ hai', 'Vị trí đường kích thước'],
  move: ['Điểm gốc', 'Điểm đến (hoặc gõ @dx,dy)'],
  copy: ['Điểm gốc', 'Điểm đặt bản sao (lặp lại; Esc: xong)'],
  offset: ['Chọn đối tượng cần offset', 'Bấm về phía cần tạo bản song song'],
};

const SNAP_LABEL: Record<SnapResult['kind'], string> = {
  intersection: 'Giao điểm',
  endpoint: 'Điểm cuối',
  midpoint: 'Trung điểm',
  center: 'Tâm',
  grid: 'Lưới',
  none: '',
};

interface Placing {
  label: string;
  /** Entities relative to the cursor (0,0). */
  entities: CadEntity[];
}

type Drag =
  | { kind: 'pan'; sx: number; sy: number; panX: number; panY: number }
  | { kind: 'move'; sx: number; sy: number; start: CadPoint; moved: boolean }
  | { kind: 'marquee'; sx: number; sy: number; shift: boolean };

const round1 = (n: number) => Math.round(n * 10) / 10;
const fmt = (n: number) => String(round1(n));

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

function updateDoc(f: (d: CadDocument) => CadDocument) {
  useStore.setState((s) => {
    const d = s.project.cadDocument;
    if (!d) return {};
    const n = f(d);
    return n === d ? {} : { project: { ...s.project, cadDocument: n } };
  });
}

function addEntities(list: CadEntity[]) {
  if (list.length) updateDoc((d) => ({ ...d, entities: [...d.entities, ...list] }));
}

function replaceEntities(list: CadEntity[]) {
  const byId = new Map(list.map((e) => [e.id, e]));
  updateDoc((d) => ({ ...d, entities: d.entities.map((e) => byId.get(e.id) ?? e) }));
}

/** Jump from a placed device to its symbol in the wiring diagram. */
function gotoSchematic(b: CadDeviceBlock): string | null {
  const st = useStore.getState();
  let sheet = st.project.schematicSheets.find((s) => s.id === b.pageId);
  let sym = sheet?.symbols.find((s) => s.id === b.componentId);
  if (!sym) {
    // The symbol was redrawn: find the device by its tag.
    for (const sh of st.project.schematicSheets) {
      const found = sh.symbols.find((s) => s.tag?.trim() === b.deviceTag);
      if (found) {
        sheet = sh;
        sym = found;
        break;
      }
    }
  }
  if (!sheet || !sym) return `Không còn ký hiệu ${b.deviceTag} trên sơ đồ.`;
  useCadUi.getState().setMode('main');
  st.setActiveTab('wiring');
  st.setActiveSheet(sheet.id);
  st.select({ kind: 'symbol', id: sym.id });
  return null;
}

export function CadWorkspace() {
  const doc = useStore((s) => s.project.cadDocument);
  useEffect(() => {
    if (!doc) useStore.setState((s) => ({ project: { ...s.project, cadDocument: newCabinetDocument() } }));
  }, [doc]);
  if (!doc) return <div className="cad-ws" />;
  return <CadEditor doc={doc} />;
}

function CadEditor({ doc }: { doc: CadDocument }) {
  const project = useStore((s) => s.project);
  const activeSheetId = useStore((s) => s.activeSheetId);

  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState<CadView>({ zoom: 0.6, panX: 100, panY: 560 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [dark, setDark] = useState(true);
  const [tool, setToolRaw] = useState<Tool>('select');
  const [pts, setPts] = useState<CadPoint[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [cursor, setCursor] = useState<{ screen: CadPoint; raw: CadPoint; snap: SnapResult } | null>(null);
  const [osnap, setOsnap] = useState(true);
  const [grid, setGrid] = useState(5);
  const [cmd, setCmd] = useState('');
  const [msg, setMsg] = useState('');
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [dragDelta, setDragDelta] = useState<CadPoint | null>(null);
  const [textEdit, setTextEdit] = useState<{ at: CadPoint; value: string } | null>(null);
  const [textHeight, setTextHeight] = useState(3.5);
  const [offsetDist, setOffsetDist] = useState(10);
  const [offsetTarget, setOffsetTarget] = useState<string | null>(null);
  const [leftTab, setLeftTab] = useState<'devices' | 'layers'>('devices');
  const [dwg, setDwg] = useState<{ available: boolean; tool: string | null; message: string } | null>(null);
  const [busy, setBusy] = useState('');

  const layerOf = useMemo(() => new Map(doc.layers.map((l) => [l.name, l])), [doc.layers]);
  const editable = useCallback((e: CadEntity) => {
    const l = layerOf.get(e.layer);
    return !l || (l.visible && !l.locked);
  }, [layerOf]);
  const visible = useMemo(() => doc.entities.filter((e) => layerOf.get(e.layer)?.visible !== false), [doc.entities, layerOf]);
  const boundsList = useMemo(() => visible.map((e) => getEntityBounds(e)), [visible]);
  const selSet = useMemo(() => new Set(selected), [selected]);
  const selEntities = useMemo(() => doc.entities.filter((e) => selSet.has(e.id)), [doc.entities, selSet]);

  // Drop ids that no longer exist (undo, delete).
  useEffect(() => {
    if (selected.length && selEntities.length !== selected.length) setSelected(selEntities.map((e) => e.id));
  }, [selEntities, selected]);

  const setTool = (t: Tool) => {
    setToolRaw(t);
    setPts([]);
    setOffsetTarget(null);
    setPlacing(null);
    setTextEdit(null);
  };

  // ---------- size, wheel zoom, DWG status ----------
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const fitTo = useCallback((ents: CadEntity[]) => {
    const el = wrapRef.current;
    const w = el?.clientWidth || size.w;
    const h = el?.clientHeight || size.h;
    setView(fitView(getCadBounds(ents), w, h, 50));
  }, [size.w, size.h]);

  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || size.w < 50) return;
    fitted.current = true;
    fitTo(visible);
  }, [size.w, visible, fitTo]);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const sx = e.clientX - r.left;
      const sy = e.clientY - r.top;
      setView((v) => {
        const z = Math.min(2000, Math.max(0.001, v.zoom * Math.exp(-e.deltaY * 0.0015)));
        const c = screenToCad({ x: sx, y: sy }, v);
        return { zoom: z, panX: sx - c.x * z, panY: sy + c.y * z };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    let alive = true;
    fetch('/api/cad/status')
      .then((r) => r.json())
      .then((j) => alive && setDwg(j))
      .catch(() => alive && setDwg({ available: false, tool: null, message: 'Đọc/lưu DWG chỉ có khi chạy bằng "npm run dev" (cần ODA File Converter hoặc LibreDWG).' }));
    return () => {
      alive = false;
    };
  }, []);

  // ---------- snapping ----------
  const snapAt = useCallback(
    (p: CadPoint): SnapResult => {
      const r = 10 / view.zoom;
      const near: CadEntity[] = [];
      // Placing a dimension line or picking the offset side: grid only, object snaps would pull it onto the geometry.
      const objSnap = osnap && !(tool === 'dim' && pts.length === 2) && !(tool === 'offset' && offsetTarget);
      if (objSnap) {
        for (let i = 0; i < visible.length && near.length < 400; i++) {
          const b = boundsList[i];
          if (b && p.x >= b.minX - r && p.x <= b.maxX + r && p.y >= b.minY - r && p.y <= b.maxY + r) near.push(visible[i]);
        }
      }
      return findBestSnap(p, near, r, grid, objSnap);
    },
    [visible, boundsList, view.zoom, grid, osnap, tool, pts.length, offsetTarget],
  );

  const hitAt = useCallback(
    (p: CadPoint): CadEntity | null => {
      const tol = 5 / view.zoom;
      for (let i = doc.entities.length - 1; i >= 0; i--) {
        const e = doc.entities[i];
        if (editable(e) && hitTestCadEntity(e, p, tol)) return e;
      }
      return null;
    },
    [doc.entities, view.zoom, editable],
  );

  // ---------- commands ----------
  const layer = doc.activeLayer;
  const say = (m: string) => setMsg(m);

  const handlePoint = (p: CadPoint) => {
    switch (tool) {
      case 'line':
        if (pts.length && dist(pts[0], p) > 1e-9) addEntities([{ id: uuid(), type: 'line', layer, x1: pts[0].x, y1: pts[0].y, x2: p.x, y2: p.y }]);
        setPts([p]);
        break;
      case 'polyline':
        if (pts.length >= 3 && dist(p, pts[0]) < 1e-6) finishPolyline(true);
        else if (!pts.length || dist(p, pts[pts.length - 1]) > 1e-9) setPts([...pts, p]);
        break;
      case 'rect':
        if (!pts.length) setPts([p]);
        else {
          const w = Math.abs(p.x - pts[0].x);
          const h = Math.abs(p.y - pts[0].y);
          if (w > 0 && h > 0) addEntities([{ id: uuid(), type: 'rect', layer, x: Math.min(p.x, pts[0].x), y: Math.min(p.y, pts[0].y), width: w, height: h }]);
          setPts([]);
        }
        break;
      case 'circle':
        if (!pts.length) setPts([p]);
        else {
          const r = dist(p, pts[0]);
          if (r > 0) addEntities([{ id: uuid(), type: 'circle', layer, cx: pts[0].x, cy: pts[0].y, r }]);
          setPts([]);
        }
        break;
      case 'arc':
        if (pts.length < 2) setPts([...pts, p]);
        else {
          const a = arcFrom3(pts[0], pts[1], p);
          if (a) addEntities([{ id: uuid(), type: 'arc', layer, ...a }]);
          else say('Ba điểm thẳng hàng: không vẽ được cung.');
          setPts([]);
        }
        break;
      case 'text':
        setTextEdit({ at: p, value: '' });
        break;
      case 'dim':
        if (pts.length < 2) setPts([...pts, p]);
        else {
          const [a, b] = pts;
          const len = dist(a, b);
          if (len > 0) {
            const offset = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / len;
            addEntities([{ id: uuid(), type: 'dimension', layer, x1: a.x, y1: a.y, x2: b.x, y2: b.y, offset: offset || 10 }]);
          }
          setPts([]);
        }
        break;
      case 'move':
      case 'copy': {
        if (!selEntities.length) {
          const hit = hitAt(p);
          if (hit) setSelected([hit.id]);
          else say('Chọn đối tượng trước, rồi chọn điểm gốc.');
          break;
        }
        if (!pts.length) {
          setPts([p]);
          break;
        }
        const dx = p.x - pts[0].x;
        const dy = p.y - pts[0].y;
        if (tool === 'move') {
          replaceEntities(selEntities.map((e) => translateCadEntity(e, dx, dy)));
          setPts([]);
        } else {
          const copies = selEntities.map((e) => ({ ...translateCadEntity(e, dx, dy), id: uuid() }));
          addEntities(copies);
          say(`Đã sao chép ${copies.length} đối tượng (dx ${fmt(dx)}, dy ${fmt(dy)} mm).`);
        }
        break;
      }
      case 'offset': {
        const target = offsetTarget ? doc.entities.find((e) => e.id === offsetTarget) : null;
        if (!target) {
          const hit = hitAt(cursor?.raw ?? p);
          if (!hit) say('Bấm trúng một đường thẳng, chữ nhật, đường tròn, cung hoặc polyline.');
          else if (!['line', 'rect', 'circle', 'arc', 'polyline'].includes(hit.type)) say('Offset dùng cho line, rect, circle, arc, polyline.');
          else {
            setOffsetTarget(hit.id);
            setSelected([hit.id]);
          }
          break;
        }
        const o = offsetCadEntity(target, offsetDist, p);
        if (o) addEntities([{ ...o, id: uuid() }]);
        else say('Không offset được với khoảng cách này.');
        setOffsetTarget(null);
        break;
      }
      default:
        break;
    }
  };

  function finishPolyline(closed = false) {
    const list = pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > 1e-9);
    if (list.length >= 2) addEntities([{ id: uuid(), type: 'polyline', layer, points: list, closed: closed && list.length >= 3 }]);
    setPts([]);
  }

  const selCenter = (): CadPoint | null => {
    const b = getCadBounds(selEntities);
    return b ? boundsCenter(b) : null;
  };
  const rotateSel = () => {
    const c = selCenter();
    if (c) replaceEntities(selEntities.filter(editable).map((e) => rotateCadEntity90(e, c, 90)));
  };
  const scaleSel = (f: number) => {
    const c = selCenter();
    if (c) replaceEntities(selEntities.filter(editable).map((e) => scaleCadEntity(e, c, f)));
  };
  const deleteSel = () => {
    if (!selected.length) return;
    const ids = new Set(selEntities.filter(editable).map((e) => e.id));
    updateDoc((d) => ({ ...d, entities: d.entities.filter((e) => !ids.has(e.id)) }));
    setSelected([]);
  };

  const cancel = () => {
    if (textEdit) setTextEdit(null);
    else if (placing) setPlacing(null);
    else if (tool === 'polyline' && pts.length >= 2) finishPolyline();
    else if (pts.length || offsetTarget) {
      setPts([]);
      setOffsetTarget(null);
    } else if (tool !== 'select') setTool('select');
    else setSelected([]);
  };

  // Precision input: "@dx,dy" relative, "x,y" absolute, or one number (length, radius, distance).
  const applyInput = () => {
    const s = cmd.trim().replace(/\s+/g, '');
    if (!s) return;
    const n = '(-?\\d+(?:\\.\\d+)?)';
    const rel = new RegExp(`^@${n}[,;]${n}$`).exec(s);
    const abs = new RegExp(`^${n}[,;]${n}$`).exec(s);
    const one = new RegExp(`^${n}$`).test(s) ? parseFloat(s) : null;
    const last = pts[pts.length - 1];
    setCmd('');
    if (tool === 'offset' && one !== null) {
      if (one > 0) {
        setOffsetDist(one);
        say(`Khoảng cách offset = ${one} mm`);
      }
      return;
    }
    if (tool === 'text' && one !== null) {
      if (one > 0) {
        setTextHeight(one);
        say(`Chiều cao chữ = ${one} mm`);
      }
      return;
    }
    if ((tool === 'select' || tool === 'pan') && rel && selEntities.length) {
      // Move the selection by @dx,dy.
      replaceEntities(selEntities.filter(editable).map((e) => translateCadEntity(e, +rel[1], +rel[2])));
      return;
    }
    if (rel) {
      const base = last ?? { x: 0, y: 0 };
      handlePoint({ x: base.x + +rel[1], y: base.y + +rel[2] });
    } else if (abs) handlePoint({ x: +abs[1], y: +abs[2] });
    else if (one !== null) {
      if (!last) {
        say('Nhập "x,y" cho điểm đầu, hoặc bấm chọn điểm trên bản vẽ.');
        return;
      }
      if (tool === 'circle') {
        handlePoint({ x: last.x + one, y: last.y });
        return;
      }
      const c = cursor?.snap.point;
      const d = c ? dist(c, last) : 0;
      const dir = c && d > 1e-9 ? { x: (c.x - last.x) / d, y: (c.y - last.y) / d } : { x: 1, y: 0 };
      handlePoint({ x: last.x + dir.x * one, y: last.y + dir.y * one });
    } else say(`Không hiểu "${s}". Dùng @dx,dy · x,y · hoặc một số.`);
  };

  // ---------- keyboard ----------
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (isTyping(e.target)) return;
    const k = e.key;
    if (k === 'Escape') cancel();
    else if (k === 'Enter') {
      if (tool === 'polyline') finishPolyline();
      else cancel();
    } else if (k === 'Delete' || k === 'Backspace') deleteSel();
    else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'a') {
      e.preventDefault();
      setSelected(visible.filter(editable).map((x) => x.id));
    } else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (k === 'r' || k === 'R') rotateSel();
    else if (k === 'f' || k === 'F') fitTo(visible);
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);

  // ---------- pointer ----------
  const local = (e: { clientX: number; clientY: number }): CadPoint => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const s = local(e);
    const raw = screenToCad(s, view);
    const snap = snapAt(raw);
    svgRef.current?.setPointerCapture(e.pointerId);
    if (e.button === 1 || (e.button === 0 && tool === 'pan')) {
      e.preventDefault();
      setDrag({ kind: 'pan', sx: s.x, sy: s.y, panX: view.panX, panY: view.panY });
      return;
    }
    if (e.button === 2) return;
    if (textEdit) {
      commitText();
      return;
    }
    if (placing) {
      const at = snap.point;
      addEntities(placing.entities.map((x) => ({ ...translateCadEntity(x, at.x, at.y), id: uuid() })));
      say(`Đã đặt ${placing.label} tại X ${fmt(at.x)}, Y ${fmt(at.y)}.`);
      setPlacing(null);
      return;
    }
    if (tool === 'select') {
      const hit = hitAt(raw);
      if (hit) {
        if (e.shiftKey || e.ctrlKey) {
          setSelected(selSet.has(hit.id) ? selected.filter((i) => i !== hit.id) : [...selected, hit.id]);
          return;
        }
        if (!selSet.has(hit.id)) setSelected([hit.id]);
        setDrag({ kind: 'move', sx: s.x, sy: s.y, start: snap.kind === 'none' || snap.kind === 'grid' ? snap.point : snap.point, moved: false });
      } else setDrag({ kind: 'marquee', sx: s.x, sy: s.y, shift: e.shiftKey || e.ctrlKey });
      return;
    }
    handlePoint(snap.point);
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const s = local(e);
    const raw = screenToCad(s, view);
    if (drag?.kind === 'pan') {
      setView((v) => ({ ...v, panX: drag.panX + s.x - drag.sx, panY: drag.panY + s.y - drag.sy }));
      setCursor({ screen: s, raw, snap: { point: raw, kind: 'none' } });
      return;
    }
    const snap = snapAt(raw);
    setCursor({ screen: s, raw, snap });
    if (drag?.kind === 'move') {
      const moved = drag.moved || Math.hypot(s.x - drag.sx, s.y - drag.sy) > 3;
      if (moved && !drag.moved) setDrag({ ...drag, moved: true });
      if (moved) setDragDelta({ x: snap.point.x - drag.start.x, y: snap.point.y - drag.start.y });
    }
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const s = local(e);
    if (drag?.kind === 'move' && drag.moved && dragDelta && (dragDelta.x || dragDelta.y)) {
      replaceEntities(selEntities.filter(editable).map((x) => translateCadEntity(x, dragDelta.x, dragDelta.y)));
    }
    if (drag?.kind === 'marquee') {
      if (Math.hypot(s.x - drag.sx, s.y - drag.sy) > 4) {
        const a = screenToCad({ x: drag.sx, y: drag.sy }, view);
        const b = screenToCad(s, view);
        const box: CadBounds = { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) };
        const crossing = s.x < drag.sx;
        const ids = doc.entities.filter((x) => editable(x) && entityInBox(x, box, crossing)).map((x) => x.id);
        setSelected(drag.shift ? [...new Set([...selected, ...ids])] : ids);
      } else if (!drag.shift) setSelected([]);
    }
    setDrag(null);
    setDragDelta(null);
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    cancel();
  };

  const commitText = () => {
    if (!textEdit) return;
    const t = textEdit.value.trim();
    if (t) addEntities([{ id: uuid(), type: 'text', layer, x: textEdit.at.x, y: textEdit.at.y, text: t, height: textHeight }]);
    setTextEdit(null);
  };

  // ---------- file & cabinet commands ----------
  const confirmReplace = (what: string) => !doc.entities.length || window.confirm(`${what} sẽ thay bản vẽ CAD hiện tại (${doc.entities.length} đối tượng). Có thể Hoàn tác (Ctrl+Z). Tiếp tục?`);

  const openFile = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase();
    const base = file.name.replace(/\.[^.]+$/, '');
    try {
      let text: string;
      if (ext === 'dwg') {
        if (!dwg?.available) {
          say(dwg?.message ?? 'Chưa có công cụ chuyển DWG.');
          return;
        }
        setBusy('Đang chuyển DWG → DXF…');
        const r = await fetch('/api/cad/convert?to=dxf', { method: 'POST', body: file });
        if (!r.ok) {
          const j = await r.json().catch(() => null);
          say(j?.error ?? `Chuyển DWG thất bại (${r.status}).`);
          return;
        }
        text = decodeDxfBytes(await r.arrayBuffer());
      } else text = decodeDxfBytes(await file.arrayBuffer());
      setBusy('Đang đọc DXF…');
      const { doc: d, skipped } = parseDxfToCadDocument(text, base);
      if (!d.entities.length) {
        say(`Không đọc được đối tượng nào trong "${file.name}" (có phải file DXF dạng văn bản?).`);
        return;
      }
      if (!confirmReplace(`Mở "${file.name}"`)) return;
      updateDoc(() => d);
      setSelected([]);
      setTool('select');
      fitTo(d.entities);
      const sk = Object.entries(skipped);
      say(`Đã mở "${file.name}": ${d.entities.length} đối tượng, ${d.layers.length} layer.${sk.length ? ' Bỏ qua: ' + sk.map(([k, v]) => `${k}×${v}`).join(', ') : ''}`);
    } catch (err) {
      say(`Lỗi mở file: ${(err as Error).message}`);
    } finally {
      setBusy('');
    }
  };

  const fileBase = safeFileName(`${project.name}-${doc.name}`);
  const saveDxf = () => {
    downloadText(exportCadDocumentToDxf(doc), `${fileBase}.dxf`);
    say(`Đã lưu ${fileBase}.dxf (DXF R12, mở được bằng AutoCAD, LibreCAD, DraftSight…).`);
  };
  const saveDwg = async () => {
    if (!dwg?.available) {
      say(dwg?.message ?? 'Chưa có công cụ chuyển DWG.');
      return;
    }
    setBusy('Đang chuyển DXF → DWG…');
    try {
      const r = await fetch('/api/cad/convert?to=dwg', { method: 'POST', body: exportCadDocumentToDxf(doc) });
      if (!r.ok) {
        const j = await r.json().catch(() => null);
        say(j?.error ?? `Lưu DWG thất bại (${r.status}).`);
        return;
      }
      downloadBlob(await r.blob(), `${fileBase}.dwg`);
      say(`Đã lưu ${fileBase}.dwg`);
    } catch (err) {
      say(`Lỗi lưu DWG: ${(err as Error).message}`);
    } finally {
      setBusy('');
    }
  };

  const schematicToCad = () => {
    const sheet = project.schematicSheets.find((s) => s.id === activeSheetId) ?? project.schematicSheets[0];
    if (!sheet) return;
    const b = getCadBounds(doc.entities);
    const ents = schematicPageToCadEntities(sheet, { layer: 'SCHEMATIC', originX: b ? b.maxX + 100 : 0, originY: b ? b.minY : 0 });
    updateDoc((d) => ({ ...withCabinetLayers(d), entities: [...d.entities, ...ents] }));
    fitTo([...doc.entities, ...ents]);
    say(`Đã đưa trang "${sheet.name}" (${ents.length} đối tượng) vào layer SCHEMATIC, bên phải tủ.`);
  };

  const newTemplate = () => {
    if (!confirmReplace('Tạo tủ mẫu 600×800')) return;
    const d = newCabinetDocument(doc.name || 'Layout tủ điện');
    updateDoc(() => d);
    setSelected([]);
    fitTo(d.entities);
    say('Đã tạo tủ mẫu 600×800: vỏ tủ, tấm lắp, máng cáp, 2 thanh DIN, kích thước.');
  };

  const quickInsert = (kind: 'cabinet' | 'din' | 'duct') => {
    updateDoc(withCabinetLayers);
    const ents: CadEntity[] =
      kind === 'cabinet'
        ? cabinetTemplateEntities(600, 800).filter((x) => x.layer === 'CABINET' || x.layer === 'PLATE' || x.layer === 'DIMENSION')
        : kind === 'din'
          ? [{ id: uuid(), type: 'rect', layer: 'DIN_RAIL', x: 0, y: -17.5, width: 400, height: 35 }]
          : [{ id: uuid(), type: 'rect', layer: 'DUCT', x: 0, y: -20, width: 400, height: 40 }];
    setTool('select');
    setPlacing({ label: kind === 'cabinet' ? 'vỏ tủ 600×800' : kind === 'din' ? 'thanh DIN 400 mm' : 'máng cáp 400×40', entities: ents });
    say('Bấm để đặt (Esc: hủy).');
  };

  const devices = useMemo(() => schematicCabinetDevices(project), [project]);
  const placedTags = useMemo(() => new Map(doc.entities.filter((e): e is CadDeviceBlock => e.type === 'device_block').map((e) => [e.deviceTag, e])), [doc.entities]);

  const placeDevice = (d: CabinetDevice) => {
    updateDoc(withCabinetLayers);
    const b = deviceBlockFor(d, -d.size.width / 2, -d.size.height / 2);
    setTool('select');
    setPlacing({ label: `${d.tag} (${fmt(d.size.width)}×${fmt(d.size.height)} mm)`, entities: [b] });
    say(`Đặt ${d.tag}: bấm vào vị trí (tâm thiết bị) · Esc: hủy.`);
  };

  const autoDin = () => {
    const r = autoArrangeOnDin(doc, devices);
    if (!r.rails) {
      say('Bản vẽ chưa có thanh DIN (hình chữ nhật trên layer DIN_RAIL). Dùng "+ Thanh DIN" hoặc "Tủ mẫu 600×800".');
      return;
    }
    if (!r.blocks.length && !r.notFit.length) {
      say('Không còn thiết bị lắp DIN nào chưa đặt.');
      return;
    }
    updateDoc((d) => ({ ...withCabinetLayers(d), entities: [...d.entities, ...r.blocks] }));
    setSelected(r.blocks.map((b) => b.id));
    say(`Đã xếp ${r.blocks.length} thiết bị lên ${r.rails} thanh DIN.${r.notFit.length ? ` Không đủ chỗ: ${r.notFit.join(', ')} (thêm thanh DIN rồi bấm lại).` : ''}`);
  };

  const focusEntity = (e: CadEntity) => {
    setSelected([e.id]);
    const b = getEntityBounds(e);
    if (!b) return;
    const c = boundsCenter(b);
    setView((v) => ({ ...v, panX: size.w / 2 - c.x * v.zoom, panY: size.h / 2 + c.y * v.zoom }));
  };

  // ---------- preview ----------
  const c = cursor?.snap.point;
  const prevStroke = dark ? '#fbbf24' : '#d97706';
  let preview: ReactNode = null;
  let live = '';
  if (c && !drag) {
    const P = { stroke: prevStroke, dash: '6 4', zoom: view.zoom };
    const last = pts[pts.length - 1];
    const ang = (a: CadPoint, b: CadPoint) => round1((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI);
    if (placing) {
      preview = placing.entities.map((x) => <CadEntitySvg key={x.id} e={translateCadEntity(x, c.x, c.y)} s={P} />);
    } else if ((tool === 'line' || tool === 'polyline') && last) {
      const all = tool === 'polyline' ? [...pts, c] : [last, c];
      preview = <CadEntitySvg e={{ id: 'p', type: 'polyline', layer, points: all, closed: false }} s={P} />;
      live = `L = ${fmt(dist(last, c))} mm  ∠ ${ang(last, c)}°`;
    } else if (tool === 'rect' && last) {
      const w = Math.abs(c.x - last.x);
      const h = Math.abs(c.y - last.y);
      preview = <CadEntitySvg e={{ id: 'p', type: 'rect', layer, x: Math.min(c.x, last.x), y: Math.min(c.y, last.y), width: w, height: h }} s={P} />;
      live = `${fmt(w)} × ${fmt(h)} mm`;
    } else if (tool === 'circle' && last) {
      preview = <CadEntitySvg e={{ id: 'p', type: 'circle', layer, cx: last.x, cy: last.y, r: dist(last, c) }} s={P} />;
      live = `R = ${fmt(dist(last, c))} mm  (Ø ${fmt(2 * dist(last, c))})`;
    } else if (tool === 'arc' && pts.length) {
      const a = pts.length === 2 ? arcFrom3(pts[0], pts[1], c) : null;
      preview = a ? <CadEntitySvg e={{ id: 'p', type: 'arc', layer, ...a }} s={P} /> : <CadEntitySvg e={{ id: 'p', type: 'line', layer, x1: pts[0].x, y1: pts[0].y, x2: c.x, y2: c.y }} s={P} />;
      if (a) live = `R = ${fmt(a.r)} mm`;
    } else if (tool === 'dim' && pts.length) {
      if (pts.length === 1) {
        preview = <CadEntitySvg e={{ id: 'p', type: 'line', layer, x1: pts[0].x, y1: pts[0].y, x2: c.x, y2: c.y }} s={P} />;
        live = `${fmt(dist(pts[0], c))} mm`;
      } else {
        const [a, b] = pts;
        const len = dist(a, b) || 1;
        const offset = ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / len;
        preview = <CadEntitySvg e={{ id: 'p', type: 'dimension', layer, x1: a.x, y1: a.y, x2: b.x, y2: b.y, offset }} s={{ ...P, dash: undefined }} />;
      }
    } else if ((tool === 'move' || tool === 'copy') && last) {
      const dx = c.x - last.x;
      const dy = c.y - last.y;
      preview = (
        <>
          {selEntities.map((x) => (
            <CadEntitySvg key={x.id} e={translateCadEntity(x, dx, dy)} s={P} />
          ))}
          <line x1={last.x} y1={last.y} x2={c.x} y2={c.y} stroke={prevStroke} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        </>
      );
      live = `dx ${fmt(dx)}  dy ${fmt(dy)} mm`;
    } else if (tool === 'offset' && offsetTarget) {
      const t = doc.entities.find((x) => x.id === offsetTarget);
      const o = t && offsetCadEntity(t, offsetDist, cursor!.raw);
      if (o) preview = <CadEntitySvg e={o} s={P} />;
      live = `Offset ${offsetDist} mm`;
    }
  }
  if (drag?.kind === 'move' && dragDelta) live = `dx ${fmt(dragDelta.x)}  dy ${fmt(dragDelta.y)} mm`;

  const hintStep = tool === 'offset' ? (offsetTarget ? 1 : 0) : Math.min(pts.length, HINT[tool].length - 1);
  const hint = placing ? `Đặt ${placing.label}: bấm chọn vị trí · Esc: hủy` : HINT[tool][hintStep];

  // Grid drawn as a screen pattern; coarser when the zoom makes it too dense.
  let gStep = grid || 10;
  while (gStep * view.zoom < 8) gStep *= 5;
  const gPx = gStep * view.zoom;
  const bg = dark ? '#1b1f27' : '#ffffff';
  const gridInk = dark ? '#2c323d' : '#e6e8ec';
  const sc = c ? cadToScreen(c, view) : null;
  const origin = cadToScreen({ x: 0, y: 0 }, view);
  const single = selEntities.length === 1 ? selEntities[0] : null;

  const tb = (t: Tool, label: string, title: string) => (
    <button className={tool === t && !placing ? 'active' : ''} title={title} onClick={() => setTool(t)}>
      {label}
    </button>
  );

  return (
    <div className="cad-ws">
      <div className="cad-toolbar">
        <Group label="File">
          <button title="Mở bản vẽ AutoCAD .dxf (hoặc .dwg khi có công cụ chuyển)" onClick={() => fileRef.current?.click()}>
            📂 Mở DXF/DWG
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".dxf,.dwg,.DXF,.DWG"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void openFile(f);
            }}
          />
          <button title="Lưu bản vẽ thành DXF R12" onClick={saveDxf}>
            💾 Lưu DXF
          </button>
          <button title={dwg?.available ? `Lưu DWG (qua ${dwg.tool})` : dwg?.message} disabled={!!busy} onClick={() => void saveDwg()} className={dwg?.available ? '' : 'cad-muted'}>
            Lưu DWG
          </button>
          <button title="Vẽ trang sơ đồ đang mở vào bản vẽ, bên phải tủ, layer SCHEMATIC" onClick={schematicToCad}>
            Đưa Sơ đồ vào CAD
          </button>
          <button title="Bản vẽ mới: tủ 600×800 có tấm lắp, máng cáp, 2 thanh DIN và kích thước" onClick={newTemplate}>
            Tủ mẫu 600×800
          </button>
        </Group>
        <Group label="Vẽ">
          {tb('select', '⬚ Chọn', 'Chọn / kéo di chuyển (Esc)')}
          {tb('pan', '✋ Pan', 'Kéo khung nhìn (hoặc giữ chuột giữa)')}
          {tb('line', '╱ Line', 'Đường thẳng (nối tiếp)')}
          {tb('polyline', '⌇ Polyline', 'Đa tuyến: bấm đúp / Enter để kết thúc')}
          {tb('rect', '▭ Rect', 'Hình chữ nhật')}
          {tb('circle', '◯ Circle', 'Đường tròn: tâm + bán kính')}
          {tb('arc', '◠ Arc', 'Cung tròn qua 3 điểm')}
          {tb('text', 'A Text', 'Chữ (gõ trực tiếp trên bản vẽ)')}
          {tb('dim', '↔ Dim', 'Đường kích thước')}
        </Group>
        <Group label="Sửa">
          {tb('move', '✥ Move', 'Di chuyển: điểm gốc → điểm đến')}
          {tb('copy', '⧉ Copy', 'Sao chép: điểm gốc → điểm đặt')}
          <button title="Xoay 90° quanh tâm vùng chọn (R)" disabled={!selEntities.length} onClick={rotateSel}>
            ⟲ 90°
          </button>
          <button title="Phóng to ×1.2 quanh tâm vùng chọn" disabled={!selEntities.length} onClick={() => scaleSel(1.2)}>
            ×1.2
          </button>
          <button title="Thu nhỏ ÷1.2 quanh tâm vùng chọn" disabled={!selEntities.length} onClick={() => scaleSel(1 / 1.2)}>
            ÷1.2
          </button>
          {tb('offset', '⫴ Offset', `Tạo bản song song cách ${offsetDist} mm (gõ số vào ô nhập để đổi)`)}
          <button className="danger" title="Xóa (Delete)" disabled={!selEntities.length} onClick={deleteSel}>
            ✕ Xóa
          </button>
        </Group>
        <Group label="Chèn nhanh">
          <button onClick={() => quickInsert('cabinet')}>+ Vỏ tủ</button>
          <button onClick={() => quickInsert('din')}>+ Thanh DIN</button>
          <button onClick={() => quickInsert('duct')}>+ Máng cáp</button>
        </Group>
        <Group label="Chính xác">
          <button className={osnap ? 'active' : ''} title="Bắt điểm: giao điểm, điểm cuối, trung điểm, tâm" onClick={() => setOsnap(!osnap)}>
            OSNAP
          </button>
          <select value={grid} title="Bước lưới bắt điểm (mm)" onChange={(e) => setGrid(+e.target.value)}>
            {[0, 1, 5, 10, 20].map((g) => (
              <option key={g} value={g}>
                {g ? `Lưới ${g}` : 'Tắt lưới'}
              </option>
            ))}
          </select>
          <button title="Xem toàn bộ (F)" onClick={() => fitTo(visible)}>
            ⤢ Fit
          </button>
          <input
            className="cad-cmd"
            placeholder="@dx,dy · x,y · số"
            title="@dx,dy: tương đối điểm trước · x,y: tọa độ tuyệt đối · một số: chiều dài theo hướng chuột / bán kính / khoảng offset / cao chữ"
            value={cmd}
            onChange={(e) => setCmd(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applyInput();
              else if (e.key === 'Escape') setCmd('');
            }}
          />
          <button onClick={applyInput}>Áp dụng</button>
          <button title="Nền tối / sáng" onClick={() => setDark(!dark)}>
            {dark ? '☀' : '☾'}
          </button>
        </Group>
      </div>

      <div className="cad-body">
        <div className="cad-side">
          <div className="cad-side-tabs">
            <button className={leftTab === 'devices' ? 'on' : ''} onClick={() => setLeftTab('devices')}>
              Thiết bị tủ
            </button>
            <button className={leftTab === 'layers' ? 'on' : ''} onClick={() => setLeftTab('layers')}>
              Layers
            </button>
          </div>
          {leftTab === 'devices' ? (
            <DeviceList devices={devices} placed={placedTags} onPlace={placeDevice} onFocus={focusEntity} onAuto={autoDin} />
          ) : (
            <LayerList doc={doc} />
          )}
        </div>
        <Splitter pane="cadSide" dir="x" sign={1} />

        <div className="cad-canvas" ref={wrapRef}>
          <svg
            ref={svgRef}
            width={size.w}
            height={size.h}
            style={{ background: bg, cursor: drag?.kind === 'pan' || tool === 'pan' ? 'grab' : 'crosshair', display: 'block' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={() => setCursor(null)}
            onDoubleClick={() => tool === 'polyline' && finishPolyline()}
            onContextMenu={onContextMenu}
            onAuxClick={(e) => e.preventDefault()}
          >
            <defs>
              <pattern id="cad-grid" patternUnits="userSpaceOnUse" x={view.panX} y={view.panY} width={gPx} height={gPx}>
                <path d={`M ${gPx} 0 L 0 0 0 ${gPx}`} fill="none" stroke={gridInk} strokeWidth={1} />
              </pattern>
            </defs>
            {grid > 0 && <rect width={size.w} height={size.h} fill="url(#cad-grid)" />}
            {/* Axes through the origin. */}
            <line x1={origin.x} y1={0} x2={origin.x} y2={size.h} stroke={dark ? '#3a4150' : '#d5d9e0'} />
            <line x1={0} y1={origin.y} x2={size.w} y2={origin.y} stroke={dark ? '#3a4150' : '#d5d9e0'} />
            <g transform={`matrix(${view.zoom},0,0,${-view.zoom},${view.panX},${view.panY})`}>
              <CadEntities entities={doc.entities} layers={doc.layers} dark={dark} zoom={view.zoom} />
              <g transform={dragDelta ? `translate(${dragDelta.x},${dragDelta.y})` : undefined}>
                {selEntities.map((e) => (
                  <CadEntitySvg key={e.id} e={e} s={{ stroke: '#3b82f6', width: 2, zoom: view.zoom, dash: DASH[layerOf.get(e.layer)?.lineType ?? 'CONTINUOUS'] }} />
                ))}
              </g>
              {preview}
            </g>
            {drag?.kind === 'marquee' && cursor && (
              <rect
                x={Math.min(drag.sx, cursor.screen.x)}
                y={Math.min(drag.sy, cursor.screen.y)}
                width={Math.abs(cursor.screen.x - drag.sx)}
                height={Math.abs(cursor.screen.y - drag.sy)}
                fill={cursor.screen.x < drag.sx ? 'rgba(34,197,94,0.12)' : 'rgba(59,130,246,0.12)'}
                stroke={cursor.screen.x < drag.sx ? '#22c55e' : '#3b82f6'}
                strokeDasharray={cursor.screen.x < drag.sx ? '5 3' : undefined}
              />
            )}
            {sc && cursor && <SnapMarker x={sc.x} y={sc.y} kind={cursor.snap.kind} />}
            {sc && live && (
              <text x={sc.x + 16} y={sc.y - 12} fontSize={12} fill={dark ? '#fde68a' : '#92400e'} style={{ paintOrder: 'stroke' }} stroke={bg} strokeWidth={3}>
                {live}
              </text>
            )}
          </svg>
          <div className="cad-hint">{busy || hint}</div>
          {textEdit &&
            (() => {
              const p = cadToScreen(textEdit.at, view);
              const px = Math.max(12, (textHeight / 0.72) * view.zoom);
              return (
                <input
                  className="cad-text-input"
                  autoFocus
                  style={{ left: p.x, top: p.y - px * 1.1, fontSize: px }}
                  value={textEdit.value}
                  placeholder="Gõ chữ, Enter"
                  onChange={(e) => setTextEdit({ ...textEdit, value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitText();
                    else if (e.key === 'Escape') setTextEdit(null);
                    e.stopPropagation();
                  }}
                />
              );
            })()}
        </div>

        <Splitter pane="cadProps" dir="x" sign={-1} />

        <CadProperties doc={doc} sel={selEntities} single={single} onMsg={say} />
      </div>

      <div className="cad-status">
        <span className="cad-coord">
          X {c ? fmt(c.x) : '—'} | Y {c ? fmt(c.y) : '—'} mm
        </span>
        <span>
          Layer:{' '}
          <select value={doc.activeLayer} onChange={(e) => updateDoc((d) => ({ ...d, activeLayer: e.target.value }))}>
            {doc.layers.map((l) => (
              <option key={l.name}>{l.name}</option>
            ))}
          </select>
        </span>
        <span className={osnap ? 'on' : ''}>OSNAP {osnap ? 'BẬT' : 'TẮT'}{cursor && cursor.snap.kind !== 'none' && cursor.snap.kind !== 'grid' ? ` · ${SNAP_LABEL[cursor.snap.kind]}` : ''}</span>
        <span>
          {doc.entities.length} đối tượng{selEntities.length ? ` · chọn ${selEntities.length}` : ''}
        </span>
        <span>Zoom {view.zoom >= 1 ? Math.round(view.zoom * 100) : round1(view.zoom * 100)}%</span>
        <span title={dwg?.message} className={dwg?.available ? 'on' : 'off'}>
          DWG: {dwg ? (dwg.available ? dwg.tool : 'chưa có công cụ') : '…'}
        </span>
        <span className="cad-msg" title={msg}>
          {msg}
        </span>
      </div>
    </div>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="cad-group">
      <span className="cad-group-label">{label}</span>
      <div className="cad-group-items">{children}</div>
    </div>
  );
}

function SnapMarker({ x, y, kind }: { x: number; y: number; kind: SnapResult['kind'] }) {
  const s = 6;
  const col = '#22d3ee';
  const common = { fill: 'none', stroke: col, strokeWidth: 1.6 };
  switch (kind) {
    case 'intersection':
      return <path d={`M${x - s},${y - s}L${x + s},${y + s}M${x - s},${y + s}L${x + s},${y - s}`} {...common} />;
    case 'endpoint':
      return <rect x={x - s} y={y - s} width={2 * s} height={2 * s} {...common} />;
    case 'midpoint':
      return <path d={`M${x},${y - s - 1}L${x + s + 1},${y + s}L${x - s - 1},${y + s}Z`} {...common} />;
    case 'center':
      return <circle cx={x} cy={y} r={s} {...common} />;
    case 'grid':
      return <path d={`M${x - 3},${y}L${x + 3},${y}M${x},${y - 3}L${x},${y + 3}`} stroke="#94a3b8" strokeWidth={1} />;
    default:
      return null;
  }
}

const MOUNT: Record<string, string> = { din: 'DIN', plate: 'Tấm', door: 'Cửa' };

function DeviceList(props: {
  devices: CabinetDevice[];
  placed: Map<string, CadDeviceBlock>;
  onPlace: (d: CabinetDevice) => void;
  onFocus: (e: CadEntity) => void;
  onAuto: () => void;
}) {
  const { devices, placed, onPlace, onFocus, onAuto } = props;
  const todo = devices.filter((d) => !placed.has(d.tag));
  const done = devices.filter((d) => placed.has(d.tag));
  const row = (d: CabinetDevice, b?: CadDeviceBlock) => (
    <div
      key={d.tag}
      className={`cad-dev ${b ? 'placed' : ''}`}
      title={b ? 'Bấm để tìm trên bản vẽ' : 'Bấm để đặt vào bản vẽ (kích thước thật)'}
      onClick={() => (b ? onFocus(b) : onPlace(d))}
    >
      <span className="cad-dev-color" style={{ background: d.size.color }} />
      <span className="cad-dev-tag">{d.tag}</span>
      <span className="cad-dev-name">{d.label}</span>
      <span className="cad-dev-size">
        {round1(d.size.width)}×{round1(d.size.height)} · {MOUNT[d.size.mount]}
      </span>
    </div>
  );
  return (
    <div className="cad-side-body">
      <button className="cad-auto" onClick={onAuto} title="Xếp các thiết bị lắp DIN chưa đặt lên các thanh DIN (layer DIN_RAIL), từ trên xuống, trái sang phải">
        ⚡ Tự động xếp lên thanh DIN
      </button>
      {!devices.length && <p className="cad-empty">Sơ đồ chưa có thiết bị nào có tên (DT).</p>}
      {!!todo.length && <div className="cad-dev-head">Chưa đặt ({todo.length})</div>}
      {todo.map((d) => row(d))}
      {!!done.length && <div className="cad-dev-head">Đã đặt ({done.length})</div>}
      {done.map((d) => row(d, placed.get(d.tag)))}
    </div>
  );
}

function LayerList({ doc }: { doc: CadDocument }) {
  const [name, setName] = useState('');
  const patch = (n: string, p: Partial<CadLayer>) => updateDoc((d) => ({ ...d, layers: d.layers.map((l) => (l.name === n ? { ...l, ...p } : l)) }));
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of doc.entities) m.set(e.layer, (m.get(e.layer) ?? 0) + 1);
    return m;
  }, [doc.entities]);
  const add = () => {
    const n = name.trim().toUpperCase().replace(/\s+/g, '_');
    if (!n || doc.layers.some((l) => l.name === n)) return;
    updateDoc((d) => ({ ...d, layers: [...d.layers, { name: n, color: '#ffffff', visible: true, locked: false, lineType: 'CONTINUOUS' }], activeLayer: n }));
    setName('');
  };
  return (
    <div className="cad-side-body">
      {doc.layers.map((l) => (
        <div key={l.name} className={`cad-layer ${doc.activeLayer === l.name ? 'active' : ''}`}>
          <input type="radio" title="Layer hiện hành (vẽ mới vào đây)" checked={doc.activeLayer === l.name} onChange={() => updateDoc((d) => ({ ...d, activeLayer: l.name }))} />
          <input type="color" title="Màu layer" value={l.color} onChange={(e) => patch(l.name, { color: e.target.value })} />
          <span className="cad-layer-name" title={`${counts.get(l.name) ?? 0} đối tượng`}>
            {l.name}
          </span>
          <select value={l.lineType} title="Kiểu đường" onChange={(e) => patch(l.name, { lineType: e.target.value as CadLineType })}>
            <option value="CONTINUOUS">—</option>
            <option value="DASHED">- -</option>
            <option value="CENTER">-·-</option>
          </select>
          <button className={`small ${l.visible ? '' : 'off'}`} title={l.visible ? 'Đang hiện: bấm để ẩn' : 'Đang ẩn: bấm để hiện'} onClick={() => patch(l.name, { visible: !l.visible })}>
            {l.visible ? '👁' : '—'}
          </button>
          <button className={`small ${l.locked ? 'off' : ''}`} title={l.locked ? 'Đang khóa: bấm để mở' : 'Bấm để khóa (không chọn/sửa được)'} onClick={() => patch(l.name, { locked: !l.locked })}>
            {l.locked ? '🔒' : '🔓'}
          </button>
        </div>
      ))}
      <div className="cad-layer-add">
        <input placeholder="Tên layer mới" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="small" onClick={add}>
          + Thêm
        </button>
      </div>
    </div>
  );
}

function NumField({ label, value, onChange, step = 1 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  const [text, setText] = useState(fmt(value));
  useEffect(() => setText(fmt(value)), [value]);
  const commit = () => {
    const v = parseFloat(text.replace(',', '.'));
    if (Number.isFinite(v) && round1(v) !== round1(value)) onChange(v);
    else setText(fmt(value));
  };
  return (
    <label className="cad-field">
      <span>{label}</span>
      <input type="number" step={step} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
    </label>
  );
}

const TYPE_LABEL: Record<CadEntity['type'], string> = {
  line: 'Đường thẳng',
  polyline: 'Polyline',
  circle: 'Đường tròn',
  arc: 'Cung tròn',
  rect: 'Hình chữ nhật',
  text: 'Chữ',
  dimension: 'Kích thước',
  device_block: 'Thiết bị',
};

function CadProperties({ doc, sel, single, onMsg }: { doc: CadDocument; sel: CadEntity[]; single: CadEntity | null; onMsg: (m: string) => void }) {
  const set = (p: Partial<CadEntity>) => single && replaceEntities([{ ...single, ...p } as CadEntity]);
  const setLayer = (layer: string) => replaceEntities(sel.map((e) => ({ ...e, layer })));
  const layerValue = sel.length && sel.every((e) => e.layer === sel[0].layer) ? sel[0].layer : '';

  return (
    <div className="cad-props">
      <h3>Thuộc tính</h3>
      {!sel.length && <p className="cad-empty">Chọn đối tượng để sửa tọa độ, kích thước, chữ, layer.</p>}
      {sel.length > 1 && <p className="cad-empty">Đang chọn {sel.length} đối tượng.</p>}
      {!!sel.length && (
        <label className="cad-field">
          <span>Layer</span>
          <select value={layerValue} onChange={(e) => setLayer(e.target.value)}>
            {!layerValue && <option value="">(nhiều layer)</option>}
            {doc.layers.map((l) => (
              <option key={l.name}>{l.name}</option>
            ))}
          </select>
        </label>
      )}
      {single && (
        <>
          <div className="cad-prop-type">{TYPE_LABEL[single.type]}</div>
          {(single.type === 'line' || single.type === 'dimension') && (
            <>
              <NumField label="X1" value={single.x1} onChange={(v) => set({ x1: v })} />
              <NumField label="Y1" value={single.y1} onChange={(v) => set({ y1: v })} />
              <NumField label="X2" value={single.x2} onChange={(v) => set({ x2: v })} />
              <NumField label="Y2" value={single.y2} onChange={(v) => set({ y2: v })} />
              {single.type === 'dimension' && <NumField label="Offset" value={single.offset} onChange={(v) => set({ offset: v })} />}
              <div className="cad-prop-info">Dài {fmt(Math.hypot(single.x2 - single.x1, single.y2 - single.y1))} mm</div>
            </>
          )}
          {(single.type === 'circle' || single.type === 'arc') && (
            <>
              <NumField label="X tâm" value={single.cx} onChange={(v) => set({ cx: v })} />
              <NumField label="Y tâm" value={single.cy} onChange={(v) => set({ cy: v })} />
              <NumField label="R" value={single.r} onChange={(v) => v > 0 && set({ r: v })} />
              {single.type === 'arc' && (
                <>
                  <NumField label="Góc đầu" value={single.startAngle} onChange={(v) => set({ startAngle: v })} />
                  <NumField label="Góc cuối" value={single.endAngle} onChange={(v) => set({ endAngle: v })} />
                </>
              )}
            </>
          )}
          {(single.type === 'rect' || single.type === 'device_block') && (
            <>
              <NumField label="X" value={single.x} onChange={(v) => set({ x: v })} />
              <NumField label="Y" value={single.y} onChange={(v) => set({ y: v })} />
              <NumField label="W" value={single.width} onChange={(v) => v > 0 && set({ width: v })} />
              <NumField label="H" value={single.height} onChange={(v) => v > 0 && set({ height: v })} />
              <NumField label="R (°)" value={single.rotation ?? 0} step={90} onChange={(v) => set({ rotation: ((v % 360) + 360) % 360 })} />
            </>
          )}
          {single.type === 'text' && (
            <>
              <label className="cad-field">
                <span>Chữ</span>
                <input value={single.text} onChange={(e) => set({ text: e.target.value })} />
              </label>
              <NumField label="X" value={single.x} onChange={(v) => set({ x: v })} />
              <NumField label="Y" value={single.y} onChange={(v) => set({ y: v })} />
              <NumField label="Cao chữ" value={single.height} step={0.5} onChange={(v) => v > 0 && set({ height: v })} />
              <NumField label="R (°)" value={single.rotation ?? 0} step={90} onChange={(v) => set({ rotation: v })} />
            </>
          )}
          {single.type === 'polyline' && (
            <>
              <div className="cad-prop-info">{single.points.length} đỉnh</div>
              <label className="cad-field">
                <span>Khép kín</span>
                <input type="checkbox" checked={single.closed} onChange={(e) => set({ closed: e.target.checked })} />
              </label>
            </>
          )}
          {single.type === 'device_block' && (
            <div className="cad-device-info">
              <div>
                <b>{single.deviceTag}</b> {single.label}
              </div>
              {single.specsText && <div className="cad-prop-info">{single.specsText}</div>}
              <button
                className="cad-goto"
                onClick={() => {
                  const err = gotoSchematic(single);
                  if (err) onMsg(err);
                }}
              >
                ↗ Xem trên Sơ đồ
              </button>
            </div>
          )}
          <label className="cad-field">
            <span>Màu riêng</span>
            <input type="color" value={single.color ?? (single.type === 'device_block' ? single.categoryColor : inkOf(doc.layers.find((l) => l.name === single.layer)?.color, false))} onChange={(e) => set({ color: e.target.value })} />
            {single.color && (
              <button className="small" title="Dùng màu của layer" onClick={() => set({ color: undefined })}>
                Theo layer
              </button>
            )}
          </label>
        </>
      )}
    </div>
  );
}
