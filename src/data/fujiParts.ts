import type { LibraryPart, PartConnection } from '../types';
import { fujiGraphic } from './fujiFronts';

/**
 * Ready-made Fuji drives, 3-phase 380-480 V, up to 55 kW: FRENIC-eHVAC (fans and pumps) and the
 * general purpose FRENIC-Ace, generation E2 and its successor E3 (made up to 37 kW). Ratings, sizes
 * and terminals from the maker's catalogues 24A1-E-0097b, 24A1-E-0042f and Si27-7122.
 */

/** 'Ace': generation E2. */
export type FujiSeries = 'eHVAC' | 'Ace' | 'AceE3';
const NAME: Record<FujiSeries, string> = { eHVAC: 'FRENIC-eHVAC', Ace: 'FRENIC-Ace E2', AceE3: 'FRENIC-Ace E3' };

/**
 * Housing: "Fig. A" … "Fig. G" of the FRENIC-eHVAC catalogue. The Ace comes in the same ones;
 * C0, D0: C and D without the EMC filter plate behind them. 'E3B' … 'E3F': "Fig. B" … "Fig. F" of
 * the FRENIC-Ace E3 data sheet.
 */
export type FujiFig = 'A' | 'B' | 'C' | 'D' | 'C0' | 'D0' | 'E' | 'F' | 'G' | 'E3B' | 'E3C' | 'E3D' | 'E3E' | 'E3F';

export interface FujiDrive {
  key: string;
  series: FujiSeries;
  order: string;
  /** Motor (kW) and rated output current (A); FRENIC-Ace: at normal duty. */
  kw: number;
  amps: number;
  /** Smallest brake resistor (Ω); 0: no chopper built in, no terminal DB. */
  brake: number;
  /** Has the terminals R0, T0 for a control supply of its own. */
  aux: boolean;
  fig: FujiFig;
  w: number;
  h: number;
  d: number;
  spec: string;
  description: string;
  group: string;
}

/** Width and height. A, B, C0, D0, E3B … E3E: with the 10 mm earthing plate below the body. */
const SIZE: Record<FujiFig, [number, number]> = {
  A: [110, 140],
  B: [140, 140],
  C: [181.5, 285],
  D: [220, 332],
  C0: [180, 230],
  D0: [220, 270],
  E: [250, 400],
  F: [320, 550],
  G: [355, 615],
  E3B: [110, 140],
  E3C: [140, 140],
  E3D: [180, 230],
  E3E: [220, 270],
  E3F: [250, 400],
};
const NOTE: Partial<Record<FujiFig, string>> = {
  A: 'thân cao 130mm + tấm nối đất 10mm',
  B: 'thân cao 130mm + tấm nối đất 10mm',
  C: 'chừa thêm 55mm phía dưới cho dây bộ lọc EMC',
  D: 'chừa thêm 55mm phía dưới cho dây bộ lọc EMC',
  C0: 'thân cao 220mm + tấm nối đất 10mm',
  D0: 'thân cao 260mm + tấm nối đất 10mm',
  E3B: 'thân cao 130mm + tấm nối đất 10mm',
  E3C: 'thân cao 130mm + tấm nối đất 10mm',
  E3D: 'thân cao 220mm + tấm nối đất 10mm',
  E3E: 'thân cao 260mm + tấm nối đất 10mm',
};

const comma = (v: number) => String(v).replace('.', ',');

function drive(
  series: FujiSeries,
  order: string,
  [kw, amps]: [number, number],
  [input, inputDcr]: [number, number],
  rest: { brake: number; kg: number; fig: FujiFig; d: number; spec?: string; group: string; about: string[] },
): FujiDrive {
  const { brake, kg, fig, d, group } = rest;
  const facts = [
    `Biến tần ${NAME[series]} ${comma(kw)}kW ${comma(amps)}A`,
    ...rest.about,
    input ? `dòng vào ${comma(input)}A (${comma(inputDcr)}A khi có cuộn kháng DC)` : `dòng vào ${comma(inputDcr)}A, phải có cuộn kháng DC`,
    brake ? `điện trở xả ≥ ${comma(brake)}Ω` : 'xả qua bộ hãm ngoài',
    fig === 'F' || fig === 'G' ? 'IP00' : 'IP20',
    `${comma(kg)}kg`,
    NOTE[fig],
  ];
  return {
    key: `FUJI.${order}`,
    series,
    order,
    kw,
    amps,
    brake,
    aux: fig === 'E' || fig === 'F' || fig === 'G' || fig === 'E3F',
    fig,
    w: SIZE[fig][0],
    h: SIZE[fig][1],
    d,
    spec: rest.spec ?? `${kw}kW ${amps}A`,
    description: facts.filter(Boolean).join(', '),
    group,
  };
}

// Type, kW, output A, input A without / with DC reactor, smallest brake resistor (0: brake unit), kg, figure, depth.
const EHVAC: [string, number, number, number, number, number, number, FujiFig, number][] = [
  ['0002', 0.75, 1.8, 2.7, 1.5, 200, 1.5, 'A', 162],
  ['0003', 1.1, 3.4, 3.9, 2.1, 200, 1.8, 'A', 186],
  ['0005', 2.2, 5, 7.3, 4.2, 160, 2.3, 'B', 199],
  ['0006', 3, 6.3, 11.3, 5.8, 160, 2.3, 'B', 199],
  ['0011', 5.5, 11.1, 16.8, 10.1, 130, 2.4, 'B', 199],
  ['0018', 7.5, 17.5, 23.2, 14.4, 80, 6.5, 'C', 208],
  ['0023', 11, 23, 33, 21.1, 60, 6.5, 'C', 208],
  ['0031', 15, 31, 43.8, 28.8, 40, 11.2, 'D', 245],
  ['0038', 18.5, 38, 52.3, 35.5, 34.4, 11.2, 'D', 245],
  ['0045', 22, 45, 60.6, 42.2, 16, 10.5, 'E', 195],
  ['0060', 30, 60, 77.9, 57, 16, 11.2, 'E', 195],
  ['0075', 37, 75, 94.3, 68.5, 0, 26, 'F', 255],
  ['0091', 45, 91, 114, 83.2, 0, 27, 'F', 255],
  ['0112', 55, 112, 140, 102, 0, 31, 'G', 270],
];

// FRENIC-Ace: type, then kW and output A at normal duty (ND), at heavy duty (HD) and at HHD,
// input A at ND without / with DC reactor, smallest brake resistor (0: brake unit), kg, figure, depth.
type Rating = [number, number];
const ACE: [string, Rating, Rating, Rating, Rating, number, number, FujiFig, number][] = [
  ['0002', [0.75, 2.1], [0.75, 1.8], [0.4, 1.5], [2.7, 1.5], 200, 1.2, 'A', 119],
  ['0004', [1.5, 4.1], [1.1, 3.4], [0.75, 2.5], [4.8, 2.9], 200, 1.5, 'A', 143],
  ['0006', [2.2, 5.5], [2.2, 5], [1.5, 4.2], [7.3, 4.2], 160, 1.5, 'A', 143],
  ['0007', [3, 6.9], [3, 6.3], [2.2, 5.5], [11.3, 5.8], 160, 1.6, 'A', 143],
  ['0012', [5.5, 12], [5.5, 11.1], [3.7, 9], [16.8, 10.1], 130, 1.9, 'B', 143],
  ['0022', [11, 21.5], [7.5, 17.5], [5.5, 13], [33, 21.1], 80, 5, 'C0', 158],
  ['0029', [15, 28.5], [11, 23], [7.5, 18], [43.8, 28.8], 60, 5, 'C0', 158],
  ['0037', [18.5, 37], [15, 31], [11, 24], [52.3, 35.5], 40, 8, 'D0', 190],
  ['0044', [22, 44], [18.5, 38], [15, 30], [60.6, 42.2], 34.4, 9, 'D0', 190],
  ['0059', [30, 59], [22, 45], [18.5, 39], [77.9, 57], 16, 9.5, 'E', 195],
  ['0072', [37, 72], [30, 60], [22, 45], [94.3, 68.5], 16, 10, 'E', 195],
  ['0085', [45, 85], [37, 75], [30, 60], [114, 83.2], 0, 25, 'F', 255],
  ['0105', [55, 105], [45, 91], [37, 75], [140, 102], 0, 26, 'F', 255],
  // 55 kW at heavy duty only: 75 kW at normal duty.
  ['0139', [75, 139], [55, 112], [45, 91], [0, 138], 0, 30, 'G', 270],
];

// FRENIC-Ace E3, the same columns; the series ends at 37 kW.
const ACE_E3: typeof ACE = [
  ['0002', [0.75, 2.1], [0.75, 1.8], [0.4, 1.5], [2.7, 1.5], 200, 1.1, 'E3B', 132],
  ['0004', [1.5, 4.1], [1.1, 3.4], [0.75, 2.5], [4.8, 2.9], 200, 1.4, 'E3B', 156],
  ['0006', [2.2, 5.5], [2.2, 5], [1.5, 4.2], [7.3, 4.2], 160, 1.4, 'E3B', 156],
  ['0007', [3, 6.9], [3, 6.3], [2.2, 5.5], [11.3, 5.8], 160, 1.4, 'E3B', 156],
  ['0012', [5.5, 12], [5.5, 11.1], [3.7, 9.2], [16.8, 10.1], 130, 1.7, 'E3C', 156],
  ['0022', [11, 21.5], [7.5, 17.5], [5.5, 14.8], [33, 21.1], 80, 3.8, 'E3D', 171],
  ['0029', [15, 28.5], [11, 23], [7.5, 18], [43.8, 28.8], 60, 3.8, 'E3D', 171],
  ['0037', [18.5, 37], [15, 35], [11, 24], [52.3, 35.5], 40, 5.2, 'E3E', 203],
  ['0044', [22, 44], [18.5, 41], [15, 31], [60.6, 42.2], 34.4, 5.4, 'E3E', 203],
  ['0059', [30, 59], [22, 45], [18.5, 39], [77.9, 57], 16, 11, 'E3F', 203],
  ['0072', [37, 72], [30, 60], [22, 45], [94.3, 68.5], 16, 11, 'E3F', 203],
];

/** Duties of the FRENIC-Ace besides the normal one. */
function duties(hd: Rating, hhd: Rating): string[] {
  const at = ([kw, amps]: Rating) => `${comma(kw)}kW ${comma(amps)}A`;
  return ['ở tải thường ND (bơm, quạt; quá tải 120% 1 phút)', `tải nặng HD ${at(hd)} (150% 1 phút)`, `HHD ${at(hhd)} (200% 0,5s)`, '3 pha 380-480V'];
}

export const FUJI_DRIVES: readonly FujiDrive[] = [
  ...EHVAC.map(([type, kw, amps, input, inputDcr, brake, kg, fig, d]) =>
    drive('eHVAC', `FRN${type}F2E-4G`, [kw, amps], [input, inputDcr], {
      brake, kg, fig, d,
      group: kw <= 5.5 ? '0,75 … 5,5 kW' : kw <= 18.5 ? '7,5 … 18,5 kW' : kw <= 30 ? '22 … 30 kW' : '37 … 55 kW',
      about: ['quạt/bơm, 3 pha 380-480V', `lọc EMC cấp ${fig === 'A' || fig === 'B' ? 'C2' : 'C3'}`],
    }),
  ),
  ...ACE.map(([type, nd, hd, hhd, input, brake, kg, fig, d]) => {
    const heavy = nd[0] > 55;
    return drive('Ace', `FRN${type}E2S-4GB`, nd, input, {
      brake, kg, fig, d,
      spec: heavy ? `${hd[0]}kW ${hd[1]}A HD` : undefined,
      group: heavy ? '55 kW tải nặng (HD)' : nd[0] <= 5.5 ? '0,75 … 5,5 kW' : nd[0] <= 22 ? '11 … 22 kW' : '30 … 55 kW',
      about: duties(hd, hhd),
    });
  }),
  ...ACE_E3.map(([type, nd, hd, hhd, input, brake, kg, fig, d]) =>
    drive('AceE3', `FRN${type}E3S-4G`, nd, input, {
      brake, kg, fig, d,
      group: nd[0] <= 5.5 ? '0,75 … 5,5 kW' : nd[0] <= 22 ? '11 … 22 kW' : '30 … 37 kW',
      about: duties(hd, hhd),
    }),
  ),
];

const byKey = new Map(FUJI_DRIVES.map((d) => [d.key, d]));

/** The Fuji drive a part key stands for. */
export function fujiDrive(key: string | undefined): FujiDrive | undefined {
  return key ? byKey.get(key) : undefined;
}

type Points = [string, string][];

interface Series {
  name: string;
  /** Diagram symbol of the control terminals. */
  control: string;
  datasheet: string;
  /** Control terminals with the functions they have as delivered. */
  top: Points;
  bottom: Points;
}
export const FUJI_SERIES: Record<FujiSeries, Series> = {
  eHVAC: {
    name: NAME.eHVAC,
    control: 'vfd_ehvac',
    datasheet: 'https://dtech.vn/upload/file/catalog/Fuji/Catalog-bien-tan-Fuji-eHVAC.pdf',
    top: [
      ['PLC', '+24V'],
      ['FWD', 'Chạy thuận'],
      ['REV', 'Chạy nghịch'],
      ['X1', 'HLD - giữ lệnh 3 dây'],
      ['X2', 'BX - dừng tự do'],
      ['X3', 'RST - xoá lỗi'],
      ['X4', 'Hz2/Hz1 - đổi nguồn đặt tần số'],
      ['X5', 'LOC - tại chỗ'],
      ['CM', 'Chung tín hiệu số'],
      ['13', '+10V cho biến trở'],
      ['12', 'Đặt tần số 0-10V'],
      ['C1', 'Đặt tần số 4-20mA / V2 / PTC'],
      ['11', 'Chung analog'],
      ['FM1', 'Ngõ ra analog - tần số'],
      ['FM2', 'Ngõ ra analog - dòng điện'],
    ],
    bottom: [
      ['30A', 'Rơ le báo lỗi NO'],
      ['30B', 'Rơ le báo lỗi NC'],
      ['30C', 'Rơ le báo lỗi chung'],
      ['Y5A', 'Rơ le AX'],
      ['Y5C', 'Rơ le AX'],
      ['Y1', 'RUN - đang chạy'],
      ['Y2', 'FAR - đạt tần số'],
      ['Y3', 'FDT - ngưỡng tần số'],
      ['CMY', 'Chung ngõ ra transistor'],
      ['DX+', 'RS-485'],
      ['DX-', 'RS-485'],
      ['SD', 'Vỏ chống nhiễu RS-485'],
    ],
  },
  Ace: {
    name: NAME.Ace,
    control: 'vfd_ace',
    datasheet: 'https://assets.acdcdrives.co.uk/uploads/pdfs/Fuji/FRENIC-Ace-Catalog.pdf',
    top: [
      ['PLC', '+24V'],
      ['EN1', 'Dừng an toàn STO 1'],
      ['EN2', 'Dừng an toàn STO 2'],
      ['FWD', 'Chạy thuận'],
      ['REV', 'Chạy nghịch'],
      ['X1', 'SS1 - chọn cấp tốc độ'],
      ['X2', 'SS2 - chọn cấp tốc độ'],
      ['X3', 'SS4 - chọn cấp tốc độ'],
      ['X4', 'BX - dừng tự do'],
      ['X5', 'RST - xoá lỗi'],
      ['CM', 'Chung tín hiệu số'],
      ['13', '+10V cho biến trở'],
      ['12', 'Đặt tần số 0-10V'],
      ['C1', 'Đặt tần số 4-20mA / V2 / PTC'],
      ['11', 'Chung analog'],
      ['FM', 'Ngõ ra analog - tần số'],
      ['FM2', 'Ngõ ra analog - dòng điện'],
    ],
    bottom: [
      ['30A', 'Rơ le báo lỗi NO'],
      ['30B', 'Rơ le báo lỗi NC'],
      ['30C', 'Rơ le báo lỗi chung'],
      ['Y1', 'RUN - đang chạy'],
      ['Y2', 'OL - báo sớm quá tải động cơ'],
      ['CMY', 'Chung ngõ ra transistor'],
      ['DX+', 'RS-485'],
      ['DX-', 'RS-485'],
      ['SD', 'Vỏ chống nhiễu RS-485'],
    ],
  },
  AceE3: {
    name: NAME.AceE3,
    control: 'vfd_ace_e3',
    datasheet: 'https://www.fujielectric.fr/wp-content/uploads/2025/04/datasheet-product-motion-drives-FRENIC-ACE-E3-Si27-7122-en.pdf',
    top: [
      ['PLC', '+24V'],
      ['EN1', 'Dừng an toàn STO 1'],
      ['EN2', 'Dừng an toàn STO 2'],
      ['FWD', 'Chạy thuận'],
      ['REV', 'Chạy nghịch'],
      ['X1', 'SS1 - chọn cấp tốc độ'],
      ['X2', 'SS2 - chọn cấp tốc độ'],
      ['X3', 'SS4 - chọn cấp tốc độ'],
      ['X4', 'BX - dừng tự do'],
      ['X5', 'RST - xoá lỗi'],
      ['CM', 'Chung tín hiệu số'],
      ['13', '+10V cho biến trở'],
      ['12', 'Đặt tần số 0-10V'],
      ['C1', 'Đặt tần số 4-20mA / V2 / PTC'],
      ['11', 'Chung analog'],
      ['FM1', 'Ngõ ra analog - tần số'],
      ['FM2', 'Ngõ ra analog - dòng điện'],
    ],
    bottom: [
      ['30A', 'Rơ le báo lỗi NO'],
      ['30B', 'Rơ le báo lỗi NC'],
      ['30C', 'Rơ le báo lỗi chung'],
      ['Y1', 'RUN - đang chạy'],
      ['Y2', 'OL - báo sớm quá tải động cơ'],
      ['CMY', 'Chung ngõ ra transistor'],
      ['DX+', 'RS-485'],
      ['DX-', 'RS-485'],
      ['SD', 'Vỏ chống nhiễu RS-485'],
    ],
  },
};

function connections(d: FujiDrive): PartConnection[] {
  const { top, bottom } = FUJI_SERIES[d.series];
  const row = (group: string, side: 'top' | 'bottom', points: Points): PartConnection[] => points.map(([designation, text]) => ({ designation, text, group, side }));
  return [
    ...row('Động lực', 'top', [['L1/R', 'Nguồn L1'], ['L2/S', 'Nguồn L2'], ['L3/T', 'Nguồn L3']]),
    ...(d.aux ? row('Động lực', 'top', [['R0', 'Nguồn phụ điều khiển'], ['T0', 'Nguồn phụ điều khiển']]) : []),
    ...row('Động lực', 'bottom', [['U', 'Động cơ U'], ['V', 'Động cơ V'], ['W', 'Động cơ W'], ['G', 'Nối đất'], ['P1', 'Cuộn kháng DC'], ['P(+)', 'DC+'], ['N(-)', 'DC-']]),
    ...(d.brake ? row('Động lực', 'bottom', [['DB', 'Điện trở xả']]) : []),
    ...row('Điều khiển', 'top', top),
    ...row('Điều khiển', 'bottom', bottom),
  ];
}

const toPart = (d: FujiDrive): LibraryPart => ({
  key: d.key,
  manufacturer: 'Fuji Electric',
  manufacturerCode: 'FUJI',
  orderNr: d.order,
  typeNr: FUJI_SERIES[d.series].name,
  description: d.description,
  series: FUJI_SERIES[d.series].name,
  widthMm: d.w,
  heightMm: d.h,
  depthMm: d.d,
  codeLetter: 'T',
  deviceType: 'vfd',
  connections: connections(d),
  datasheet: FUJI_SERIES[d.series].datasheet,
  source: 'Có sẵn trong app',
  graphic: fujiGraphic(d),
});

let parts: LibraryPart[] | null = null;
/** The ready-made parts, built the first time they are asked for. */
export function fujiParts(): LibraryPart[] {
  parts ??= FUJI_DRIVES.map(toPart);
  return parts;
}
