// EPLAN window macro (.ema) import. A macro is plain XML: every device function (O17)
// gives its tag, connection point designations, its EPLAN symbol and where it sits (mm,
// y up). The drawings of EPLAN's symbols live in its protected symbol libraries, so each
// function becomes the matching symbol of this app: by its EPLAN symbol number when that
// one is known, otherwise by its connection point designations and letter code.
// O37 is EPLAN's macro box (the outline of the macro itself), not part of the drawing.
import { SYMBOL_BY_TYPE, SYMBOL_GRID as G } from '../data/symbolLibrary';
import { PX_PER_MM } from '../components/SheetFrame';
import type { SymbolInstance } from '../types';

type NewSymbol = Omit<SymbolInstance, 'id'>;

/** EPLAN page height (A3 landscape, mm): macro y counts up from the bottom edge. */
const PAGE_H_MM = 297;

/**
 * EPLAN symbols ("library:number", the number as a function stores it in A1262) and the
 * app symbol drawn for them; checked against how EPLAN P8 draws them.
 */
const KNOWN_SYMBOLS: Record<string, string> = {
  'IEC_symbol:46': 'lamp',
  'IEC_symbol:92': 'voltmeter',
  'IEC_symbol:93': 'ammeter',
  'IEC_symbol:1267': 'hour_meter',
  'IEC_symbol:1223': 'flow_switch_no',
  'IEC_symbol:1159': 'thermal_switch_nc',
  'IEC_symbol:1156': 'surge_arrester_3p',
  'IEC_symbol:1157': 'surge_arrester_4p',
};

interface EplanFunction {
  tag: string;
  letter: string;
  xMm: number;
  yMm: number;
  rotation: number;
  designations: string[];
  points: number;
  /** "IEC_symbol:1157": its symbol library and number. */
  symbol: string;
}

export interface EmaImportResult {
  symbols: NewSymbol[];
  /** One line per device: "-S1 → Nút nhấn NO (chạy)". */
  report: string[];
}

const num = (v: string | null | undefined) => (v == null || v === '' ? NaN : Number(v));

function xy(v: string | null | undefined): [number, number] | null {
  const [a, b] = (v ?? '').split('/').map(Number);
  return Number.isFinite(a) && Number.isFinite(b) ? [a, b] : null;
}

const child = (el: Element, name: string) => [...el.children].find((c) => c.tagName === name);

/** Position (mm) and rotation (deg, clockwise on screen) of a placed EPLAN object. */
function placement(el: Element): { x: number; y: number; rotation: number } | null {
  const pos = child(el, 'S40x1201');
  const p = xy(pos?.getAttribute('A762'));
  if (!pos || !p) return null;
  const m = child(pos, 'S39x761');
  const cos = num(m?.getAttribute('A751'));
  const sin = num(m?.getAttribute('A752'));
  const deg = Number.isFinite(cos) && Number.isFinite(sin) ? (Math.atan2(sin, cos) * 180) / Math.PI : 0;
  // EPLAN turns counter-clockwise with y up; on screen (y down) that is clockwise negative.
  const rotation = (((Math.round(-deg / 90) * 90) % 360) + 360) % 360;
  return { x: p[0], y: p[1], rotation };
}

function readFunction(el: Element, libs: Map<string, string>): EplanFunction | null {
  const at = placement(el);
  if (!at) return null;
  const id = child(el, 'P144') ?? child(el, 'P150');
  const letter = id?.getAttribute('P20013') ?? '';
  const counter = id?.getAttribute('P20014') ?? '';
  const designations = (el.getAttribute('A185') ?? '').split(';').map((d) => d.trim());
  const points = num(el.getAttribute('A192'));
  return {
    tag: letter || counter ? `-${letter}${counter}` : '',
    letter: letter.toUpperCase(),
    xMm: at.x,
    yMm: at.y,
    rotation: at.rotation,
    designations,
    points: Number.isFinite(points) && points > 0 ? points : designations.length,
    symbol: `${libs.get(el.getAttribute('A1261') ?? '') ?? '?'}:${el.getAttribute('A1262') ?? ''}`,
  };
}

/** The app symbol for an EPLAN function, or null when it is a device with many points. */
function symbolTypeFor(f: EplanFunction): string | null {
  const known = KNOWN_SYMBOLS[f.symbol];
  if (known) return known;
  const d = f.designations.filter(Boolean).map((s) => s.toUpperCase());
  if (f.points > 2 || d.length > 2) return null;
  const pair = d.join(';');
  if (pair === 'A1;A2') return 'contactor_coil';
  if (pair === '95;96') return 'thermal_nc';
  if (pair === 'X1;X2' || f.letter === 'H') return 'lamp';
  if (f.letter === 'X' && f.points <= 2) return 'terminal';
  if (d.length === 2 && /^\d+$/.test(d[0]) && /^\d+$/.test(d[1])) {
    // IEC contact numbering: last digit 3/4 = normally open, 1/2 = normally closed.
    const no = /[34]$/.test(d[0]);
    if (f.letter === 'S') return no ? 'push_button_no' : 'push_button_nc';
    return no ? 'contactor_no' : 'contactor_nc';
  }
  if (f.points === 2) return f.letter === 'S' ? 'push_button_no' : 'contactor_no';
  return null;
}

const snap = (px: number) => Math.round(px / G) * G;
const toX = (mm: number) => snap(mm * PX_PER_MM);
const toY = (mm: number) => snap((PAGE_H_MM - mm) * PX_PER_MM);

export function importEma(xml: string): EmaImportResult {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('File không phải XML hợp lệ.');
  const root = doc.documentElement;
  if (root.tagName !== 'EplanPxfRoot') throw new Error('Không phải file macro EPLAN (.ema).');
  // A macro may hold several variants (alternatives of the same circuit): take the first.
  const variant = root.querySelector('MacroVariant');
  if (!variant) throw new Error('Macro không có nội dung (MacroVariant).');

  const devices: NewSymbol[] = [];
  const report: string[] = [];
  // Symbol libraries the macro's functions refer to by number (A1261 → "IEC_symbol").
  const libs = new Map([...variant.getElementsByTagName('ESymLib')].map((l) => [l.getAttribute('ID') ?? '', l.getAttribute('Name') ?? '']));

  for (const el of variant.getElementsByTagName('O17')) {
    const f = readFunction(el, libs);
    if (!f) continue;
    const type = symbolTypeFor(f);
    if (type) {
      const def = SYMBOL_BY_TYPE[type];
      const ref = def.pins[0];
      const x = toX(f.xMm) - ref.x;
      const y = toY(f.yMm) - ref.y;
      const libLabels = def.pins.map((p) => (p.label ?? '').toUpperCase());
      const own = f.designations.slice(0, def.pins.length);
      const differs = own.some((d, i) => d && d.toUpperCase() !== libLabels[i]);
      let spec = '';
      if (type === 'terminal') spec = f.designations.find(Boolean) ?? '';
      const sym: NewSymbol = {
        type,
        x,
        y,
        rotation: f.rotation,
        tag: f.tag || def.defaultTag || '',
        spec,
        ...(differs && type !== 'terminal' ? { pinLabels: own.map((d, i) => d || (def.pins[i].label ?? '')) } : {}),
      };
      devices.push(sym);
      report.push(`${sym.tag || '(không tên)'} → ${def.label}`);
      continue;
    }
    // A device with many connection points: a black box with its points along the top edge.
    const n = Math.max(1, f.points);
    const bx = toX(f.xMm);
    const by = toY(f.yMm);
    const width = Math.max(3, n + 1) * G;
    const height = 3 * G;
    const box: NewSymbol = { type: 'black_box_free', x: bx, y: by, rotation: 0, tag: f.tag, spec: '', width, height };
    devices.push(box);
    for (let i = 0; i < n; i++) {
      devices.push({
        type: 'devpoint_u',
        x: bx + (i + 1) * G - G / 2,
        y: by,
        rotation: 0,
        tag: f.tag,
        spec: f.designations[i] || String(i + 1),
      });
    }
    report.push(`${f.tag || '(không tên)'} → Hộp đen ${n} chân`);
  }

  return { symbols: devices, report };
}
