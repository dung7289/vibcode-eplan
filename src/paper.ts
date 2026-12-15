// Paper sizes of the schematic pages (A0…A4, landscape or portrait) and the frame drawn
// on them: margin, column strip, title block. 5 px = 1 mm on every size, so symbols keep
// their size; a bigger sheet simply holds more.
import type { PaperSetting, PaperSize } from './types';

export const PX_PER_MM = 5;

export const PAPER_SIZES: PaperSize[] = ['A0', 'A1', 'A2', 'A3', 'A4'];

/** Long × short side in mm. */
const PAPER_MM: Record<PaperSize, [number, number]> = {
  A0: [1189, 841],
  A1: [841, 594],
  A2: [594, 420],
  A3: [420, 297],
  A4: [297, 210],
};

export const DEFAULT_PAPER: PaperSetting = { size: 'A3', orientation: 'landscape' };

export function paperLabel(p: PaperSetting | undefined): string {
  const q = p ?? DEFAULT_PAPER;
  return `${q.size} ${q.orientation === 'portrait' ? 'dọc' : 'ngang'}`;
}

/** Title block template size in mm (designed on A3). */
const TB_W_MM = 410;
const TB_H_MM = 30;
/** Width of one frame column, mm (A3: 10 columns of 41 mm). */
const COLUMN_MM = 41;

export interface FrameGeom {
  paper: PaperSetting;
  wMm: number;
  hMm: number;
  /** Sheet size in px. */
  w: number;
  h: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  strip: number;
  titleH: number;
  /** Top of the title block (= bottom of the drawing area). */
  drawBottom: number;
  columns: number;
  colW: number;
  /** y of the first row of coil contact images (fixed distance above the lower column strip). */
  contactImageY: number;
  /** Title block cells: x scale, y scale, text scale (wide sheets stretch it, narrow ones shrink it). */
  tb: { sx: number; sy: number; fs: number };
}

const cache = new Map<string, FrameGeom>();

export function frameGeom(paper: PaperSetting | undefined): FrameGeom {
  const p = paper ?? DEFAULT_PAPER;
  const key = `${p.size}-${p.orientation}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const [long, short] = PAPER_MM[p.size] ?? PAPER_MM.A3;
  const wMm = p.orientation === 'portrait' ? short : long;
  const hMm = p.orientation === 'portrait' ? long : short;
  const K = PX_PER_MM;
  const margin = 5 * K;
  const innerMm = wMm - 10;
  // Wider than A3: the title block is stretched across; narrower: shrunk as a whole.
  const ratio = innerMm / TB_W_MM;
  const tb = ratio >= 1 ? { sx: ratio, sy: 1, fs: 1 } : { sx: ratio, sy: ratio, fs: ratio };
  const titleH = TB_H_MM * tb.sy * K;
  const strip = 5 * K;
  const w = wMm * K;
  const h = hMm * K;
  const left = margin;
  const right = w - margin;
  const bottom = h - margin;
  const drawBottom = bottom - titleH;
  const columns = Math.max(4, Math.round(innerMm / COLUMN_MM));
  const g: FrameGeom = {
    paper: p,
    wMm,
    hMm,
    w,
    h,
    left,
    top: margin,
    right,
    bottom,
    strip,
    titleH,
    drawBottom,
    columns,
    colW: (right - left) / columns,
    contactImageY: drawBottom - strip - 25 * K,
    tb,
  };
  cache.set(key, g);
  return g;
}

/** Frame column (0…n-1) that an x position on a sheet of this paper falls in. */
export function frameColumnAt(x: number, paper?: PaperSetting): number {
  const g = frameGeom(paper);
  return Math.min(g.columns - 1, Math.max(0, Math.floor((x - g.left) / g.colW)));
}
