import type { PanelDim, Project } from '../types';
import { dimGeometry, dimText } from '../panelDims';
import type { CableRow, TerminalStrip } from '../reports';
import { placesText, terminalText, type PowerLugs } from '../lugs';
import { computeBom } from '../bom';
import { computeAccessories } from '../accessories';
import { connectionRows } from '../connections';
import { plcAddressRows, STATUS_LABEL } from '../plcList';
import { oneLine } from '../text';

// Report pages of the PDF (cover, table of contents, terminal diagram, cable list), drawn on a
// canvas: jsPDF's built-in fonts cannot write Vietnamese, the browser's fonts can.

export const REPORT_W = 420;
export const REPORT_H = 297;
const PX = 5; // canvas pixels per mm (≈127 dpi)
const FONT = 'Arial, "Segoe UI", Roboto, sans-serif';
const MARGIN = 10;
const FOOTER_H = 16;

export interface TableColumn {
  title: string;
  /** Width in mm; the last column takes what is left when 0. */
  width: number;
  align?: 'left' | 'center' | 'right';
}

export interface TableSection {
  /** Heading above the table on each page ("Dãy cầu đấu -X1"). */
  heading: string;
  /** Optional header row above the column titles: [title, columns spanned]. */
  groups?: [string, number][];
  columns: TableColumn[];
  rows: string[][];
}

export interface FooterInfo {
  project: string;
  company: string;
  drawingNo: string;
  pageTitle: string;
  /** Page number, or a label for the unnumbered front pages ("Bìa", "ML"). */
  page: string;
  pages: number;
}

function newCanvas(px = PX): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = REPORT_W * px;
  canvas.height = REPORT_H * px;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(px, px);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, REPORT_W, REPORT_H);
  ctx.strokeStyle = '#000';
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'middle';
  return { canvas, ctx };
}

const font = (ctx: CanvasRenderingContext2D, size: number, bold = false) => {
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
};

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, w: number, align: 'left' | 'center' | 'right' = 'left') {
  ctx.textAlign = align;
  const ax = align === 'left' ? x : align === 'center' ? x + w / 2 : x + w;
  ctx.fillText(s, ax, y, w > 0 ? w : undefined);
}

/** Break a cell text into lines that fit `w` mm (by words, then by characters). */
function wrap(ctx: CanvasRenderingContext2D, s: string, w: number): string[] {
  const lines: string[] = [];
  for (const para of s.split('\n')) {
    let line = '';
    for (const word of para.split(/(?<=[\s,;])/)) {
      const next = line + word;
      if (ctx.measureText(next.trimEnd()).width <= w || !line) {
        line = next;
        while (ctx.measureText(line.trimEnd()).width > w && line.length > 1) {
          // one word longer than the cell: cut it
          let cut = line.length - 1;
          while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > w) cut--;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      } else {
        lines.push(line.trimEnd());
        line = word.trimStart();
      }
    }
    lines.push(line.trimEnd());
  }
  return lines.length ? lines : [''];
}

/** Outer border and the strip along the bottom: company, project, page title, page number. */
function frame(ctx: CanvasRenderingContext2D, f: FooterInfo) {
  ctx.lineWidth = 0.5;
  ctx.strokeRect(MARGIN, MARGIN, REPORT_W - 2 * MARGIN, REPORT_H - 2 * MARGIN);
  const y = REPORT_H - MARGIN - FOOTER_H;
  ctx.lineWidth = 0.35;
  ctx.beginPath();
  ctx.moveTo(MARGIN, y);
  ctx.lineTo(REPORT_W - MARGIN, y);
  ctx.stroke();
  const cells: [string, string, number][] = [
    ['Công ty', f.company, 90],
    ['Dự án', f.project, 120],
    ['Nội dung', f.pageTitle, 110],
    ['Số bản vẽ', f.drawingNo, 50],
    ['Trang', /^\d+$/.test(f.page) ? `${f.page} / ${f.pages}` : f.page, 0],
  ];
  let x = MARGIN;
  const total = REPORT_W - 2 * MARGIN;
  cells.forEach(([caption, value, w], i) => {
    const width = w || total - (x - MARGIN);
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + FOOTER_H);
      ctx.stroke();
    }
    font(ctx, 2.2);
    ctx.fillStyle = '#555';
    text(ctx, caption, x + 1.5, y + 2.8, width - 3);
    ctx.fillStyle = '#000';
    font(ctx, i === 4 ? 5 : 3.6, true);
    text(ctx, value, x + 1.5, y + 9.5, width - 3, i === 4 ? 'center' : 'left');
    x += width;
  });
}

const BODY_TOP = MARGIN + 8;
const BODY_BOTTOM = REPORT_H - MARGIN - FOOTER_H - 4;
const FONT_SIZE = 3.2;
const LINE_H = 4.2;
const PAD = 1.2;

function columnWidths(cols: TableColumn[]): number[] {
  const avail = REPORT_W - 2 * MARGIN - 8;
  const fixed = cols.reduce((s, c) => s + c.width, 0);
  return cols.map((c) => (c.width ? c.width : Math.max(20, avail - fixed)));
}

interface LaidRow {
  cells: string[][];
  height: number;
}

/** Split a table into pages: each page holds the heading, the header rows and as many rows as fit. */
export function paginate(section: TableSection): LaidRow[][] {
  const { ctx } = newCanvas();
  font(ctx, FONT_SIZE);
  const widths = columnWidths(section.columns);
  const laid: LaidRow[] = section.rows.map((r) => {
    const cells = r.map((c, i) => wrap(ctx, c ?? '', widths[i] - 2 * PAD));
    const lines = Math.max(1, ...cells.map((c) => c.length));
    return { cells, height: lines * LINE_H + 2 * PAD };
  });
  const headerH = 8 + (section.groups ? 6 : 0) + 7;
  const room = BODY_BOTTOM - BODY_TOP - headerH;
  const pages: LaidRow[][] = [];
  let page: LaidRow[] = [];
  let used = 0;
  for (const row of laid) {
    if (page.length && used + row.height > room) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push(row);
    used += row.height;
  }
  pages.push(page);
  return pages;
}

/** Draw one page of a table. */
export function renderTablePage(section: TableSection, rows: LaidRow[], part: string, footer: FooterInfo): string {
  const { canvas, ctx } = newCanvas();
  frame(ctx, footer);
  const widths = columnWidths(section.columns);
  const x0 = MARGIN + 4;
  let y = BODY_TOP;
  font(ctx, 5, true);
  text(ctx, section.heading + part, x0, y, 0);
  y += 6;
  ctx.lineWidth = 0.25;
  const totalW = widths.reduce((a, b) => a + b, 0);
  const box = (x: number, yy: number, w: number, h: number, fill?: string) => {
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(x, yy, w, h);
      ctx.fillStyle = '#000';
    }
    ctx.strokeRect(x, yy, w, h);
  };
  if (section.groups) {
    let x = x0;
    let col = 0;
    for (const [title, span] of section.groups) {
      const w = widths.slice(col, col + span).reduce((a, b) => a + b, 0);
      box(x, y, w, 6, title ? '#e4e9f0' : '#f2f2f2');
      font(ctx, 3, true);
      if (title) text(ctx, title, x, y + 3, w, 'center');
      x += w;
      col += span;
    }
    y += 6;
  }
  let x = x0;
  section.columns.forEach((c, i) => {
    box(x, y, widths[i], 7, '#f2f2f2');
    font(ctx, 3.2, true);
    text(ctx, c.title, x + PAD, y + 3.5, widths[i] - 2 * PAD, 'center');
    x += widths[i];
  });
  y += 7;
  font(ctx, FONT_SIZE);
  for (const row of rows) {
    x = x0;
    row.cells.forEach((lines, i) => {
      box(x, y, widths[i], row.height);
      const align = section.columns[i].align ?? 'left';
      lines.forEach((ln, k) => text(ctx, ln, x + PAD, y + PAD + LINE_H * (k + 0.5), widths[i] - 2 * PAD, align));
      x += widths[i];
    });
    y += row.height;
  }
  if (rows.length === 0) {
    box(x0, y, totalW, 8);
    text(ctx, '(trống)', x0, y + 4, totalW, 'center');
  }
  return canvas.toDataURL('image/png');
}

/** Cover page: project, customer, company, drawing number, people who signed. */
export function renderCover(project: Project, footer: FooterInfo, today: string): string {
  const { canvas, ctx } = newCanvas();
  frame(ctx, footer);
  const info = project.titleInfo ?? {};
  const cx = MARGIN;
  const w = REPORT_W - 2 * MARGIN;
  font(ctx, 5, true);
  if (info.COMPANY) text(ctx, info.COMPANY.toUpperCase(), cx, 30, w, 'center');
  font(ctx, 3.4);
  if (info.ADDRESS) text(ctx, info.ADDRESS, cx, 37, w, 'center');
  font(ctx, 13, true);
  text(ctx, 'HỒ SƠ BẢN VẼ ĐIỆN', cx, 80, w, 'center');
  font(ctx, 6);
  text(ctx, 'Sơ đồ nguyên lý · Bố trí tủ điện · Hàng kẹp · Danh sách cáp', cx, 93, w, 'center');
  font(ctx, 9, true);
  text(ctx, project.name || 'Dự án', cx, 120, w, 'center');
  if (info.CUSTOMER) {
    font(ctx, 5);
    text(ctx, `Chủ đầu tư: ${info.CUSTOMER}`, cx, 133, w, 'center');
  }
  // Signature table
  const rows: [string, string][] = [
    ['Số bản vẽ', info.DRAWING_NO ?? ''],
    ['Lần sửa đổi', info.REVISION ?? ''],
    ['Ngày', info.DATE?.trim() ? info.DATE : today],
    ['Thiết kế', info.DESIGNER ?? ''],
    ['Kiểm tra', info.CHECKER ?? ''],
    ['Phê duyệt', info.APPROVER ?? ''],
  ];
  // With a revision history the signature table moves left and the history goes on its right.
  const revisions = (project.revisions ?? []).slice(-6);
  const tx = revisions.length ? 40 : REPORT_W / 2 - 70;
  let y = 160;
  ctx.lineWidth = 0.3;
  for (const [k, v] of rows) {
    ctx.strokeRect(tx, y, 45, 10);
    ctx.strokeRect(tx + 45, y, 95, 10);
    font(ctx, 3.6, true);
    text(ctx, k, tx + 3, y + 5, 40);
    font(ctx, 3.6);
    text(ctx, v, tx + 48, y + 5, 90);
    y += 10;
  }
  if (revisions.length) {
    const rx = 200;
    const cols: [string, number][] = [['Lần', 18], ['Ngày', 28], ['Nội dung sửa đổi', 110], ['Người sửa', 44]];
    let ry = 152;
    font(ctx, 3.6, true);
    text(ctx, 'LỊCH SỬ SỬA ĐỔI', rx, ry + 4, 200);
    ry += 8;
    let x = rx;
    for (const [title, w] of cols) {
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(x, ry, w, 8);
      ctx.fillStyle = '#000';
      ctx.strokeRect(x, ry, w, 8);
      text(ctx, title, x, ry + 4, w, 'center');
      x += w;
    }
    ry += 8;
    font(ctx, 3.4);
    // Newest first, as on drawing revision blocks.
    for (const r of [...revisions].reverse()) {
      x = rx;
      [r.rev, r.date, r.desc, r.by].forEach((v, i) => {
        const w = cols[i][1];
        ctx.strokeRect(x, ry, w, 10);
        text(ctx, v, x + 2, ry + 5, w - 4, i < 2 ? 'center' : 'left');
        x += w;
      });
      ry += 10;
    }
  }
  return canvas.toDataURL('image/png');
}

export interface TocEntry {
  page: string;
  kind: string;
  title: string;
  note: string;
}

export function tocSection(entries: TocEntry[]): TableSection {
  return {
    heading: 'MỤC LỤC',
    columns: [
      { title: 'Trang', width: 22, align: 'center' },
      { title: 'Loại', width: 60 },
      { title: 'Tên trang', width: 0 },
      { title: 'Ghi chú', width: 90 },
    ],
    rows: entries.map((e) => [e.page, e.kind, e.title, e.note]),
  };
}

export function terminalSections(strips: TerminalStrip[]): TableSection[] {
  return strips.map((s) => ({
    heading: `SƠ ĐỒ HÀNG KẸP ${s.tag}`,
    groups: [
      ['Phía trong tủ (đầu trên)', 3],
      ['', 1],
      ['Phía ngoài / hiện trường (đầu dưới)', 3],
      ['', 3],
    ],
    columns: [
      { title: 'Đấu đến', width: 70 },
      { title: 'Số dây', width: 32 },
      { title: 'Cáp', width: 36 },
      { title: `${s.tag} · Kẹp`, width: 22, align: 'center' },
      { title: 'Đấu đến', width: 70 },
      { title: 'Số dây', width: 32 },
      { title: 'Cáp', width: 36 },
      { title: 'Cầu nối', width: 34 },
      { title: 'Loại', width: 0 },
      { title: 'Vị trí', width: 18, align: 'center' },
    ],
    rows: s.rows.map((r) => [
      r.inner.targets.join(', '),
      r.inner.wireNumbers.join(', '),
      r.inner.cables.join(', '),
      r.number,
      r.outer.targets.join(', '),
      r.outer.wireNumbers.join(', '),
      r.outer.cables.join(', '),
      r.bridges.join(', '),
      r.kind,
      r.place,
    ]),
  }));
}

export function cableSection(rows: CableRow[]): TableSection {
  return {
    heading: 'DANH SÁCH CÁP',
    columns: [
      { title: 'Mã cáp', width: 20, align: 'center' },
      { title: 'Loại cáp', width: 40 },
      { title: 'Từ', width: 40 },
      { title: 'Đến', width: 40 },
      { title: 'Số lõi', width: 16, align: 'center' },
      { title: 'Số dây', width: 50 },
      { title: 'Lõi đấu', width: 0 },
      { title: 'Trang', width: 18, align: 'center' },
      { title: 'Dài (m)', width: 20, align: 'center' },
    ],
    rows: rows.map((r) => [r.tag, r.type, r.from, r.to, String(r.cores), r.wireNumbers.join(', '), r.conductors.join('; '), r.pages.join(', '), r.length ? String(r.length).replace('.', ',') : '']),
  };
}

const qtyText = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/** Parts list: the devices of the panels, then the accessories estimated from the drawing. */
export function bomSections(project: Project): TableSection[] {
  const devices = computeBom(project);
  const extra = computeAccessories(project);
  const out: TableSection[] = [];
  if (devices.length)
    out.push({
      heading: 'BẢNG VẬT TƯ THIẾT BỊ',
      columns: [
        { title: 'STT', width: 12, align: 'center' },
        { title: 'Thiết bị', width: 92 },
        { title: 'Ký hiệu', width: 78 },
        { title: 'Thông số', width: 0 },
        { title: 'Hãng', width: 34 },
        { title: 'Mã đặt hàng', width: 50 },
        { title: 'SL', width: 14, align: 'center' },
        { title: 'ĐVT', width: 16, align: 'center' },
      ],
      rows: devices.map((r, i) => [String(i + 1), r.type, r.tag, r.spec, r.manufacturer ?? '', r.orderNr ?? '', qtyText(r.qty), r.unit ?? '']),
    });
  if (extra.length)
    out.push({
      heading: 'BẢNG VẬT TƯ PHỤ (ước tính từ bản vẽ)',
      columns: [
        { title: 'STT', width: 12, align: 'center' },
        { title: 'Vật tư', width: 120 },
        { title: 'SL', width: 20, align: 'center' },
        { title: 'ĐVT', width: 18, align: 'center' },
        { title: 'Cách tính', width: 100 },
        { title: 'Ghi chú', width: 0 },
      ],
      rows: extra.map((a, i) => [String(i + 1), a.name, qtyText(a.qty), a.unit, a.calc, a.note ?? '']),
    });
  return out;
}

/** Wire list of the whole project: one row per pair of device terminals joined. */
export function wireSections(project: Project): TableSection[] {
  const rows = project.schematicSheets.flatMap((sh, i) =>
    connectionRows(sh.symbols, sh.wires).map((r) => [String(i + 1), sh.name, r.number, r.from, r.to, r.wire.cableType]),
  );
  if (!rows.length) return [];
  return [
    {
      heading: 'DANH SÁCH DÂY',
      columns: [
        { title: 'Trang', width: 16, align: 'center' },
        { title: 'Tên trang', width: 80 },
        { title: 'Số dây', width: 34, align: 'center' },
        { title: 'Từ', width: 90 },
        { title: 'Đến', width: 90 },
        { title: 'Loại dây / cáp', width: 0 },
      ],
      rows,
    },
  ];
}

/** PLC addresses (I/Q) in address order. */
export function plcSections(project: Project): TableSection[] {
  const rows = plcAddressRows(project);
  if (!rows.length) return [];
  return [
    {
      heading: 'DANH SÁCH ĐỊA CHỈ PLC (I/Q)',
      columns: [
        { title: 'STT', width: 12, align: 'center' },
        { title: 'Địa chỉ', width: 24, align: 'center' },
        { title: 'Loại', width: 14, align: 'center' },
        { title: 'Card', width: 24, align: 'center' },
        { title: 'Mô tả card', width: 76 },
        { title: 'Cầu đấu', width: 24, align: 'center' },
        { title: 'Kênh', width: 24, align: 'center' },
        { title: 'Chức năng', width: 0 },
        { title: 'Số dây', width: 34 },
        { title: 'Vị trí', width: 28, align: 'center' },
        { title: 'Trạng thái', width: 28 },
      ],
      rows: rows.map((r, i) => [String(i + 1), r.address, r.io, r.card, r.cardSpec, r.terminal, r.channel, oneLine(r.note), r.wires.join(', '), r.refs.filter(Boolean).join(', '), STATUS_LABEL[r.status]]),
    },
  ];
}

/** Stands in for a page that could not be drawn, so the page numbers after it stay right. */
export function renderMissingPage(title: string, footer: FooterInfo): string {
  const { canvas, ctx } = newCanvas();
  frame(ctx, footer);
  font(ctx, 7, true);
  text(ctx, title, MARGIN, REPORT_H / 2 - 10, REPORT_W - 2 * MARGIN, 'center');
  font(ctx, 4.5);
  text(ctx, 'Trang này chưa vẽ kịp khi xuất PDF. Hãy mở trang rồi xuất lại.', MARGIN, REPORT_H / 2 + 2, REPORT_W - 2 * MARGIN, 'center');
  return canvas.toDataURL('image/png');
}

/** Lugs of the power circuits: what to buy, and the terminals they were chosen for. */
export function lugSections(lugs: PowerLugs, sparePct: number): TableSection[] {
  if (!lugs.rows.length) return [];
  return [
    {
      heading: 'BẢNG ĐẦU COS MẠCH ĐỘNG LỰC',
      columns: [
        { title: 'Loại', width: 28, align: 'center' },
        { title: 'Tên', width: 112 },
        { title: 'Dây (mm²)', width: 22, align: 'center' },
        { title: 'Cần (cái)', width: 22, align: 'center' },
        { title: `Đặt mua (+${sparePct}%)`, width: 34, align: 'center' },
        { title: 'Dùng ở (số đầu)', width: 0 },
      ],
      rows: lugs.rows.map((r) => [r.code, r.name, String(r.mm2).replace('.', ','), String(r.qty), String(r.order), placesText(r)]),
    },
    {
      heading: 'CỰC ĐẤU THIẾT BỊ ĐỘNG LỰC',
      columns: [
        { title: 'Thiết bị', width: 42 },
        { title: 'Mã / thông số', width: 56 },
        { title: 'Ký hiệu', width: 62 },
        { title: 'Cực đấu', width: 62 },
        { title: 'Đầu cos', width: 46 },
        { title: 'Căn cứ', width: 0 },
      ],
      rows: lugs.terminals.map((t) => [t.device + (t.pe ? ' (cực PE)' : ''), t.model, t.tags.join(', '), terminalText(t.terminal), t.lugs.join(', '), (t.terminal.assumed ? 'Giả định. ' : '') + t.terminal.source]),
    },
  ];
}

// ---------------------------------------------------------------- panel layout page

/** Usual drawing scales (1:n). */
const SCALES = [1, 2, 2.5, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200];

export interface PanelPageInput {
  /** Snapshot of the panel at 1 px per mm, covering `crop`. */
  image: CanvasImageSource;
  /** Area of the snapshot, panel mm (0,0 = top-left of the panel). */
  crop: { x: number; y: number; w: number; h: number };
  name: string;
  widthMm: number;
  heightMm: number;
  deviceCount: number;
  door?: boolean;
  /** Device legend rows that fit on this page: tag, device, order no. / spec, qty. */
  legend: string[][];
  /** Chain dimensions (panel mm, ends included), from layoutDimensions. */
  xs: number[];
  ys: number[];
  /** Dimensions the user placed with the measure tool. */
  dims?: PanelDim[];
  /** Multi-section cabinet: the sections (left edge and width, panel mm). */
  sections?: SectionDim[];
}

export interface SectionDim {
  name: string;
  x: number;
  widthMm: number;
}

/**
 * Width dimensions above a panel / door: one per section of a multi-section cabinet with the
 * overall width above them, or the overall width alone. `y` is the lowest dimension line.
 */
function widthDims(ctx: CanvasRenderingContext2D, px: number, py: number, k: number, widthMm: number, y: number, sections?: SectionDim[]) {
  const ext = (x: number, to: number) => {
    ctx.moveTo(x, py - 1);
    ctx.lineTo(x, to - 1.5);
  };
  ctx.lineWidth = 0.15;
  const multi = sections && sections.length > 1;
  const top = multi ? y - 6 : y;
  ctx.beginPath();
  ext(px, top);
  ext(px + widthMm * k, top);
  if (multi) for (const s of sections.slice(1)) ext(px + s.x * k, y);
  ctx.stroke();
  if (multi) {
    for (const s of sections) dimension(ctx, px + s.x * k, y, px + (s.x + s.widthMm) * k, y, `${s.name}: ${s.widthMm}`);
  }
  dimension(ctx, px, top, px + widthMm * k, top, `${widthMm}`);
}

/** Legend table beside the panel drawing. */
export const LEGEND_COLUMNS: TableColumn[] = [
  { title: 'Mã', width: 22 },
  { title: 'Thiết bị', width: 56 },
  { title: 'Mã hàng / thông số', width: 42 },
  { title: 'SL', width: 10, align: 'center' },
];
const LEGEND_W = LEGEND_COLUMNS.reduce((a, c) => a + c.width, 0);
const LEGEND_ROW_H = 5;
/** Legend rows that fit beside the drawing; the rest go on table pages after it. */
export const LEGEND_ROWS = Math.floor((REPORT_H - MARGIN - FOOTER_H - 4 - (MARGIN + 8 + 8) - 7) / LEGEND_ROW_H);

/** Smallest usual scale 1:n at which `w` × `h` mm fits in `availW` × `availH` mm of paper. */
export function drawingScale(w: number, h: number, availW: number, availH: number): number {
  const need = Math.max(w / availW, h / availH);
  return SCALES.find((n) => n >= need) ?? Math.ceil(need);
}

/** Dimension line with arrows and the value in the middle; vertical when x1 === x2. */
function dimension(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, value: string) {
  const vertical = Math.abs(x1 - x2) < 1e-6;
  if (!vertical && Math.abs(y1 - y2) > 1e-6) {
    alignedDimension(ctx, x1, y1, x2, y2, value);
    return;
  }
  ctx.lineWidth = 0.2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  const a = 2;
  const head = (x: number, y: number, dx: number, dy: number) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx * a - dy * a * 0.35, y + dy * a - dx * a * 0.35);
    ctx.lineTo(x + dx * a + dy * a * 0.35, y + dy * a + dx * a * 0.35);
    ctx.closePath();
    ctx.fill();
  };
  if (vertical) {
    head(x1, y1, 0, 1);
    head(x2, y2, 0, -1);
  } else {
    head(x1, y1, 1, 0);
    head(x2, y2, -1, 0);
  }
  font(ctx, 3.2);
  const color = ctx.fillStyle;
  ctx.save();
  ctx.translate((x1 + x2) / 2, (y1 + y2) / 2);
  if (vertical) ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  const w = ctx.measureText(value).width + 2;
  ctx.fillStyle = '#fff';
  ctx.fillRect(-w / 2, -2.2, w, 4.4);
  ctx.fillStyle = color;
  ctx.fillText(value, 0, 0);
  ctx.restore();
}

/** Dimension along any direction (aligned): arrows at both ends, text on the line, never upside down. */
function alignedDimension(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, value: string) {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const u = { x: (x2 - x1) / len, y: (y2 - y1) / len };
  ctx.lineWidth = 0.2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  const a = 2;
  for (const [x, y, s] of [
    [x1, y1, 1],
    [x2, y2, -1],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + s * u.x * a - u.y * a * 0.35, y + s * u.y * a + u.x * a * 0.35);
    ctx.lineTo(x + s * u.x * a + u.y * a * 0.35, y + s * u.y * a - u.x * a * 0.35);
    ctx.closePath();
    ctx.fill();
  }
  let ang = Math.atan2(y2 - y1, x2 - x1);
  if (ang > Math.PI / 2) ang -= Math.PI;
  else if (ang <= -Math.PI / 2) ang += Math.PI;
  font(ctx, 3.2);
  const color = ctx.fillStyle;
  ctx.save();
  ctx.translate((x1 + x2) / 2, (y1 + y2) / 2);
  ctx.rotate(ang);
  ctx.textAlign = 'center';
  const w = ctx.measureText(value).width + 2;
  ctx.fillStyle = '#fff';
  ctx.fillRect(-w / 2, -2.2, w, 4.4);
  ctx.fillStyle = color;
  ctx.fillText(value, 0, 0);
  ctx.restore();
}

/** One panel on an A3 sheet: the layout drawn to a usual scale, overall dimensions, frame and footer. */
export function renderPanelPage(p: PanelPageInput, footer: FooterInfo): { dataUrl: string; scale: number } {
  const { canvas, ctx } = newCanvas(8); // ≈200 dpi: thin device outlines stay sharp
  frame(ctx, footer);
  const top = BODY_TOP + 8;
  const left = MARGIN + 18; // room for the height dimension
  const legendX = REPORT_W - MARGIN - 4 - LEGEND_W;
  const right = (p.legend.length ? legendX - 8 : REPORT_W - MARGIN - 6) - (p.ys.length ? 16 : 0);
  const bottom = BODY_BOTTOM - (p.xs.length ? 12 : 0);
  const dimRoom = (p.sections?.length ?? 0) > 1 ? 16 : 10; // width dimension(s) above the panel
  const availW = right - left;
  const availH = bottom - top - dimRoom;
  const n = drawingScale(p.crop.w, p.crop.h, availW, availH);
  const k = 1 / n; // paper mm per panel mm
  const imgW = p.crop.w * k;
  const imgH = p.crop.h * k;
  const ox = left + (availW - imgW) / 2;
  const oy = top + dimRoom + (availH - imgH) / 2;
  // re-sample at print resolution
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(p.image, ox, oy, imgW, imgH);

  // panel outline in mm on paper
  const px = ox + (0 - p.crop.x) * k;
  const py = oy + (0 - p.crop.y) * k;
  const pw = p.widthMm * k;
  const ph = p.heightMm * k;
  ctx.strokeStyle = '#000';
  ctx.fillStyle = '#000';
  const dy = Math.min(oy, py) - 5;
  widthDims(ctx, px, py, k, p.widthMm, dy, p.sections);
  const dx = Math.min(ox, px) - 6;
  ctx.lineWidth = 0.15;
  ctx.beginPath();
  ctx.moveTo(px - 1, py); ctx.lineTo(dx - 1.5, py);
  ctx.moveTo(px - 1, py + ph); ctx.lineTo(dx - 1.5, py + ph);
  ctx.stroke();
  dimension(ctx, dx, py, dx, py + ph, `${p.heightMm}`);

  // chain dimensions: duct edges and rail centre lines, or the door cut-outs
  const below = Math.max(oy + imgH, py + ph) + 6;
  ctx.lineWidth = 0.12;
  if (p.xs.length) {
    ctx.beginPath();
    for (const v of p.xs) {
      ctx.moveTo(px + v * k, py + ph + 1);
      ctx.lineTo(px + v * k, below + 1.5);
    }
    ctx.stroke();
    for (let i = 0; i + 1 < p.xs.length; i++) dimension(ctx, px + p.xs[i] * k, below, px + p.xs[i + 1] * k, below, `${Math.round(p.xs[i + 1] - p.xs[i])}`);
  }
  const beside = Math.max(ox + imgW, px + pw) + 6;
  ctx.lineWidth = 0.12;
  if (p.ys.length) {
    ctx.beginPath();
    for (const v of p.ys) {
      ctx.moveTo(px + pw + 1, py + v * k);
      ctx.lineTo(beside + 1.5, py + v * k);
    }
    ctx.stroke();
    for (let i = 0; i + 1 < p.ys.length; i++) dimension(ctx, beside, py + p.ys[i] * k, beside, py + p.ys[i + 1] * k, `${Math.round(p.ys[i + 1] - p.ys[i])}`);
  }

  // dimensions the user measured, in blue as on screen
  if (p.dims?.length) {
    ctx.save();
    ctx.strokeStyle = '#1d4ed8';
    ctx.fillStyle = '#1d4ed8';
    for (const d of p.dims) {
      const g = dimGeometry(d);
      const at = (q: { x: number; y: number }) => [px + q.x * k, py + q.y * k] as const;
      ctx.lineWidth = 0.12;
      ctx.setLineDash([0.8, 0.6]);
      ctx.beginPath();
      for (const [s, e] of g.ext) {
        ctx.moveTo(...at(s));
        ctx.lineTo(...at(e));
      }
      ctx.stroke();
      ctx.setLineDash([]);
      const [x1, y1] = at(g.p1);
      const [x2, y2] = at(g.p2);
      dimension(ctx, x1, y1, x2, y2, dimText(g.value));
    }
    ctx.restore();
  }

  // legend
  if (p.legend.length) {
    let y = top;
    font(ctx, 3.6, true);
    text(ctx, 'CHÚ THÍCH THIẾT BỊ', legendX, y - 3, LEGEND_W);
    ctx.lineWidth = 0.25;
    let x = legendX;
    for (const c of LEGEND_COLUMNS) {
      ctx.fillStyle = '#f2f2f2';
      ctx.fillRect(x, y, c.width, 7);
      ctx.fillStyle = '#000';
      ctx.strokeRect(x, y, c.width, 7);
      font(ctx, 3, true);
      text(ctx, c.title, x + PAD, y + 3.5, c.width - 2 * PAD, 'center');
      x += c.width;
    }
    y += 7;
    font(ctx, 2.9);
    for (const row of p.legend) {
      x = legendX;
      LEGEND_COLUMNS.forEach((c, i) => {
        ctx.strokeRect(x, y, c.width, LEGEND_ROW_H);
        text(ctx, row[i] ?? '', x + PAD, y + LEGEND_ROW_H / 2, c.width - 2 * PAD, c.align ?? 'left');
        x += c.width;
      });
      y += LEGEND_ROW_H;
    }
  }

  font(ctx, 5, true);
  text(ctx, `${p.door ? 'MẶT CỬA TỦ' : 'BỐ TRÍ TỦ ĐIỆN'}: ${p.name}`, MARGIN + 4, BODY_TOP, 0);
  font(ctx, 3.6);
  text(
    ctx,
    `Kích thước ${p.door ? 'cửa' : 'tủ'} ${p.widthMm} × ${p.heightMm} mm  ·  ${p.deviceCount} thiết bị  ·  Tỷ lệ 1:${n}  ·  Đơn vị: mm`,
    MARGIN + 4,
    BODY_TOP,
    REPORT_W - 2 * MARGIN - 8,
    'right',
  );
  return { dataUrl: canvas.toDataURL('image/png'), scale: n };
}

/** Hole table beside the cut-out drawing. */
export const HOLE_COLUMNS: TableColumn[] = [
  { title: 'Số', width: 9, align: 'center' },
  { title: 'Mã', width: 18 },
  { title: 'Thiết bị', width: 47 },
  { title: 'Lỗ khoét', width: 22, align: 'center' },
  { title: 'X tâm', width: 15, align: 'right' },
  { title: 'Y tâm', width: 15, align: 'right' },
];
const HOLE_W = HOLE_COLUMNS.reduce((a, c) => a + c.width, 0);

export interface CutoutHole {
  no: number;
  cx: number;
  cy: number;
  round?: number;
  rect?: { w: number; h: number };
}

export interface CutoutPageInput {
  name: string;
  widthMm: number;
  heightMm: number;
  holes: CutoutHole[];
  /** Hole table rows that fit on this page (the rest go on table pages after it). */
  rows: string[][];
  xs: number[];
  ys: number[];
  sections?: SectionDim[];
}

/**
 * Cut-out drawing of a door, drawn as lines (not a snapshot): door outline, the holes with centre
 * marks and numbers, chain dimensions of the holes, overall size, and the hole table.
 */
export function renderCutoutPage(p: CutoutPageInput, footer: FooterInfo): { dataUrl: string; scale: number } {
  const { canvas, ctx } = newCanvas(8);
  frame(ctx, footer);
  const top = BODY_TOP + 8;
  const tableX = REPORT_W - MARGIN - 4 - HOLE_W;
  const left = MARGIN + 18;
  const right = tableX - 8 - (p.ys.length ? 16 : 0);
  const bottom = BODY_BOTTOM - (p.xs.length ? 12 : 0);
  const dimRoom = (p.sections?.length ?? 0) > 1 ? 16 : 10;
  const availW = right - left;
  const availH = bottom - top - dimRoom;
  const n = drawingScale(p.widthMm, p.heightMm, availW, availH);
  const k = 1 / n;
  const pw = p.widthMm * k;
  const ph = p.heightMm * k;
  const px = left + (availW - pw) / 2;
  const py = top + dimRoom + (availH - ph) / 2;

  // door outline
  ctx.strokeStyle = '#000';
  ctx.fillStyle = '#000';
  ctx.lineWidth = 0.5;
  ctx.strokeRect(px, py, pw, ph);
  // multi-section cabinet: one door per section
  if ((p.sections?.length ?? 0) > 1) {
    ctx.beginPath();
    for (const sec of p.sections!.slice(1)) {
      ctx.moveTo(px + sec.x * k, py);
      ctx.lineTo(px + sec.x * k, py + ph);
    }
    ctx.stroke();
  }
  // origin mark at the top-left corner
  font(ctx, 2.6);
  text(ctx, '0,0', px + 1, py + 2.5, 0);

  // holes: thick outline, thin centre lines, number beside
  for (const h of p.holes) {
    const cx = px + h.cx * k;
    const cy = py + h.cy * k;
    const hw = (h.round ? h.round / 2 : (h.rect?.w ?? 0) / 2) * k;
    const hh = (h.round ? h.round / 2 : (h.rect?.h ?? 0) / 2) * k;
    ctx.lineWidth = 0.4;
    ctx.strokeStyle = '#000';
    ctx.beginPath();
    if (h.round) ctx.arc(cx, cy, hw, 0, Math.PI * 2);
    else ctx.rect(cx - hw, cy - hh, hw * 2, hh * 2);
    ctx.stroke();
    ctx.lineWidth = 0.1;
    ctx.strokeStyle = '#555';
    ctx.setLineDash([1.2, 0.5, 0.2, 0.5]);
    ctx.beginPath();
    const ext = 1.5;
    ctx.moveTo(cx - hw - ext, cy);
    ctx.lineTo(cx + hw + ext, cy);
    ctx.moveTo(cx, cy - hh - ext);
    ctx.lineTo(cx, cy + hh + ext);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#000';
    // number in a small circle, up-right of the hole
    const bx = cx + hw + 1.8;
    const by = cy - hh - 1.8;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(bx, by, 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 0.15;
    ctx.stroke();
    ctx.fillStyle = '#000';
    font(ctx, 2.2, true);
    text(ctx, String(h.no), bx, by + 0.1, 0, 'center');
  }

  // overall size
  ctx.fillStyle = '#000';
  const dy = py - 5;
  widthDims(ctx, px, py, k, p.widthMm, dy, p.sections);
  const dx = px - 6;
  ctx.lineWidth = 0.15;
  ctx.beginPath();
  ctx.moveTo(px - 1, py); ctx.lineTo(dx - 1.5, py);
  ctx.moveTo(px - 1, py + ph); ctx.lineTo(dx - 1.5, py + ph);
  ctx.stroke();
  dimension(ctx, dx, py, dx, py + ph, `${p.heightMm}`);

  // chain dimensions of the holes
  const val = (a: number, b: number) => String(Math.round((b - a) * 10) / 10).replace('.', ',');
  const below = py + ph + 6;
  ctx.lineWidth = 0.12;
  if (p.xs.length) {
    ctx.beginPath();
    for (const v of p.xs) {
      ctx.moveTo(px + v * k, py + ph + 1);
      ctx.lineTo(px + v * k, below + 1.5);
    }
    ctx.stroke();
    for (let i = 0; i + 1 < p.xs.length; i++) dimension(ctx, px + p.xs[i] * k, below, px + p.xs[i + 1] * k, below, val(p.xs[i], p.xs[i + 1]));
  }
  const beside = px + pw + 6;
  ctx.lineWidth = 0.12;
  if (p.ys.length) {
    ctx.beginPath();
    for (const v of p.ys) {
      ctx.moveTo(px + pw + 1, py + v * k);
      ctx.lineTo(beside + 1.5, py + v * k);
    }
    ctx.stroke();
    for (let i = 0; i + 1 < p.ys.length; i++) dimension(ctx, beside, py + p.ys[i] * k, beside, py + p.ys[i + 1] * k, val(p.ys[i], p.ys[i + 1]));
  }

  // hole table
  let y = top;
  font(ctx, 3.6, true);
  text(ctx, 'BẢNG LỖ KHOÉT', tableX, y - 3, HOLE_W);
  ctx.lineWidth = 0.25;
  let x = tableX;
  for (const c of HOLE_COLUMNS) {
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(x, y, c.width, 7);
    ctx.fillStyle = '#000';
    ctx.strokeRect(x, y, c.width, 7);
    font(ctx, 3, true);
    text(ctx, c.title, x + PAD, y + 3.5, c.width - 2 * PAD, 'center');
    x += c.width;
  }
  y += 7;
  font(ctx, 2.9);
  for (const row of p.rows) {
    x = tableX;
    HOLE_COLUMNS.forEach((c, i) => {
      ctx.strokeRect(x, y, c.width, LEGEND_ROW_H);
      text(ctx, row[i] ?? '', x + PAD, y + LEGEND_ROW_H / 2, c.width - 2 * PAD, c.align ?? 'left');
      x += c.width;
    });
    y += LEGEND_ROW_H;
  }
  font(ctx, 2.8);
  ctx.fillStyle = '#333';
  const notes = [
    'Ghi chú:',
    '- Nhìn từ phía trước cửa. Gốc toạ độ (0,0): góc trên-trái cửa.',
    '- X tâm, Y tâm: khoảng cách từ gốc tới tâm lỗ, mm.',
    '- Lỗ tròn ghi kích thước theo tâm; lỗ chữ nhật theo mép.',
  ];
  notes.forEach((t, i) => text(ctx, t, tableX, y + 5 + i * 4, HOLE_W));
  ctx.fillStyle = '#000';

  font(ctx, 5, true);
  text(ctx, `BẢN VẼ KHOÉT LỖ CỬA: ${p.name}`, MARGIN + 4, BODY_TOP, 0);
  font(ctx, 3.6);
  text(
    ctx,
    `Cửa ${p.widthMm} × ${p.heightMm} mm  ·  ${p.holes.length} lỗ  ·  Tỷ lệ 1:${n}  ·  Đơn vị: mm`,
    MARGIN + 4,
    BODY_TOP,
    REPORT_W - 2 * MARGIN - 8,
    'right',
  );
  return { dataUrl: canvas.toDataURL('image/png'), scale: n };
}

/** Hole table rows that fit beside the cut-out drawing (room left for the notes under it). */
export const HOLE_ROWS = LEGEND_ROWS - 5;
