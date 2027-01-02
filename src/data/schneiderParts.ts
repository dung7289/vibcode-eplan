import type { LibraryPart, PartConnection } from '../types';
import { schneiderGraphic } from './schneiderFronts';

/**
 * Ready-made Schneider Electric drives, 3-phase 380-480 V: Altivar Process ATV630 (IP21) and Easy
 * Altivar ATV610 (IP20) up to 160 kW, Altivar 212 (ATV212H, IP20) up to 75 kW, where the series ends.
 * Ratings, sizes and terminals from the maker's installation manuals and catalogues; currents at 380 V.
 */

export type SchneiderSeries = 'ATV630' | 'ATV610' | 'ATV212';

/** Front: 1 … 6 by the size of the housing. */
export type SchneiderFig = '630-1' | '630-2' | '630-3' | '630-4' | '630-5' | '630-6' | '610-1' | '610-2' | '610-3' | '610-4' | '610-5' | '610-6' | '212-1' | '212-2' | '212-3' | '212-4' | '212-5';

export interface SchneiderDrive {
  key: string;
  series: SchneiderSeries;
  order: string;
  /** Motor (kW) and output current (A) for fans and pumps (110 % for 1 min). */
  kw: number;
  amps: number;
  /** The same for heavy duty (150 % for 1 min), where the drive has two ratings. */
  heavy?: [number, number];
  fig: SchneiderFig;
  w: number;
  h: number;
  d: number;
  /** Distances and diameter of the fixing holes; the maker gives none for the ATV610. */
  fix?: [number, number];
  hole?: number;
  /** Distance of the upper holes from the top edge. */
  top?: number;
  spec: string;
  description: string;
  group: string;
}

/** Front, width, height, depth; then distance of the holes across and down, their diameter, distance from the top. */
type Size = [SchneiderFig, number, number, number, number?, number?, number?, number?];

const SMALL = '0,75 … 7,5 kW';
const MID = '11 … 22 kW';
const LARGE = '30 … 90 kW';
const HUGE = '110 … 160 kW';

const P1: Size = ['630-1', 144, 350, 203, 102, 263, 6];
const P2: Size = ['630-2', 171, 409, 233, 125, 324, 6];
const P3: Size = ['630-3', 211, 545.9, 232, 168, 460, 6];
const P4: Size = ['630-4', 226, 673, 271, 174, 570, 7];
const P5: Size = ['630-5', 290, 922, 322.5, 220, 718, 9];
const P6: Size = ['630-6', 320, 852, 390, 255, 820, 11.5];
// Code, kW, input A, output A, kW and A at heavy duty, kg, housing, group.
type Process = [string, number, number, number, number, number, number, Size, string];
const ATV630: Process[] = [
  ['U07', 0.75, 1.5, 2.2, 0.37, 1.5, 4.5, P1, SMALL],
  ['U15', 1.5, 3, 4, 0.75, 2.2, 4.5, P1, SMALL],
  ['U22', 2.2, 4.3, 5.6, 1.5, 4, 4.5, P1, SMALL],
  ['U30', 3, 5.8, 7.2, 2.2, 5.6, 4.6, P1, SMALL],
  ['U40', 4, 7.6, 9.3, 3, 7.2, 4.6, P1, SMALL],
  ['U55', 5.5, 10.4, 12.7, 4, 9.3, 4.7, P1, SMALL],
  ['U75', 7.5, 13.8, 16.5, 5.5, 12.7, 7.7, P2, SMALL],
  ['D11', 11, 19.8, 23.5, 7.5, 16.5, 7.7, P2, MID],
  ['D15', 15, 27, 31.7, 11, 23.5, 13.6, P3, MID],
  ['D18', 18.5, 33.4, 39.2, 15, 31.7, 14.2, P3, MID],
  ['D22', 22, 39.6, 46.3, 18.5, 39.2, 14.3, P3, MID],
  ['D30', 30, 53.3, 61.5, 22, 46.3, 28, P4, LARGE],
  ['D37', 37, 66.2, 74.5, 30, 61.5, 28.2, P4, LARGE],
  ['D45', 45, 79.8, 88, 37, 74.5, 28.7, P4, LARGE],
  ['D55', 55, 97.2, 106, 45, 88, 56.5, P5, LARGE],
  ['D75', 75, 131.3, 145, 55, 106, 58, P5, LARGE],
  ['D90', 90, 156.2, 173, 75, 145, 58.5, P5, LARGE],
  ['C11', 110, 201, 211, 90, 173, 82, P6, HUGE],
  ['C13', 132, 237, 250, 110, 211, 82, P6, HUGE],
  ['C16', 160, 284, 302, 132, 250, 82, P6, HUGE],
];

const E1: Size = ['610-1', 145, 297, 203];
const E2: Size = ['610-2', 171, 360, 233];
const E3: Size = ['610-3', 211, 495, 232];
const E4: Size = ['610-4', 226, 613, 271];
const E5: Size = ['610-5', 290, 762, 323];
const E6: Size = ['610-6', 300, 850, 375];
const ATV610: Process[] = [
  ['U07', 0.75, 3.1, 2.2, 0.37, 1.5, 3.1, E1, SMALL],
  ['U15', 1.5, 5.7, 4, 0.75, 2.2, 3.1, E1, SMALL],
  ['U22', 2.2, 7.8, 5.6, 1.5, 4, 3.1, E1, SMALL],
  ['U30', 3, 10.1, 7.2, 2.2, 5.6, 3.1, E1, SMALL],
  ['U40', 4, 8.8, 9.3, 3, 7.2, 4, E1, SMALL],
  ['U55', 5.5, 11.6, 12.7, 4, 9.3, 4.6, E1, SMALL],
  ['U75', 7.5, 14.7, 15.8, 5.5, 12.7, 4.6, E1, SMALL],
  ['D11', 11, 22, 23.5, 7.5, 16.5, 7.7, E2, MID],
  ['D15', 15, 29.4, 31.7, 11, 23.5, 7.7, E2, MID],
  ['D18', 18.5, 37.2, 39.2, 15, 31.7, 13.5, E3, MID],
  ['D22', 22, 41.9, 46.3, 18.5, 39.2, 13.5, E3, MID],
  ['D30', 30, 62.5, 61.5, 22, 46.3, 25.5, E4, LARGE],
  ['D37', 37, 76.6, 74.5, 30, 59.6, 25.5, E4, LARGE],
  ['D45', 45, 92.9, 88, 37, 74.5, 25.5, E4, LARGE],
  ['D55', 55, 111.5, 120, 45, 88, 53, E5, LARGE],
  ['D75', 75, 147.9, 145, 55, 106, 53, E5, LARGE],
  ['D90', 90, 177.8, 173, 75, 145, 53, E5, LARGE],
  ['C11', 110, 201, 211, 90, 173, 85.5, E6, HUGE],
  ['C13', 132, 237, 250, 110, 211, 85.5, E6, HUGE],
  ['C16', 160, 284, 302, 132, 250, 85.5, E6, HUGE],
];

const H1: Size = ['212-1', 107, 143, 150, 93, 121.5, 5, 5];
const H2: Size = ['212-1', 142, 184, 150, 126, 157, 5, 6.5];
const H3: Size = ['212-2', 180, 232, 170, 160, 210, 5, 5];
const H4: Size = ['212-3', 245, 329.5, 190, 225, 295, 6, 7];
const H5: Size = ['212-4', 240, 420, 214, 206, 403, 6, 10];
const H6: Size = ['212-4', 240, 550, 244, 206, 529, 6, 10];
const H7: Size = ['212-5', 320, 630, 290, 280, 604.5, 9, 10];
// Code, kW, input A, output A, kg, housing, group. The 22 kW comes in two housings (S: the smaller one).
const ATV212: [string, number, number, number, number, Size, string][] = [
  ['H075N4', 0.75, 1.7, 2.2, 2, H1, SMALL],
  ['HU15N4', 1.5, 3.2, 3.7, 2, H1, SMALL],
  ['HU22N4', 2.2, 4.6, 5.1, 2, H1, SMALL],
  ['HU30N4', 3, 6.2, 7.2, 3.35, H2, SMALL],
  ['HU40N4', 4, 8.1, 9.1, 3.35, H2, SMALL],
  ['HU55N4', 5.5, 10.9, 12, 3.35, H2, SMALL],
  ['HU75N4', 7.5, 14.7, 16, 6.1, H3, SMALL],
  ['HD11N4', 11, 21.1, 22.5, 6.1, H3, MID],
  ['HD15N4', 15, 28.5, 30.5, 11.5, H4, MID],
  ['HD18N4', 18.5, 34.8, 37, 11.5, H4, MID],
  ['HD22N4S', 22, 41.1, 43.5, 11.5, H4, MID],
  ['HD22N4', 22, 41.6, 43.5, 26.4, H5, MID],
  ['HD30N4', 30, 56.7, 58.5, 26.4, H5, '30 … 75 kW'],
  ['HD37N4', 37, 68.9, 79, 23.5, H6, '30 … 75 kW'],
  ['HD45N4', 45, 83.8, 94, 23.5, H6, '30 … 75 kW'],
  ['HD55N4', 55, 102.7, 116, 39.7, H7, '30 … 75 kW'],
  ['HD75N4', 75, 141.8, 160, 39.7, H7, '30 … 75 kW'],
];

const comma = (v: number) => String(v).replace('.', ',');

function drive(series: SchneiderSeries, order: string, name: string, kw: number, amps: number, size: Size, group: string, facts: string[], heavy?: [number, number]): SchneiderDrive {
  const [fig, w, h, d, across, down, hole, top] = size;
  const fixed = across !== undefined && down !== undefined;
  return {
    key: `SE.${order}`,
    series,
    order,
    kw,
    amps,
    ...(heavy ? { heavy } : {}),
    fig,
    w,
    h,
    d,
    ...(fixed ? { fix: [across, down] as [number, number], hole } : {}),
    ...(top ? { top } : {}),
    spec: `${kw}kW ${amps}A`,
    description: [`Biến tần ${name} ${comma(kw)}kW ${comma(amps)}A`, ...facts, ...(fixed ? [`lỗ bắt ${comma(across)}×${comma(down)}mm Ø${comma(hole!)}`] : [])].join(', '),
    group,
  };
}

const process = (series: 'ATV630' | 'ATV610', name: string, volts: string, rating: (kw: number) => string) => ([code, kw, input, amps, hkw, hamps, kg, size, group]: Process) =>
  drive(series, `${series}${code}N4`, name, kw, amps, size, group, [
    'tải thường ND (quá tải 110% 1 phút)',
    `tải nặng HD ${comma(hkw)}kW ${comma(hamps)}A (150% 1 phút)`,
    `dòng vào ${comma(input)}A ở 380V`,
    `3 pha ${volts}`,
    'không có bộ hãm',
    rating(kw),
    `${comma(kg)}kg`,
  ], [hkw, hamps]);

export const SCHNEIDER_DRIVES: readonly SchneiderDrive[] = [
  ...ATV630.map(process('ATV630', 'Altivar Process ATV630', '380-480V', (kw) => (kw < 110 ? 'IP21' : 'IP21 phía trên, IP00 phía dưới'))),
  ...ATV610.map(process('ATV610', 'Easy Altivar ATV610', '380-460V', (kw) => (kw < 110 ? 'IP20' : 'IP00'))),
  ...ATV212.map(([code, kw, input, amps, kg, size, group]) =>
    drive('ATV212', `ATV212${code}`, 'Altivar 212 HVAC', kw, amps, size, group, [
      'dùng cho bơm/quạt (quá tải 110% 1 phút)',
      `dòng vào ${comma(input)}A ở 380V`,
      '3 pha 380-480V',
      'không có bộ hãm',
      'IP20',
      `${comma(kg)}kg`,
    ]),
  ),
];

const byKey = new Map(SCHNEIDER_DRIVES.map((d) => [d.key, d]));

/** The Schneider drive a part key stands for. */
export function schneiderDrive(key: string | undefined): SchneiderDrive | undefined {
  return key ? byKey.get(key) : undefined;
}

type Points = [string, string][];
// Control terminals with the functions they have as delivered.
const DIGITAL: Points = [
  ['DI1', 'Chạy / dừng'],
  ['DI2', 'Xoá lỗi'],
  ['DI3', 'Ngõ vào số - chưa gán'],
  ['DI4', 'Ngõ vào số - chưa gán'],
  ['DI5', 'Ngõ vào số / xung - chưa gán'],
  ['DI6', 'Ngõ vào số / xung - chưa gán'],
];
const SUPPLY: Points = [['P24', 'Nguồn 24V ngoài cấp vào'], ['0V', '0V của nguồn 24V ngoài']];
const TOP_630: Points = [
  ...SUPPLY,
  ...DIGITAL,
  ['24V', 'Nguồn 24V cho ngõ vào số và STO'],
  ['STOA', 'Dừng an toàn STO, kênh A (nối sẵn 24V)'],
  ['STOB', 'Dừng an toàn STO, kênh B (nối sẵn 24V)'],
  ['10V', '+10V cho biến trở'],
  ['AI1', 'Đặt tần số 0-10V'],
  ['AI2', 'Ngõ vào analog, PT100/PTC - chưa gán'],
  ['AI3', 'Ngõ vào analog, PT100/PTC - chưa gán'],
  ['COM', 'Chung analog (hai chân)'],
];
const TOP_610: Points = [
  ...SUPPLY,
  ...DIGITAL.slice(0, 4),
  ['DI5', 'Ngõ vào số - chưa gán'],
  ['DI6', 'Ngõ vào số - chưa gán'],
  ['+24', 'Nguồn 24V cho ngõ vào số'],
  ['10V', '+10V cho biến trở'],
  ['AI1', 'Đặt tần số 0-10V'],
  ['AI2', 'Ngõ vào analog - chưa gán'],
  ['AI3', 'Ngõ vào analog - chưa gán'],
  ['COM', 'Chung analog (hai chân)'],
];
const BOTTOM_6XX: Points = [
  ['R1A', 'Rơ le 1 NO - báo lỗi'],
  ['R1B', 'Rơ le 1 NC'],
  ['R1C', 'Rơ le 1 chung'],
  ['R2A', 'Rơ le 2 NO - đang chạy'],
  ['R2C', 'Rơ le 2 chung'],
  ['R3A', 'Rơ le 3 NO - chưa gán'],
  ['R3C', 'Rơ le 3 chung'],
  ['AQ1', 'Ngõ ra analog - tần số động cơ'],
  ['AQ2', 'Ngõ ra analog - dòng động cơ'],
];
const TOP_212: Points = [
  ['F', 'Chạy thuận'],
  ['R', 'Tốc độ đặt trước'],
  ['RES', 'Xoá lỗi'],
  ['P24', 'Nguồn 24V'],
  ['PLC', 'Nguồn 24V ngoài cấp vào'],
  ['PP', '+10V cho biến trở'],
  ['VIA', 'Đặt tốc độ 0-10V / 0-20mA'],
  ['VIB', 'Ngõ vào analog 0-10V, PTC'],
  ['CC', 'Chung 0V (hai chân)'],
];
const BOTTOM_212: Points = [
  ['FLA', 'Rơ le lỗi NO'],
  ['FLB', 'Rơ le lỗi NC'],
  ['FLC', 'Rơ le lỗi chung'],
  ['RYA', 'Rơ le NO - đạt tốc độ'],
  ['RYC', 'Rơ le chung'],
  ['FM', 'Ngõ ra analog - tần số động cơ'],
  ['A', 'RS-485'],
  ['B', 'RS-485'],
  ['GND', 'RS-485, 0V'],
  ['SCR', 'RS-485, vỏ bọc'],
];

interface SeriesInfo {
  name: string;
  /** Diagram symbol of the control terminals. */
  control: string;
  datasheet: string;
  top: Points;
  bottom: Points;
}
export const SCHNEIDER_SERIES: Record<SchneiderSeries, SeriesInfo> = {
  ATV630: {
    name: 'Altivar Process ATV630',
    control: 'vfd_atv630',
    datasheet: 'https://download.se.com/files?p_Doc_Ref=EAV64301',
    top: TOP_630,
    bottom: BOTTOM_6XX,
  },
  ATV610: {
    name: 'Easy Altivar ATV610',
    control: 'vfd_atv610',
    datasheet: 'https://download.se.com/files?p_Doc_Ref=DIA2ED2140702EN',
    top: TOP_610,
    bottom: BOTTOM_6XX,
  },
  ATV212: {
    name: 'Altivar 212',
    control: 'vfd_atv212',
    datasheet: 'https://download.se.com/files?p_Doc_Ref=S1A53832',
    top: TOP_212,
    bottom: BOTTOM_212,
  },
};

/** Terminals of the DC link, which only serve to measure it. */
function dcLink(d: SchneiderDrive): Points {
  const plus: [string, string] = ['PA/+', 'DC+ (chỉ để đo)'];
  const minus: [string, string] = ['PC/-', 'DC- (chỉ để đo)'];
  // The ATV212H of 22 kW (not S), 30, 55 and 75 kW have no PO and PB.
  if (d.series !== 'ATV212' || d.h === 420 || d.h === 630) return [plus, minus];
  return [['PO', 'Để dành, giữ nguyên cầu nối PO - PA/+'], plus, ['PB', 'Để dành, không dùng'], minus];
}

function connections(d: SchneiderDrive): PartConnection[] {
  const { top, bottom } = SCHNEIDER_SERIES[d.series];
  const row = (group: string, side: 'top' | 'bottom', points: Points): PartConnection[] => points.map(([designation, text]) => ({ designation, text, group, side }));
  return [
    ...row('Động lực', 'top', [['R/L1', 'Nguồn L1'], ['S/L2', 'Nguồn L2'], ['T/L3', 'Nguồn L3']]),
    ...row('Động lực', 'bottom', [['U/T1', 'Động cơ U'], ['V/T2', 'Động cơ V'], ['W/T3', 'Động cơ W'], ['PE', 'Nối đất'], ...dcLink(d)]),
    ...row('Điều khiển', 'top', top),
    ...row('Điều khiển', 'bottom', bottom),
  ];
}

const toPart = (d: SchneiderDrive): LibraryPart => ({
  key: d.key,
  manufacturer: 'Schneider Electric',
  manufacturerCode: 'SE',
  orderNr: d.order,
  typeNr: SCHNEIDER_SERIES[d.series].name,
  description: d.description,
  series: SCHNEIDER_SERIES[d.series].name,
  widthMm: d.w,
  heightMm: d.h,
  depthMm: d.d,
  codeLetter: 'T',
  deviceType: 'vfd',
  connections: connections(d),
  datasheet: SCHNEIDER_SERIES[d.series].datasheet,
  source: 'Có sẵn trong app',
  graphic: schneiderGraphic(d),
});

let parts: LibraryPart[] | null = null;
/** The ready-made parts, built the first time they are asked for. */
export function schneiderParts(): LibraryPart[] {
  parts ??= SCHNEIDER_DRIVES.map(toPart);
  return parts;
}
