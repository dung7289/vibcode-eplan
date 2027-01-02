import type { LibraryPart, PartConnection } from '../types';
import { omronGraphic } from './omronFronts';

/**
 * Ready-made Omron S8VK power supplies, 24 VDC, 2.5 … 10 A.
 * Ratings, sizes and terminals from the maker's datasheets (S8VK-S, -X, -C, -G, -T) and the
 * selection table of the Value Design catalogue (S8VK-WA, -WB).
 */

export type OmronSeries = 'S' | 'X' | 'C' | 'G' | 'T' | 'WA' | 'WB';

export interface OmronSupply {
  key: string;
  series: OmronSeries;
  order: string;
  watts: number;
  amps: number;
  /** Current at boost for a short time; none on models without it. */
  boost: number | null;
  w: number;
  h: number;
  d: number;
  /** Three mains conductors; the S8VK-WA takes one phase as well. */
  threePhase: boolean;
  /** Push-in terminals, else screws. */
  pushIn: boolean;
  /** S8VK-X…A: with the display of voltage, current and life. */
  display: boolean;
  spec: string;
  description: string;
  group: string;
}

interface SeriesInfo {
  group: string;
  mains: string;
  spec: string;
  threePhase: boolean;
  pushIn: boolean;
}

const ONE = '1 pha 100-240VAC (90-350VDC)';
const SERIES: Record<OmronSeries, SeriesInfo> = {
  S: { group: 'S8VK-S · 1 pha, cắm Push-In', mains: '1 pha 100-240VAC', spec: '220VAC', threePhase: false, pushIn: true },
  X: { group: 'S8VK-X · 1 pha, có mạng EtherNet/IP + Modbus TCP', mains: ONE, spec: '220VAC', threePhase: false, pushIn: true },
  C: { group: 'S8VK-C · 1 pha, loại kinh tế', mains: ONE, spec: '220VAC', threePhase: false, pushIn: false },
  G: { group: 'S8VK-G · 1 pha, tăng dòng 120%', mains: ONE, spec: '220VAC', threePhase: false, pushIn: false },
  T: { group: 'S8VK-T · 3 pha 380-480VAC', mains: '3 pha 380-480VAC (chạy được 2 pha, 450-600VDC)', spec: '380VAC', threePhase: true, pushIn: false },
  WA: { group: 'S8VK-W · 3 pha, cắm Push-In', mains: '3 pha / 1 pha 200-240VAC (240-350VDC)', spec: '3P 220VAC', threePhase: true, pushIn: true },
  WB: { group: 'S8VK-W · 3 pha, cắm Push-In', mains: '3 pha / 2 pha 380-480VAC (450-810VDC)', spec: '380VAC', threePhase: true, pushIn: true },
};

// Series, code, W, A, boost A, width, height, depth.
const MODELS: [OmronSeries, string, number, number, number | null, number, number, number][] = [
  ['S', 'S06024', 60, 2.5, 3, 32, 90, 86],
  ['S', 'S12024', 120, 5, 6, 55, 90, 86],
  ['S', 'S24024', 240, 10, 15, 38, 124, 117.8],
  ['X', 'X06024-EIP', 60, 2.5, 3, 40, 90, 86],
  ['X', 'X09024-EIP', 90, 3.75, null, 55, 90, 86],
  ['X', 'X09024A-EIP', 90, 3.75, null, 55, 90, 86],
  ['X', 'X12024-EIP', 120, 5, 6, 55, 90, 86],
  ['X', 'X12024A-EIP', 120, 5, 6, 55, 90, 86],
  ['X', 'X24024-EIP', 240, 10, 15, 38, 124, 117],
  ['X', 'X24024A-EIP', 240, 10, 15, 38, 124, 117],
  ['C', 'C06024', 60, 2.5, null, 32, 90, 110],
  ['C', 'C12024', 120, 5, null, 40, 125, 122.2],
  ['C', 'C24024', 240, 10, null, 60, 125, 150],
  ['G', 'G06024', 60, 2.5, 3, 32, 90, 110],
  ['G', 'G12024', 120, 5, 6, 40, 125, 122.2],
  ['G', 'G24024', 240, 10, 12, 60, 125, 150],
  ['T', 'T12024', 120, 5, 6, 40, 125, 122.2],
  ['T', 'T24024', 240, 10, 12, 60, 125, 150],
  ['WA', 'WA24024', 240, 10, 15, 55, 124, 117],
  ['WB', 'WB24024', 240, 10, 15, 55, 124, 117],
];

/** The datasheets the data was read from (distributors' copies, except the catalogue). */
const DATASHEETS: Record<OmronSeries, string> = {
  S: 'https://docs.rs-online.com/5f64/A700000013470286.pdf',
  X: 'https://datasheet.chipsmall.com/S8VK-X09024-EIP/441473.pdf',
  C: 'https://files.valinonline.com/userfiles/documents/omron-switch-mode-power-supply-s8vk-c-2013.pdf',
  G: 'https://static.mercateo.com/37/6996b3ad28464d939bc17e037ed63c99/pdf/s8vk_eng_tds.pdf?v=253',
  T: 'https://codienhaiau.com/wp-content/uploads/2026/01/datasheet-bo-nguon-omron-s8vk-t.pdf',
  WA: 'https://files.omron.eu/downloads/latest/brochure/en/y235_value_design_for_panel_flyer_en.pdf',
  WB: 'https://files.omron.eu/downloads/latest/brochure/en/y235_value_design_for_panel_flyer_en.pdf',
};

const comma = (v: number) => String(v).replace('.', ',');

export const OMRON_SUPPLIES: readonly OmronSupply[] = MODELS.map(([series, code, watts, amps, boost, w, h, d]) => {
  const s = SERIES[series];
  const order = `S8VK-${code}`;
  const display = code.includes('A-EIP');
  return {
    key: `OMRON.${order}`,
    series,
    order,
    watts,
    amps,
    boost,
    w,
    h,
    d,
    threePhase: s.threePhase,
    pushIn: s.pushIn,
    display,
    spec: `${s.spec}/24VDC ${amps}A`,
    description: [
      `Bộ nguồn 24VDC ${comma(amps)}A ${watts}W`,
      s.mains,
      ...(boost ? [`tăng dòng tới ${comma(boost)}A trong thời gian ngắn`] : []),
      ...(series === 'X' ? ['EtherNet/IP + Modbus TCP'] : []),
      ...(display ? ['có màn hình'] : []),
      s.pushIn ? 'đấu dây Push-In' : 'đấu dây bắt vít',
      'gắn ray DIN',
    ].join(', '),
    group: s.group,
  };
});

const byKey = new Map(OMRON_SUPPLIES.map((d) => [d.key, d]));

/** The Omron power supply a part key stands for. */
export function omronSupply(key: string | undefined): OmronSupply | undefined {
  return key ? byKey.get(key) : undefined;
}

/** Diagram symbol of a supply, by its mains. */
export const supplyType = (d: OmronSupply) => (d.threePhase ? 'power_supply_3p' : 'power_supply');

/** Rating to write beside a symbol; the S8VK-WA on one phase has no "3P". */
export const supplySpec = (d: OmronSupply, type: string) => (type === 'power_supply' ? d.spec.replace('3P ', '') : d.spec);

/** Mains terminals as printed, left to right. */
export function inputsOf(d: OmronSupply): string[] {
  if (d.threePhase) return ['L1', 'L2', 'L3', 'PE'];
  return d.pushIn ? ['L1', 'L2', 'N1', 'N2', 'PE'] : ['L', 'N', 'PE'];
}
export const OUTPUTS = ['+V1', '+V2', '-V1', '-V2', '-V3'];

function connectionsOf(d: OmronSupply): PartConnection[] {
  return [
    ...OUTPUTS.map((designation) => ({ designation, text: designation[0] === '+' ? 'Ra +24VDC' : 'Ra 0V', group: 'Ngõ ra', side: 'top' as const })),
    ...inputsOf(d).map((designation) => ({
      designation,
      text: designation === 'PE' ? 'Nối đất' : designation[0] === 'N' ? 'Trung tính' : `Pha ${designation}`,
      group: 'Nguồn vào',
      side: 'bottom' as const,
    })),
  ];
}

let parts: LibraryPart[] | null = null;
export function omronParts(): LibraryPart[] {
  parts ??= OMRON_SUPPLIES.map((d) => ({
    key: d.key,
    manufacturer: 'Omron',
    manufacturerCode: 'OMRON',
    orderNr: d.order,
    typeNr: d.order,
    description: d.description,
    series: `S8VK-${d.series}`,
    widthMm: d.w,
    heightMm: d.h,
    depthMm: d.d,
    codeLetter: 'V',
    deviceType: 'power_supply',
    connections: connectionsOf(d),
    datasheet: DATASHEETS[d.series],
    source: 'Có sẵn trong app',
    graphic: omronGraphic(d),
  }));
  return parts;
}
