// Title block templates: the boxes along the bottom of every page (company, project,
// designer, page number…). Built-in templates, a library shared by all projects (kept in
// this browser), and the {FIELD} placeholders filled in from the project.
import { v4 as uuid } from 'uuid';
import type { Project, SchematicSheet, TitleBlockCell, TitleBlockTemplate } from './types';

/** Title block area inside the A3 frame, in mm. */
export const TB_W = 410;
export const TB_H = 30;

/** Fields filled in by the program. */
export const AUTO_FIELDS: Record<string, string> = {
  PROJECT: 'Tên dự án',
  SHEET: 'Tên trang',
  PAGE: 'Số trang',
  PAGES: 'Tổng số trang',
  SHEET_NO: 'Số bản vẽ của trang (ký hiệu/số trang)',
  DATE: 'Ngày (trống = hôm nay)',
};

/** Fields the user types once per project. Templates may also use their own {KEYS}. */
export const INFO_FIELDS: Record<string, string> = {
  COMPANY: 'Công ty',
  ADDRESS: 'Địa chỉ công ty',
  CUSTOMER: 'Chủ đầu tư / Khách hàng',
  PRODUCT: 'Tên sản phẩm',
  DRAWING_NO: 'Ký hiệu bản vẽ (vd +ED)',
  REVISION: 'Lần sửa đổi',
  REVISION_DATE: 'Ngày sửa đổi',
  DESIGNER: 'Người thiết kế',
  CHECKER: 'Người kiểm tra',
  CHECK_DATE: 'Ngày kiểm tra',
  APPROVER: 'Người phê duyệt',
  APPROVE_DATE: 'Ngày phê duyệt',
};

/** Field holding the company logo (a picture, not text): put {LOGO} in a cell's picture. */
export const LOGO_FIELD = 'LOGO';
INFO_FIELDS[LOGO_FIELD] = 'Logo công ty';

export function fieldLabel(key: string): string {
  return INFO_FIELDS[key] ?? AUTO_FIELDS[key] ?? key;
}

const FIELD_RE = /\{([A-Z0-9_]+)\}/g;

/** Field keys used by a template, in order of first use. */
export function templateFields(tpl: TitleBlockTemplate): string[] {
  const keys: string[] = [];
  for (const c of tpl.cells) {
    for (const m of `${c.caption ?? ''} ${c.text}`.matchAll(FIELD_RE)) if (!keys.includes(m[1])) keys.push(m[1]);
  }
  return keys;
}

export interface TitleValues {
  [key: string]: string;
}

export function titleValues(project: Project, sheetIndex: number, today: string): TitleValues {
  const sheet = project.schematicSheets[sheetIndex];
  return pageValues(project.titleInfo, project.name, sheet?.name ?? '', sheetIndex, project.schematicSheets.length, today);
}

/** Field values of one page: the project's information plus the page's own name and numbers. */
export function pageValues(
  titleInfo: Record<string, string> | undefined,
  projectName: string,
  sheetName: string,
  sheetIndex: number,
  sheetCount: number,
  today: string,
): TitleValues {
  const info = titleInfo ?? {};
  const prefix = info.DRAWING_NO?.trim();
  return {
    ...info,
    PROJECT: projectName,
    SHEET: sheetName,
    PAGE: String(sheetIndex + 1),
    PAGES: String(sheetCount),
    SHEET_NO: prefix ? `${prefix}/${sheetIndex + 1}` : String(sheetIndex + 1),
    DATE: info.DATE?.trim() ? info.DATE : today,
  };
}

export function fillText(text: string, values: TitleValues): string {
  return text.replace(FIELD_RE, (_, k: string) => values[k] ?? '');
}

/**
 * Picture of a cell: a data URL, or a field such as {LOGO} taken from the project.
 * `hidesText`: a field picture that is set replaces the cell's text (the text is the
 * stand-in shown while the project has no logo).
 */
export function cellImage(image: string | undefined, values: TitleValues): { src: string; hidesText: boolean } {
  if (!image) return { src: '', hidesText: false };
  if (!image.startsWith('{')) return { src: image, hidesText: false };
  const src = fillText(image, values);
  return { src, hidesText: !!src };
}

// ---------------------------------------------------------------- built-in templates

type C = Omit<TitleBlockCell, 'id'>;
const cell = (x: number, y: number, w: number, h: number, caption: string, text: string, size: number, extra: Partial<C> = {}): C => ({
  x, y, w, h, caption: caption || undefined, text, size, bold: true, align: 'center', ...extra,
});

function make(id: string, name: string, cells: C[]): TitleBlockTemplate {
  return { id, name, cells: cells.map((c, i) => ({ ...c, id: `${id}-${i}` })) };
}

const R = 7.5; // row height of the 4-row template
const plain = { bold: false, align: 'left' as const };
const label = { bold: true, italic: true, underline: true, align: 'left' as const, border: false };

export const BUILTIN_TEMPLATES: TitleBlockTemplate[] = [
  make('builtin-company-4rows', 'Công ty: logo + khách hàng + chữ ký (4 hàng)', [
    // Signatures: task / name / date / signature.
    ...[['Nhiệm vụ', 'Họ và tên', 'Ngày', 'Chữ ký'],
      ['Thiết kế', '{DESIGNER}', '{DATE}', ''],
      ['Kiểm tra', '{CHECKER}', '{CHECK_DATE}', ''],
      ['Phê duyệt', '{APPROVER}', '{APPROVE_DATE}', '']].flatMap((row, r) =>
      [[0, 17], [17, 42], [59, 33], [92, 21]].map(([x, w], c) =>
        cell(x, r * R, w, R, '', row[c], 2.2, { bold: false, align: c === 0 ? 'left' : 'center' }),
      ),
    ),
    // Customer, then logo + project.
    cell(113, 0, 149, R, '', '', 2.4),
    cell(113, 0, 22, R, '', 'Khách hàng:', 2.4, label),
    cell(134, 0, 127, R, '', '{CUSTOMER}', 2.4, { ...plain, border: false }),
    cell(113, R, 149, 3 * R, '', '', 2.4),
    cell(113, R, 50, 3 * R, '', '{COMPANY}', 3.6, { image: '{LOGO}', border: false }),
    cell(163, R, 15, 3 * R, '', 'Dự án:', 2.6, label),
    cell(178, R, 83, 3 * R, '', '{PROJECT}', 2.6, { ...plain, border: false }),
    // Product, drawing, revision, numbers.
    cell(262, 0, 148, R, '', 'Tên sản phẩm:   {PRODUCT}', 2.2, plain),
    cell(262, R, 148, R, '', 'Bản vẽ:     {SHEET}', 2.4, plain),
    cell(262, 2 * R, 87, R, '', 'Lần sửa đổi:   {REVISION}', 1.9, plain),
    cell(349, 2 * R, 61, R, '', 'Bản vẽ số:   {SHEET_NO}', 1.9, plain),
    cell(262, 3 * R, 87, R, '', 'Ngày sửa đổi:   {REVISION_DATE}', 1.9, plain),
    cell(349, 3 * R, 61, R, '', 'Tổng bản vẽ:   {PAGES}', 1.9, plain),
  ]),
  make('builtin-eplan', 'Mặc định (kiểu EPLAN)', [
    cell(0, 0, 60, 15, 'Sửa đổi', '{REVISION}', 2.4),
    cell(0, 15, 60, 15, 'Ngày / Người sửa', '', 2.4),
    cell(60, 0, 45, 15, 'Ngày', '{DATE}', 2.6),
    cell(60, 15, 45, 15, 'Thiết kế / Kiểm tra', '{DESIGNER} / {CHECKER}', 2.4),
    cell(105, 0, 70, 30, '', 'BẢN VẼ THIẾT KẾ', 3.6),
    cell(175, 0, 125, 30, 'Dự án', '{PROJECT}', 4.8),
    cell(300, 0, 70, 30, 'Nội dung trang', '{SHEET}', 3.2),
    cell(370, 0, 20, 15, '=', '', 2.4),
    cell(370, 15, 20, 15, '+', '', 2.4),
    cell(390, 0, 20, 20, 'Trang', '{PAGE}', 5.6),
    cell(390, 20, 20, 10, '', '{PAGE} / {PAGES}', 2.6, { bold: false, border: false }),
  ]),
  make('builtin-company', 'Công ty có logo + chữ ký', [
    cell(0, 0, 40, 30, '', '', 3, { bold: false }),
    cell(40, 0, 90, 15, '', '{COMPANY}', 3.4),
    cell(40, 15, 90, 15, 'Địa chỉ', '{ADDRESS}', 2.4, { bold: false }),
    cell(130, 0, 22, 10, '', 'Thiết kế', 2.4, { align: 'left' }),
    cell(152, 0, 38, 10, '', '{DESIGNER}', 2.4, { bold: false }),
    cell(190, 0, 20, 10, 'Ký', '', 2.4),
    cell(130, 10, 22, 10, '', 'Kiểm tra', 2.4, { align: 'left' }),
    cell(152, 10, 38, 10, '', '{CHECKER}', 2.4, { bold: false }),
    cell(190, 10, 20, 10, 'Ký', '', 2.4),
    cell(130, 20, 22, 10, '', 'Phê duyệt', 2.4, { align: 'left' }),
    cell(152, 20, 38, 10, '', '{APPROVER}', 2.4, { bold: false }),
    cell(190, 20, 20, 10, 'Ký', '', 2.4),
    cell(210, 0, 100, 15, 'Công trình / Dự án', '{PROJECT}', 3.4),
    cell(210, 15, 100, 15, 'Chủ đầu tư', '{CUSTOMER}', 2.8),
    cell(310, 0, 60, 15, 'Tên bản vẽ', '{SHEET}', 2.8),
    cell(310, 15, 30, 15, 'Số bản vẽ', '{DRAWING_NO}', 2.4),
    cell(340, 15, 30, 15, 'Ngày', '{DATE}', 2.4),
    cell(370, 0, 40, 20, 'Trang', '{PAGE}', 5.6),
    cell(370, 20, 40, 10, '', 'Tổng số trang: {PAGES}', 2.4, { bold: false }),
  ]),
  make('builtin-simple', 'Gọn', [
    cell(0, 0, 200, 30, 'Dự án', '{PROJECT}', 4.8),
    cell(200, 0, 110, 30, 'Nội dung trang', '{SHEET}', 3.2),
    cell(310, 0, 60, 15, 'Thiết kế', '{DESIGNER}', 2.6),
    cell(310, 15, 60, 15, 'Ngày', '{DATE}', 2.6),
    cell(370, 0, 40, 30, 'Trang', '{PAGE} / {PAGES}', 4.4),
  ]),
];

/** Template of projects that never chose one (older projects keep their look). */
export const DEFAULT_TEMPLATE_ID = 'builtin-eplan';
/** Template offered for a new project. */
export const NEW_PROJECT_TEMPLATE_ID = 'builtin-company-4rows';
const DEFAULT_TEMPLATE = BUILTIN_TEMPLATES.find((t) => t.id === DEFAULT_TEMPLATE_ID)!;

/** Every template the project can show, its own copies first. */
type TemplateOwner = Pick<Project, 'titleBlocks' | 'titleBlockId'>;

export function projectTemplates(project: TemplateOwner): TitleBlockTemplate[] {
  const own = project.titleBlocks ?? [];
  return [...own, ...BUILTIN_TEMPLATES.filter((b) => !own.some((t) => t.id === b.id))];
}

export function findTemplate(project: TemplateOwner, id: string | undefined): TitleBlockTemplate | undefined {
  return id ? projectTemplates(project).find((t) => t.id === id) : undefined;
}

/** Template drawn on a page: its own choice, else the project's, else the default. */
export function sheetTemplate(project: TemplateOwner, sheet: SchematicSheet | undefined): TitleBlockTemplate {
  return findTemplate(project, sheet?.titleBlockId) ?? findTemplate(project, project.titleBlockId) ?? DEFAULT_TEMPLATE;
}

export function newCellId(): string {
  return uuid();
}

/** Copy of a template under a new id (cells get new ids too). */
export function cloneTemplate(tpl: TitleBlockTemplate, name: string): TitleBlockTemplate {
  return { id: uuid(), name, cells: tpl.cells.map((c) => ({ ...c, id: uuid() })) };
}

export function isBuiltin(id: string): boolean {
  return BUILTIN_TEMPLATES.some((t) => t.id === id);
}

// ---------------------------------------------------------------- library (all projects)

const LIBRARY_KEY = 'vedien.titleBlockLibrary';

export function loadLibrary(): TitleBlockTemplate[] {
  try {
    const raw = localStorage.getItem(LIBRARY_KEY);
    const list = raw ? (JSON.parse(raw) as TitleBlockTemplate[]) : [];
    return Array.isArray(list) ? list.filter(isTemplate) : [];
  } catch {
    return [];
  }
}

export function saveLibrary(list: TitleBlockTemplate[]): void {
  localStorage.setItem(LIBRARY_KEY, JSON.stringify(list));
}

export function isTemplate(t: unknown): t is TitleBlockTemplate {
  const o = t as TitleBlockTemplate;
  return !!o && typeof o.id === 'string' && typeof o.name === 'string' && Array.isArray(o.cells);
}

/** Download a template as a .json file (to send to colleagues). */
export function downloadTemplate(tpl: TitleBlockTemplate): void {
  const blob = new Blob([JSON.stringify({ kind: 'vedien-title-block', template: tpl }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Khung ten - ${tpl.name}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function readTemplateFile(file: File): Promise<TitleBlockTemplate> {
  const data = JSON.parse(await file.text());
  const tpl = data?.template ?? data;
  if (!isTemplate(tpl)) throw new Error('File không phải mẫu khung tên.');
  return cloneTemplate(tpl, tpl.name);
}
