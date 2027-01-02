import type { LibraryPart, PartConnection } from '../types';
import { invtGraphic } from './invtFronts';

/**
 * Ready-made INVT drives, 3-phase 380 V, up to 55 kW: Goodrive200A, Goodrive20 (compact) and
 * Goodrive270 (fans and pumps). Ratings, sizes and terminals from the maker's catalogues and
 * manuals; where they differ (depth of the holes, height of the steel boxes) the manual.
 */

export type InvtSeries = 'GD200A' | 'GD20' | 'GD270';

/** Front: A … C plastic, D and E with a removable keypad, F sheet steel; the others by series and size. */
export type InvtFig = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | '20S' | '20M' | '20L' | '270S' | '270M' | '270L';

export interface InvtDrive {
  key: string;
  series: InvtSeries;
  order: string;
  /** Motor (kW) and output current (A); GD200A: at constant torque (type G). */
  kw: number;
  amps: number;
  /** The same for fans and pumps (type P), where the drive has two ratings. */
  light?: [number, number];
  fig: InvtFig;
  w: number;
  h: number;
  d: number;
  /** Distances and diameter of the fixing holes. */
  fix: [number, number];
  hole: number;
  /** Distance of the lower holes when it is not that of the upper ones. */
  low?: number;
  /** Brake chopper: built in, an option of the order (-B), or none. */
  brake: 'yes' | 'option' | 'no';
  spec: string;
  description: string;
  group: string;
}

/** Front, width, height, depth, distance of the holes across and down, their diameter, distance of the lower ones. */
type Size = [InvtFig, number, number, number, number, number, number, number?];
type Rating = [number, number, number];

const A: Size = ['A', 126, 186, 155, 115, 175, 5];
const B: Size = ['B', 146, 256, 171, 131, 243.5, 6];
const C: Size = ['C', 170, 320, 199.6, 151, 301, 6];
const D: Size = ['D', 230, 342, 219.4, 210, 311, 6];
const E: Size = ['E', 255, 407, 245.6, 237, 384, 7];
const F: Size = ['F', 270, 557, 332.6, 130, 540, 7];
// Type, then kW, input A, output A at constant torque (G) and for fans and pumps (P),
// smallest brake resistor, kg, housing, group.
const GD200A: [string, Rating, Rating | null, number, number, Size, string][] = [
  ['0R7G', [0.75, 3.4, 2.5], null, 240, 1.8, A, '0,75 … 2,2 kW'],
  ['1R5G', [1.5, 5, 3.7], null, 170, 1.8, A, '0,75 … 2,2 kW'],
  ['2R2G', [2.2, 5.8, 5], null, 130, 1.8, A, '0,75 … 2,2 kW'],
  ['004G/5R5P', [4, 13.5, 9.5], [5.5, 19.5, 14], 80, 3, B, '4 … 5,5 kW'],
  ['5R5G/7R5P', [5.5, 19.5, 14], [7.5, 25, 18.5], 60, 3, B, '4 … 5,5 kW'],
  ['7R5G/011P', [7.5, 25, 18.5], [11, 32, 25], 47, 5, C, '7,5 … 15 kW'],
  ['011G/015P', [11, 32, 25], [15, 40, 32], 31, 5.9, C, '7,5 … 15 kW'],
  ['015G/018P', [15, 40, 32], [18.5, 47, 38], 23, 5.7, C, '7,5 … 15 kW'],
  ['018G/022P', [18.5, 47, 38], [22, 56, 45], 19, 7.6, D, '18,5 … 30 kW'],
  ['022G/030P', [22, 56, 45], [30, 70, 60], 17, 11, E, '18,5 … 30 kW'],
  ['030G/037P', [30, 70, 60], [37, 80, 75], 17, 11, E, '18,5 … 30 kW'],
  // From here on with a brake unit beside the drive.
  ['037G/045P', [37, 80, 75], [45, 94, 92], 0, 23, F, '37 … 55 kW'],
  ['045G/055P', [45, 94, 92], [55, 128, 115], 0, 25, F, '37 … 55 kW'],
  ['055G/075P', [55, 128, 115], [75, 160, 150], 0, 26.5, F, '37 … 55 kW'],
];

const C80: Size = ['20S', 80, 185, 140.5, 60, 175, 5];
const C146: Size = ['20M', 146, 256, 167, 131, 243.5, 6];
const C170: Size = ['20M', 170, 320, 196.3, 151, 303.5, 6];
const C200: Size = ['20M', 200, 340.6, 184.3, 185, 328.6, 6];
const C250: Size = ['20M', 250, 400, 202, 230, 380, 6];
const C282: Size = ['20L', 282, 560, 238, 160, 542, 9, 226];
// Type, kW, input A, output A, kg, housing, group.
const GD20: [string, Rating, number, Size, string][] = [
  ['0R7G', [0.75, 3.4, 2.5], 1, C80, '0,75 … 2,2 kW (gắn được ray DIN)'],
  ['1R5G', [1.5, 5, 4.2], 1, C80, '0,75 … 2,2 kW (gắn được ray DIN)'],
  ['2R2G', [2.2, 5.8, 5.5], 1, C80, '0,75 … 2,2 kW (gắn được ray DIN)'],
  ['004G', [4, 13.5, 9.5], 3.1, C146, '4 … 15 kW'],
  ['5R5G', [5.5, 19.5, 14], 3.1, C146, '4 … 15 kW'],
  ['7R5G', [7.5, 25, 18.5], 5.58, C170, '4 … 15 kW'],
  ['011G', [11, 32, 25], 5.58, C170, '4 … 15 kW'],
  ['015G', [15, 40, 32], 5.83, C170, '4 … 15 kW'],
  ['018G', [18.5, 47, 38], 9, C200, '18,5 … 37 kW'],
  ['022G', [22, 51, 45], 9, C200, '18,5 … 37 kW'],
  ['030G', [30, 70, 60], 15.5, C250, '18,5 … 37 kW'],
  ['037G', [37, 80, 75], 15.5, C250, '18,5 … 37 kW'],
  ['045G', [45, 98, 92], 25, C282, '45 … 55 kW'],
  ['055G', [55, 128, 115], 25, C282, '45 … 55 kW'],
];

const P231: Size = ['270S', 89, 231, 193, 70, 221, 5];
const P259: Size = ['270S', 89, 259, 212, 70, 248, 6];
const P280: Size = ['270M', 145, 280, 207, 130, 268, 6];
const P320: Size = ['270M', 169, 320, 214, 154, 308, 6];
const P341: Size = ['270M', 200, 341, 213, 185, 328.5, 6];
const P400: Size = ['270M', 250, 400, 228, 230, 380, 6];
const P560: Size = ['270L', 282, 560, 264, 160, 542, 9, 226];
// Type, kW, input A, output A, input A with the DC reactor (-L1), housing, group.
const GD270: [string, Rating, number, Size, string][] = [
  ['1R5', [1.5, 5, 3.7], 0, P231, '1,5 … 7,5 kW'],
  ['2R2', [2.2, 6, 5], 0, P231, '1,5 … 7,5 kW'],
  ['004', [4, 15, 9.5], 0, P231, '1,5 … 7,5 kW'],
  ['5R5', [5.5, 20, 13], 0, P259, '1,5 … 7,5 kW'],
  ['7R5', [7.5, 27, 17], 0, P259, '1,5 … 7,5 kW'],
  ['011', [11, 35, 25], 0, P280, '11 … 22 kW'],
  ['015', [15, 44, 32], 0, P280, '11 … 22 kW'],
  ['018', [18.5, 46, 38], 0, P320, '11 … 22 kW'],
  ['022', [22, 54, 45], 0, P320, '11 … 22 kW'],
  ['030', [30, 75, 60], 56, P341, '30 … 55 kW'],
  ['037', [37, 90, 75], 69, P341, '30 … 55 kW'],
  ['045', [45, 108, 92], 101, P400, '30 … 55 kW'],
  ['055', [55, 142, 115], 117, P560, '30 … 55 kW'],
];

const comma = (v: number) => String(v).replace('.', ',');

function drive(series: InvtSeries, type: string, [kw, , amps]: Rating, size: Size, group: string, brake: InvtDrive['brake'], facts: (string | false | null)[], light?: Rating | null): InvtDrive {
  const [fig, w, h, d, across, down, hole, low] = size;
  const order = `${series}-${type}-4`;
  return {
    key: `INVT.${order}`,
    series,
    order,
    kw,
    amps,
    ...(light ? { light: [light[0], light[2]] as [number, number] } : {}),
    fig,
    w,
    h,
    d,
    fix: [across, down],
    hole,
    ...(low ? { low } : {}),
    brake,
    spec: `${kw}kW ${amps}A`,
    description: [
      `Biến tần Goodrive${series.slice(2)} ${comma(kw)}kW ${comma(amps)}A`,
      ...facts,
      `lỗ bắt ${comma(across)}${low ? ` (dưới ${low})` : ''}×${comma(down)}mm Ø${hole}`,
    ]
      .filter(Boolean)
      .join(', '),
    group,
  };
}

export const INVT_DRIVES: readonly InvtDrive[] = [
  ...GD200A.map(([type, g, p, brake, kg, size, group]) =>
    drive('GD200A', type, g, size, group, brake ? 'yes' : 'no', [
      `tải nặng G (quá tải 150% 1 phút), dòng vào ${comma(g[1])}A`,
      p && `tải bơm/quạt P ${comma(p[0])}kW ${comma(p[2])}A (120% 1 phút), dòng vào ${comma(p[1])}A`,
      '3 pha 380V',
      brake ? `điện trở xả ≥ ${brake}Ω` : 'xả qua bộ hãm ngoài',
      g[0] >= 7.5 && 'nguồn phụ 220V A1-A2 là tuỳ chọn',
      'IP20',
      `${comma(kg)}kg`,
    ], p),
  ),
  ...GD20.map(([type, g, kg, size, group]) =>
    drive('GD20', type, g, size, group, g[0] <= 37 ? 'yes' : 'option', [
      `quá tải 150% 1 phút, dòng vào ${comma(g[1])}A`,
      '3 pha 380V',
      g[0] <= 37 ? 'có sẵn bộ hãm' : 'bộ hãm trong là tuỳ chọn (đuôi -B)',
      g[0] <= 2.2 && 'bắt vít hoặc gắn ray DIN 35mm',
      'IP20',
      `${comma(kg)}kg`,
    ]),
  ),
  ...GD270.map(([type, g, reactor, size, group]) =>
    drive('GD270', type, g, size, group, 'no', [
      'dùng cho bơm/quạt (quá tải 110% 1 phút)',
      `dòng vào ${comma(g[1])}A${reactor ? ` (${reactor}A khi có cuộn kháng DC -L1)` : ''}`,
      '3 pha 380V',
      'không có bộ hãm trong',
      'IP20',
    ]),
  ),
];

const byKey = new Map(INVT_DRIVES.map((d) => [d.key, d]));

/** The INVT drive a part key stands for. */
export function invtDrive(key: string | undefined): InvtDrive | undefined {
  return key ? byKey.get(key) : undefined;
}

type Points = [string, string][];
// Control terminals with the functions they have as delivered.
const TOP_200A: Points = [
  ['S1', 'Chạy thuận'],
  ['S2', 'Chạy nhấp thuận (JOG)'],
  ['S3', 'Xoá lỗi'],
  ...['S4', 'S5', 'S6', 'S7', 'S8'].map((s): [string, string] => [s, 'Ngõ vào số - chưa gán']),
  ['HDI', 'Ngõ vào xung tốc độ cao'],
  ['COM', 'Chung +24V'],
  ['+24V', 'Nguồn 24V'],
  ['PW', 'Chung ngõ vào số (nối sẵn +24V)'],
  ['+10V', '+10V cho biến trở'],
  ['AI2', 'Đặt tần số 0-10V / 0-20mA'],
  ['AI3', 'Đặt tần số -10…+10V'],
  ['GND', 'Chung analog'],
];
const RELAYS: Points = [
  ['RO1A', 'Rơ le 1 NO - đang chạy'],
  ['RO1B', 'Rơ le 1 NC'],
  ['RO1C', 'Rơ le 1 chung'],
  ['RO2A', 'Rơ le 2 NO - báo lỗi'],
  ['RO2B', 'Rơ le 2 NC'],
  ['RO2C', 'Rơ le 2 chung'],
];
const BOTTOM_200A: Points = [
  ...RELAYS,
  ['Y1', 'Ngõ ra transistor'],
  ['HDO', 'Ngõ ra xung - tần số'],
  ['CME', 'Chung ngõ ra transistor'],
  ['AO1', 'Ngõ ra analog - tần số'],
  ['AO2', 'Ngõ ra analog - tần số'],
  ['485+', 'RS-485'],
  ['485-', 'RS-485'],
];

const TOP_20: Points = [...TOP_200A.slice(0, 3), ['S4', 'Ngõ vào số - chưa gán'], ...TOP_200A.slice(8)];
const BOTTOM_20: Points = [
  ...RELAYS,
  ['Y1', 'Ngõ ra transistor'],
  ['AO1', 'Ngõ ra analog - tần số'],
  ['AO2', 'Ngõ ra analog - tần số'],
  ['485+', 'RS-485'],
  ['485-', 'RS-485'],
];
const TOP_270: Points = [
  ...TOP_200A.slice(0, 3),
  ['S4', 'Ngõ vào số, hoặc ngõ ra Y1 (cầu nối J10)'],
  ['HDIA', 'Ngõ vào xung tốc độ cao'],
  ['COM', 'Chung +24V'],
  ['+24V', 'Nguồn 24V'],
  ['PW', 'Chung ngõ vào số'],
  ['+10V', '+10V cho biến trở'],
  ['AI1', 'Đặt tần số 0-10V / 0-20mA'],
  ['AI2', 'Ngõ vào analog -10…+10V'],
  ['GND', 'Chung analog'],
];
const BOTTOM_270: Points = [
  ...RELAYS,
  ['AO0', 'Ngõ ra analog'],
  ['AO1', 'Ngõ ra analog'],
  ['485+', 'RS-485'],
  ['485-', 'RS-485'],
];

interface SeriesInfo {
  name: string;
  /** Diagram symbol of the control terminals. */
  control: string;
  datasheet: string;
  top: Points;
  bottom: Points;
}
export const INVT_SERIES: Record<InvtSeries, SeriesInfo> = {
  GD200A: {
    name: 'Goodrive200A',
    control: 'vfd_gd200a',
    datasheet: 'https://invt.com/uploads/file1/20240827/GD200A%20Series%20VFD%20Catalog(EN)-V3.0.pdf',
    top: TOP_200A,
    bottom: BOTTOM_200A,
  },
  GD20: {
    name: 'Goodrive20',
    control: 'vfd_gd20',
    datasheet: 'https://www.invt.com/uploads/file1/20250902/GD20%20VFD%20Manual_V2.1.pdf',
    top: TOP_20,
    bottom: BOTTOM_20,
  },
  GD270: {
    name: 'Goodrive270',
    control: 'vfd_gd270',
    datasheet: 'https://www.invt.com/uploads/file1/20260805/GD270_Catalog_EN_V3.0.pdf',
    top: TOP_270,
    bottom: BOTTOM_270,
  },
};

/** Terminals of the DC link and the brake, as printed on the drive. */
function dcLink(d: InvtDrive): Points {
  if (d.series === 'GD270') return [['(+)', 'DC+ / bộ hãm ngoài'], ['(-)', 'DC- / bộ hãm ngoài'], ['PB', 'Để dành, không dùng']];
  // The smallest GD20 have no (-).
  if (d.fig === '20S') return [['(+)', 'Điện trở xả'], ['PB', 'Điện trở xả']];
  if (d.brake === 'option') return [['(+)', 'DC+ / điện trở xả'], ['PB', 'Điện trở xả (chỉ loại -B)'], ['(-)', 'DC- / bộ hãm ngoài']];
  if (d.brake === 'yes') return [['(+)', 'DC+ / điện trở xả'], ['PB', 'Điện trở xả'], ['(-)', 'DC-']];
  return [['P1', 'Cuộn kháng DC'], ['(+)', 'DC+ / cuộn kháng, bộ hãm'], ['(-)', 'DC- / bộ hãm']];
}

function connections(d: InvtDrive): PartConnection[] {
  const { top, bottom } = INVT_SERIES[d.series];
  const row = (group: string, side: 'top' | 'bottom', points: Points): PartConnection[] => points.map(([designation, text]) => ({ designation, text, group, side }));
  return [
    ...row('Động lực', 'top', [['R', 'Nguồn L1'], ['S', 'Nguồn L2'], ['T', 'Nguồn L3']]),
    ...row('Động lực', 'bottom', [['U', 'Động cơ U'], ['V', 'Động cơ V'], ['W', 'Động cơ W'], ['PE', 'Nối đất'], ...dcLink(d)]),
    ...row('Điều khiển', 'top', top),
    ...row('Điều khiển', 'bottom', bottom),
  ];
}

const toPart = (d: InvtDrive): LibraryPart => ({
  key: d.key,
  manufacturer: 'INVT',
  manufacturerCode: 'INVT',
  orderNr: d.order,
  typeNr: INVT_SERIES[d.series].name,
  description: d.description,
  series: INVT_SERIES[d.series].name,
  widthMm: d.w,
  heightMm: d.h,
  depthMm: d.d,
  codeLetter: 'T',
  deviceType: 'vfd',
  connections: connections(d),
  datasheet: INVT_SERIES[d.series].datasheet,
  source: 'Có sẵn trong app',
  graphic: invtGraphic(d),
});

let parts: LibraryPart[] | null = null;
/** The ready-made parts, built the first time they are asked for. */
export function invtParts(): LibraryPart[] {
  parts ??= INVT_DRIVES.map(toPart);
  return parts;
}
