import { jsPDF } from 'jspdf';
import type Konva from 'konva';
import { getStage } from '../canvasRefs';
import { useStore } from '../store';
import { frameGeom, paperLabel } from '../paper';
import type { DeviceInstance, PanelSheet, PaperSetting } from '../types';
import { cableList, panelLegend, terminalDiagram } from '../reports';
import { accessorySettings } from '../accessories';
import { computePowerLugs } from '../lugs';
import { panelSections } from '../panelSections';
import { layoutDimensions } from '../panelArrange';
import { dimBounds, resolveDim } from '../panelDims';
import { DEVICE_BY_TYPE, deviceBox } from '../data/deviceLibrary';
import { isStaged } from '../layoutSync';
import { cutoutText, doorHoles, holeDimensions } from '../cutout';
import {
  bomSections,
  cableSection,
  lugSections,
  HOLE_COLUMNS,
  HOLE_ROWS,
  renderCutoutPage,
  paginate,
  plcSections,
  renderMissingPage,
  LEGEND_COLUMNS,
  LEGEND_ROWS,
  renderCover,
  renderPanelPage,
  renderTablePage,
  REPORT_H,
  REPORT_W,
  terminalSections,
  tocSection,
  wireSections,
  type FooterInfo,
  type TableSection,
  type TocEntry,
} from './reportPages';

/** mm with a decimal comma: 112,5. */
const fmt = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');

/** Which lists go in the drawing set after the drawings (kept on this computer). */
export interface PdfParts {
  bom: boolean;
  wires: boolean;
  plc: boolean;
}

/** A mounted page needs this long to draw (images, fonts); a slow computer may take longer. */
const SETTLE_MS = 200;
const MOUNT_TIMEOUT_MS = 8000;

/** The page's stage once it is on the screen; undefined when it does not come up in time. */
async function mountedStage(key: string): Promise<Konva.Stage | undefined> {
  await wait(SETTLE_MS);
  let stage = getStage(key);
  if (stage) return stage;
  const end = Date.now() + MOUNT_TIMEOUT_MS;
  while (!stage && Date.now() < end) {
    await wait(50);
    stage = getStage(key);
  }
  if (stage) await wait(SETTLE_MS);
  return stage;
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Snapshot the whole sheet frame at 1:1, hiding editing aids (grid, pin markers). */
function snapshotFrame(stage: Konva.Stage, paper: PaperSetting | undefined): string {
  const { w: FRAME_W, h: FRAME_H } = frameGeom(paper);
  const saved = {
    x: stage.x(),
    y: stage.y(),
    scaleX: stage.scaleX(),
    scaleY: stage.scaleY(),
    width: stage.width(),
    height: stage.height(),
  };
  // (warnings such as duplicate contacts are for the designer, not for the printed drawing)
  const hidden = [...stage.find('.pin-marker'), ...stage.find('.grid-layer'), ...stage.find('.edit-aid')].filter((n) => n.visible());
  hidden.forEach((n) => n.visible(false));
  stage.position({ x: 0, y: 0 });
  stage.scale({ x: 1, y: 1 });
  stage.size({ width: FRAME_W, height: FRAME_H });
  try {
    return stage.toDataURL({
      x: 0,
      y: 0,
      width: FRAME_W,
      height: FRAME_H,
      pixelRatio: Math.min(2, 8400 / Math.max(FRAME_W, FRAME_H)),
      mimeType: 'image/png',
    });
  } finally {
    stage.size({ width: saved.width, height: saved.height });
    stage.scale({ x: saved.scaleX, y: saved.scaleY });
    stage.position({ x: saved.x, y: saved.y });
    hidden.forEach((n) => n.visible(true));
    stage.batchDraw();
  }
}

// ---- vector output -------------------------------------------------------

/** Arial faces jsPDF needs to write Vietnamese text as real (selectable, sharp) text. */
const FONT_FACES: [file: string, style: string][] = [
  ['arial.ttf', 'normal'],
  ['arialbd.ttf', 'bold'],
  ['ariali.ttf', 'italic'],
  ['arialbi.ttf', 'bolditalic'],
];
let fontCache: Promise<Map<string, string> | null> | null = null;

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The fonts from the local server (Windows' own Arial); null when not available → raster pages. */
export function fetchFonts(): Promise<Map<string, string> | null> {
  fontCache ??= (async () => {
    const out = new Map<string, string>();
    for (const [file] of FONT_FACES) {
      try {
        const res = await fetch(`/api/font/${file}`);
        if (res.ok) out.set(file, toBase64(await res.arrayBuffer()));
      } catch {
        /* no server route: fall through */
      }
    }
    // the regular face is the minimum; missing bold/italic fall back to it
    return out.has('arial.ttf') ? out : null;
  })();
  return fontCache.then((f) => {
    if (!f) fontCache = null; // try again next time (server may have been started meanwhile)
    return f;
  });
}

export function registerFonts(doc: jsPDF, fonts: Map<string, string>) {
  for (const [file, style] of FONT_FACES) {
    const data = fonts.get(file) ?? fonts.get('arial.ttf')!;
    const name = fonts.has(file) ? file : `arial-${style}.ttf`;
    doc.addFileToVFS(name, data);
    doc.addFont(name, 'Arial', style);
  }
}

/** Konva canvas wrapper drawing into jsPDF's canvas-like context. */
type SceneCanvasCtor = new (cfg: { width: number; height: number; pixelRatio: number }) => {
  getContext(): { _context: unknown };
};

/**
 * Draws the whole sheet frame as vector graphics on the current PDF page: Konva replays
 * its drawing calls on jsPDF's context2d, so lines stay lines and text stays text.
 */
function drawStageVector(doc: jsPDF, stage: Konva.Stage, paper: PaperSetting | undefined) {
  const g = frameGeom(paper);
  const layers = stage.getLayers();
  if (!layers.length) return;
  const SceneCanvas = layers[0].getCanvas().constructor as unknown as SceneCanvasCtor;
  const kc = new SceneCanvas({ width: 10, height: 10, pixelRatio: 1 });
  const ctx = doc.context2d;
  kc.getContext()._context = ctx;
  const saved = { x: stage.x(), y: stage.y(), scaleX: stage.scaleX(), scaleY: stage.scaleY() };
  const hidden = [...stage.find('.pin-marker'), ...stage.find('.grid-layer'), ...stage.find('.edit-aid')].filter((n) => n.visible());
  hidden.forEach((n) => n.visible(false));
  stage.position({ x: 0, y: 0 });
  stage.scale({ x: 1, y: 1 });
  ctx.save();
  ctx.scale(g.wMm / g.w, g.hMm / g.h);
  // jsPDF writes a dash pattern as given, in mm, without the page scale: a 10 px dash
  // would come out 10 mm long and dashed frames (black box) fall apart. Scale it here.
  const k = g.wMm / g.w;
  const dashCtx = ctx as unknown as { setLineDash: (dash: number[]) => void };
  const ownDash = Object.prototype.hasOwnProperty.call(ctx, 'setLineDash');
  const setLineDash = dashCtx.setLineDash;
  dashCtx.setLineDash = (dash: number[]) => setLineDash.call(ctx, dash.map((v) => v * k));
  try {
    for (const layer of layers) {
      if (!layer.isVisible()) continue;
      const clear = layer.clearBeforeDraw();
      layer.clearBeforeDraw(false);
      try {
        layer.drawScene(kc as unknown as Parameters<Konva.Layer['drawScene']>[0]);
      } finally {
        layer.clearBeforeDraw(clear);
      }
    }
  } finally {
    if (ownDash) dashCtx.setLineDash = setLineDash;
    else delete (dashCtx as { setLineDash?: unknown }).setLineDash;
    ctx.restore();
    stage.scale({ x: saved.scaleX, y: saved.scaleY });
    stage.position({ x: saved.x, y: saved.y });
    hidden.forEach((n) => n.visible(true));
    stage.batchDraw();
  }
}

/** Panel area to print, mm: the panel and every device placed on it (not the staging area). */
function panelCrop(panel: PanelSheet) {
  let x1 = 0,
    y1 = 0,
    x2 = panel.widthMm,
    y2 = panel.heightMm;
  for (const d of panel.devices) {
    const def = DEVICE_BY_TYPE[d.type];
    if (!def || isStaged(d, def, panel)) continue;
    const b = deviceBox(d, def);
    x1 = Math.min(x1, b.x1);
    y1 = Math.min(y1, b.y1);
    x2 = Math.max(x2, b.x2);
    y2 = Math.max(y2, b.y2);
  }
  // measured dimensions must fit on the page too
  for (const d of panel.dims ?? []) {
    const b = dimBounds(resolveDim(d, panel));
    x1 = Math.min(x1, b.x1);
    y1 = Math.min(y1, b.y1);
    x2 = Math.max(x2, b.x2);
    y2 = Math.max(y2, b.y2);
  }
  const m = 15; // tags written under the devices
  const mt = panel.sections?.length ? 30 : m; // section names above a multi-section cabinet
  return { x: x1 - m, y: y1 - mt, w: x2 - x1 + 2 * m, h: y2 - y1 + m + mt };
}

/** The panel at 1:1 (1 px = 1 mm) as a canvas, without grid and staging area. */
function snapshotPanel(stage: Konva.Stage, crop: { x: number; y: number; w: number; h: number }): HTMLCanvasElement {
  const saved = {
    x: stage.x(),
    y: stage.y(),
    scaleX: stage.scaleX(),
    scaleY: stage.scaleY(),
    width: stage.width(),
    height: stage.height(),
  };
  const hidden = [...stage.find('.grid-layer'), ...stage.find('.edit-aid')].filter((n) => n.visible());
  hidden.forEach((n) => n.visible(false));
  stage.position({ x: -crop.x, y: -crop.y });
  stage.scale({ x: 1, y: 1 });
  stage.size({ width: crop.w, height: crop.h });
  try {
    // ~3000 px across the sheet's drawing area, whatever the panel size
    const pixelRatio = Math.max(0.5, Math.min(4, 3000 / Math.max(crop.w, crop.h)));
    return stage.toCanvas({
      x: 0,
      y: 0,
      width: crop.w,
      height: crop.h,
      pixelRatio,
    });
  } finally {
    stage.size({ width: saved.width, height: saved.height });
    stage.scale({ x: saved.scaleX, y: saved.scaleY });
    stage.position({ x: saved.x, y: saved.y });
    hidden.forEach((n) => n.visible(true));
    stage.batchDraw();
  }
}

/**
 * Walks every schematic sheet and panel sheet, switching the active view so each
 * one mounts its Konva stage, snapshots it, then restores the original view.
 * The drawing set starts with a cover and a table of contents and ends with the
 * terminal diagram, the cable list, the lugs of the power circuits, the parts list, the
 * PLC addresses and the wire list.
 */
export async function exportProjectToPdf(parts?: PdfParts): Promise<{ missing: string[] }> {
  const { doc, fileName, missing } = await buildProjectPdf(parts);
  doc.save(fileName);
  return { missing };
}

/** The whole drawing set as a PDF document (not saved yet). */
export async function buildProjectPdf(
  parts: PdfParts = { bom: true, wires: true, plc: true },
): Promise<{ doc: jsPDF; fileName: string; /** Names of pages that did not come up. */ missing: string[] }> {
  const missing: string[] = [];
  const store = useStore.getState();
  const { project } = store;
  const originalTab = store.activeTab;
  const originalSheetId = store.activeSheetId;
  const originalPanelId = store.activePanelId;
  const originalSelection = store.selection;
  const today = new Date().toLocaleDateString('vi-VN');
  const info = project.titleInfo ?? {};

  // ---- plan the pages first, so the table of contents knows every page number
  const terminalPages = terminalSections(terminalDiagram(project)).flatMap((sec) => {
    const chunks = paginate(sec);
    return chunks.map((rows, i) => ({
      sec,
      rows,
      part: chunks.length > 1 ? ` (${i + 1}/${chunks.length})` : '',
    }));
  });
  const cables = cableList(project);
  const cableSec = cableSection(cables);
  const cableChunks = cables.length ? paginate(cableSec) : [];
  const cablePages = cableChunks.map((rows, i) => ({
    sec: cableSec,
    rows,
    part: cableChunks.length > 1 ? ` (${i + 1}/${cableChunks.length})` : '',
  }));

  const sparePct = accessorySettings(project).sparePct;
  const lugPages = lugSections(computePowerLugs(project, sparePct), sparePct).flatMap((sec, s) => {
    const chunks = paginate(sec);
    return chunks.map((rows, i) => ({
      sec,
      rows,
      title: s === 0 ? 'Bảng đầu cos động lực' : 'Cực đấu thiết bị động lực',
      unit: s === 0 ? 'loại' : 'dòng',
      part: chunks.length > 1 ? ` (${i + 1}/${chunks.length})` : '',
    }));
  });

  const listPages = (kind: string, unit: string, secs: TableSection[]) =>
    secs.flatMap((sec) => {
      const chunks = paginate(sec);
      const name = sec.heading.replace(/\s*\(.*$/, '');
      const title = name[0] + name.slice(1).toLowerCase().replace('plc', 'PLC');
      return chunks.map((rows, i) => ({ kind, unit, sec, rows, title, part: chunks.length > 1 ? ` (${i + 1}/${chunks.length})` : '' }));
    });
  const extraPages = [
    ...(parts.bom ? listPages('Bảng vật tư', 'dòng', bomSections(project)) : []),
    ...(parts.plc ? listPages('Địa chỉ PLC', 'địa chỉ', plcSections(project)) : []),
    ...(parts.wires ? listPages('Danh sách dây', 'dây', wireSections(project)) : []),
  ];

  // Each panel / door: its drawing with the legend beside it, then the legend rows that did not fit.
  const panelPlans = project.panelSheets.map((panel) => {
    const legend = panelLegend(project, panel);
    const rest = legend.slice(LEGEND_ROWS);
    const sec: TableSection = { heading: `CHÚ THÍCH THIẾT BỊ ${panel.name} (tiếp)`, columns: LEGEND_COLUMNS, rows: rest };
    const more = rest.length ? paginate(sec) : [];
    // a door with holes also gets its cut-out drawing, its hole table going on after it if long
    const holes = panel.door ? doorHoles(panel) : [];
    const holeRows = holes.map((h) => [String(h.no), h.tag, h.label, cutoutText(h.cut), fmt(h.cx), fmt(h.cy)]);
    const holeSec: TableSection = { heading: `BẢNG LỖ KHOÉT ${panel.name} (tiếp)`, columns: HOLE_COLUMNS, rows: holeRows.slice(HOLE_ROWS) };
    const holeMore = holeSec.rows.length ? paginate(holeSec) : [];
    return {
      panel,
      legend: legend.slice(0, LEGEND_ROWS),
      parts: legend.filter((r) => r[0] || !r[2].startsWith('tổng dài')).reduce((n, r) => n + Number(r[3]), 0),
      sec,
      more,
      holes,
      holeRows: holeRows.slice(0, HOLE_ROWS),
      holeSec,
      holeMore,
    };
  });
  const panelKind = (p: PanelSheet) => (p.door ? 'Mặt cửa tủ' : 'Bố trí tủ điện');

  type Planned = { kind: string; title: string; note: string };
  const body: Planned[] = [
    ...project.schematicSheets.map((sh) => ({
      kind: 'Sơ đồ nguyên lý',
      title: sh.name,
      note: paperLabel(sh.paper),
    })),
    ...panelPlans.flatMap(({ panel, more, holes, holeMore }) => [
      { kind: panelKind(panel), title: panel.name, note: `${panel.widthMm} × ${panel.heightMm} mm` },
      ...more.map((_, i) => ({ kind: 'Chú thích thiết bị', title: `${panel.name} (tiếp${more.length > 1 ? ` ${i + 1}` : ''})`, note: '' })),
      ...(holes.length ? [{ kind: 'Bản vẽ khoét lỗ cửa', title: panel.name, note: `${holes.length} lỗ` }] : []),
      ...holeMore.map((_, i) => ({ kind: 'Bảng lỗ khoét', title: `${panel.name} (tiếp${holeMore.length > 1 ? ` ${i + 1}` : ''})`, note: '' })),
    ]),
    ...terminalPages.map((t) => ({
      kind: 'Sơ đồ hàng kẹp',
      title: t.sec.heading.replace('SƠ ĐỒ HÀNG KẸP ', 'Hàng kẹp ') + t.part,
      note: `${t.rows.length} kẹp`,
    })),
    ...cablePages.map((t) => ({
      kind: 'Danh sách cáp',
      title: 'Danh sách cáp' + t.part,
      note: `${t.rows.length} cáp`,
    })),
    ...lugPages.map((t) => ({ kind: 'Đầu cos', title: t.title + t.part, note: `${t.rows.length} ${t.unit}` })),
    ...extraPages.map((t) => ({ kind: t.kind, title: t.title + t.part, note: `${t.rows.length} ${t.unit}` })),
  ];
  const tocCount = (n: number) =>
    paginate(
      tocSection(
        Array.from({ length: n }, (_, i) => ({
          page: String(i),
          kind: 'x',
          title: 'x',
          note: '',
        })),
      ),
    ).length;
  const tocPages = tocCount(2 + body.length);
  // Cover and contents are not numbered: schematic page n is page n of the set, as its
  // title block and the cross-references (/n.column) say.
  const total = body.length;
  const tocLabel = (i: number) => (tocPages > 1 ? `ML${i + 1}` : 'ML');
  const entries: TocEntry[] = [
    {
      page: 'Bìa',
      kind: 'Trang bìa',
      title: project.name || 'Dự án',
      note: '',
    },
    {
      page: 'ML',
      kind: 'Mục lục',
      title: 'Mục lục',
      note: tocPages > 1 ? `${tocPages} trang` : '',
    },
    ...body.map((b, i) => ({ page: String(i + 1), ...b })),
  ];
  const footer = (page: string, pageTitle: string): FooterInfo => ({
    project: project.name,
    company: info.COMPANY ?? '',
    drawingNo: info.DRAWING_NO ?? '',
    pageTitle,
    page,
    pages: total,
  });

  // Each page in its own paper size; the document starts with the first page's.
  let doc: jsPDF | null = null;
  const nextPage = (paper?: PaperSetting): jsPDF => {
    const format = (paper?.size ?? 'A3').toLowerCase();
    const orientation = paper?.orientation ?? 'landscape';
    if (!doc) doc = new jsPDF({ orientation, unit: 'mm', format, compress: true });
    else doc.addPage(format, orientation);
    return doc;
  };
  const reportPage = (dataUrl: string) => nextPage().addImage(dataUrl, 'PNG', 0, 0, REPORT_W, REPORT_H, undefined, 'FAST');

  reportPage(renderCover(project, footer('Bìa', 'Trang bìa'), today));
  const toc = tocSection(entries);
  paginate(toc).forEach((rows, i) =>
    reportPage(renderTablePage(toc, rows, tocPages > 1 ? ` (${i + 1}/${tocPages})` : '', footer(tocLabel(i), 'Mục lục'))),
  );

  useStore.setState({
    selection: null,
    selectedIds: [],
    pendingWire: null,
    printPages: total,
  });
  // schematic pages go out as vectors when the Arial fonts can be had, else as pictures
  const fonts = await fetchFonts();
  let fontsAdded = false;
  try {
    for (const sheet of project.schematicSheets) {
      useStore.setState({ activeTab: 'wiring', activeSheetId: sheet.id });
      const stage = await mountedStage(`wiring:${sheet.id}`);
      if (!stage) {
        missing.push(sheet.name);
        reportPage(renderMissingPage(sheet.name, footer(String(project.schematicSheets.indexOf(sheet) + 1), sheet.name)));
        continue;
      }
      const g = frameGeom(sheet.paper);
      const pdf = nextPage(sheet.paper);
      if (fonts) {
        if (!fontsAdded) registerFonts(pdf, fonts);
        fontsAdded = true;
        drawStageVector(pdf, stage, sheet.paper);
      } else pdf.addImage(snapshotFrame(stage, sheet.paper), 'PNG', 0, 0, g.wMm, g.hMm, undefined, 'FAST');
    }

    let page = project.schematicSheets.length + 1;
    for (const plan of panelPlans) {
      const { panel } = plan;
      useStore.setState({ activeTab: 'panel', activePanelId: panel.id });
      const stage = await mountedStage(`panel:${panel.id}`);
      if (!stage) {
        missing.push(panel.name);
        reportPage(renderMissingPage(panel.name, footer(String(page), panel.name)));
      } else {
        const crop = panelCrop(panel);
        const waiting = (d: DeviceInstance) => !DEVICE_BY_TYPE[d.type] || isStaged(d, DEVICE_BY_TYPE[d.type], panel);
        const { xs, ys } = layoutDimensions(panel, waiting);
        const { dataUrl } = renderPanelPage(
          {
            image: snapshotPanel(stage, crop),
            crop,
            name: panel.name,
            widthMm: panel.widthMm,
            heightMm: panel.heightMm,
            deviceCount: plan.parts,
            door: panel.door,
            legend: plan.legend,
            xs,
            ys,
            dims: panel.dims?.map((d) => resolveDim(d, panel)),
            sections: panelSections(panel),
          },
          footer(String(page), `${panel.door ? 'Mặt cửa' : 'Bố trí tủ'}: ${panel.name}`),
        );
        reportPage(dataUrl);
      }
      page++;
      plan.more.forEach((rows, i) => {
        const part = plan.more.length > 1 ? ` (${i + 1}/${plan.more.length})` : '';
        reportPage(renderTablePage(plan.sec, rows, part, footer(String(page), `Chú thích thiết bị: ${panel.name}${part}`)));
        page++;
      });
      if (plan.holes.length) {
        const { xs, ys } = holeDimensions(panel, plan.holes);
        const { dataUrl } = renderCutoutPage(
          {
            name: panel.name,
            widthMm: panel.widthMm,
            heightMm: panel.heightMm,
            holes: plan.holes.map((h) => ({
              no: h.no,
              cx: h.cx,
              cy: h.cy,
              ...(h.cut.kind === 'round' ? { round: h.cut.d } : { rect: { w: h.cut.w, h: h.cut.h } }),
            })),
            rows: plan.holeRows,
            xs,
            ys,
            sections: panelSections(panel),
          },
          footer(String(page), `Khoét lỗ cửa: ${panel.name}`),
        );
        reportPage(dataUrl);
        page++;
        plan.holeMore.forEach((rows, i) => {
          const part = plan.holeMore.length > 1 ? ` (${i + 1}/${plan.holeMore.length})` : '';
          reportPage(renderTablePage(plan.holeSec, rows, part, footer(String(page), `Bảng lỗ khoét: ${panel.name}${part}`)));
          page++;
        });
      }
    }

    const reports = [
      ...terminalPages.map((t) => ({
        ...t,
        title: t.sec.heading.replace('SƠ ĐỒ HÀNG KẸP', 'Sơ đồ hàng kẹp'),
      })),
      ...cablePages.map((t) => ({ ...t, title: 'Danh sách cáp' })),
      ...lugPages,
      ...extraPages,
    ];
    for (const t of reports) {
      reportPage(renderTablePage(t.sec, t.rows, t.part, footer(String(page), t.title + t.part)));
      page++;
    }
  } finally {
    useStore.setState({
      printPages: null,
      activeTab: originalTab,
      activeSheetId: originalSheetId,
      activePanelId: originalPanelId,
      selection: originalSelection,
      selectedIds: originalSelection && originalSelection.kind !== 'wire' ? [originalSelection.id] : [],
    });
  }

  return { doc: doc ?? nextPage(), fileName: `${project.name || 'ban-ve'}.pdf`, missing };
}
