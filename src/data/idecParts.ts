import type { LibraryPart, PartConnection } from '../types';
import { idecGraphic } from './idecFronts';

/**
 * Ready-made IDEC plug-in relays RU2S (2 changeover contacts, 10 A) and RU4S (4, 6 A), every coil
 * voltage and version of the maker's catalogue. In the layout a relay sits in its slim DIN rail
 * socket (SM2S-05D, SY4S-05D), so the size of the part is that of the socket; the socket is
 * ordered by its own number and counted with the accessories.
 */

export type IdecBase = 'RU2S' | 'RU4S';

export interface IdecRelay {
  key: string;
  base: IdecBase;
  order: string;
  /** Number of changeover contacts and their current (A). */
  poles: 2 | 4;
  amps: number;
  /** Coil voltage ("24VDC") and kind. */
  volts: string;
  ac: boolean;
  /** With the latching lever to switch it by hand. */
  lever: boolean;
  socket: string;
  w: number;
  h: number;
  d: number;
  /** Contacts by the pin numbers: [NO or NC, common]. */
  no: [string, string][];
  nc: [string, string][];
  spec: string;
  description: string;
  group: string;
}

/** Coil code: voltage, coil current (mA; AC at 50 Hz). */
const COILS: Record<string, [string, number]> = {
  A24: ['24VAC', 49.3],
  A100: ['100-110VAC', 11],
  A110: ['110-120VAC', 10],
  A200: ['200-220VAC', 5.5],
  A220: ['220-240VAC', 5],
  D6: ['6VDC', 155],
  D12: ['12VDC', 80],
  D24: ['24VDC', 44.7],
  D48: ['48VDC', 18],
  D100: ['100VDC', 9.7],
  D110: ['110VDC', 8.9],
};
const ALL = Object.keys(COILS);
const RC = ['A100', 'A110', 'A200', 'A220'];
const DIODE = ['D6', 'D12', 'D24', 'D48', 'D110'];
const MINUS_FIRST = 'có diode dập xung (chân 13 âm, 14 dương)';
const PLUS_FIRST = 'có diode dập xung, cực ngược (chân 13 dương, 14 âm)';
/** Versions: middle of the order number, latching lever, what is built in, coil codes. */
const VERSIONS: [string, boolean, string, string[]][] = [
  ['', true, '', ALL],
  ['R', true, 'có mạch RC dập xung', RC],
  ['D', true, MINUS_FIRST, DIODE],
  ['D1', true, PLUS_FIRST, ['D24']],
  ['C', false, '', ALL],
  ['CR', false, 'có mạch RC dập xung', RC],
  ['CD', false, MINUS_FIRST, DIODE],
  ['CD1', false, PLUS_FIRST, ['D24']],
];

/** Poles, contact current, socket with its width, height and the depth with the relay in it. */
const BASES: Record<IdecBase, { poles: 2 | 4; amps: number; kind: string; socket: string; w: number; numbers: number[] }> = {
  RU2S: { poles: 2, amps: 10, kind: 'DPDT', socket: 'SM2S-05D', w: 22, numbers: [1, 4] },
  RU4S: { poles: 4, amps: 6, kind: '4PDT', socket: 'SY4S-05D', w: 29, numbers: [1, 2, 3, 4] },
};
const SOCKET_H = 69.5;
/** Socket 30 mm deep, the relay stands about 35 mm above its face. */
const DEPTH = 65;

const comma = (v: number) => String(v).replace('.', ',');

export const IDEC_RELAYS: readonly IdecRelay[] = (['RU2S', 'RU4S'] as const).flatMap((base) =>
  VERSIONS.flatMap(([version, lever, extra, codes]) =>
    codes.map((code) => {
      const b = BASES[base];
      const [volts, ma] = COILS[code];
      const order = [base, version, code].filter(Boolean).join('-');
      return {
        key: `IDEC.${order}`,
        base,
        order,
        poles: b.poles,
        amps: b.amps,
        volts,
        ac: code[0] === 'A',
        lever,
        socket: b.socket,
        w: b.w,
        h: SOCKET_H,
        d: DEPTH,
        no: b.numbers.map((n): [string, string] => [String(4 + n), String(8 + n)]),
        nc: b.numbers.map((n): [string, string] => [String(n), String(8 + n)]),
        spec: volts,
        description: [
          `Rơ le trung gian ${b.poles} tiếp điểm đảo (${b.kind}) ${b.amps}A`,
          `cuộn hút ${volts} ${comma(ma)}mA`,
          '250VAC/30VDC tải thuần trở',
          'có đèn báo',
          lever ? 'có cần gạt thử tay' : 'không có cần gạt thử tay',
          ...(extra ? [extra] : []),
          `cắm đế ${b.socket} (đặt mua riêng)`,
        ].join(', '),
        group: `${base} · ${b.poles} tiếp điểm ${b.amps}A · ${lever ? 'có' : 'không có'} cần gạt`,
      };
    }),
  ),
);

const byKey = new Map(IDEC_RELAYS.map((d) => [d.key, d]));

/** The IDEC relay a part key stands for. */
export function idecRelay(key: string | undefined): IdecRelay | undefined {
  return key ? byKey.get(key) : undefined;
}

function connectionsOf(d: IdecRelay): PartConnection[] {
  const pole = (c: string) => Number(c) - 8;
  return [
    ...d.nc.map(([a, c]) => ({ designation: a, text: `NC tiếp điểm ${pole(c)}`, group: 'Tiếp điểm', side: 'top' as const })),
    ...d.no.map(([a, c]) => ({ designation: a, text: `NO tiếp điểm ${pole(c)}`, group: 'Tiếp điểm', side: 'top' as const })),
    ...d.no.map(([, c]) => ({ designation: c, text: `Chung tiếp điểm ${pole(c)}`, group: 'Tiếp điểm', side: 'bottom' as const })),
    { designation: '13', text: 'Cuộn hút A1', group: 'Cuộn hút', side: 'bottom' },
    { designation: '14', text: 'Cuộn hút A2', group: 'Cuộn hút', side: 'bottom' },
  ];
}

let parts: LibraryPart[] | null = null;
export function idecParts(): LibraryPart[] {
  parts ??= IDEC_RELAYS.map((d) => ({
    key: d.key,
    manufacturer: 'IDEC',
    manufacturerCode: 'IDEC',
    orderNr: d.order,
    typeNr: d.order,
    description: d.description,
    series: 'RU',
    widthMm: d.w,
    heightMm: d.h,
    depthMm: d.d,
    codeLetter: 'K',
    deviceType: 'relay',
    connections: connectionsOf(d),
    datasheet: 'https://cdn.shopify.com/s/files/1/0695/1347/8453/files/RUrelay.pdf',
    source: 'Có sẵn trong app',
    graphic: idecGraphic(d),
  }));
  return parts;
}
