import { jsPDF } from 'jspdf';
import { useStore } from '../store';
import type { CadEntity, CadLayer, CadLineType } from '../types/cad';
import { dimensionGeometry, getCadBounds, rectCorners, sampleArc, textWidth } from '../utils/cadGeometry';
import { inkOf } from '../components/cad/CadEntitySvg';
import { fetchFonts, registerFonts } from './pdfExport';

/**
 * The 2D CAD drawing (CAD 2D & layout tủ mode) as its own PDF file, apart from the
 * main drawing set: one A3 sheet, vector lines and real text, a standard scale
 * that fits, a frame and a small title strip.
 */

const MARGIN = 10;
const STRIP_H = 18;
const SCALES = [1, 2, 2.5, 3, 4, 5, 10, 15, 20, 25, 50, 75, 100, 150, 200, 250, 500, 1000, 2000, 5000];
/** Dash patterns on paper (mm). */
const DASH_MM: Record<CadLineType, number[] | null> = { CONTINUOUS: null, DASHED: [2, 1.25], CENTER: [4.5, 1, 1, 1] };
const PT_PER_MM = 1 / 0.3528;

function rgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return Number.isNaN(n) ? [0, 0, 0] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const tint = (c: [number, number, number], a: number) => c.map((v) => Math.round(255 - (255 - v) * a)) as [number, number, number];

export async function exportCadToPdf(): Promise<void> {
  const res = await buildCadPdf();
  if (!res) {
    alert('Bản vẽ CAD đang trống: chưa có gì để xuất PDF.');
    return;
  }
  res.doc.save(res.fileName);
}

/** The CAD sheet as a PDF document (not saved yet); null when there is nothing to draw. */
export async function buildCadPdf(): Promise<{ doc: jsPDF; fileName: string } | null> {
  const { project } = useStore.getState();
  const cad = project.cadDocument;
  if (!cad) return null;
  const layers = new Map<string, CadLayer>(cad.layers.map((l) => [l.name, l]));
  const entities = cad.entities.filter((e) => layers.get(e.layer)?.visible !== false);
  const b = getCadBounds(entities);
  if (!b) return null;

  const bw = Math.max(1, b.maxX - b.minX);
  const bh = Math.max(1, b.maxY - b.minY);
  const portrait = bh > bw * 1.15;
  const W = portrait ? 297 : 420;
  const H = portrait ? 420 : 297;
  const doc = new jsPDF({ orientation: portrait ? 'portrait' : 'landscape', unit: 'mm', format: 'a3', compress: true });
  const fonts = await fetchFonts();
  if (fonts) registerFonts(doc, fonts);
  const family = fonts ? 'Arial' : 'helvetica';
  // helvetica has no Vietnamese glyphs: strip the accents rather than print garbage
  const tx = (s: string) => (fonts ? s : s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D'));

  // ---- drawing area and scale
  const area = { x: MARGIN + 5, y: MARGIN + 5, w: W - 2 * MARGIN - 10, h: H - 2 * MARGIN - STRIP_H - 10 };
  const need = Math.max(bw / (area.w * 0.95), bh / (area.h * 0.95));
  const k = SCALES.find((s) => s >= need) ?? Math.ceil(need);
  const ox = area.x + (area.w - bw / k) / 2;
  const oy = area.y + (area.h - bh / k) / 2;
  const X = (x: number) => ox + (x - b.minX) / k;
  const Y = (y: number) => oy + (b.maxY - y) / k;

  const text = (s: string, x: number, y: number, heightMm: number, opts: { angle?: number; center?: boolean; bold?: boolean; color: [number, number, number] }) => {
    const str = tx(s);
    if (!str) return;
    doc.setFont(family, opts.bold ? 'bold' : 'normal');
    doc.setFontSize((heightMm / 0.72) * PT_PER_MM);
    doc.setTextColor(...opts.color);
    let px = x;
    let py = y;
    const a = ((opts.angle ?? 0) * Math.PI) / 180;
    if (opts.center) {
      const half = doc.getTextWidth(str) / 2;
      px -= Math.cos(a) * half;
      py += Math.sin(a) * half; // paper Y points down
    }
    doc.text(str, px, py, opts.angle ? { angle: opts.angle } : undefined);
  };

  const poly = (pts: { x: number; y: number }[], closed: boolean, style: 'S' | 'F' | 'FD' = 'S') => {
    if (pts.length < 2) return;
    const p = pts.map((q) => [X(q.x), Y(q.y)]);
    const segs = p.slice(1).map((q, i) => [q[0] - p[i][0], q[1] - p[i][1]]);
    doc.lines(segs, p[0][0], p[0][1], [1, 1], style, closed);
  };

  const drawEntity = (e: CadEntity) => {
    const layer = layers.get(e.layer);
    const ink = rgb(inkOf(e.color ?? layer?.color, false));
    const dash = DASH_MM[layer?.lineType ?? 'CONTINUOUS'];
    doc.setDrawColor(...ink);
    doc.setLineWidth(0.25);
    doc.setLineDashPattern(dash ?? [], 0);
    switch (e.type) {
      case 'line':
        doc.line(X(e.x1), Y(e.y1), X(e.x2), Y(e.y2));
        break;
      case 'polyline':
        poly(e.points, e.closed);
        break;
      case 'rect':
        poly(rectCorners(e.x, e.y, e.width, e.height, e.rotation), true);
        break;
      case 'circle':
        doc.circle(X(e.cx), Y(e.cy), e.r / k, 'S');
        break;
      case 'arc':
        poly(sampleArc(e.cx, e.cy, e.r, e.startAngle, e.endAngle, 48), false);
        break;
      case 'text':
        text(e.text, X(e.x), Y(e.y), e.height / k, { angle: e.rotation, color: ink });
        break;
      case 'dimension': {
        const g = dimensionGeometry(e);
        doc.setLineDashPattern([], 0);
        for (const s of [g.ext1, g.ext2, g.dimLine]) doc.line(X(s[0].x), Y(s[0].y), X(s[1].x), Y(s[1].y));
        doc.setFillColor(...ink);
        for (const a of g.arrows) poly(a, true, 'F');
        // keep dimension values readable on paper whatever the scale
        text(g.label, X(g.textAt.x), Y(g.textAt.y), Math.max(1.8, g.textHeight / k), { angle: g.textAngle, center: true, color: ink });
        break;
      }
      case 'device_block': {
        const c = rectCorners(e.x, e.y, e.width, e.height, e.rotation);
        const cat = rgb(e.categoryColor);
        const line = rgb(inkOf(e.color ?? e.categoryColor, false));
        doc.setLineDashPattern([], 0);
        doc.setLineWidth(0.35);
        doc.setDrawColor(...line);
        doc.setFillColor(...tint(cat, 0.22));
        poly(c, true, 'FD');
        const mx = (c[0].x + c[2].x) / 2;
        const my = (c[0].y + c[2].y) / 2;
        const sideways = e.rotation % 180 !== 0;
        const w = sideways ? e.height : e.width;
        const h = sideways ? e.width : e.height;
        const th = Math.min(5, h / 4, (w * 0.9) / (Math.max(2, e.deviceTag.length) * 0.78));
        if (th / k < 0.6) break; // under ~0.6 mm on paper nobody can read it
        const lh = Math.min(2.5, th * 0.6);
        const showLabel = h > th * 3.2 && textWidth(e.label, lh) <= w * 0.95 && lh / k >= 0.6;
        text(e.deviceTag, X(mx), Y(my - th / 2 + (showLabel ? lh * 0.8 : 0)), th / k, { center: true, bold: true, color: line });
        if (showLabel) text(e.label, X(mx), Y(my - th / 2 - lh * 1.2), lh / k, { center: true, color: line });
        break;
      }
    }
  };
  for (const e of entities) drawEntity(e);

  // ---- frame and title strip
  doc.setLineDashPattern([], 0);
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.rect(MARGIN, MARGIN, W - 2 * MARGIN, H - 2 * MARGIN);
  const sy = H - MARGIN - STRIP_H;
  doc.line(MARGIN, sy, W - MARGIN, sy);
  const info = project.titleInfo ?? {};
  const today = new Date().toLocaleDateString('vi-VN');
  const cells: [label: string, value: string, width: number][] = [
    ['Công ty', info.COMPANY ?? '', 0.22],
    ['Dự án', project.name ?? '', 0.2],
    ['Bản vẽ', `Bố trí tủ điện (CAD): ${cad.name || ''}`.trim(), 0.26],
    ['Tỉ lệ', `1:${String(k).replace('.', ',')}`, 0.08],
    ['Ngày', today, 0.1],
    ['Ký hiệu / Rev', [info.DRAWING_NO, info.REVISION].filter(Boolean).join(' / '), 0.14],
  ];
  const fullW = W - 2 * MARGIN;
  let cx = MARGIN;
  doc.setLineWidth(0.25);
  const black: [number, number, number] = [0, 0, 0];
  for (const [i, [label, value, f]] of cells.entries()) {
    const cw = fullW * f;
    if (i > 0) doc.line(cx, sy, cx, H - MARGIN);
    text(label, cx + 2, sy + 4.5, 1.8, { color: [90, 90, 90] });
    let vh = 3;
    doc.setFont(family, 'bold');
    while (vh > 1.6) {
      doc.setFontSize((vh / 0.72) * PT_PER_MM);
      if (doc.getTextWidth(tx(value)) <= cw - 4) break;
      vh -= 0.2;
    }
    text(value, cx + 2, sy + 12.5, vh, { bold: true, color: black });
    cx += cw;
  }

  const safe = (project.name || 'ban-ve').replace(/[\\/:*?"<>|]/g, '_');
  return { doc, fileName: `${safe} - CAD layout tu.pdf` };
}
