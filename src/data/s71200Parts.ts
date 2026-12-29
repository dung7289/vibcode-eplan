import type { LibraryPart, PartConnection, PlcIo } from '../types';
import { boardX, s71200Graphic } from './s71200Fronts';

/**
 * Ready-made Siemens S7-1200 library: CPUs, signal modules, signal boards and RS232/RS485
 * modules, classic line and G2. Order numbers, sizes and pin tables from Siemens' S7-1200 and
 * S7-1200 G2 manual collections; the ones Siemens gives an .edz for were checked against it.
 */

/** Plug of the module: its name, the edge it is on, and its pins 1, 2, 3… */
export interface Plug {
  id: string;
  side: 'top' | 'bottom';
  pins: PartConnection[];
}

export type S7Family = 'cpu' | 'sm' | 'sb' | 'cm' | 'cpu2' | 'sm2' | 'sb2';

/** LEDs of one bracket on the front: "DI a" with the channel digits written under/over them. */
export interface LedGroup {
  label: string;
  digits: string[];
}

export interface S7Module {
  order: string;
  family: S7Family;
  /** Section of the palette. */
  group: string;
  description: string;
  w: number;
  h: number;
  d: number;
  /** The two lines printed on the front: "SM 1223", "DC/RLY". */
  name: string;
  sub: string;
  plugs: Plug[];
  /** LED brackets on the upper / lower bar (G2: left column of a pair / next one). */
  up: LedGroup[];
  lo: LedGroup[];
  /** PROFINET ports of a CPU. */
  ports?: number;
}

export const S7_GROUPS = ['CPU', 'DI', 'DO', 'DI/DO', 'AI', 'AO', 'AI/AO', 'Nhiệt độ (TC, RTD)', 'Board gắn CPU (SB)', 'Truyền thông RS232/RS485'] as const;
/** "G2 · DI": the same sections of the second generation. */
export const G2_PREFIX = 'G2 · ';

const letter = (byte: number, base: string) => String.fromCharCode(base.charCodeAt(0) + byte);

/**
 * Pins written short, separated by blanks:
 * I0..7 → DI a.0…a.7 · Q8 → DQ b.0 · AI0..1, AQ0 · "+"/"-" after a number: differential pair
 * (AI 0+, AI 0-) · "X" after a DQ: changeover contact · AI0M+ → RTD · "-" → n.c. ·
 * "-*3" → three of them · anything else is the pin's text (_ = blank).
 * Only one pin of a channel carries the channel (and so the address).
 */
function pins(src: string, byte0: string): PartConnection[] {
  const out: PartConnection[] = [];
  const add = (c: Omit<PartConnection, 'designation'>) => out.push({ designation: String(out.length + 1), ...c });
  for (const tok of src.trim().split(/\s+/)) {
    const nc = /^-(?:\*(\d+))?$/.exec(tok);
    if (nc) {
      for (let i = 0; i < Number(nc[1] ?? 1); i++) add({ text: 'n.c.' });
      continue;
    }
    const m = /^(AI|AQ|I|Q)(\d+)(?:\.\.(\d+))?(.*)$/.exec(tok);
    if (!m) {
      add({ text: tok.replace(/_/g, ' ') });
      continue;
    }
    const io: PlcIo = m[1] === 'I' ? 'DI' : m[1] === 'Q' ? 'DQ' : (m[1] as PlcIo);
    const suffix = m[4];
    for (let ch = Number(m[2]); ch <= Number(m[3] ?? m[2]); ch++) {
      const nr = io === 'DI' || io === 'DQ' ? `${letter(ch >> 3, byte0)}.${ch & 7}` : String(ch);
      const main = suffix === '' || suffix === '+' || suffix === 'M+';
      add({ text: `${io} ${nr}${/^M[+-]|^I[+-]/.test(suffix) ? ` ${suffix}` : suffix}`, io, channel: main ? ch : undefined });
    }
  }
  return out;
}

/** "X10^ L+ M FE | X12_ - Q0..3": plugs separated by |, ^ on the top edge, _ on the bottom one. */
function plugs(src: string, byte0 = 'a'): Plug[] {
  return src.split('|').map((part) => {
    const m = /^\s*(X\d+)([\^_])\s+([\s\S]*)$/.exec(part)!;
    return { id: m[1], side: m[2] === '^' ? 'top' : 'bottom', pins: pins(m[3], byte0) };
  });
}

/** "DI a 0-7; DI b 0-5" → LED brackets. */
function leds(src: string | undefined): LedGroup[] {
  if (!src) return [];
  return src.split(';').map((g) => {
    const m = /^\s*(.+?)\s+(\d+)-(\d+)\s*$/.exec(g)!;
    const dot = /\s[a-z]$/.test(m[1]) ? '.' : '';
    const digits: string[] = [];
    for (let i = Number(m[2]); i <= Number(m[3]); i++) digits.push(dot + i);
    return { label: m[1], digits };
  });
}

/** Pins of a double-row plug: odd numbers (left) and even numbers (right) given apart. */
const zip = (odd: string, even: string) => {
  const a = odd.split(' ');
  const b = even.split(' ');
  return a.map((t, i) => `${t} ${b[i]}`).join(' ');
};
/** Eight channels in a double row: n, n+4, n+1, n+5 … */
const pair8 = (k: string, from = 0) => [0, 1, 2, 3].map((i) => `${k}${from + i} ${k}${from + i + 4}`).join(' ');

const mods: S7Module[] = [];
interface Row {
  up?: string;
  lo?: string;
  byte0?: string;
  ports?: number;
}
function add(family: S7Family, group: string, order: string, size: [number, number, number], name: string, sub: string, description: string, plugText: string, r: Row = {}) {
  mods.push({
    order,
    family,
    group,
    description,
    w: size[0],
    h: size[1],
    d: size[2],
    name,
    sub,
    plugs: plugs(plugText, r.byte0),
    up: leds(r.up),
    lo: leds(r.lo),
    ports: r.ports,
  });
}

// ---- S7-1200 CPUs -------------------------------------------------------------------------

const DC = 'L+ M FE L+_OUT M_OUT 1M';
const AC = 'L1 N FE L+_OUT M_OUT 1M';
const TYPES: [string, string, boolean][] = [
  // supply/inputs/outputs, its power pins, relay outputs
  ['DC/DC/DC', DC, false],
  ['AC/DC/RLY', AC, true],
  ['DC/DC/RLY', DC, true],
];

function cpus(name: string, orders: string[], w: number, io: string, inputs: string, x11: string, relay: string, dc: string, r: Row) {
  TYPES.forEach(([type, power, rly], i) => {
    if (!orders[i]) return;
    add('cpu', 'CPU', orders[i], [w, 100, 75], name, type, `${name}, ${type}, ${io}`, `X10^ ${power} ${inputs} | X11^ ${x11} | X12_ ${rly ? relay : dc}`, r);
  });
}
cpus('CPU 1211C', ['6ES7211-1AE40-0XB0', '6ES7211-1BE40-0XB0', '6ES7211-1HE40-0XB0'], 90, '6DI/4DO/2AI', 'I0..5 -*2', '2M AI0..1', '1L Q0..3 -*3', '3L+ 3M Q0..3 -*2', { up: 'DI a 0-5', lo: 'DQ a 0-3', ports: 1 });
cpus('CPU 1212C', ['6ES7212-1AE40-0XB0', '6ES7212-1BE40-0XB0', '6ES7212-1HE40-0XB0'], 90, '8DI/6DO/2AI', 'I0..7', '2M AI0..1', '1L Q0..3 2L Q4..5', '3L+ 3M Q0..5', { up: 'DI a 0-7', lo: 'DQ a 0-5', ports: 1 });
cpus('CPU 1214C', ['6ES7214-1AG40-0XB0', '6ES7214-1BG40-0XB0', '6ES7214-1HG40-0XB0'], 110, '14DI/10DO/2AI', 'I0..13', '2M AI0..1', '1L Q0..4 2L Q5..9', '3L+ 3M Q0..9', { up: 'DI a 0-7; DI b 0-5', lo: 'DQ a 0-7; DQ b 0-1', ports: 1 });
cpus('CPU 1215C', ['6ES7215-1AG40-0XB0', '6ES7215-1BG40-0XB0', '6ES7215-1HG40-0XB0'], 130, '14DI/10DO/2AI/2AO', 'I0..13', '2M AQ0..1 3M AI0..1', '1L Q0..4 2L Q5..9', '4L+ 4M Q0..9', { up: 'DI a 0-7; DI b 0-5', lo: 'DQ a 0-7; DQ b 0-1', ports: 2 });
add(
  'cpu', 'CPU', '6ES7217-1AG40-0XB0', [150, 100, 75], 'CPU 1217C', 'DC/DC/DC', 'CPU 1217C, DC/DC/DC, 14DI/10DO/2AI/2AO',
  `X10^ ${DC} I0..9 | X11^ 2M 2M I10+ I10- I11+ I11- I12+ I12- I13+ I13- | X12^ 3M AQ0..1 4M AI0..1 | X13_ 5M 5M Q0+ Q0- Q1+ Q1- Q2+ Q2- Q3+ Q3- 6L+ 6M Q4..9`,
  { up: 'DI a 0-7; DI b 0-5', lo: 'DQ a 0-7; DQ b 0-1', ports: 2 },
);

// ---- S7-1200 signal modules ---------------------------------------------------------------

const M45: [number, number, number] = [45, 100, 75];
const M70: [number, number, number] = [70, 100, 75];
const di16 = (a: string, x: string, y: string) => `X10^ ${a} I0..3 | X11^ FE - ${x} I4..7${y}`;

add('sm', 'DI', '6ES7221-1BF32-0XB0', M45, 'SM 1221', 'DC', 'DIGITAL INPUT SM 1221, 8DI, 24V DC', 'X10^ FE - 1M I0..3 | X11_ -*2 2M I4..7', { up: 'DI a 0-3', lo: 'DI a 4-7' });
add('sm', 'DI', '6ES7221-1BH32-0XB0', M45, 'SM 1221', 'DC', 'DIGITAL INPUT SM 1221, 16DI, 24V DC', `${di16('-*2 1M', '2M', '')} | X12_ -*2 3M I8..11 | X13_ -*2 4M I12..15`, { up: 'DI a 0-7', lo: 'DI b 0-7' });

add('sm', 'DO', '6ES7222-1BF32-0XB0', M45, 'SM 1222', 'DC', 'DIGITAL OUTPUT SM 1222, 8DO, 24V DC', 'X10^ L+ M FE Q0..3 | X11_ -*3 Q4..7', { up: 'DQ a 0-3', lo: 'DQ a 4-7' });
add('sm', 'DO', '6ES7222-1HF32-0XB0', M45, 'SM 1222', 'RLY', 'DIGITAL OUTPUT SM 1222, 8DO, RELAY 2A', 'X10^ L+ M FE 1L Q0..2 | X11_ - 2L Q3..7', { up: 'DQ a 0-2', lo: 'DQ a 3-7' });
add(
  'sm', 'DO', '6ES7222-1XF32-0XB0', M70, 'SM 1222', 'RLY', 'DIGITAL OUTPUT SM 1222, 8DO, RELAY 2A CHANGEOVER',
  'X10^ L+ M -*2 0L Q0X Q0 - 1L Q1X Q1 | X11^ FE -*3 2L Q2X Q2 - 3L Q3X Q3 | X12_ -*4 4L Q4X Q4 - 5L Q5X Q5 | X13_ -*4 6L Q6X Q6 - 7L Q7X Q7',
  { up: 'DQ a 0-3', lo: 'DQ a 4-7' },
);
const dq16dc = 'X10^ L+ M - Q0..3 | X11^ FE -*2 Q4..7 | X12_ -*3 Q8..11 | X13_ -*3 Q12..15';
add('sm', 'DO', '6ES7222-1BH32-0XB0', M45, 'SM 1222', 'DC', 'DIGITAL OUTPUT SM 1222, 16DO, 24V DC', dq16dc, { up: 'DQ a 0-7', lo: 'DQ b 0-7' });
add('sm', 'DO', '6ES7222-1BH32-1XB0', M45, 'SM 1222', 'DC', 'DIGITAL OUTPUT SM 1222, 16DO, 24V DC SINK', dq16dc, { up: 'DQ a 0-7', lo: 'DQ b 0-7' });
add('sm', 'DO', '6ES7222-1HH32-0XB0', M45, 'SM 1222', 'RLY', 'DIGITAL OUTPUT SM 1222, 16DO, RELAY 2A', 'X10^ L+ M 1L Q0..3 | X11^ FE - 2L Q4..7 | X12_ -*4 3L Q8..9 | X13_ 4L Q10..15', { up: 'DQ a 0-7', lo: 'DQ b 0-7' });

const LDS8 = { up: 'DI a 0-7', lo: 'DQ a 0-7' };
const LDS16 = { up: 'DI a 0-7; DI b 0-7', lo: 'DQ a 0-7; DQ b 0-7' };
add('sm', 'DI/DO', '6ES7223-1BH32-0XB0', M45, 'SM 1223', 'DC/DC', 'DIGITAL I/O SM 1223, 8DI/8DO, 24V DC', `${di16('L+ M 1M', '2M', '')} | X12_ -*3 Q0..3 | X13_ -*3 Q4..7`, LDS8);
add('sm', 'DI/DO', '6ES7223-1PH32-0XB0', M45, 'SM 1223', 'DC/RLY', 'DIGITAL I/O SM 1223, 8DI/8DO, DC/RELAY', `${di16('L+ M 1M', '2M', '')} | X12_ -*2 1L Q0..3 | X13_ -*2 2L Q4..7`, LDS8);
add('sm', 'DI/DO', '6ES7223-1QH32-0XB0', M45, 'SM 1223', 'AC/RLY', 'DIGITAL I/O SM 1223, 8DI 120/230V AC/8DO RELAY', `${di16('L+ M 1N', '2N', '')} | X12_ -*2 1L Q0..3 | X13_ -*2 2L Q4..7`, LDS8);
const di16wide = 'X10^ L+ M 1M I0..7 | X11^ FE - 2M I8..15';
add('sm', 'DI/DO', '6ES7223-1BL32-0XB0', M70, 'SM 1223', 'DC/DC', 'DIGITAL I/O SM 1223, 16DI/16DO, 24V DC', `${di16wide} | X12_ -*3 Q0..7 | X13_ -*3 Q8..15`, LDS16);
add('sm', 'DI/DO', '6ES7223-1BL32-1XB0', M70, 'SM 1223', 'DC/DC', 'DIGITAL I/O SM 1223, 16DI/16DO, 24V DC SINK', `${di16wide} | X12_ -*3 Q0..7 | X13_ -*3 Q8..15`, LDS16);
add('sm', 'DI/DO', '6ES7223-1PL32-0XB0', M70, 'SM 1223', 'DC/RLY', 'DIGITAL I/O SM 1223, 16DI/16DO, DC/RELAY', `${di16wide} | X12_ 1L Q0..3 - 2L Q4..7 | X13_ 3L Q8..11 - 4L Q12..15`, LDS16);

const diff = (k: string, from: number, to: number) => {
  const t: string[] = [];
  for (let i = from; i <= to; i++) t.push(`${k}${i}+ ${k}${i}-`);
  return t.join(' ');
};
const ai4 = `X10^ L+ M FE ${diff('AI', 0, 1)} | X11_ -*3 ${diff('AI', 2, 3)}`;
const ai8 = `X10^ L+ M FE ${diff('AI', 0, 1)} | X11^ -*3 ${diff('AI', 2, 3)} | X12_ -*3 ${diff('AI', 4, 5)} | X13_ -*3 ${diff('AI', 6, 7)}`;
add('sm', 'AI', '6ES7231-4HD32-0XB0', M45, 'SM 1231', 'AI', 'ANALOG INPUT SM 1231, 4AI, 13 BIT', ai4, { up: 'AI 0-3' });
add('sm', 'AI', '6ES7231-5ND32-0XB0', M45, 'SM 1231', 'AI', 'ANALOG INPUT SM 1231, 4AI, 16 BIT', ai4, { up: 'AI 0-3' });
add('sm', 'AI', '6ES7231-4HF32-0XB0', M45, 'SM 1231', 'AI', 'ANALOG INPUT SM 1231, 8AI, 13 BIT', ai8, { up: 'AI 0-3', lo: 'AI 4-7' });

add('sm', 'Nhiệt độ (TC, RTD)', '6ES7231-5QD32-0XB0', M45, 'SM 1231', 'TC', 'ANALOG INPUT SM 1231 TC, 4AI THERMOCOUPLE', ai4, { up: 'AI 0-3' });
add('sm', 'Nhiệt độ (TC, RTD)', '6ES7231-5QF32-0XB0', M45, 'SM 1231', 'TC', 'ANALOG INPUT SM 1231 TC, 8AI THERMOCOUPLE', ai8, { up: 'AI 0-3', lo: 'AI 4-7' });
const rtd = (i: number) => `AI${i}M+ AI${i}M- AI${i}I+ AI${i}I-`;
add('sm', 'Nhiệt độ (TC, RTD)', '6ES7231-5PD32-0XB0', M45, 'SM 1231', 'RTD', 'ANALOG INPUT SM 1231 RTD, 4AI RTD', `X10^ L+ M FE ${rtd(0)} | X11^ -*3 ${rtd(1)} | X12_ -*3 ${rtd(2)} | X13_ -*3 ${rtd(3)}`, { up: 'AI 0-3' });
add(
  'sm', 'Nhiệt độ (TC, RTD)', '6ES7231-5PF32-0XB0', M70, 'SM 1231', 'RTD', 'ANALOG INPUT SM 1231 RTD, 8AI RTD',
  `X10^ L+ M FE ${rtd(0)} ${rtd(1)} | X11^ -*3 ${rtd(2)} ${rtd(3)} | X12_ -*3 ${rtd(4)} ${rtd(5)} | X13_ -*3 ${rtd(6)} ${rtd(7)}`,
  { up: 'AI 0-3', lo: 'AI 4-7' },
);

add('sm', 'AO', '6ES7232-4HB32-0XB0', M45, 'SM 1232', 'AQ', 'ANALOG OUTPUT SM 1232, 2AO', 'X10^ L+ M FE -*4 | X11_ -*3 AQ0M AQ0 AQ1M AQ1', { lo: 'AQ 0-1' });
add('sm', 'AO', '6ES7232-4HD32-0XB0', M45, 'SM 1232', 'AQ', 'ANALOG OUTPUT SM 1232, 4AO', 'X10^ L+ M FE -*4 | X12_ -*3 AQ0M AQ0 AQ1M AQ1 | X13_ -*3 AQ2M AQ2 AQ3M AQ3', { lo: 'AQ 0-3' });
add('sm', 'AI/AO', '6ES7234-4HE32-0XB0', M45, 'SM 1234', 'AI/AQ', 'ANALOG I/O SM 1234, 4AI/2AO', `X10^ L+ M FE ${diff('AI', 0, 1)} | X11^ -*3 ${diff('AI', 2, 3)} | X13_ -*3 AQ0M AQ0 AQ1M AQ1`, { up: 'AI 0-3', lo: 'AQ 0-1' });

// ---- S7-1200 signal boards and communication ----------------------------------------------

const BOARD: [number, number, number] = [38, 62, 21];
const SB = 'Board gắn CPU (SB)';
const sb = (order: string, name: string, sub: string, description: string, p: string, r: Row = {}) => add('sb', SB, order, BOARD, name, sub, description, `X19_ ${p}`, { byte0: 'e', ...r });
sb('6ES7221-3BD30-0XB0', 'SB 1221', 'DC', 'SIGNAL BOARD SB 1221, 4DI, 24V DC 200KHZ', 'L+ M I0..3', { up: 'DI e 0-3' });
sb('6ES7221-3AD30-0XB0', 'SB 1221', 'DC', 'SIGNAL BOARD SB 1221, 4DI, 5V DC 200KHZ', 'L+ M I0..3', { up: 'DI e 0-3' });
sb('6ES7222-1BD30-0XB0', 'SB 1222', 'DC', 'SIGNAL BOARD SB 1222, 4DO, 24V DC 200KHZ', 'L+ M Q0..3', { lo: 'DQ e 0-3' });
sb('6ES7222-1AD30-0XB0', 'SB 1222', 'DC', 'SIGNAL BOARD SB 1222, 4DO, 5V DC 200KHZ', 'L+ M Q0..3', { lo: 'DQ e 0-3' });
sb('6ES7223-0BD30-0XB0', 'SB 1223', 'DC/DC', 'SIGNAL BOARD SB 1223, 2DI/2DO, 24V DC', 'L+ M I0..1 Q0..1', { up: 'DI e 0-1', lo: 'DQ e 0-1' });
sb('6ES7223-3BD30-0XB0', 'SB 1223', 'DC/DC', 'SIGNAL BOARD SB 1223, 2DI/2DO, 24V DC 200KHZ', 'L+ M I0..1 Q0..1', { up: 'DI e 0-1', lo: 'DQ e 0-1' });
sb('6ES7223-3AD30-0XB0', 'SB 1223', 'DC/DC', 'SIGNAL BOARD SB 1223, 2DI/2DO, 5V DC 200KHZ', 'L+ M I0..1 Q0..1', { up: 'DI e 0-1', lo: 'DQ e 0-1' });
// AI 0+ is on two pins; the second one has no address.
sb('6ES7231-4HA30-0XB0', 'SB 1231', 'AI', 'SIGNAL BOARD SB 1231, 1AI', '-*2 AI_R AI0+ AI0+ AI0-', { up: 'AI 0-0' });
sb('6ES7231-5QA30-0XB0', 'SB 1231', 'TC', 'SIGNAL BOARD SB 1231 TC, 1AI THERMOCOUPLE', '-*4 AI0- AI0+', { up: 'AI 0-0' });
sb('6ES7231-5PA30-0XB0', 'SB 1231', 'RTD', 'SIGNAL BOARD SB 1231 RTD, 1AI RTD', `-*2 ${rtd(0)}`, { up: 'AI 0-0' });
sb('6ES7232-4HA30-0XB0', 'SB 1232', 'AQ', 'SIGNAL BOARD SB 1232, 1AO', 'AQ0M AQ0 FE -*3', { lo: 'AQ 0-0' });

const COM = 'Truyền thông RS232/RS485';
add('sb', COM, '6ES7241-1CH30-1XB0', BOARD, 'CB 1241', 'RS485', 'COMMUNICATION BOARD CB 1241, RS485', 'X20_ M TA T/RA T/RB TB RTS');
add('cm', COM, '6ES7241-1CH32-0XB0', [30, 100, 75], 'CM 1241', 'RS422/485', 'COMMUNICATION MODULE CM 1241, RS422/485', 'X30_ GND TxD+ RxD/TxD+_(B) RTS GND +5V - RxD/TxD-_(A) TxD-');
add('cm', COM, '6ES7241-1AH32-0XB0', [30, 100, 75], 'CM 1241', 'RS232', 'COMMUNICATION MODULE CM 1241, RS232', 'X30_ DCD RxD TxD DTR GND DSR RTS CTS RI');

// ---- S7-1200 G2 ---------------------------------------------------------------------------

const DC2 = 'L+ FE - L+_OUT M M_OUT';
const AC2 = 'L1 FE - L+_OUT N M_OUT';
function cpus2(name: string, orders: string[], w: number, io: string, x10: string, relay: string, dc: string, r: Row) {
  TYPES.forEach(([type, power, rly], i) =>
    add('cpu2', `${G2_PREFIX}CPU`, orders[i], [w, 125, 100], name, type, `SIMATIC S7-1200 G2 ${name}, ${type}, ${io}`, `X10^ ${x10} | X80_ ${power === DC ? DC2 : AC2} | X11_ ${rly ? relay : dc}`, r),
  );
}
cpus2(
  'CPU 1212C', ['6ES7212-1AG50-0XB0', '6ES7212-1BG50-0XB0', '6ES7212-1HG50-0XB0'], 70, '8DI/6DO',
  zip('I0 I1 I2 I3 I4', 'I5 I6 I7 1M 1M'), zip('1L Q0 Q1 Q2', '1L Q3 Q4 Q5'), zip('2M Q0 Q1 Q2', '2L+ Q3 Q4 Q5'),
  { up: 'DI a 0-7', lo: 'DQ a 0-5', ports: 2 },
);
cpus2(
  'CPU 1214C', ['6ES7214-1AH50-0XB0', '6ES7214-1BH50-0XB0', '6ES7214-1HH50-0XB0'], 80, '14DI/10DO',
  zip('I0 I1 I2 I3 I4 I5 I6 I7', 'I8 I9 I10 I11 I12 I13 1M 1M'), zip('1L Q0 Q1 Q2 Q3 Q4', '1L Q5 Q6 Q7 Q8 Q9'), zip('2M Q0 Q1 Q2 Q3 Q4', '2L+ Q5 Q6 Q7 Q8 Q9'),
  { up: 'DI a 0-7; DI b 0-5', lo: 'DQ a 0-7; DQ b 0-1', ports: 2 },
);

const S2: [number, number, number] = [30, 125, 100];
const sm2 = (g: string, order: string, name: string, sub: string, description: string, p: string, r: Row) => add('sm2', G2_PREFIX + g, order, S2, name, sub, description, p, r);
sm2('DI', '6ES7221-1BH50-0XB0', 'SM 1221', 'DC', 'S7-1200 G2 SM 1221, 16DI, 24V DC', `X10^ 1M 2M ${pair8('I')} | X11_ 3M 4M ${pair8('I', 8)}`, { up: 'DI a 0-7', lo: 'DI b 0-7' });
sm2('DO', '6ES7222-5BH50-0XB0', 'SM 1222', 'DC', 'S7-1200 G2 SM 1222, 16DO, 24V DC', `X10^ 1L+ 1M ${pair8('Q')} | X11_ 2L+ 2M ${pair8('Q', 8)}`, { up: 'DQ a 0-7', lo: 'DQ b 0-7' });
sm2('DO', '6ES7222-5HH50-0XB0', 'SM 1222', 'RLY', 'S7-1200 G2 SM 1222, 16DO, RELAY', `X10^ 1L 1L ${pair8('Q')} -*4 | X11_ L+ M -*2 ${pair8('Q', 8)} 2L 2L`, { up: 'DQ a 0-7', lo: 'DQ b 0-7' });
sm2('DI/DO', '6ES7223-5BH50-0XB0', 'SM 1223', 'DC/DC', 'S7-1200 G2 SM 1223, 8DI/8DO, 24V DC', `X10^ 1M 2M ${pair8('I')} | X11_ L+ M ${pair8('Q')}`, LDS8);
sm2('DI/DO', '6ES7223-5PH50-0XB0', 'SM 1223', 'DC/RLY', 'S7-1200 G2 SM 1223, 8DI/8DO, DC/RELAY', `X10^ 1M 2M ${pair8('I')} | X11_ L+ M -*2 ${pair8('Q')} 1L 1L`, LDS8);
const aqs = (from: number, to: number) => {
  const t: string[] = [];
  for (let i = from; i <= to; i++) t.push(`AQ${i} AQ${i}M`);
  return t.join(' ');
};
sm2('AI', '6ES7231-4HF50-0XB0', 'SM 1231', 'AI', 'S7-1200 G2 SM 1231, 8AI', `X10^ ${diff('AI', 0, 3)} -*2 | X11_ L+ M ${diff('AI', 4, 7)}`, { up: 'AI 0-3', lo: 'AI 4-7' });
sm2('AO', '6ES7232-4HF50-0XB0', 'SM 1232', 'AQ', 'S7-1200 G2 SM 1232, 8AO', `X10^ ${aqs(0, 3)} -*2 | X11_ L+ M ${aqs(4, 7)}`, { up: 'AQ 0-3', lo: 'AQ 4-7' });
sm2('AI/AO', '6ES7233-4HF50-0XB0', 'SM 1233', 'AI/AQ', 'S7-1200 G2 SM 1233, 4AI/4AO', `X10^ ${diff('AI', 0, 3)} -*2 | X11_ L+ M ${aqs(0, 3)}`, { up: 'AI 0-3', lo: 'AQ 0-3' });

const sb2 = (order: string, name: string, sub: string, description: string, p: string, r: Row) => add('sb2', G2_PREFIX + SB, order, [15, 62, 63], name, sub, description, `X19^ ${p}`, { byte0: 'c', ...r });
sb2('6ES7221-3BF50-0XB0', 'SB 1221', 'DC', 'S7-1200 G2 SB 1221, 8DI, 24V DC', `1M 1M ${pair8('I')}`, { up: 'DI c 0-7' });
sb2('6ES7222-5BF50-0XB0', 'SB 1222', 'DC', 'S7-1200 G2 SB 1222, 8DO, 24V DC', `L+ M ${pair8('Q')}`, { up: 'DQ c 0-7' });
const mix4 = `L+ M ${zip('I0 I1 I2 I3', 'Q0 Q1 Q2 Q3')}`;
sb2('6ES7223-7BF50-0XB0', 'SB 1223', 'DC', 'S7-1200 G2 SB 1223, 4DI/4DO, 24V DC', mix4, { up: 'DI c 0-3', lo: 'DQ c 0-3' });
sb2('6ES7223-7AF50-0XB0', 'SB 1223', 'DC', 'S7-1200 G2 SB 1223, 4DI/4DO, 5V DC', mix4, { up: 'DI c 0-3', lo: 'DQ c 0-3' });
sb2('6ES7231-4HD50-0XB0', 'SB 1231', 'AI', 'S7-1200 G2 SB 1231, 4AI', `L+ M ${diff('AI', 0, 3)}`, { up: 'AI 0-3' });
sb2('6ES7232-4HD50-0XB0', 'SB 1232', 'AQ', 'S7-1200 G2 SB 1232, 4AO', `L+ M ${aqs(0, 3)}`, { up: 'AQ 0-3' });
sb2('6ES7233-4HD50-0XB0', 'SB 1233', 'AI/AQ', 'S7-1200 G2 SB 1233, 2AI/2AO', 'L+ M AI0+ AQ0 AI0- AQ1 AI1+ AQ0M AI1- AQ1M', { up: 'AI 0-1', lo: 'AQ 0-1' });

// ---- library parts ------------------------------------------------------------------------

export const S7_MODULES: readonly S7Module[] = mods;

const byKey = new Map(mods.map((m) => [`SIE.${m.order}`, m]));

/** The S7-1200 module a part key stands for (also a part the user imported from its .edz). */
export function s7Module(key: string | undefined): S7Module | undefined {
  return key ? byKey.get(key) : undefined;
}

/** Signal / communication board: sits in the front of a CPU, not on the rail. */
export function isS7Board(m: S7Module | undefined): boolean {
  return m?.family === 'sb' || m?.family === 'sb2';
}

/**
 * Where a board goes on a CPU's front (mm from the CPU's corner), undefined if it does not fit
 * that CPU: classic boards on classic CPUs, G2 ones on G2 CPUs (one or two places).
 */
export function boardPlaces(cpu: S7Module | undefined, board: S7Module | undefined): { x: number; y: number }[] {
  if (cpu?.family === 'cpu' && board?.family === 'sb') return [{ x: boardX(cpu), y: 23 }];
  if (cpu?.family === 'cpu2' && board?.family === 'sb2') return [43, 58.4].filter((x) => x + board.w <= cpu.w).map((x) => ({ x, y: 31.5 }));
  return [];
}

function toPart(m: S7Module): LibraryPart {
  const connections: PartConnection[] = m.plugs.flatMap((p) => {
    const seen = new Set<string>();
    return p.pins.map((c) => {
      const id = `${c.io}${c.channel}`;
      const again = c.channel !== undefined && seen.has(id);
      seen.add(id);
      return { ...c, channel: again ? undefined : c.channel, group: p.id, side: p.side };
    });
  });
  return {
    key: `SIE.${m.order}`,
    manufacturer: 'Siemens',
    manufacturerCode: 'SIE',
    orderNr: m.order,
    typeNr: m.order,
    description: m.description,
    series: m.family.endsWith('2') ? 'SIMATIC, S7-1200 G2' : 'SIMATIC, S7-1200',
    widthMm: m.w,
    heightMm: m.h,
    depthMm: m.d,
    codeLetter: 'K',
    deviceType: 'plc',
    connections,
    datasheet: `https://sieportal.siemens.com/en-ww/products-services/detail/${m.order.replace(/-/g, '')}`,
    source: 'Có sẵn trong app',
    graphic: s71200Graphic(m),
  };
}

let parts: LibraryPart[] | null = null;
/** The ready-made parts, built the first time they are asked for. */
export function s71200Parts(): LibraryPart[] {
  parts ??= mods.map(toPart);
  return parts;
}
