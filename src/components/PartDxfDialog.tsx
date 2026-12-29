import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import type { LibraryPart, PartGraphic } from '../types';
import { decodeDxfBytes } from '../utils/dxfEngine';
import {
  drawingSvgPath,
  dxfViewGraphic,
  entitiesBox,
  graphicSvgPath,
  readDxfDrawing,
  rotateGraphic,
  scaleGraphic,
  type Box,
  type DxfDrawing,
} from '../import/partGraphic';
import { loadGlobalParts, setGlobalParts, useGlobalParts } from '../partLibrary';

const r1 = (v: number) => Math.round(v * 10) / 10;
const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * The part `key` drawn on the layout with `graphic` (undefined: the plain box again), in the
 * project's library and in the global one, wherever the part is.
 */
export function savePartGraphic(key: string, graphic: PartGraphic | undefined, size?: { widthMm: number; heightMm: number }): void {
  useStore.getState().setPartGraphic(key, graphic, size);
  const global = useGlobalParts.getState().parts;
  if (global.some((p) => p.key === key)) setGlobalParts(global.map((p) => (p.key === key ? { ...p, graphic, ...size } : p)));
}

/** Where the part's layout drawing comes from, in a few words. */
export function graphicLabel(g: PartGraphic | undefined): string {
  if (!g) return 'Khối chữ nhật (chưa có hình)';
  if (g.src === 'builtin') return 'Hình có sẵn trong app (vẽ theo hình và kích thước của hãng)';
  return g.src === 'dxf' ? `DXF${g.file ? ': ' + g.file : ''}` : 'Từ file EDZ (macro EPLAN)';
}

/** Number input applied on Enter / blur. */
function NumField({ value, onCommit, title }: { value: number; onCommit: (v: number) => void; title?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <input
      type="number"
      step="any"
      className="part-dxf-num"
      title={title}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const n = Number(text);
        if (Number.isFinite(n) && n > 0 && n !== value) onCommit(n);
        else setText(String(value));
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

/**
 * Layout drawing of a part from the maker's DXF: the front view picked out of the sheet (views
 * found automatically; click another one or drag round a region), at the drawing's scale.
 */
export function PartDxfDialog({ partKey, onClose }: { partKey: string; onClose: () => void }) {
  const projectParts = useStore((s) => s.project.partLibrary);
  const panelSheets = useStore((s) => s.project.panelSheets);
  const globalParts = useGlobalParts((s) => s.parts);
  const part: LibraryPart | undefined = projectParts?.find((p) => p.key === partKey) ?? globalParts.find((p) => p.key === partKey);

  const [drawing, setDrawing] = useState<DxfDrawing | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [k, setK] = useState(1);
  const [turns, setTurns] = useState(0);
  const [resize, setResize] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [dwg, setDwg] = useState(false);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    void loadGlobalParts();
    let alive = true;
    fetch('/api/cad/status')
      .then((r) => r.json())
      .then((j) => alive && setDwg(!!j?.available))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const sheetPath = useMemo(() => (drawing ? drawingSvgPath(drawing) : ''), [drawing]);
  const base = useMemo(() => (drawing && box ? dxfViewGraphic(drawing, box, 1, drawing.name) : null), [drawing, box]);
  const graphic = useMemo(() => (base ? scaleGraphic(rotateGraphic(base, turns), k) : null), [base, turns, k]);
  const devices = useMemo(
    () => panelSheets.reduce((n, sh) => n + sh.devices.filter((d) => d.part === partKey).length, 0),
    [panelSheets, partKey],
  );

  if (!part) return null;
  const pw = part.widthMm;
  const ph = part.heightMm;

  async function open(file: File) {
    setError('');
    const ext = file.name.toLowerCase().split('.').pop();
    try {
      let text: string;
      if (ext === 'dwg') {
        if (!dwg) {
          setError('Máy này chưa có công cụ chuyển DWG: mở file trong AutoCAD / phần mềm CAD và lưu ra DXF rồi chọn lại.');
          return;
        }
        setBusy('Đang chuyển DWG → DXF…');
        const r = await fetch('/api/cad/convert?to=dxf', { method: 'POST', body: file });
        if (!r.ok) {
          const j = await r.json().catch(() => null);
          setError(j?.error ?? `Chuyển DWG thất bại (${r.status}).`);
          return;
        }
        text = decodeDxfBytes(new Uint8Array(await r.arrayBuffer()));
      } else text = decodeDxfBytes(new Uint8Array(await file.arrayBuffer()));
      setBusy('Đang đọc bản vẽ…');
      await new Promise((r) => setTimeout(r, 0));
      const d = readDxfDrawing(text, file.name, part);
      setDrawing(d);
      setBox(d.views[0] ?? d.bounds);
      setK(d.mmPerUnit);
      setTurns(0);
      setResize(!pw || !ph);
    } catch (err) {
      setError(`Không đọc được "${file.name}": ${(err as Error).message}`);
    } finally {
      setBusy('');
    }
  }

  // Sheet coordinates: drawing units from the top-left of the drawing, y down.
  const b = drawing?.bounds;
  const W = b ? b.maxX - b.minX : 1;
  const H = b ? b.maxY - b.minY : 1;
  const pad = Math.max(W, H) * 0.03;
  const toSheet = (v: Box) => ({ x: v.minX - b!.minX, y: b!.maxY - v.maxY, w: v.maxX - v.minX, h: v.maxY - v.minY });
  const fromSheet = (x0: number, y0: number, x1: number, y1: number): Box => ({
    minX: b!.minX + Math.min(x0, x1),
    maxX: b!.minX + Math.max(x0, x1),
    minY: b!.maxY - Math.max(y0, y1),
    maxY: b!.maxY - Math.min(y0, y1),
  });
  const at = (e: React.MouseEvent) => {
    const svg = svgRef.current!;
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };

  function finishDrag() {
    if (!drag || !drawing || !b) return;
    setDrag(null);
    const small = Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0) < Math.max(W, H) * 0.01;
    if (small) {
      // A click: the smallest view under the pointer.
      const p = fromSheet(drag.x1, drag.y1, drag.x1, drag.y1);
      const hit = drawing.views
        .filter((v) => p.minX >= v.minX && p.minX <= v.maxX && p.minY >= v.minY && p.minY <= v.maxY)
        .sort((u, v) => (u.maxX - u.minX) * (u.maxY - u.minY) - (v.maxX - v.minX) * (v.maxY - v.minY))[0];
      if (hit) setBox(hit);
      return;
    }
    const tight = entitiesBox(drawing, fromSheet(drag.x0, drag.y0, drag.x1, drag.y1));
    if (tight) setBox(tight);
  }

  /** Graphic size before scaling (drawing units, turned). */
  const raw = base ? (turns % 2 ? { w: base.h, h: base.w } : { w: base.w, h: base.h }) : null;
  function fitPart() {
    if (!raw) return;
    const ks = [pw && pw / raw.w, ph && ph / raw.h].filter((v): v is number => !!v);
    if (ks.length) setK(ks.reduce((s, v) => s + v, 0) / ks.length);
  }

  const off = graphic && pw && ph && (Math.abs(graphic.w / pw - 1) > 0.06 || Math.abs(graphic.h / ph - 1) > 0.06);
  const nameOff = drawing && part.orderNr && !alnum(drawing.name).includes(alnum(part.orderNr));

  function apply() {
    if (!graphic) return;
    savePartGraphic(part!.key, graphic, resize ? { widthMm: r1(graphic.w), heightMm: r1(graphic.h) } : undefined);
    onClose();
  }

  function removeGraphic() {
    if (!window.confirm(`Bỏ hình layout của ${part!.orderNr}? Thiết bị sẽ vẽ lại bằng khối chữ nhật (nhập lại file .edz để lấy hình từ EDZ).`)) return;
    savePartGraphic(part!.key, undefined);
    onClose();
  }

  const stroke = { vectorEffect: 'non-scaling-stroke' as const };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal part-dxf">
        <h3>
          Hình layout từ DXF — {part.manufacturer} {part.orderNr}
        </h3>
        <p className="part-lib-intro">
          Chọn bản vẽ 2D của hãng (<code>.dxf</code>
          {dwg ? <> hoặc <code>.dwg</code></> : null}; thường ở trang sản phẩm / CAx: "2D drawing", "Dimension drawing"). Chương
          trình tự tìm <b>hình chiếu mặt trước</b> (khung đỏ). Chưa đúng thì bấm vào hình chiếu khác, hoặc kéo chuột khoanh vùng
          quanh hình cần lấy. Đường kích thước, khung tên được bỏ đi.
        </p>
        <div className="part-lib-bar">
          <button className="primary" disabled={!!busy} onClick={() => fileRef.current?.click()}>
            {busy || (drawing ? 'Chọn file khác…' : `Chọn file .dxf${dwg ? ' / .dwg' : ''}…`)}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={dwg ? '.dxf,.dwg' : '.dxf'}
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void open(f);
            }}
          />
          {drawing && (
            <span className="part-dim">
              {drawing.name} · {drawing.scaleNote} · {drawing.views.length} hình chiếu
            </span>
          )}
          <span style={{ flex: 1 }} />
          <span className="part-dim">Hiện tại: {graphicLabel(part.graphic)}</span>
        </div>
        {error && <div className="part-lib-error">⚠ {error}</div>}
        {nameOff && (
          <div className="part-lib-warn">
            Tên file không có mã {part.orderNr}: kiểm tra đúng bản vẽ của linh kiện này.
          </div>
        )}
        <div
          className="part-dxf-body"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) void open(f);
          }}
        >
          <div className="part-dxf-sheet">
            {drawing && b ? (
              <svg
                ref={svgRef}
                viewBox={`${-pad} ${-pad} ${W + 2 * pad} ${H + 2 * pad}`}
                preserveAspectRatio="xMidYMid meet"
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  const p = at(e);
                  setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
                }}
                onMouseMove={(e) => {
                  if (!drag) return;
                  const p = at(e);
                  setDrag({ ...drag, x1: p.x, y1: p.y });
                }}
                onMouseUp={finishDrag}
                onMouseLeave={() => setDrag(null)}
              >
                <path d={sheetPath} fill="none" stroke="#1f2430" strokeWidth={0.6} {...stroke} />
                {drawing.views.map((v, i) => {
                  const r = toSheet(v);
                  return (
                    <rect
                      key={i}
                      x={r.x - pad * 0.15}
                      y={r.y - pad * 0.15}
                      width={r.w + pad * 0.3}
                      height={r.h + pad * 0.3}
                      className="part-dxf-view"
                      strokeWidth={1}
                      {...stroke}
                    />
                  );
                })}
                {box && (() => {
                  const r = toSheet(box);
                  return (
                    <rect x={r.x - pad * 0.15} y={r.y - pad * 0.15} width={r.w + pad * 0.3} height={r.h + pad * 0.3} className="part-dxf-chosen" strokeWidth={2} {...stroke} />
                  );
                })()}
                {drag && (
                  <rect
                    x={Math.min(drag.x0, drag.x1)}
                    y={Math.min(drag.y0, drag.y1)}
                    width={Math.abs(drag.x1 - drag.x0)}
                    height={Math.abs(drag.y1 - drag.y0)}
                    className="part-dxf-drag"
                    strokeWidth={1}
                    {...stroke}
                  />
                )}
              </svg>
            ) : (
              <div className="part-dxf-empty">Chọn hoặc kéo thả file bản vẽ của hãng vào đây.</div>
            )}
          </div>
          <div className="part-dxf-result">
            {graphic ? (
              <svg viewBox={`${-graphic.w * 0.04} ${-graphic.h * 0.04} ${graphic.w * 1.08} ${graphic.h * 1.08}`}>
                {pw && ph && <rect x={0} y={0} width={pw} height={ph} className="part-dxf-footprint" strokeWidth={1} {...stroke} />}
                <path d={graphicSvgPath(graphic)} fill="none" stroke="#1f2430" strokeWidth={0.8} {...stroke} />
                {graphic.texts.map((t, i) =>
                  t.s.split('\n').map((line, j) => (
                    <text
                      key={`${i}-${j}`}
                      x={t.x}
                      y={t.y + j * t.h * 1.2}
                      fontSize={t.h}
                      fontFamily="Arial"
                      fill="#1f2430"
                      transform={t.r ? `rotate(${t.r} ${t.x} ${t.y})` : undefined}
                    >
                      {line}
                    </text>
                  )),
                )}
              </svg>
            ) : (
              <div className="part-dxf-empty">Hình vẽ trên layout</div>
            )}
          </div>
        </div>
        {graphic && raw && (
          <div className="part-dxf-fields">
            <span>Kích thước hình:</span>
            <NumField value={r1(graphic.w)} title="Rộng (mm): đổi để chỉnh tỉ lệ" onCommit={(v) => setK(v / raw.w)} />
            <span>×</span>
            <NumField value={r1(graphic.h)} title="Cao (mm): đổi để chỉnh tỉ lệ" onCommit={(v) => setK(v / raw.h)} />
            <span>mm</span>
            <span className="part-dim">(1 đơn vị bản vẽ = {Math.round(k * 10000) / 10000} mm)</span>
            {pw && ph ? (
              <button className="small" onClick={fitPart} title="Đặt tỉ lệ cho hình bằng kích thước linh kiện">
                Theo kích thước linh kiện {pw}×{ph}
              </button>
            ) : null}
            {drawing && Math.abs(k - drawing.mmPerUnit) > 1e-9 && (
              <button className="small" onClick={() => setK(drawing.mmPerUnit)}>
                Tỉ lệ của bản vẽ
              </button>
            )}
            <button className="small" onClick={() => setTurns((t) => (t + 1) % 4)} title="Xoay hình 90° theo chiều kim đồng hồ">
              Xoay 90°
            </button>
          </div>
        )}
        {off && (
          <div className="part-lib-warn">
            Hình {r1(graphic!.w)}×{r1(graphic!.h)} mm khác kích thước linh kiện {pw}×{ph} mm: kiểm tra đã chọn đúng hình chiếu mặt
            trước và tỉ lệ (hoặc tích ô dưới để lấy kích thước theo hình).
          </div>
        )}
        {graphic && (
          <label className="check-row">
            <input type="checkbox" checked={resize} onChange={(e) => setResize(e.target.checked)} /> Đặt kích thước linh kiện ={' '}
            {r1(graphic.w)}×{r1(graphic.h)} mm{devices ? ` (và ${devices} thiết bị đã vẽ trong dự án)` : ''}
          </label>
        )}
        <div className="modal-actions">
          {part.graphic && (
            <button className="danger" onClick={removeGraphic}>
              Bỏ hình hiện có
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button onClick={onClose}>Hủy</button>
          <button className="primary" disabled={!graphic} onClick={apply}>
            Dùng hình này
          </button>
        </div>
      </div>
    </div>
  );
}
