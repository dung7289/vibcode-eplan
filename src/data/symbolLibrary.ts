import type { Pin, PinDir, SymbolDef, SymbolShape } from '../types';

// IEC 60617 schematic symbols drawn the way EPLAN Electric P8 draws them
// (thin black lines, terminal designations next to each connection point,
// device tag written to the left). Units are canvas px on a 20px grid
// (≈ EPLAN's 4 mm grid): every pin sits on a multiple of 20 so symbols snap
// together and wires stay straight.

const G = 20;

const line = (...points: number[]): SymbolShape => ({ kind: 'line', points });
const dashed = (...points: number[]): SymbolShape => ({ kind: 'line', points, dash: [4, 3] });
const text = (
  x: number,
  y: number,
  t: string,
  fontSize = 9,
  extra: { width?: number; align?: 'left' | 'center' | 'right'; bold?: boolean } = {},
): SymbolShape => ({ kind: 'text', x, y, text: t, fontSize, ...extra });

/** Polyline approximating a circular arc (angles in degrees, screen coords: +y is down). */
function arc(cx: number, cy: number, r: number, from: number, to: number, steps = 10): SymbolShape {
  const points: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    points.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return { kind: 'line', points };
}

/** y where a vertical lead at x first meets a circle (cx, cy, r) coming from above. */
function circleTop(x: number, cx: number, cy: number, r: number): number {
  return cy - Math.sqrt(Math.max(0, r * r - (x - cx) * (x - cx)));
}

// ---------------------------------------------------------------------------
// Multi-pole switching devices (breakers, contactor main contacts)
// ---------------------------------------------------------------------------

type PoleKind = 'breaker' | 'contactor';

/** One switching pole on lead x: fixed contact at y=26, blade pivoting at y=54, total height 80. */
function pole(x: number, kind: PoleKind): SymbolShape[] {
  const shapes: SymbolShape[] = [line(x, 0, x, 26), line(x, 54, x - 12, 30), line(x, 54, x, 80)];
  if (kind === 'breaker') {
    // circuit-breaker function: small cross on the fixed contact
    shapes.push(line(x - 3, 23, x + 3, 29), line(x - 3, 29, x + 3, 23));
  } else {
    // contactor function: half circle on the fixed contact
    shapes.push(arc(x, 26, 3, 0, 180, 8));
  }
  return shapes;
}

function polePins(xs: number[], height: number): Pin[] {
  return xs.flatMap((x, i) => [
    { id: `p${2 * i + 1}`, x, y: 0, label: String(2 * i + 1) },
    { id: `p${2 * i + 2}`, x, y: height, label: String(2 * i + 2) },
  ]);
}

function breaker(opts: { type: string; label: string; poles: number; trip: boolean; defaultSpec: string }): SymbolDef {
  const xs = Array.from({ length: opts.poles }, (_, i) => 2 * G + i * G);
  const last = xs[xs.length - 1];
  const draw: SymbolShape[] = xs.flatMap((x) => pole(x, 'breaker'));
  if (opts.trip) {
    // thermal-magnetic release box "I>" linked to all poles
    draw.push({ kind: 'rect', x: 0, y: 34, width: 20, height: 16 }, text(0, 37, 'I>', 10, { width: 20, align: 'center' }));
    draw.push(dashed(20, 42, last - 6, 42));
  } else {
    // manual actuator (hand lever)
    draw.push(line(10, 36, 10, 48), line(10, 36, 14, 36), dashed(10, 42, last - 6, 42));
  }
  return {
    type: opts.type,
    label: opts.label,
    category: 'Đóng cắt & bảo vệ',
    width: last + G,
    height: 4 * G,
    pins: polePins(xs, 4 * G),
    draw,
    tagPrefix: 'Q',
    defaultSpec: opts.defaultSpec,
  };
}

// ---------------------------------------------------------------------------
// Single contacts (aux contacts, push buttons, switches) — 40 x 60, lead at x=20
// ---------------------------------------------------------------------------

const NO_CONTACT: SymbolShape[] = [line(20, 0, 20, 22), line(20, 40, 10, 21), line(20, 40, 20, 60)];
const NC_CONTACT: SymbolShape[] = [line(20, 0, 20, 22), line(20, 22, 30, 22), line(20, 40, 32, 19), line(20, 40, 20, 60)];

/** Push-button actuator "E" on the left, dashed link to the blade. */
const pushActuator = (bladeX: number): SymbolShape[] => [line(7, 24, 3, 24, 3, 36, 7, 36), dashed(3, 30, bladeX, 30)];
/** Rotary / selector actuator. */
const turnActuator = (bladeX: number): SymbolShape[] => [line(8, 24, 4, 24, 4, 36, 0, 36), dashed(4, 30, bladeX, 30)];
/** Emergency stop mushroom head. */
const mushroomActuator = (bladeX: number): SymbolShape[] => [arc(5, 30, 6, 90, 270, 10), line(5, 24, 5, 36), dashed(5, 30, bladeX, 30)];

function contactPins(top: string, bottom: string): Pin[] {
  return [
    { id: 'p1', x: 20, y: 0, label: top },
    { id: 'p2', x: 20, y: 60, label: bottom },
  ];
}

// ---------------------------------------------------------------------------
// Motor drives (VFD, soft starter): mains L1 L2 L3 + PE on top, motor U V W at the bottom
// ---------------------------------------------------------------------------

/** Mains pin → motor pin of a drive (the power path through it). */
export const DRIVE_PATH: Record<string, string> = { l1: 'u', l2: 'v', l3: 'w', u: 'l1', v: 'l2', w: 'l3' };

function drive(type: string, label: string, inner: SymbolShape[], defaultSpec: string): SymbolDef {
  const xs = [20, 40, 60];
  return {
    type,
    label,
    category: 'Động cơ & nguồn',
    width: 100,
    height: 120,
    pins: [
      ...xs.map((x, i) => ({ id: `l${i + 1}`, x, y: 0, label: `L${i + 1}` })),
      { id: 'pe', x: 80, y: 0, label: 'PE' },
      ...xs.map((x, i) => ({ id: 'uvw'[i], x, y: 120, label: 'UVW'[i] })),
    ],
    draw: [
      { kind: 'rect', x: 6, y: 20, width: 88, height: 80 },
      ...xs.flatMap((x) => [line(x, 0, x, 20), line(x, 100, x, 120)]),
      line(80, 0, 80, 20),
      ...inner,
    ],
    tagPrefix: 'T',
    defaultSpec,
  };
}

// ---------------------------------------------------------------------------
// Measuring instruments and surge arresters
// ---------------------------------------------------------------------------

/** Measuring instrument: circle with the quantity letter, leads x1 (top) / x2 (bottom). */
function meter(type: string, label: string, letter: string): SymbolDef {
  return {
    type,
    label,
    category: 'Đo lường',
    width: 40,
    height: 60,
    pins: [
      { id: 'p1', x: 20, y: 0, label: 'X1' },
      { id: 'p2', x: 20, y: 60, label: 'X2' },
    ],
    draw: [line(20, 0, 20, 17), { kind: 'circle', x: 20, y: 30, radius: 13 }, text(7, 24, letter, 13, { width: 26, align: 'center' }), line(20, 43, 20, 60)],
    tagPrefix: 'P',
  };
}

/** Surge arrester (EPLAN USP_n "Discharger"): per pole a box with an arrow down, poles linked. */
function surgeArrester(poles: number): SymbolDef {
  const xs = Array.from({ length: poles }, (_, i) => G + i * 2 * G);
  const draw: SymbolShape[] = xs.flatMap((x) => [
    line(x, 0, x, 16),
    { kind: 'rect' as const, x: x - 6, y: 16, width: 12, height: 28 },
    line(x, 16, x, 32),
    { kind: 'line' as const, points: [x - 4, 26, x, 33, x + 4, 26], closed: true, fill: true },
    line(x, 44, x, 60),
  ]);
  for (let i = 1; i < xs.length; i++) draw.push(dashed(xs[i - 1] + 6, 30, xs[i] - 6, 30));
  return {
    type: `surge_arrester_${poles}p`,
    label: `Chống sét lan truyền ${poles}P`,
    category: 'Đóng cắt & bảo vệ',
    width: xs[xs.length - 1] + G,
    height: 3 * G,
    pins: polePins(xs, 3 * G).map((p) => ({ ...p, label: '' })),
    draw,
    tagPrefix: 'F',
  };
}

/**
 * Box device (relay module, meter, VFD control terminals…): pins along the top and bottom
 * on 20 px stubs, a short mark in the top-left corner and the spec written inside.
 * An empty name leaves a place free, to make room for a designation of four wide letters.
 */
function box(o: {
  type: string;
  label: string;
  category: string;
  top: string[];
  bottom: string[];
  corner: string;
  extra?: SymbolShape[];
  tagPrefix: string;
  defaultSpec: string;
}): SymbolDef {
  const width = (Math.max(o.top.length, o.bottom.length) + 1) * G;
  const height = 5 * G;
  const row = (names: string[], side: string, y: number): Pin[] =>
    names
      .map((label, i) => ({ label, x: (i + 1) * G }))
      .filter((p) => p.label)
      .map((p, i) => ({ id: `${side}${i + 1}`, x: p.x, y, label: p.label }));
  const top = row(o.top, 't', 0);
  const bottom = row(o.bottom, 'b', height);
  return {
    type: o.type,
    label: o.label,
    category: o.category,
    width,
    height,
    pins: [...top, ...bottom],
    draw: [
      ...top.map((p) => line(p.x, 0, p.x, G)),
      ...bottom.map((p) => line(p.x, height - G, p.x, height)),
      { kind: 'rect', x: 0, y: G, width, height: 3 * G },
      text(3, G + 2, o.corner, 8, { bold: true }),
      ...(o.extra ?? []),
    ],
    tagPrefix: o.tagPrefix,
    defaultSpec: o.defaultSpec,
    specInside: { x: 0, y: 2.4 * G, width, align: 'center' },
  };
}

/** Two-wire 4-20 mA transmitter: IEC instrument circle with its letter code (PT, LT, FT). */
function transmitter(type: string, label: string, letters: string, defaultSpec: string): SymbolDef {
  const c = { cx: 30, cy: 52, r: 18 };
  return {
    type,
    label,
    category: 'Đo lường',
    width: 60,
    height: 80,
    pins: [
      { id: 'p1', x: 20, y: 0, label: '+' },
      { id: 'p2', x: 40, y: 0, label: '-' },
    ],
    draw: [
      line(20, 0, 20, circleTop(20, c.cx, c.cy, c.r)),
      line(40, 0, 40, circleTop(40, c.cx, c.cy, c.r)),
      { kind: 'circle', x: c.cx, y: c.cy, radius: c.r },
      text(c.cx - 18, c.cy - 6, letters, 11, { width: 36, align: 'center', bold: true }),
    ],
    tagPrefix: 'B',
    defaultSpec,
  };
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

const MOTOR3_C = { cx: 50, cy: 66, r: 26 };
const MOTOR1_C = { cx: 30, cy: 66, r: 26 };
const TR = { cx: 30, r: 14, c1: 36, c2: 60 };

// ---------------------------------------------------------------------------
// Connection points (EPLAN "Verbindungssymbole"): angle, T-node, cross.
// One point in the middle of a 2×2-grid box with a pin per wire direction; the
// short stubs show the shape before wires are attached. Autoconnect runs a wire
// out of every direction, so a T placed on a line splits it and branches off.
// ---------------------------------------------------------------------------

export const CONNECTION_CATEGORY = 'Điểm nối & chia dây';

const DIR_VEC: Record<PinDir, [number, number]> = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };

function connection(type: string, label: string, icon: string, dirs: PinDir[]): SymbolDef {
  const c = G;
  const draw: SymbolShape[] = dirs.map((d) => line(c, c, c + DIR_VEC[d][0] * G, c + DIR_VEC[d][1] * G));
  // IEC: a branching point (3 or 4 ways) is marked with a dot.
  if (dirs.length >= 3) draw.push({ kind: 'circle', x: c, y: c, radius: 3, fill: true });
  return {
    type,
    label,
    icon,
    category: CONNECTION_CATEGORY,
    width: 2 * G,
    height: 2 * G,
    connection: true,
    pins: dirs.map((d) => ({ id: d.toLowerCase(), x: c, y: c, dir: d })),
    draw,
  };
}

const CONNECTION_SYMBOLS: SymbolDef[] = [
  connection('conn_t_right', 'Chia T rẽ phải (├)', '├', ['U', 'D', 'R']),
  connection('conn_t_left', 'Chia T rẽ trái (┤)', '┤', ['U', 'D', 'L']),
  connection('conn_t_down', 'Chia T xuống (┬)', '┬', ['L', 'R', 'D']),
  connection('conn_t_up', 'Chia T lên (┴)', '┴', ['L', 'R', 'U']),
  connection('conn_cross', 'Chia 4 (┼)', '┼', ['U', 'D', 'L', 'R']),
  connection('conn_corner_rd', 'Góc phải-xuống (┌)', '┌', ['R', 'D']),
  connection('conn_corner_ld', 'Góc trái-xuống (┐)', '┐', ['L', 'D']),
  connection('conn_corner_ru', 'Góc lên-phải (└)', '└', ['U', 'R']),
  connection('conn_corner_lu', 'Góc lên-trái (┘)', '┘', ['U', 'L']),
];

// ---------------------------------------------------------------------------
// Start / interruption points (EPLAN "Unterbrechungsstellen"): a filled arrow with the
// name of the line (L, N, L1, -ACL1, +24V …). The name becomes the number of every wire
// on that connection; the points of one name on different places refer to each other.
// ---------------------------------------------------------------------------

export const POTENTIAL_CATEGORY = 'Điểm bắt đầu & điểm ngắt';

/** Filled arrow head pointing right (tip at x) or down (tip at y). */
const arrowRight = (x: number, y: number): SymbolShape => ({ kind: 'line', points: [x - 10, y - 5, x, y, x - 10, y + 5], closed: true, fill: true });
const arrowDown = (x: number, y: number): SymbolShape => ({ kind: 'line', points: [x - 5, y - 10, x, y, x + 5, y - 10], closed: true, fill: true });

const POTENTIAL_SYMBOLS: SymbolDef[] = [
  {
    type: 'potential_start_h',
    label: 'Điểm bắt đầu ngang  L1 ►─',
    category: POTENTIAL_CATEGORY,
    width: 20,
    height: 40,
    pins: [{ id: 'p1', x: 20, y: 20, dir: 'R' }],
    draw: [arrowRight(16, 20), line(16, 20, 20, 20)],
    defaultTag: 'L1',
    potential: 'start',
    tagSide: 'left',
  },
  {
    type: 'potential',
    label: 'Điểm bắt đầu dọc  ▼ L1',
    category: POTENTIAL_CATEGORY,
    width: 40,
    height: 40,
    pins: [{ id: 'p1', x: 20, y: 40, dir: 'D' }],
    draw: [arrowDown(20, 16), line(20, 16, 20, 40)],
    defaultTag: 'L1',
    potential: 'start',
    tagSide: 'top',
  },
  {
    type: 'potential_end_h',
    label: 'Điểm ngắt ngang  ─► L1 (sang trang khác)',
    category: POTENTIAL_CATEGORY,
    width: 20,
    height: 40,
    pins: [{ id: 'p1', x: 0, y: 20, dir: 'L' }],
    draw: [line(0, 20, 4, 20), arrowRight(14, 20)],
    defaultTag: 'L1',
    potential: 'end',
    tagSide: 'right',
  },
  {
    type: 'potential_end_v',
    label: 'Điểm ngắt dọc  │▼ L1',
    category: POTENTIAL_CATEGORY,
    width: 40,
    height: 40,
    pins: [{ id: 'p1', x: 20, y: 0, dir: 'U' }],
    draw: [line(20, 0, 20, 24), arrowDown(20, 34)],
    defaultTag: 'L1',
    potential: 'end',
    tagSide: 'bottom',
  },
];

// ---------------------------------------------------------------------------
// Black box + device connection points (EPLAN "Black Box" / "Geräteanschlusspunkt").
// The box starts empty; the user puts connection points on its edges, as many and where
// the real device has them. Points on the box take its tag and number 1, 2, 3 …
// ---------------------------------------------------------------------------

export const BLACK_BOX_CATEGORY = 'Hộp đen (thiết bị tự tạo)';

const blackBoxShape = (w: number, h: number): Pick<SymbolDef, 'draw' | 'specInside'> => ({
  draw: [{ kind: 'rect', x: 0, y: 0, width: w, height: h, dash: [10, 3, 2, 3] }],
  specInside: { x: 4, y: h / 2 - 6, width: w - 8, align: 'center' },
});

/** A connection point whose wire leaves towards `dir`; a short lead into the box, number beside it. */
function devicePoint(type: string, label: string, icon: string, dir: PinDir): SymbolDef {
  const c = G / 2;
  const geo: Record<PinDir, { pin: [number, number]; lead: number[]; spec: SymbolDef['specInside'] }> = {
    U: { pin: [c, 0], lead: [c, 0, c, c], spec: { x: c + 2, y: 2, width: 30, align: 'left' } },
    D: { pin: [c, G], lead: [c, c, c, G], spec: { x: c + 2, y: G - 11, width: 30, align: 'left' } },
    L: { pin: [0, c], lead: [0, c, c, c], spec: { x: 1, y: c + 2, width: 30, align: 'left' } },
    R: { pin: [G, c], lead: [c, c, G, c], spec: { x: G - 31, y: c + 2, width: 30, align: 'right' } },
  };
  const g = geo[dir];
  return {
    type,
    label,
    icon,
    category: BLACK_BOX_CATEGORY,
    width: G,
    height: G,
    pins: [{ id: 'p1', x: g.pin[0], y: g.pin[1], dir }],
    draw: [line(...g.lead)],
    tagPrefix: 'A',
    autoNumberSpec: true,
    specInside: g.spec,
    devicePoint: true,
  };
}

const BLACK_BOX_SYMBOLS: SymbolDef[] = [
  {
    type: 'black_box_free',
    label: 'Hộp đen (trống, tự thêm chân)',
    category: BLACK_BOX_CATEGORY,
    width: 10 * G,
    height: 6 * G,
    pins: [],
    ...blackBoxShape(10 * G, 6 * G),
    resizable: { minWidth: 2 * G, minHeight: 2 * G, shape: blackBoxShape },
    tagPrefix: 'A',
    defaultSpec: 'TÊN THIẾT BỊ',
  },
  devicePoint('devpoint_u', 'Chân thiết bị - cạnh trên (dây đi lên)', '┴', 'U'),
  devicePoint('devpoint_d', 'Chân thiết bị - cạnh dưới (dây đi xuống)', '┬', 'D'),
  devicePoint('devpoint_l', 'Chân thiết bị - cạnh trái (dây sang trái)', '┤', 'L'),
  devicePoint('devpoint_r', 'Chân thiết bị - cạnh phải (dây sang phải)', '├', 'R'),
];

// ---------------------------------------------------------------------------
// Terminals (EPLAN IEC_symbol X…): tag = terminal strip (-X1), spec = terminal number,
// numbered 1, 2, 3 … per strip whatever the kind of terminal.
// ---------------------------------------------------------------------------

export const TERMINAL_CATEGORY = 'Cầu đấu (terminal)';

const circle = (x: number, y: number, radius: number, fill = false): SymbolShape => ({ kind: 'circle', x, y, radius, fill });

function terminal(def: Omit<SymbolDef, 'category' | 'defaultTag' | 'autoNumberSpec'>): SymbolDef {
  return { ...def, category: TERMINAL_CATEGORY, defaultTag: '-X1', autoNumberSpec: true };
}

const vPins = (h: number): Pin[] => [
  { id: 'p1', x: 20, y: 0 },
  { id: 'p2', x: 20, y: h },
];

const TERMINAL_SYMBOLS: SymbolDef[] = [
  terminal({
    // type kept from the first library so old drawings keep their terminals
    type: 'terminal',
    label: 'Cầu đấu 2 đầu - dọc (X)',
    width: 40,
    height: 40,
    pins: vPins(40),
    draw: [line(20, 0, 20, 16), circle(20, 20, 4), line(20, 24, 20, 40)],
    specInside: { x: 26, y: 15, width: 30, align: 'left' },
  }),
  terminal({
    type: 'terminal_h',
    label: 'Cầu đấu 2 đầu - ngang (X)',
    width: 40,
    height: 40,
    pins: [
      { id: 'p1', x: 0, y: 20, dir: 'L' },
      { id: 'p2', x: 40, y: 20, dir: 'R' },
    ],
    draw: [line(0, 20, 16, 20), circle(20, 20, 4), line(24, 20, 40, 20)],
    specInside: { x: 5, y: 4, width: 30, align: 'center' },
  }),
  terminal({
    type: 'terminal_1',
    label: 'Cầu đấu 1 đầu - hướng lên (X1)',
    width: 40,
    height: 40,
    pins: [{ id: 'p1', x: 20, y: 0, dir: 'U' }],
    draw: [line(20, 0, 20, 16), circle(20, 20, 4)],
    specInside: { x: 26, y: 15, width: 30, align: 'left' },
  }),
  terminal({
    type: 'terminal_1_down',
    label: 'Cầu đấu 1 đầu - hướng xuống (X1)',
    width: 40,
    height: 40,
    pins: [{ id: 'p1', x: 20, y: 40, dir: 'D' }],
    draw: [circle(20, 20, 4), line(20, 24, 20, 40)],
    specInside: { x: 26, y: 15, width: 30, align: 'left' },
  }),
  terminal({
    type: 'terminal_1_left',
    label: 'Cầu đấu 1 đầu - sang trái (X1)',
    width: 40,
    height: 40,
    pins: [{ id: 'p1', x: 0, y: 20, dir: 'L' }],
    draw: [line(0, 20, 16, 20), circle(20, 20, 4)],
    specInside: { x: 26, y: 15, width: 30, align: 'left' },
  }),
  terminal({
    type: 'terminal_1_right',
    label: 'Cầu đấu 1 đầu - sang phải (X1)',
    width: 40,
    height: 40,
    pins: [{ id: 'p1', x: 40, y: 20, dir: 'R' }],
    draw: [circle(20, 20, 4), line(24, 20, 40, 20)],
    specInside: { x: -16, y: 15, width: 30, align: 'right' },
  }),
  terminal({
    type: 'terminal_4',
    label: 'Cầu đấu 4 điểm nối (X4)',
    width: 40,
    height: 40,
    pins: [
      { id: 'p1', x: 20, y: 0, dir: 'U' },
      { id: 'p2', x: 20, y: 40, dir: 'D' },
      { id: 'p3', x: 0, y: 20, dir: 'L' },
      { id: 'p4', x: 40, y: 20, dir: 'R' },
    ],
    draw: [line(20, 0, 20, 16), line(20, 24, 20, 40), line(0, 20, 16, 20), line(24, 20, 40, 20), circle(20, 20, 4)],
    specInside: { x: 23, y: 5, width: 30, align: 'left' },
  }),
  terminal({
    type: 'terminal_pe',
    label: 'Cầu đấu tiếp địa PE (XPE)',
    width: 40,
    height: 40,
    pins: vPins(40),
    draw: [
      line(20, 0, 20, 16),
      circle(20, 20, 4),
      line(20, 24, 20, 40),
      // protective earth sign beside the terminal
      line(24, 20, 30, 20),
      line(30, 13, 30, 27),
      line(33, 15, 33, 25),
      line(36, 17, 36, 23),
      circle(33, 20, 9),
    ],
    specInside: { x: -16, y: 15, width: 30, align: 'right' },
  }),
  terminal({
    type: 'terminal_n',
    label: 'Cầu đấu trung tính N',
    width: 40,
    height: 40,
    pins: vPins(40),
    draw: [line(20, 0, 20, 16), circle(20, 20, 4), line(20, 24, 20, 40), text(27, 4, 'N', 8, { bold: true })],
    specInside: { x: 26, y: 15, width: 30, align: 'left' },
  }),
  terminal({
    type: 'terminal_fuse',
    label: 'Cầu đấu cầu chì (XF)',
    width: 40,
    height: 60,
    pins: vPins(60),
    draw: [
      line(20, 0, 20, 8),
      circle(20, 12, 4),
      line(20, 16, 20, 60),
      { kind: 'rect', x: 16, y: 24, width: 8, height: 22 },
    ],
    specInside: { x: 26, y: 7, width: 30, align: 'left' },
  }),
  terminal({
    type: 'terminal_disconnect',
    label: 'Cầu đấu tháo cắt (cách ly, XTR)',
    width: 40,
    height: 60,
    pins: vPins(60),
    draw: [
      line(20, 0, 20, 8),
      circle(20, 12, 4),
      line(20, 16, 20, 24),
      circle(20, 26.5, 2.5),
      line(20, 29, 30, 37),
      circle(20, 41.5, 2.5),
      line(20, 44, 20, 60),
    ],
    specInside: { x: 26, y: 7, width: 30, align: 'left' },
  }),
  terminal({
    type: 'terminal_diode',
    label: 'Cầu đấu có diode (XD)',
    width: 40,
    height: 60,
    pins: vPins(60),
    draw: [
      line(20, 0, 20, 8),
      circle(20, 12, 4),
      line(20, 16, 20, 26),
      { kind: 'line', points: [13, 26, 27, 26, 20, 38], closed: true },
      line(13, 38, 27, 38),
      line(20, 38, 20, 60),
    ],
    specInside: { x: 26, y: 7, width: 30, align: 'left' },
  }),
  terminal({
    type: 'terminal_led',
    label: 'Cầu đấu cầu chì có LED báo (XFD)',
    width: 60,
    height: 60,
    pins: vPins(60),
    draw: [
      line(20, 0, 20, 8),
      circle(20, 12, 4),
      line(20, 16, 20, 60),
      { kind: 'rect', x: 16, y: 24, width: 8, height: 22 },
      // LED across the fuse
      line(20, 22, 36, 22, 36, 28),
      { kind: 'line', points: [31, 28, 41, 28, 36, 36], closed: true },
      line(31, 36, 41, 36),
      line(36, 36, 36, 48, 20, 48),
      line(42, 30, 47, 26),
      line(43, 34, 48, 30),
    ],
    specInside: { x: 26, y: 7, width: 30, align: 'left' },
  }),
  {
    // A connector is its own device (-XS1), its pins numbered apart from the terminal strip.
    ...terminal({
      type: 'plug_socket',
      label: 'Đầu cắm + ổ cắm (connector XS)',
      width: 40,
      height: 60,
      pins: vPins(60),
      draw: [
        line(20, 0, 20, 20),
        { kind: 'rect', x: 17, y: 20, width: 6, height: 12, fill: true },
        arc(20, 30, 8, 0, 180, 12),
        line(20, 38, 20, 60),
      ],
      specInside: { x: 30, y: 22, width: 30, align: 'left' },
    }),
    defaultTag: '-XS1',
  },
];

export const SYMBOL_LIBRARY: SymbolDef[] = [
  ...CONNECTION_SYMBOLS,
  ...POTENTIAL_SYMBOLS,

  // ---------------- Đóng cắt & bảo vệ ----------------
  breaker({ type: 'mccb', label: 'MCCB 3P', poles: 3, trip: true, defaultSpec: 'MCCB 3P 50A' }),
  breaker({ type: 'mccb_2p', label: 'MCCB 2P', poles: 2, trip: true, defaultSpec: 'MCCB 2P 50A' }),
  breaker({ type: 'mccb_4p', label: 'MCCB 4P', poles: 4, trip: true, defaultSpec: 'MCCB 4P 50A' }),
  breaker({ type: 'mcb_4p', label: 'MCB 4P', poles: 4, trip: false, defaultSpec: 'MCB 4P 32A 6kA' }),
  breaker({ type: 'mcb_3p', label: 'MCB 3P', poles: 3, trip: false, defaultSpec: 'MCB 3P 10A 6kA' }),
  breaker({ type: 'mcb_2p', label: 'MCB 2P', poles: 2, trip: false, defaultSpec: 'MCB 2P 16A' }),
  breaker({ type: 'mcb_1p', label: 'MCB 1P', poles: 1, trip: false, defaultSpec: 'MCB 1P 6A' }),
  {
    type: 'fuse',
    label: 'Cầu chì',
    category: 'Đóng cắt & bảo vệ',
    width: 40,
    height: 60,
    pins: contactPins('1', '2'),
    draw: [line(20, 0, 20, 60), { kind: 'rect', x: 14, y: 16, width: 12, height: 28 }],
    tagPrefix: 'F',
    defaultSpec: '2A',
  },
  {
    type: 'thermal_relay',
    label: 'Rơ le nhiệt 3P (phần động lực)',
    category: 'Đóng cắt & bảo vệ',
    width: 80,
    height: 80,
    pins: polePins([20, 40, 60], 80),
    draw: [
      ...[20, 40, 60].flatMap((x) => [
        line(x, 0, x, 28),
        { kind: 'rect' as const, x: x - 7, y: 28, width: 14, height: 24 },
        line(x, 28, x, 34, x - 3, 34, x - 3, 46, x, 46, x, 52),
        line(x, 52, x, 80),
      ]),
      dashed(67, 40, 80, 40),
    ],
    tagPrefix: 'F',
    defaultSpec: '9-13A',
  },
  {
    type: 'thermal_nc',
    label: 'Tiếp điểm rơ le nhiệt 95-96',
    category: 'Đóng cắt & bảo vệ',
    width: 40,
    height: 60,
    pins: contactPins('95', '96'),
    draw: [...NC_CONTACT, line(9, 24, 9, 27, 5, 27, 5, 33, 9, 33, 9, 36), dashed(9, 30, 25, 30)],
    tagPrefix: 'F',
  },

  // ---------------- Khởi động từ & rơ le ----------------
  {
    type: 'contactor_3p',
    label: 'Contactor 3P (tiếp điểm chính)',
    category: 'Khởi động từ & rơ le',
    width: 80,
    height: 80,
    pins: polePins([20, 40, 60], 80),
    draw: [...[20, 40, 60].flatMap((x) => pole(x, 'contactor')), dashed(2, 42, 54, 42)],
    tagPrefix: 'K',
  },
  {
    type: 'contactor_coil',
    label: 'Cuộn hút khởi động từ (contactor: 3 cực chính + 1NO 1NC)',
    category: 'Khởi động từ & rơ le',
    width: 40,
    height: 60,
    pins: [
      { id: 'a1', x: 20, y: 0, label: 'A1' },
      { id: 'a2', x: 20, y: 60, label: 'A2' },
    ],
    draw: [line(20, 0, 20, 20), { kind: 'rect', x: 8, y: 20, width: 24, height: 20 }, line(20, 40, 20, 60)],
    tagPrefix: 'K',
    defaultSpec: '220VAC',
  },
  {
    type: 'relay_coil',
    label: 'Cuộn hút rơ le trung gian (4 tiếp điểm đảo)',
    category: 'Khởi động từ & rơ le',
    width: 40,
    height: 60,
    pins: [
      { id: 'a1', x: 20, y: 0, label: 'A1' },
      { id: 'a2', x: 20, y: 60, label: 'A2' },
    ],
    // Same IEC coil as the contactor; the device it stands for owns 4 changeover contacts.
    draw: [line(20, 0, 20, 20), { kind: 'rect', x: 8, y: 20, width: 24, height: 20 }, line(20, 40, 20, 60)],
    tagPrefix: 'K',
    defaultSpec: '24VDC',
  },
  {
    type: 'timer_coil',
    label: 'Cuộn hút timer (trễ đóng)',
    category: 'Khởi động từ & rơ le',
    width: 40,
    height: 60,
    pins: [
      { id: 'a1', x: 20, y: 0, label: 'A1' },
      { id: 'a2', x: 20, y: 60, label: 'A2' },
    ],
    draw: [
      line(20, 0, 20, 20),
      { kind: 'rect', x: 4, y: 20, width: 32, height: 20 },
      { kind: 'rect', x: 26, y: 20, width: 10, height: 20, fill: true },
      line(20, 40, 20, 60),
    ],
    tagPrefix: 'KT',
  },
  {
    type: 'contactor_no',
    label: 'Tiếp điểm thường mở (NO)',
    category: 'Khởi động từ & rơ le',
    width: 40,
    height: 60,
    pins: contactPins('13', '14'),
    draw: NO_CONTACT,
    tagPrefix: 'K',
  },
  {
    type: 'contactor_nc',
    label: 'Tiếp điểm thường đóng (NC)',
    category: 'Khởi động từ & rơ le',
    width: 40,
    height: 60,
    pins: contactPins('21', '22'),
    draw: NC_CONTACT,
    tagPrefix: 'K',
  },

  // ---------------- Nút nhấn, công tắc, đèn ----------------
  {
    type: 'push_button_no',
    label: 'Nút nhấn NO (chạy)',
    category: 'Nút nhấn & đèn báo',
    width: 40,
    height: 60,
    pins: contactPins('13', '14'),
    draw: [...NO_CONTACT, ...pushActuator(15)],
    tagPrefix: 'S',
    defaultSpec: 'CHẠY',
  },
  {
    type: 'push_button_nc',
    label: 'Nút nhấn NC (dừng)',
    category: 'Nút nhấn & đèn báo',
    width: 40,
    height: 60,
    pins: contactPins('11', '12'),
    draw: [...NC_CONTACT, ...pushActuator(26)],
    tagPrefix: 'S',
    defaultSpec: 'DỪNG',
  },
  {
    type: 'emergency_stop',
    label: 'Nút dừng khẩn (E-Stop)',
    category: 'Nút nhấn & đèn báo',
    width: 40,
    height: 60,
    pins: contactPins('11', '12'),
    draw: [...NC_CONTACT, ...mushroomActuator(26)],
    tagPrefix: 'S',
    defaultSpec: 'DỪNG KHẨN',
  },
  {
    type: 'selector_switch',
    label: 'Công tắc xoay (AUTO/MAN)',
    category: 'Nút nhấn & đèn báo',
    width: 40,
    height: 60,
    pins: contactPins('13', '14'),
    draw: [...NO_CONTACT, ...turnActuator(15)],
    tagPrefix: 'S',
    defaultSpec: 'AUTO-0-MAN',
  },
  {
    type: 'lamp',
    label: 'Đèn báo',
    category: 'Nút nhấn & đèn báo',
    width: 40,
    height: 60,
    pins: [
      { id: 'p1', x: 20, y: 0, label: 'X1' },
      { id: 'p2', x: 20, y: 60, label: 'X2' },
    ],
    draw: [
      line(20, 0, 20, 20),
      { kind: 'circle', x: 20, y: 30, radius: 10 },
      line(13, 23, 27, 37),
      line(13, 37, 27, 23),
      line(20, 40, 20, 60),
    ],
    tagPrefix: 'H',
    defaultSpec: 'XANH',
  },
  {
    // EPLAN IEC_symbol HRL "Rotating lamp": lamp with a turning arrow over it
    type: 'lamp_rotating',
    label: 'Đèn xoay (đèn quay cảnh báo)',
    category: 'Nút nhấn & đèn báo',
    width: 40,
    height: 60,
    pins: [
      { id: 'p1', x: 20, y: 0, label: 'X1' },
      { id: 'p2', x: 20, y: 60, label: 'X2' },
    ],
    draw: [
      line(20, 0, 20, 20),
      { kind: 'circle', x: 20, y: 30, radius: 10 },
      line(13, 23, 27, 37),
      line(13, 37, 27, 23),
      line(20, 40, 20, 60),
      arc(20, 30, 15, 200, 340, 12),
      { kind: 'line', points: [33, 19, 34, 25, 29, 23], closed: true, fill: true },
    ],
    tagPrefix: 'H',
    defaultSpec: 'ĐÈN XOAY',
  },
  {
    // EPLAN IEC_symbol: contact worked by a measured quantity, actuator marked "F" (flow)
    type: 'flow_switch_no',
    label: 'Công tắc dòng chảy F (NO)',
    category: 'Nút nhấn & đèn báo',
    width: 60,
    height: 60,
    pins: [
      { id: 'p1', x: 40, y: 0, label: '13' },
      { id: 'p2', x: 40, y: 60, label: '14' },
    ],
    draw: [
      line(40, 0, 40, 22),
      line(40, 40, 30, 21),
      line(40, 40, 40, 60),
      text(0, 25, 'F', 10, { bold: true }),
      line(8, 30, 12, 30),
      arc(15, 30, 3, 180, 360, 6),
      dashed(18, 30, 35, 30),
    ],
    tagPrefix: 'S',
  },
  {
    // EPLAN IEC_symbol: break contact worked by a thermal (bimetal) element in a box
    type: 'thermal_switch_nc',
    label: 'Tiếp điểm NC tác động nhiệt (NC)',
    category: 'Nút nhấn & đèn báo',
    width: 40,
    height: 60,
    pins: contactPins('11', '12'),
    draw: [
      ...NC_CONTACT,
      { kind: 'rect', x: 0, y: 23, width: 14, height: 14 },
      line(3, 33, 3, 27, 7, 27, 7, 33, 11, 33, 11, 27),
      dashed(14, 30, 25, 30),
    ],
    tagPrefix: 'S',
  },

  // ---------------- Đo lường ----------------
  meter('voltmeter', 'Đồng hồ Vôn (V)', 'V'),
  meter('ammeter', 'Đồng hồ Ampe (A)', 'A'),
  {
    type: 'hour_meter',
    label: 'Đồng hồ đếm giờ (h)',
    category: 'Đo lường',
    width: 40,
    height: 60,
    pins: [
      { id: 'p1', x: 20, y: 0, label: 'X1' },
      { id: 'p2', x: 20, y: 60, label: 'X2' },
    ],
    draw: [
      line(20, 0, 20, 16),
      { kind: 'rect', x: 8, y: 16, width: 24, height: 28 },
      line(8, 22, 32, 22),
      text(8, 27, 'h', 12, { width: 24, align: 'center' }),
      line(20, 44, 20, 60),
    ],
    tagPrefix: 'P',
  },

  // ---------------- Chống sét ----------------
  surgeArrester(1),
  surgeArrester(2),
  surgeArrester(3),
  surgeArrester(4),

  // ---------------- Phụ tải & nguồn ----------------
  {
    type: 'motor',
    label: 'Động cơ 3 pha M 3~',
    category: 'Động cơ & nguồn',
    width: 100,
    height: 100,
    pins: [
      { id: 'p1', x: 20, y: 0, label: 'U1' },
      { id: 'p2', x: 40, y: 0, label: 'V1' },
      { id: 'p3', x: 60, y: 0, label: 'W1' },
      { id: 'pe', x: 80, y: 0, label: 'PE' },
    ],
    draw: [
      { kind: 'circle', x: MOTOR3_C.cx, y: MOTOR3_C.cy, radius: MOTOR3_C.r },
      ...[20, 40, 60].map((x) => line(x, 0, x, circleTop(x, MOTOR3_C.cx, MOTOR3_C.cy, MOTOR3_C.r))),
      line(80, 0, 80, 66, 76, 66),
      text(30, 52, 'M', 16, { width: 40, align: 'center' }),
      text(30, 70, '3~', 11, { width: 40, align: 'center' }),
    ],
    tagPrefix: 'M',
    defaultSpec: '7.5kW',
  },
  {
    type: 'motor_1p',
    label: 'Động cơ 1 pha M 1~',
    category: 'Động cơ & nguồn',
    width: 80,
    height: 100,
    pins: [
      { id: 'p1', x: 20, y: 0, label: 'L' },
      { id: 'p2', x: 40, y: 0, label: 'N' },
      { id: 'pe', x: 60, y: 0, label: 'PE' },
    ],
    draw: [
      { kind: 'circle', x: MOTOR1_C.cx, y: MOTOR1_C.cy, radius: MOTOR1_C.r },
      ...[20, 40].map((x) => line(x, 0, x, circleTop(x, MOTOR1_C.cx, MOTOR1_C.cy, MOTOR1_C.r))),
      line(60, 0, 60, 66, 56, 66),
      text(10, 52, 'M', 16, { width: 40, align: 'center' }),
      text(10, 70, '1~', 11, { width: 40, align: 'center' }),
    ],
    tagPrefix: 'M',
  },
  drive('vfd', 'Biến tần 3 pha (VFD)', [line(10, 92, 90, 28), text(14, 34, 'f1', 11), text(62, 72, 'f2', 11), text(54, 32, '~', 14), text(16, 70, '~', 14)], '7.5kW'),
  drive('soft_starter', 'Khởi động mềm 3 pha', [line(14, 88, 34, 88, 74, 40, 88, 40), text(10, 32, 'SOFT', 9, { bold: true }), text(10, 44, 'START', 9, { bold: true })], '7.5kW'),
  {
    type: 'transformer',
    label: 'Biến áp 1 pha',
    category: 'Động cơ & nguồn',
    width: 60,
    height: 100,
    pins: [
      { id: 'p1', x: 20, y: 0, label: '1' },
      { id: 'p2', x: 40, y: 0, label: '2' },
      { id: 'p3', x: 20, y: 100, label: '3' },
      { id: 'p4', x: 40, y: 100, label: '4' },
    ],
    draw: [
      { kind: 'circle', x: TR.cx, y: TR.c1, radius: TR.r },
      { kind: 'circle', x: TR.cx, y: TR.c2, radius: TR.r },
      ...[20, 40].flatMap((x) => {
        const dy = Math.sqrt(TR.r * TR.r - (x - TR.cx) * (x - TR.cx));
        return [line(x, 0, x, TR.c1 - dy), line(x, TR.c2 + dy, x, 100)];
      }),
    ],
    tagPrefix: 'T',
    defaultSpec: '220/24VAC',
  },
  {
    type: 'power_supply',
    label: 'Bộ nguồn AC/DC',
    category: 'Động cơ & nguồn',
    width: 80,
    height: 100,
    pins: [
      { id: 'l', x: 20, y: 0, label: 'L' },
      { id: 'n', x: 40, y: 0, label: 'N' },
      { id: 'pe', x: 60, y: 0, label: 'PE' },
      { id: 'vp', x: 20, y: 100, label: '+' },
      { id: 'vn', x: 40, y: 100, label: '-' },
    ],
    draw: [
      line(20, 0, 20, 24),
      line(40, 0, 40, 24),
      line(60, 0, 60, 24),
      { kind: 'rect', x: 0, y: 24, width: 80, height: 52 },
      line(0, 76, 80, 24),
      text(6, 26, '~', 18),
      line(52, 62, 72, 62),
      { kind: 'line', points: [52, 67, 72, 67], dash: [3, 2] },
      line(20, 76, 20, 100),
      line(40, 76, 40, 100),
    ],
    tagPrefix: 'V',
    defaultSpec: '220VAC/24VDC',
  },
  {
    type: 'power_supply_3p',
    label: 'Bộ nguồn AC/DC 3 pha',
    category: 'Động cơ & nguồn',
    width: 100,
    height: 100,
    pins: [
      { id: 'l1', x: 20, y: 0, label: 'L1' },
      { id: 'l2', x: 40, y: 0, label: 'L2' },
      { id: 'l3', x: 60, y: 0, label: 'L3' },
      { id: 'pe', x: 80, y: 0, label: 'PE' },
      { id: 'vp', x: 20, y: 100, label: '+' },
      { id: 'vn', x: 40, y: 100, label: '-' },
    ],
    draw: [
      ...[20, 40, 60, 80].map((x) => line(x, 0, x, 24)),
      { kind: 'rect', x: 0, y: 24, width: 100, height: 52 },
      line(0, 76, 100, 24),
      text(6, 26, '3~', 18),
      line(68, 62, 88, 62),
      { kind: 'line', points: [68, 67, 88, 67], dash: [3, 2] },
      line(20, 76, 20, 100),
      line(40, 76, 40, 100),
    ],
    tagPrefix: 'V',
    defaultSpec: '380VAC/24VDC',
  },
  {
    type: 'current_transformer',
    label: 'Biến dòng (CT)',
    category: 'Động cơ & nguồn',
    width: 80,
    height: 60,
    pins: [
      { id: 'p1', x: 20, y: 0, label: 'P1' },
      { id: 'p2', x: 20, y: 60, label: 'P2' },
      { id: 's1', x: 60, y: 20, label: 'S1', dir: 'R' },
      { id: 's2', x: 60, y: 40, label: 'S2', dir: 'R' },
    ],
    draw: [
      line(20, 0, 20, 60),
      { kind: 'circle', x: 20, y: 30, radius: 10 },
      line(28.7, 25, 40, 20, 60, 20),
      line(28.7, 35, 40, 40, 60, 40),
    ],
    tagPrefix: 'TI',
    defaultSpec: '100/5A',
  },

  // ---------------- PLC & thiết bị ----------------
  // One PLC point drawn where it is used (EPLAN "PLC connection point" in the multi-line
  // diagram): pick the card and its point, the box then shows the point's description
  // (DI a.0), address and function text, and its terminal number at the pin.
  {
    type: 'plc_io',
    label: 'PLC - đầu vào số (DI)',
    category: 'PLC & thiết bị',
    width: 80,
    height: 60,
    pins: [{ id: 'p1', x: 20, y: 0, label: '' }],
    draw: [line(20, 0, 20, 20), { kind: 'rect', x: 0, y: 20, width: 80, height: 36 }, text(2, 21, 'DI', 7)],
    tagPrefix: 'A',
    defaultSpec: 'I0.0',
    specInside: { x: 0, y: 33, width: 80, align: 'center' },
    plcPoint: 'DI',
  },
  {
    type: 'plc_do',
    label: 'PLC - đầu ra số (DO)',
    category: 'PLC & thiết bị',
    width: 80,
    height: 60,
    pins: [{ id: 'p1', x: 20, y: 60, label: '' }],
    draw: [{ kind: 'rect', x: 0, y: 4, width: 80, height: 36 }, text(2, 5, 'DO', 7), line(20, 40, 20, 60)],
    tagPrefix: 'A',
    defaultSpec: 'Q0.0',
    specInside: { x: 0, y: 17, width: 80, align: 'center' },
    plcPoint: 'DQ',
  },
  {
    type: 'plc_ai',
    label: 'PLC - đầu vào analog (AI)',
    category: 'PLC & thiết bị',
    width: 80,
    height: 60,
    pins: [
      { id: 'p1', x: 20, y: 0, label: '+' },
      { id: 'p2', x: 40, y: 0, label: '-' },
    ],
    draw: [line(20, 0, 20, 20), line(40, 0, 40, 20), { kind: 'rect', x: 0, y: 20, width: 80, height: 36 }, text(2, 21, 'AI', 7)],
    tagPrefix: 'A',
    defaultSpec: 'IW64',
    specInside: { x: 0, y: 33, width: 80, align: 'center' },
    plcPoint: 'AI',
    wireSuffix: ['+', '-'],
  },
  {
    type: 'plc_ao',
    label: 'PLC - đầu ra analog (AO)',
    category: 'PLC & thiết bị',
    width: 80,
    height: 60,
    pins: [
      { id: 'p1', x: 20, y: 60, label: '+' },
      { id: 'p2', x: 40, y: 60, label: '-' },
    ],
    draw: [{ kind: 'rect', x: 0, y: 4, width: 80, height: 36 }, text(2, 5, 'AO', 7), line(20, 40, 20, 60), line(40, 40, 40, 60)],
    tagPrefix: 'A',
    defaultSpec: 'QW64',
    specInside: { x: 0, y: 17, width: 80, align: 'center' },
    plcPoint: 'AQ',
    wireSuffix: ['+', '-'],
  },
  {
    // RS485 port (Modbus RTU…): its wires are named after the port, RS485+ / RS485- / RS485.0V.
    type: 'plc_rs485',
    label: 'Cổng RS485 (D+ / D− / 0V)',
    category: 'PLC & thiết bị',
    width: 80,
    height: 60,
    pins: [
      { id: 'p1', x: 20, y: 0, label: 'D+' },
      { id: 'p2', x: 40, y: 0, label: 'D-' },
      { id: 'p3', x: 60, y: 0, label: '0V' },
    ],
    draw: [line(20, 0, 20, 20), line(40, 0, 40, 20), line(60, 0, 60, 20), { kind: 'rect', x: 0, y: 20, width: 80, height: 36 }, text(2, 21, '485', 7)],
    tagPrefix: 'A',
    defaultSpec: 'RS485',
    specInside: { x: 0, y: 33, width: 80, align: 'center' },
    wireSuffix: ['+', '-', '.0V'],
  },
  {
    // Old fixed 8-pin box: kept so drawings made with it still open.
    type: 'black_box',
    label: 'Thiết bị (hộp đen cũ, 8 chân)',
    category: 'PLC & thiết bị',
    hidden: true,
    width: 100,
    height: 80,
    pins: [
      ...[20, 40, 60, 80].map((x, i) => ({ id: `t${i + 1}`, x, y: 0, label: String(i + 1) })),
      ...[20, 40, 60, 80].map((x, i) => ({ id: `b${i + 1}`, x, y: 80, label: String(i + 5) })),
    ],
    draw: [
      ...[20, 40, 60, 80].flatMap((x) => [line(x, 0, x, 20), line(x, 60, x, 80)]),
      { kind: 'rect', x: 0, y: 20, width: 100, height: 40, dash: [10, 3, 2, 3] },
    ],
    tagPrefix: 'A',
    defaultSpec: 'TÊN THIẾT BỊ',
    specInside: { x: 0, y: 35, width: 100, align: 'center' },
  },

  // ---------------- Thiết bị hay dùng (trạm nước) ----------------
  // Box devices: pins on stubs 20 px long above / below a box, spec written inside.
  box({
    type: 'vfd_control',
    label: 'Biến tần - cổng điều khiển (DI, AI/AO, rơ le)',
    category: 'Động cơ & nguồn',
    top: ['+24V', 'DI1', 'DI2', 'DI3', 'DI4', 'COM'],
    bottom: ['AI+', 'AI-', 'AO+', 'AO-', 'RLA', 'RLC', 'RLB'],
    corner: 'VFD',
    tagPrefix: 'T',
    defaultSpec: 'G120C / ATV630',
  }),
  box({
    type: 'vfd_ehvac',
    label: 'Biến tần Fuji FRENIC-eHVAC - cổng điều khiển',
    category: 'Động cơ & nguồn',
    top: ['PLC', 'FWD', 'REV', 'X1', 'X2', 'X3', 'X4', 'X5', 'CM', '13', '12', 'C1', '11', 'FM1', 'FM2'],
    bottom: ['30A', '30B', '30C', 'Y5A', 'Y5C', 'Y1', 'Y2', 'Y3', 'CMY', 'DX+', 'DX-', 'SD'],
    corner: 'VFD',
    tagPrefix: 'T',
    defaultSpec: 'FRENIC-eHVAC',
  }),
  box({
    type: 'vfd_ace',
    label: 'Biến tần Fuji FRENIC-Ace E2 - cổng điều khiển',
    category: 'Động cơ & nguồn',
    top: ['PLC', 'EN1', 'EN2', 'FWD', 'REV', 'X1', 'X2', 'X3', 'X4', 'X5', 'CM', '13', '12', 'C1', '11', 'FM', 'FM2'],
    bottom: ['30A', '30B', '30C', 'Y1', 'Y2', 'CMY', 'DX+', 'DX-', 'SD'],
    corner: 'VFD',
    tagPrefix: 'T',
    defaultSpec: 'FRENIC-Ace E2',
  }),
  box({
    type: 'vfd_ace_e3',
    label: 'Biến tần Fuji FRENIC-Ace E3 - cổng điều khiển',
    category: 'Động cơ & nguồn',
    top: ['PLC', 'EN1', 'EN2', 'FWD', 'REV', 'X1', 'X2', 'X3', 'X4', 'X5', 'CM', '13', '12', 'C1', '11', 'FM1', 'FM2'],
    bottom: ['30A', '30B', '30C', 'Y1', 'Y2', 'CMY', 'DX+', 'DX-', 'SD'],
    corner: 'VFD',
    tagPrefix: 'T',
    defaultSpec: 'FRENIC-Ace E3',
  }),
  box({
    type: 'vfd_gd20',
    label: 'Biến tần INVT Goodrive20 - cổng điều khiển',
    category: 'Động cơ & nguồn',
    top: ['S1', 'S2', 'S3', 'S4', 'HDI', '', 'COM', '', '+24V', 'PW', '', '+10V', 'AI2', 'AI3', '', 'GND'],
    bottom: ['RO1A', '', 'RO1B', '', 'RO1C', '', 'RO2A', '', 'RO2B', '', 'RO2C', 'Y1', 'AO1', 'AO2', '485+', '485-'],
    corner: 'VFD',
    tagPrefix: 'T',
    defaultSpec: 'Goodrive20',
  }),
  box({
    type: 'vfd_gd270',
    label: 'Biến tần INVT Goodrive270 - cổng điều khiển',
    category: 'Động cơ & nguồn',
    top: ['S1', 'S2', 'S3', 'S4', '', 'HDIA', '', 'COM', '', '+24V', 'PW', '', '+10V', 'AI1', 'AI2', '', 'GND'],
    bottom: ['RO1A', '', 'RO1B', '', 'RO1C', '', 'RO2A', '', 'RO2B', '', 'RO2C', 'AO0', 'AO1', '485+', '485-'],
    corner: 'VFD',
    tagPrefix: 'T',
    defaultSpec: 'Goodrive270',
  }),
  box({
    type: 'vfd_gd200a',
    label: 'Biến tần INVT Goodrive200A - cổng điều khiển',
    category: 'Động cơ & nguồn',
    top: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'HDI', '', 'COM', '', '+24V', 'PW', '', '+10V', 'AI2', 'AI3', '', 'GND'],
    bottom: ['RO1A', '', 'RO1B', '', 'RO1C', '', 'RO2A', '', 'RO2B', '', 'RO2C', 'Y1', '', 'HDO', 'CME', 'AO1', 'AO2', '485+', '485-'],
    corner: 'VFD',
    tagPrefix: 'T',
    defaultSpec: 'Goodrive200A',
  }),
  box({
    type: 'vfd_atv630',
    label: 'Biến tần Schneider Altivar Process ATV630 - cổng điều khiển',
    category: 'Động cơ & nguồn',
    top: ['P24', '0V', 'DI1', 'DI2', 'DI3', 'DI4', 'DI5', 'DI6', '24V', '', 'STOA', '', 'STOB', '10V', 'AI1', 'AI2', 'AI3', '', 'COM'],
    bottom: ['R1A', 'R1B', 'R1C', 'R2A', 'R2C', 'R3A', 'R3C', 'AQ1', 'AQ2'],
    corner: 'VFD',
    tagPrefix: 'T',
    defaultSpec: 'Altivar Process ATV630',
  }),
  box({
    type: 'vfd_atv610',
    label: 'Biến tần Schneider Easy Altivar ATV610 - cổng điều khiển',
    category: 'Động cơ & nguồn',
    top: ['P24', '0V', 'DI1', 'DI2', 'DI3', 'DI4', 'DI5', 'DI6', '+24', '10V', 'AI1', 'AI2', 'AI3', '', 'COM'],
    bottom: ['R1A', 'R1B', 'R1C', 'R2A', 'R2C', 'R3A', 'R3C', 'AQ1', 'AQ2'],
    corner: 'VFD',
    tagPrefix: 'T',
    defaultSpec: 'Easy Altivar ATV610',
  }),
  box({
    type: 'vfd_atv212',
    label: 'Biến tần Schneider Altivar ATV212 - cổng điều khiển',
    category: 'Động cơ & nguồn',
    top: ['F', 'R', '', 'RES', 'P24', 'PLC', 'PP', 'VIA', 'VIB', 'CC'],
    bottom: ['FLA', 'FLB', 'FLC', '', 'RYA', '', 'RYC', 'FM', 'A', 'B', '', 'GND', '', 'SCR'],
    corner: 'VFD',
    tagPrefix: 'T',
    defaultSpec: 'Altivar 212',
  }),
  box({
    type: 'vfd_acs580',
    label: 'Biến tần ABB ACS580 - cổng điều khiển',
    category: 'Động cơ & nguồn',
    top: ['+24V', '', 'DGND', '', 'DCOM', 'DI1', 'DI2', 'DI3', 'DI4', 'DI5', 'DI6', '', 'SCR', 'AI1', '', 'AGND', '', '+10V', 'AI2', '', 'OUT1', '', 'OUT2', '', 'SGND', 'IN1', 'IN2'],
    bottom: ['RO1C', '', 'RO1A', '', 'RO1B', '', 'RO2C', '', 'RO2A', '', 'RO2B', '', 'RO3C', '', 'RO3A', '', 'RO3B', 'AO1', 'AO2', 'B+', 'A-'],
    corner: 'VFD',
    tagPrefix: 'T',
    defaultSpec: 'ACS580',
  }),
  box({
    type: 'level_relay',
    label: 'Rơ le mực nước (Omron 61F)',
    category: 'Khởi động từ & rơ le',
    top: ['A1', 'A2', 'E1', 'E2', 'E3'],
    bottom: ['COM', 'NO', 'NC'],
    corner: 'LC',
    tagPrefix: 'K',
    defaultSpec: '61F-GP-N',
  }),
  box({
    type: 'phase_relay',
    label: 'Rơ le bảo vệ pha (mất pha, đảo pha)',
    category: 'Khởi động từ & rơ le',
    top: ['L1', 'L2', 'L3', 'N'],
    bottom: ['11', '12', '14'],
    corner: '3~',
    tagPrefix: 'F',
    defaultSpec: 'BẢO VỆ PHA',
  }),
  box({
    type: 'motor_valve',
    label: 'Van điện (lệnh mở OP / đóng CL, phản hồi OPD / CLD)',
    category: 'Động cơ & nguồn',
    top: ['L', 'N', 'PE', 'OP', 'CL', 'COM'],
    bottom: ['OPD', 'CLD', 'COM'],
    corner: 'VAN',
    extra: [
      // valve body (bow tie) with the actuator stem, right-hand end of the box
      { kind: 'line', points: [110, 62, 134, 74, 134, 62, 110, 74], closed: true },
      line(122, 68, 122, 52),
      { kind: 'circle', x: 122, y: 44, radius: 8 },
      text(114, 39, 'M', 9, { width: 16, align: 'center' }),
    ],
    tagPrefix: 'Y',
    defaultSpec: 'AUMA / KOSA',
  }),
  box({
    type: 'power_meter',
    label: 'Đồng hồ đa năng (V, A, kWh, RS485)',
    category: 'Đo lường',
    top: ['V1', 'V2', 'V3', 'VN', 'I1+', 'I1-', 'I2+', 'I2-', 'I3+', 'I3-'],
    bottom: ['L', 'N', 'D+', 'D-', 'GND'],
    corner: 'kWh',
    tagPrefix: 'P',
    defaultSpec: 'EEM-MA770',
  }),
  transmitter('pressure_transmitter', 'Cảm biến áp suất 4-20mA (2 dây)', 'PT', '0-10 bar'),
  transmitter('level_transmitter', 'Cảm biến mức 4-20mA (2 dây)', 'LT', '0-5 m'),
  transmitter('flow_transmitter', 'Đồng hồ lưu lượng 4-20mA', 'FT', 'DN100'),
  {
    // Three electrodes of a conductive level relay hanging into the tank (E1 high … E3 common)
    type: 'level_probe',
    label: 'Điện cực mức nước (E1, E2, E3)',
    category: 'Đo lường',
    width: 80,
    height: 100,
    pins: [
      { id: 'e1', x: 20, y: 0, label: 'E1' },
      { id: 'e2', x: 40, y: 0, label: 'E2' },
      { id: 'e3', x: 60, y: 0, label: 'E3' },
    ],
    draw: [
      line(20, 0, 20, 50),
      line(40, 0, 40, 70),
      line(60, 0, 60, 90),
      { kind: 'rect', x: 17, y: 44, width: 6, height: 6, fill: true },
      { kind: 'rect', x: 37, y: 64, width: 6, height: 6, fill: true },
      { kind: 'rect', x: 57, y: 84, width: 6, height: 6, fill: true },
      line(4, 20, 4, 96, 76, 96, 76, 20),
      dashed(4, 58, 76, 58),
    ],
    tagPrefix: 'B',
    defaultSpec: 'ĐIỆN CỰC',
  },
  {
    // Socket outlet: L, N and PE into a socket cup
    type: 'socket',
    label: 'Ổ cắm',
    category: 'Động cơ & nguồn',
    width: 80,
    height: 60,
    pins: [
      { id: 'l', x: 20, y: 0, label: 'L' },
      { id: 'n', x: 40, y: 0, label: 'N' },
      { id: 'pe', x: 60, y: 0, label: 'PE' },
    ],
    draw: [
      line(20, 0, 20, circleTop(20, 40, 48, 22)),
      line(40, 0, 40, 26),
      line(60, 0, 60, circleTop(60, 40, 48, 22)),
      arc(40, 48, 22, 180, 360, 16),
      line(18, 48, 62, 48),
    ],
    tagPrefix: 'X',
    defaultSpec: 'Ổ CẮM 16A',
  },
  {
    // IEC horn: sounder body with a flared mouth
    type: 'horn',
    label: 'Còi báo',
    category: 'Nút nhấn & đèn báo',
    width: 40,
    height: 60,
    pins: [
      { id: 'p1', x: 20, y: 0, label: 'X1' },
      { id: 'p2', x: 20, y: 60, label: 'X2' },
    ],
    draw: [
      line(20, 0, 20, 16),
      { kind: 'rect', x: 14, y: 16, width: 12, height: 10 },
      { kind: 'line', points: [14, 26, 5, 42, 35, 42, 26, 26], closed: true },
      line(20, 42, 20, 60),
    ],
    tagPrefix: 'H',
    defaultSpec: 'CÒI',
  },
  {
    // Cabinet fan: a circle with a two-blade impeller
    type: 'cabinet_fan',
    label: 'Quạt hút tủ',
    category: 'Động cơ & nguồn',
    width: 60,
    height: 80,
    pins: [
      { id: 'l', x: 20, y: 0, label: 'L' },
      { id: 'n', x: 40, y: 0, label: 'N' },
    ],
    draw: [
      line(20, 0, 20, circleTop(20, 30, 50, 22)),
      line(40, 0, 40, circleTop(40, 30, 50, 22)),
      { kind: 'circle', x: 30, y: 50, radius: 22 },
      { kind: 'circle', x: 30, y: 41, radius: 7 },
      { kind: 'circle', x: 30, y: 59, radius: 7 },
      { kind: 'circle', x: 30, y: 50, radius: 2, fill: true },
    ],
    tagPrefix: 'E',
    defaultSpec: 'Fan 220VAC',
  },
  {
    // Cabinet light: a lamp tube with end caps
    type: 'cabinet_light',
    label: 'Đèn chiếu sáng tủ (LED)',
    category: 'Động cơ & nguồn',
    width: 80,
    height: 60,
    pins: [
      { id: 'l', x: 20, y: 0, label: 'L' },
      { id: 'n', x: 60, y: 0, label: 'N' },
    ],
    draw: [
      line(20, 0, 20, 30),
      line(60, 0, 60, 30),
      { kind: 'rect', x: 10, y: 30, width: 60, height: 10 },
      line(6, 24, 6, 46),
      line(74, 24, 74, 46),
    ],
    tagPrefix: 'E',
    defaultSpec: 'LED-T5',
  },
  {
    // IEC position switch: contact worked by a cam (wedge on the blade)
    type: 'limit_switch_no',
    label: 'Công tắc hành trình / cửa tủ (NO)',
    category: 'Nút nhấn & đèn báo',
    width: 40,
    height: 60,
    pins: contactPins('13', '14'),
    draw: [...NO_CONTACT, { kind: 'line', points: [14, 30, 5, 25, 5, 35], closed: true }],
    tagPrefix: 'S',
    defaultSpec: 'Limit Switch',
  },
  {
    type: 'limit_switch_nc',
    label: 'Công tắc hành trình / cửa tủ (NC)',
    category: 'Nút nhấn & đèn báo',
    width: 40,
    height: 60,
    pins: contactPins('11', '12'),
    draw: [...NC_CONTACT, { kind: 'line', points: [24, 30, 12, 25, 12, 35], closed: true }],
    tagPrefix: 'S',
    defaultSpec: 'Limit Switch',
  },
  {
    // Potentiometer: resistor with a wiper arrow, wiper (2) on the right
    type: 'potentiometer',
    label: 'Biến trở (chiết áp)',
    category: 'Nút nhấn & đèn báo',
    width: 40,
    height: 60,
    pins: [
      { id: 'p1', x: 20, y: 0, label: '1' },
      { id: 'p2', x: 40, y: 30, label: '2', dir: 'R' },
      { id: 'p3', x: 20, y: 60, label: '3' },
    ],
    draw: [
      line(20, 0, 20, 14),
      { kind: 'rect', x: 14, y: 14, width: 12, height: 32 },
      line(20, 46, 20, 60),
      line(40, 30, 30, 30),
      { kind: 'line', points: [27, 30, 33, 27, 33, 33], closed: true, fill: true },
    ],
    tagPrefix: 'R',
    defaultSpec: '10kΩ',
  },

  ...BLACK_BOX_SYMBOLS,
  ...TERMINAL_SYMBOLS,

  // ---------------- Cơ bản ----------------
  {
    type: 'junction',
    label: 'Điểm nối (chấm, nối dây bằng tay)',
    icon: '•',
    category: CONNECTION_CATEGORY,
    width: 20,
    height: 20,
    pins: [{ id: 'p1', x: 10, y: 10 }],
    draw: [{ kind: 'circle', x: 10, y: 10, radius: 3, fill: true }],
    connection: true,
  },
  {
    type: 'ground',
    label: 'Tiếp địa (PE)',
    category: 'Cơ bản',
    width: 40,
    height: 40,
    pins: [{ id: 'p1', x: 20, y: 0, label: 'PE' }],
    draw: [line(20, 0, 20, 16), line(8, 16, 32, 16), line(12, 22, 28, 22), line(16, 28, 24, 28)],
  },
];

export const SYMBOL_BY_TYPE: Record<string, SymbolDef> = Object.fromEntries(
  SYMBOL_LIBRARY.map((s) => [s.type, s]),
);

export const SYMBOL_GRID = G;

const sizedDefs = new Map<string, SymbolDef>();

/**
 * The definition a placed symbol is drawn with: the library one, or for a black box the
 * library one at the instance's own size (cached, so it stays the same object).
 */
export function defOf(sym: { type: string; width?: number; height?: number }): SymbolDef | undefined {
  const def = SYMBOL_BY_TYPE[sym.type];
  if (!def?.resizable) return def;
  const w = Math.max(def.resizable.minWidth, sym.width ?? def.width);
  const h = Math.max(def.resizable.minHeight, sym.height ?? def.height);
  if (w === def.width && h === def.height) return def;
  const key = `${sym.type}|${w}|${h}`;
  let sized = sizedDefs.get(key);
  if (!sized) {
    sized = { ...def, width: w, height: h, ...def.resizable.shape(w, h) };
    sizedDefs.set(key, sized);
  }
  return sized;
}
