import type { LibraryPart, PartConnection } from '../types';
import { lsGraphic } from './lsFronts';

/**
 * Ready-made parts library: LS (LS Electric) switchgear up to 250 A — moulded case breakers
 * (Metasol ABE/ABN/ABS/ABH), miniature breakers (BKN, BKN-b, BKH), contactors (Metasol MC) and
 * thermal overload relays (Metasol MT). Ratings, sizes and terminal numbers from the maker's
 * catalogues: "Metasol MCCB" (2015), "Metasol MS" (05/2021) and "BK series MCB".
 */

export type LsKind = 'mccb' | 'mcb' | 'contactor' | 'thermal';

export interface LsDevice {
  key: string;
  /** Order text: "ABN103c 75A", "BKN 3P C16A", "MC-9b", "MT-32/3H 7-10A". */
  order: string;
  kind: LsKind;
  /** Printed on the front: "ABN103c", "BKN", "MC-9b", "MT-32". */
  model: string;
  /** Size in mm; depth over the handle. */
  w: number;
  h: number;
  d: number;
  poles: number;
  /** Rated current, upper end of the setting range of a thermal relay. */
  amps: number;
  /** As printed and as written in the diagram: "75A", "C16", "9A", "7-10A". */
  rating: string;
  /** Text of the symbol in the diagram: "MCCB 3P 75A". */
  spec: string;
  description: string;
  /** Group in the palette. */
  group: string;
  /** Second line of the rating plate: "Icu 18kA 415V". */
  note?: string;
  /** Contactor frame (18, 22, 40 … 225). */
  frame?: number;
  /** Auxiliary contacts by the maker's numbers. */
  no: [string, string][];
  nc: [string, string][];
}

export const LS_CATALOGUES: { kind: LsKind; title: string }[] = [
  { kind: 'mccb', title: 'LS · MCCB (≤ 250A)' },
  { kind: 'mcb', title: 'LS · MCB' },
  { kind: 'contactor', title: 'LS · Contactor' },
  { kind: 'thermal', title: 'LS · Rơ le nhiệt' },
];

const devices: LsDevice[] = [];
const add = (d: Omit<LsDevice, 'key'>) => devices.push({ key: `LS.${d.order}`, ...d });
const comma = (n: number) => String(n).replace('.', ',');

// ---- MCCB ---------------------------------------------------------------------------------

interface MccbLine {
  /** Model with # for the number of poles: "ABN10#c". */
  model: string;
  frame: number;
  amps: number[];
  /** Icu at 380 V and 415 V (kA). */
  icu: [number, number];
  /** Other Icu of the small ratings (magnetic-only sizes 3-10 A). */
  small?: [number, number];
  poles?: number[];
}
const [A50, A60, A100] = [[15, 20, 30, 40, 50], [15, 20, 30, 40, 50, 60], [15, 20, 30, 40, 50, 60, 75, 100]];
const A125 = [...A100, 125];
const A250 = [100, 125, 150, 175, 200, 225, 250];
const MCCBS: MccbLine[] = [
  { model: 'ABE3#b', frame: 30, amps: [3, 5, 10, 15, 20, 30], icu: [2.5, 2.5], poles: [2, 3] },
  { model: 'ABS3#c', frame: 30, amps: [3, 5, 10, 15, 20, 30], icu: [18, 14], small: [14, 10] },
  { model: 'ABN5#c', frame: 50, amps: A50, icu: [18, 14] },
  { model: 'ABS5#c', frame: 50, amps: A50, icu: [22, 18] },
  { model: 'ABH5#c', frame: 50, amps: A50, icu: [50, 50] },
  { model: 'ABN6#c', frame: 60, amps: A60, icu: [18, 14] },
  { model: 'ABS6#c', frame: 60, amps: A60, icu: [22, 18] },
  { model: 'ABN10#c', frame: 100, amps: A100, icu: [22, 18] },
  { model: 'ABS10#c', frame: 125, amps: A125, icu: [42, 37] },
  { model: 'ABH10#c', frame: 125, amps: A125, icu: [50, 50] },
  { model: 'ABN20#c', frame: 250, amps: A250, icu: [30, 26] },
  { model: 'ABS20#c', frame: 250, amps: A250, icu: [42, 37] },
  { model: 'ABH20#c', frame: 250, amps: A250, icu: [50, 50] },
];
/** Width × height × depth over the handle. */
function mccbSize(l: MccbLine, poles: number): [number, number, number] {
  if (l.model === 'ABE3#b') return [25 * poles, 96, 75.5];
  if (l.frame === 250) return [poles === 4 ? 140 : 105, 165, 86.85];
  if (l.frame === 125 || l.model === 'ABH5#c') return [30 * poles, 155, 82];
  return [25 * poles, 130, 82];
}
for (const poles of [3, 2, 4]) {
  for (const l of MCCBS) {
    if (l.poles && !l.poles.includes(poles)) continue;
    const model = l.model.replace('#', String(poles));
    const [w, h, d] = mccbSize(l, poles);
    for (const amps of l.amps) {
      const [v380, v415] = amps <= 10 && l.small ? l.small : l.icu;
      add({
        order: `${model} ${amps}A`,
        kind: 'mccb',
        model,
        w,
        h,
        d,
        poles,
        amps,
        rating: `${amps}A`,
        spec: `MCCB ${poles}P ${amps}A`,
        description: `MCCB ${poles}P ${amps}A, Icu ${comma(v380)}kA/380V, ${comma(v415)}kA/415V, khung ${l.frame} AF`,
        group: `MCCB ${poles}P · khung ${l.frame}AF`,
        note: `Icu ${v415}kA 415V`,
        no: [],
        nc: [],
      });
    }
  }
}

// ---- MCB ----------------------------------------------------------------------------------

const BK_AMPS = [1, 2, 3, 4, 6, 10, 13, 16, 20, 25, 32, 40, 50, 63];
const MCBS = [
  { model: 'BKN', ka: 6, amps: BK_AMPS, pitch: 17.8, h: 82, d: 68 },
  { model: 'BKN-b', ka: 10, amps: BK_AMPS.filter((a) => a !== 13), pitch: 17.8, h: 81, d: 68 },
  { model: 'BKH', ka: 10, amps: [63, 80, 100, 125], pitch: 27, h: 81, d: 63 },
];
for (const m of MCBS) {
  for (const poles of [1, 2, 3, 4]) {
    for (const curve of ['C', 'D']) {
      for (const amps of m.amps) {
        add({
          order: `${m.model} ${poles}P ${curve}${amps}A`,
          kind: 'mcb',
          model: m.model,
          w: Math.round(m.pitch * poles * 10) / 10,
          h: m.h,
          d: m.d,
          poles,
          amps,
          rating: `${curve}${amps}`,
          spec: `MCB ${poles}P ${curve}${amps}A ${m.ka}kA`,
          description: `MCB ${poles}P ${amps}A đường cong ${curve}, ${m.ka}kA`,
          group: `${m.model} ${m.ka}kA · ${poles}P`,
          note: `${m.ka}000`,
          no: [],
          nc: [],
        });
      }
    }
  }
}

// ---- contactors ---------------------------------------------------------------------------

const AUX_2A2B: Pick<LsDevice, 'no' | 'nc'> = {
  no: [
    ['13', '14'],
    ['43', '44'],
  ],
  nc: [
    ['21', '22'],
    ['31', '32'],
  ],
};
/** Model, AC-3 current and power at 380/440 V, AC-1 current. */
const CONTACTORS: { frame: number; size: [number, number, number]; models: [string, number, number, number][] }[] = [
  { frame: 18, size: [45, 73.5, 80.4], models: [['MC-6a', 7, 3, 25], ['MC-9a', 9, 4, 25], ['MC-12a', 12, 5.5, 25], ['MC-18a', 18, 7.5, 32]] },
  { frame: 22, size: [45, 73.5, 87.4], models: [['MC-9b', 9, 4, 25], ['MC-12b', 12, 5.5, 27], ['MC-18b', 18, 7.5, 40], ['MC-22b', 22, 11, 45]] },
  { frame: 40, size: [69, 83, 90], models: [['MC-32a', 32, 15, 55], ['MC-40a', 40, 18.5, 60]] },
  { frame: 65, size: [79, 106, 119], models: [['MC-50a', 50, 22, 100], ['MC-65a', 65, 30, 115]] },
  { frame: 100, size: [94, 140, 135.8], models: [['MC-75a', 75, 37, 125], ['MC-85a', 85, 45, 135], ['MC-100a', 105, 55, 160]] },
  { frame: 150, size: [119, 158, 130.3], models: [['MC-130a', 130, 60, 200], ['MC-150a', 150, 75, 250]] },
  { frame: 225, size: [138, 203, 185.1], models: [['MC-185a', 185, 90, 300], ['MC-225a', 225, 132, 350]] },
];
for (const { frame, size, models } of CONTACTORS) {
  const variants: (Pick<LsDevice, 'no' | 'nc'> & { suffix: string })[] =
    frame === 18
      ? [
          { suffix: ' 1a', no: [['63', '64']], nc: [] },
          { suffix: ' 1b', no: [], nc: [['51', '52']] },
        ]
      : frame === 22
        ? [{ suffix: '', no: [['43', '44']], nc: [['31', '32']] }]
        : [{ suffix: '', ...AUX_2A2B }];
  for (const [model, amps, kw, ac1] of models) {
    for (const { suffix, no, nc } of variants) {
      const aux = [no.length && `${no.length}NO`, nc.length && `${nc.length}NC`].filter(Boolean).join('+');
      add({
        order: model + suffix,
        kind: 'contactor',
        model,
        w: size[0],
        h: size[1],
        d: size[2],
        poles: 3,
        amps,
        rating: `${amps}A`,
        spec: `${amps}A ${kw}kW`,
        description: `Contactor 3P ${amps}A ${comma(kw)}kW (AC-3 380V), AC-1 ${ac1}A, tiếp điểm phụ ${aux}`,
        group: frame <= 40 ? 'MC-6a … MC-40a' : 'MC-50a … MC-225a',
        frame,
        no,
        nc,
      });
    }
  }
}

// ---- thermal overload relays ----------------------------------------------------------------

const LOW = '0.1-0.16 0.16-0.25 0.25-0.4 0.4-0.63 0.63-1 1-1.6 1.6-2.5 2.5-4 4-6 5-8 6-9 7-10 9-13 12-18';
const THERMALS: { model: string; size: [number, number, number]; ranges: string; fits: string }[] = [
  { model: 'MT-12', size: [45, 73.2, 63.7], ranges: LOW, fits: 'MC-6a…18a' },
  { model: 'MT-32', size: [45, 74.55, 90], ranges: `${LOW} 16-22 18-25 22-32 28-40`, fits: 'MC-9b…40a' },
  { model: 'MT-63', size: [55, 80.6, 100], ranges: '4-6 5-8 6-9 7-10 9-13 12-18 16-22 18-25 24-36 28-40 34-50 45-65', fits: 'MC-50a, 65a' },
  { model: 'MT-95', size: [70, 97.2, 110], ranges: '7-10 9-13 12-18 16-22 18-25 24-36 28-40 34-50 45-65 54-75 63-85 70-95 80-100', fits: 'MC-75a…100a' },
  { model: 'MT-150', size: [95, 109, 113], ranges: '34-50 45-65 54-75 63-85 80-105 95-130 110-150', fits: 'MC-130a, 150a' },
  { model: 'MT-225', size: [147, 141, 184], ranges: '65-100 85-125 100-160 120-185 160-240', fits: 'MC-185a, 225a' },
];
for (const { model, size, ranges, fits } of THERMALS) {
  for (const range of ranges.split(' ')) {
    add({
      order: `${model}/3H ${range}A`,
      kind: 'thermal',
      model,
      w: size[0],
      h: size[1],
      d: size[2],
      poles: 3,
      amps: Number(range.split('-')[1]),
      rating: `${range}A`,
      spec: `${range}A`,
      description: `Rơ le nhiệt ${range.replace(/\./g, ',')}A, 3 phần tử nhiệt, lắp với ${fits}, tiếp điểm 1NC (95-96) + 1NO (97-98)`,
      group: `${model} (${fits})`,
      no: [['97', '98']],
      nc: [['95', '96']],
    });
  }
}

// ---- library parts --------------------------------------------------------------------------

export const LS_DEVICES: readonly LsDevice[] = devices;

const byKey = new Map(devices.map((d) => [d.key, d]));

/** The LS device a part key stands for. */
export function lsDevice(key: string | undefined): LsDevice | undefined {
  return key ? byKey.get(key) : undefined;
}

const DEVICE: Record<LsKind, (d: LsDevice) => string> = {
  mccb: (d) => (d.w * d.h > 80 * 135 ? 'mccb_large' : 'mccb_small'),
  mcb: () => 'mcb',
  contactor: (d) => (d.amps > 40 ? 'contactor_large' : 'contactor_small'),
  thermal: () => 'thermal_relay',
};
const LETTER: Record<LsKind, string> = { mccb: 'Q', mcb: 'Q', contactor: 'K', thermal: 'F' };
const SERIES: Record<LsKind, string> = { mccb: 'Metasol MCCB', mcb: 'BK MCB', contactor: 'Metasol MC', thermal: 'Metasol MT' };
const PDF = 'https://www.dalroad.com/wp-content/uploads/2015/04/';
const DATASHEET: Record<LsKind, string> = {
  mccb: `${PDF}160715_Metasol_MCCB_E.pdf`,
  mcb: 'https://baa.vn/document/bkh-type-ls-aptomat-cai-mcb-2281-catalog1.pdf',
  contactor: `${PDF}Metasol-MS_Catalog_EN_202105.pdf`,
  thermal: `${PDF}Metasol-MS_Catalog_EN_202105.pdf`,
};
const PHASE = ['L1', 'L2', 'L3', 'N'];

function connections(d: LsDevice): PartConnection[] {
  const out: PartConnection[] = [];
  for (let i = 0; i < d.poles; i++) {
    const [top, bottom] = d.poles > 2 && d.kind !== 'mcb' ? [PHASE[i], i < 3 ? `T${i + 1}` : 'N'] : [undefined, undefined];
    out.push({ designation: String(2 * i + 1), text: top, side: 'top' }, { designation: String(2 * i + 2), text: bottom, side: 'bottom' });
  }
  if (d.kind === 'contactor') out.push({ designation: 'A1', text: 'Cuộn hút', side: 'top' }, { designation: 'A2', text: 'Cuộn hút', side: 'bottom' });
  for (const [kind, pairs] of [['NO', d.no], ['NC', d.nc]] as const) {
    for (const [a, b] of pairs) out.push({ designation: a, text: kind, side: 'top' }, { designation: b, text: kind, side: 'bottom' });
  }
  return out;
}

const toPart = (d: LsDevice): LibraryPart => ({
  key: d.key,
  manufacturer: 'LS',
  manufacturerCode: 'LS',
  orderNr: d.order,
  typeNr: d.model,
  description: d.description,
  series: SERIES[d.kind],
  widthMm: d.w,
  heightMm: d.h,
  depthMm: d.d,
  codeLetter: LETTER[d.kind],
  deviceType: DEVICE[d.kind](d),
  connections: connections(d),
  datasheet: DATASHEET[d.kind],
  source: 'Có sẵn trong app',
  graphic: lsGraphic(d),
});

let parts: LibraryPart[] | null = null;
/** The ready-made parts, built the first time they are asked for. */
export function lsParts(): LibraryPart[] {
  parts ??= devices.map(toPart);
  return parts;
}
