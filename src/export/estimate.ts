import type { Project } from '../types';
import { computeBom } from '../bom';
import { computeAccessories } from '../accessories';

/**
 * Bill of quantities in the shape of the estimate ("Tiên lượng") sheet:
 * STT | MSCV | Tên công việc | ĐV tính | Diễn giải khối lượng | Khối lượng | Đơn giá | Thành tiền | Ghi chú.
 * Prices are left empty for the estimator; quantities keep their formula.
 */

export interface EstimateItem {
  section: string;
  name: string;
  unit: string;
  qty: number;
  /** Excel formula of the quantity ("=18*1.5*1.1"), when it is counted. */
  formula?: string;
  calc?: string;
  note?: string;
}

export const SECTION_DEVICES = 'Phần thiết bị điện:';
export const SECTION_ACCESSORIES = 'Phần vật tư phụ, dây và cáp:';

export function estimateItems(project: Project): EstimateItem[] {
  const items: EstimateItem[] = computeBom(project).map((r) => ({
    section: SECTION_DEVICES,
    name: [r.type, r.spec].filter(Boolean).join(', '),
    unit: r.unit ?? 'cái',
    qty: r.qty,
    note: [r.tag, r.manufacturer, r.orderNr].filter(Boolean).join(' | ') || undefined,
  }));
  for (const a of computeAccessories(project)) {
    items.push({ section: SECTION_ACCESSORIES, name: a.name, unit: a.unit, qty: a.qty, formula: a.formula, calc: a.calc, note: a.note });
  }
  return items;
}

/** Rows (array of arrays) of the "Tiên lượng" sheet; formulas start with "=". */
export function estimateSheetRows(project: Project): (string | number)[][] {
  const title = (project.name || '').toUpperCase();
  const rows: (string | number)[][] = [
    ['BẢNG TIÊN LƯỢNG VẬT TƯ THIẾT BỊ'],
    [title ? `Công trình: ${title}` : ''],
    [],
    ['STT', 'MSCV', 'Tên công việc', 'ĐV tính', 'Diễn giải khối lượng', 'Khối lượng', 'Đơn giá', 'Thành tiền', 'Ghi chú'],
    ['', 'HM', title || 'HẠNG MỤC', '', '', '', '', '', ''],
  ];
  const first = rows.length + 1; // Excel row of the first item block
  let section = '';
  let n = 0;
  for (const it of estimateItems(project)) {
    if (it.section !== section) {
      section = it.section;
      rows.push(['', '#', section, '', '', '', '', '', '']);
    }
    n += 1;
    const r = rows.length + 1;
    rows.push([n, 'TT', it.name, it.unit, it.calc ?? '', it.formula ? `=ROUNDUP(ROUND(${it.formula.slice(1)},6),0)` : it.qty, '', `=F${r}*G${r}`, it.note ?? '']);
  }
  const last = rows.length;
  rows.push(['', 'THM', 'CỘNG HẠNG MỤC', '', '', '', '', last >= first ? `=SUMIF(A${first}:A${last},">0",H${first}:H${last})` : 0, '']);
  return rows;
}

/** Input file for the company estimate tool (du-toan-tu-dong-hoa): prices to fill in. */
export function estimateJson(project: Project): string {
  const name = (project.name || '').toUpperCase();
  const now = new Date();
  return JSON.stringify(
    {
      cong_trinh: name,
      dia_diem: project.titleInfo?.CUSTOMER ?? '',
      thang: now.getMonth() + 1,
      nam: now.getFullYear(),
      hang_muc: name,
      phan_mac_dinh: SECTION_DEVICES,
      items: estimateItems(project).map((it) => ({
        name: it.name,
        unit: it.unit,
        // The estimate tool keeps only + - * / ( ) formulas: give the rounded number.
        qty: it.qty,
        price: 0,
        section: it.section,
      })),
    },
    null,
    2,
  );
}
