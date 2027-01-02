import type { LibraryPart, PartConnection } from '../types';
import { abbGraphic } from './abbFronts';

/**
 * Ready-made ABB general purpose drives ACS580-01, wall-mounted, 3-phase 380-480 V, IP21, up to 200 kW.
 * Ratings (at 400 V) and terminals from the maker's quick guide, sizes from the technical catalogue.
 */

export type AbbFrame = 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8' | 'R9';

export interface AbbDrive {
  key: string;
  series: 'ACS580';
  order: string;
  /** Motor (kW) and rated output current (A). */
  kw: number;
  amps: number;
  /** The same for heavy duty (150 % for 1 min). */
  heavy: [number, number];
  frame: AbbFrame;
  w: number;
  h: number;
  d: number;
  /** Distances of the fixing holes and the screws for them. */
  fix: [number, number];
  screw: number;
  /** Brake chopper: built in up to R3. */
  brake: boolean;
  spec: string;
  description: string;
  group: string;
}

/** Width, height, depth, distance of the holes across and down, screw, kg, largest wire (mm²). */
const FRAMES: Record<AbbFrame, [number, number, number, number, number, number, number, string]> = {
  R1: [125, 373, 223, 98, 317, 5, 4.6, '4'],
  R2: [125, 473, 229, 98, 417, 5, 6.6, '16'],
  R3: [203, 490, 229, 160, 473, 6, 11.8, '35'],
  R4: [203, 636, 257, 160, 619, 6, 19, '50'],
  R5: [203, 732, 295, 160, 612, 6, 28.3, '70'],
  R6: [252, 727, 369, 213, 571, 8, 42.4, '150'],
  R7: [284, 880, 370, 245, 623, 8, 54, '240'],
  R8: [300, 965, 393, 263, 701, 8, 69, '2×150'],
  R9: [380, 955, 418, 345, 718, 8, 97, '2×240'],
};

const SMALL = '0,75 … 7,5 kW (R1, R2)';
const MID = '11 … 22 kW (R2, R3)';
const LARGE = '30 … 90 kW (R4 … R7)';
const HUGE = '110 … 200 kW (R7 … R9)';
// Code, the code of the same drive in older catalogues, kW, output A, A with light overload,
// kW and A at heavy duty, frame, group.
const ACS580: [string, string | null, number, number, number, number, number, AbbFrame, string][] = [
  ['02A7', '02A6', 0.75, 2.6, 2.5, 0.55, 1.8, 'R1', SMALL],
  ['03A4', '03A3', 1.1, 3.3, 3.1, 0.75, 2.6, 'R1', SMALL],
  ['04A1', '04A0', 1.5, 4, 3.8, 1.1, 3.3, 'R1', SMALL],
  ['05A7', '05A6', 2.2, 5.6, 5.3, 1.5, 4, 'R1', SMALL],
  ['07A3', '07A2', 3, 7.2, 6.8, 2.2, 5.6, 'R1', SMALL],
  ['09A5', '09A4', 4, 9.4, 8.9, 3, 7.2, 'R1', SMALL],
  ['12A7', '12A6', 5.5, 12.6, 12, 4, 9.4, 'R1', SMALL],
  ['018A', '017A', 7.5, 17, 16.2, 5.5, 12.6, 'R2', SMALL],
  ['026A', '025A', 11, 25, 23.8, 7.5, 17, 'R2', MID],
  ['033A', '032A', 15, 32, 30.4, 11, 24.6, 'R3', MID],
  ['039A', '038A', 18.5, 38, 36.1, 15, 31.6, 'R3', MID],
  ['046A', '045A', 22, 45, 42.8, 18.5, 37.7, 'R3', MID],
  ['062A', null, 30, 62, 58, 22, 44.6, 'R4', LARGE],
  ['073A', null, 37, 73, 68.4, 30, 61, 'R4', LARGE],
  ['088A', '087A', 45, 88, 82.7, 37, 72, 'R5', LARGE],
  ['106A', '105A', 55, 106, 100, 45, 87, 'R5', LARGE],
  ['145A', null, 75, 145, 138, 55, 105, 'R6', LARGE],
  ['169A', null, 90, 169, 161, 75, 145, 'R7', LARGE],
  ['206A', null, 110, 206, 196, 90, 169, 'R7', HUGE],
  ['246A', null, 132, 246, 234, 110, 206, 'R8', HUGE],
  ['293A', null, 160, 293, 278, 132, 246, 'R8', HUGE],
  ['363A', null, 200, 363, 345, 160, 293, 'R9', HUGE],
];

const comma = (v: number) => String(v).replace('.', ',');

export const ABB_DRIVES: readonly AbbDrive[] = ACS580.map(([code, old, kw, amps, light, hkw, hamps, frame, group]) => {
  const [w, h, d, across, down, screw, kg, wire] = FRAMES[frame];
  const order = `ACS580-01-${code}-4`;
  const brake = frame <= 'R3';
  return {
    key: `ABB.${order}`,
    series: 'ACS580',
    order,
    kw,
    amps,
    heavy: [hkw, hamps],
    frame,
    w,
    h,
    d,
    fix: [across, down],
    screw,
    brake,
    spec: `${kw}kW ${amps}A`,
    description: [
      `Biến tần ACS580 ${comma(kw)}kW ${comma(amps)}A`,
      `tải nhẹ ${comma(light)}A (quá tải 110% 1 phút)`,
      // 160 kW only takes 130 %.
      `tải nặng ${comma(hkw)}kW ${comma(hamps)}A (${code === '293A' ? 130 : 150}% 1 phút)`,
      '3 pha 380-480V',
      brake ? 'có sẵn bộ hãm' : 'xả qua bộ hãm ngoài',
      `cỡ ${frame}`,
      'IP21',
      ...(old ? [`mã cũ ACS580-01-${old}-4`] : []),
      `dây động lực ≤ ${wire}mm²`,
      `${comma(kg)}kg`,
      `lỗ bắt ${across}×${down}mm vít M${screw}`,
    ].join(', '),
    group,
  };
});

const byKey = new Map(ABB_DRIVES.map((d) => [d.key, d]));

/** The ABB drive a part key stands for. */
export function abbDrive(key: string | undefined): AbbDrive | undefined {
  return key ? byKey.get(key) : undefined;
}

type Points = [string, string][];
// Control terminals with the functions of the ABB standard macro.
const TOP: Points = [
  ['+24V', 'Nguồn 24V, 250mA (chân 10)'],
  ['DGND', 'Chung nguồn 24V (chân 11, 31)'],
  ['DCOM', 'Chung ngõ vào số (chân 12)'],
  ['DI1', 'Dừng / chạy (chân 13)'],
  ['DI2', 'Thuận / ngược (chân 14)'],
  ['DI3', 'Chọn tốc độ đặt trước (chân 15)'],
  ['DI4', 'Chọn tốc độ đặt trước (chân 16)'],
  ['DI5', 'Chọn thời gian tăng giảm tốc 1/2 (chân 17)'],
  ['DI6', 'Ngõ vào số - chưa gán (chân 18)'],
  ['SCR', 'Vỏ bọc cáp tín hiệu (chân 1)'],
  ['AI1', 'Đặt tần số 0-10V (chân 2)'],
  ['AGND', 'Chung analog (chân 3, 6, 9)'],
  ['+10V', '+10V cho biến trở (chân 4)'],
  ['AI2', 'Ngõ vào analog - chưa gán (chân 5)'],
  ['OUT1', 'STO: nguồn kênh 1 (chân 34, nối sẵn IN1)'],
  ['OUT2', 'STO: nguồn kênh 2 (chân 35, nối sẵn IN2)'],
  ['SGND', 'STO: chung (chân 36)'],
  ['IN1', 'Dừng an toàn STO, kênh 1 (chân 37)'],
  ['IN2', 'Dừng an toàn STO, kênh 2 (chân 38)'],
];
const BOTTOM: Points = [
  ['RO1C', 'Rơ le 1 chung (chân 19)'],
  ['RO1A', 'Rơ le 1 NC - sẵn sàng (chân 20)'],
  ['RO1B', 'Rơ le 1 NO - sẵn sàng (chân 21)'],
  ['RO2C', 'Rơ le 2 chung (chân 22)'],
  ['RO2A', 'Rơ le 2 NC - đang chạy (chân 23)'],
  ['RO2B', 'Rơ le 2 NO - đang chạy (chân 24)'],
  ['RO3C', 'Rơ le 3 chung (chân 25)'],
  ['RO3A', 'Rơ le 3 NC - báo lỗi, đảo (chân 26)'],
  ['RO3B', 'Rơ le 3 NO - báo lỗi, đảo (chân 27)'],
  ['AO1', 'Ngõ ra analog - tần số (chân 7)'],
  ['AO2', 'Ngõ ra analog - dòng (chân 8)'],
  ['B+', 'RS-485 Modbus RTU (chân 29)'],
  ['A-', 'RS-485 Modbus RTU (chân 30)'],
];

export const ABB_SERIES = {
  ACS580: {
    name: 'ACS580',
    /** Diagram symbol of the control terminals. */
    control: 'vfd_acs580',
    datasheet: 'https://library.e.abb.com/public/b91f151b4d2c4f57a8c467bf68e3f568/EN_ACS580-01_QISG_A_B5.pdf',
    top: TOP,
    bottom: BOTTOM,
  },
} as const;

function connections(d: AbbDrive): PartConnection[] {
  const row = (group: string, side: 'top' | 'bottom', points: Points): PartConnection[] => points.map(([designation, text]) => ({ designation, text, group, side }));
  const dc: Points = d.brake
    ? [['R-', 'Điện trở xả'], ['R+/UDC+', 'DC+ / điện trở xả']]
    : [['UDC+', 'DC+ / bộ hãm ngoài'], ['UDC-', 'DC- / bộ hãm ngoài']];
  return [
    ...row('Động lực', 'top', [['L1', 'Nguồn L1'], ['L2', 'Nguồn L2'], ['L3', 'Nguồn L3']]),
    ...row('Động lực', 'bottom', [['T1/U', 'Động cơ U'], ['T2/V', 'Động cơ V'], ['T3/W', 'Động cơ W'], ['PE', 'Nối đất'], ...dc]),
    ...row('Điều khiển', 'top', TOP),
    ...row('Điều khiển', 'bottom', BOTTOM),
  ];
}

const toPart = (d: AbbDrive): LibraryPart => ({
  key: d.key,
  manufacturer: 'ABB',
  manufacturerCode: 'ABB',
  orderNr: d.order,
  typeNr: 'ACS580-01',
  description: d.description,
  series: ABB_SERIES[d.series].name,
  widthMm: d.w,
  heightMm: d.h,
  depthMm: d.d,
  codeLetter: 'T',
  deviceType: 'vfd',
  connections: connections(d),
  datasheet: ABB_SERIES[d.series].datasheet,
  source: 'Có sẵn trong app',
  graphic: abbGraphic(d),
});

let parts: LibraryPart[] | null = null;
/** The ready-made parts, built the first time they are asked for. */
export function abbParts(): LibraryPart[] {
  parts ??= ABB_DRIVES.map(toPart);
  return parts;
}
