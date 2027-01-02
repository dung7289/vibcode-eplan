import { abbDrive } from './abbParts';
import { fujiDrive } from './fujiParts';
import { invtDrive } from './invtParts';
import { lsDevice } from './lsParts';
import { schneiderDrive } from './schneiderParts';

/**
 * Cực đấu dây động lực của thiết bị: loại cực (kẹp hay bắt vít), cỡ vít, bề rộng đầu cos lớn
 * nhất. Số đọc được từ tài liệu hãng thì ghi nguồn; số suy ra / theo lệ thường thì `assumed`.
 */
export interface PowerTerminal {
  /**
   * clamp: the conductor goes into a clamp (ferrule). plate: small screw with a pressure plate
   * that takes a fork, a ring or a ferrule. screw: bolt or stud, takes a ring lug only.
   */
  kind: 'clamp' | 'plate' | 'screw';
  /** Screw size: 3.5 = M3.5. */
  stud?: number;
  /** Widest lug the terminal takes (mm), when the maker gives it. */
  maxWidth?: number;
  assumed?: boolean;
  source: string;
}

const clamp = (source: string, assumed = false): PowerTerminal => ({ kind: 'clamp', source, assumed });
const screw = (stud: number, source: string, assumed = false, maxWidth?: number): PowerTerminal => ({
  kind: stud <= 5 ? 'plate' : 'screw',
  stud,
  maxWidth,
  source,
  assumed,
});

/** First row whose limit covers the value; the last one beyond the table. */
const pick = <T>(v: number, rows: [number, T][]): T => (rows.find(([max]) => v <= max) ?? rows[rows.length - 1])[1];

const LS_MC = 'Catalogue LS Metasol MC, trang Connections';
const LS_MT = 'Catalogue LS Metasol, kích thước rơ le MT';

/** LS contactor by its printed model ("MC-9b", "MC-75a"). */
function lsContactor(model: string): PowerTerminal | undefined {
  const m = /MC-?(\d+)([ab])/i.exec(model);
  if (!m) return undefined;
  if (m[2].toLowerCase() === 'b') return screw(4, LS_MC, false, 9.6);
  const [stud, width] = pick<[number, number]>(Number(m[1]), [
    [18, [3.5, 8.3]],
    [40, [5, 12.8]],
    [65, [6, 14]],
    [100, [8, 17]],
    [150, [8, 24.5]],
    [225, [10, 25]],
    [400, [12, 30]],
    [800, [16, 40]],
  ]);
  return screw(stud, LS_MC, false, width);
}

function lsRelay(model: string, amps: number | null): PowerTerminal | undefined {
  const m = /MT-?(\d+)/i.exec(model);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (n <= 12) return screw(3.5, LS_MT, true);
  if (n <= 32) return screw((amps ?? 0) > 34 ? 5 : 4, LS_MT);
  return screw(pick(n, [[63, 6], [150, 8], [225, 10], [400, 12], [800, 16]]), LS_MT);
}

/** "ABN53c" → frame 50, "ABN103c" → 100 (the last digit is the number of poles). */
const lsMccb = (digits: string) => {
  const frame = Math.floor(Number(digits) / 10) * 10;
  return screw(frame <= 60 ? 5 : frame <= 250 ? 8 : frame <= 800 ? 10 : 12, 'Cỡ vít thường gặp của LS Metasol MCCB', true);
};

/** Terminals of a breaker, contactor or overload relay by its catalogue number, LS / Schneider / Eaton. */
export function terminalByModel(model: string, amps: number | null): PowerTerminal | undefined {
  const t = model.toUpperCase();
  const ls = lsContactor(t) ?? lsRelay(t, amps);
  if (ls) return ls;
  const ab = /\bAB[NSHLEP](\d{2,4})[A-D]/.exec(t);
  if (ab) return lsMccb(ab[1]);
  if (/\bBK[NHJ]/.test(t)) return clamp('MCB LS: cực kẹp');

  if (/LC1D/.test(t)) return clamp('Schneider TeSys D: cực kẹp');
  const f = /LC1F(\d+)/.exec(t);
  if (f) return screw(pick(Number(f[1]), [[115, 6], [185, 8], [500, 10], [1000, 12]]), 'Schneider TeSys F: bắt bu lông', true);
  if (/LR9F/.test(t)) return screw((amps ?? 0) <= 150 ? 8 : 10, 'Schneider LR9F: bắt bu lông', true);
  if (/LRD|LR9D/.test(t)) return clamp('Schneider LRD: cực kẹp');
  if (/GV[23]|IC60|A9[FNK]|EZ9F|C60/.test(t)) return clamp('Schneider: cực kẹp');
  if (/EZC100/.test(t)) return screw((amps ?? 100) <= 50 ? 5 : 8, 'Catalogue Schneider EZC100: lỗ cos 5,5 / 8,5 mm');
  if (/EZC|LV4|NSX|CVS/.test(t)) return screw(pick(amps ?? 250, [[250, 8], [630, 10], [1600, 12]]), 'Schneider MCCB: bắt bu lông', true);

  const d = /DILM(\d+)/.exec(t);
  if (d) return Number(d[1]) <= 170 ? clamp('Eaton DILM: cực kẹp') : screw(Number(d[1]) <= 500 ? 10 : 12, 'Eaton DILM: bắt bu lông', true);
  if (/\bZB(12|32|65|150)/.test(t)) return clamp('Eaton ZB: cực kẹp');
  if (/PLS|FAZ|PL7/.test(t)) return clamp('Eaton MCB: cực kẹp');
  const z = /[LN]ZM[A-Z]*(\d)/.exec(t);
  if (z) return z[1] === '1' ? clamp('Eaton LZM1: cực kẹp hộp', true) : screw(z[1] === '2' ? 8 : 10, 'Eaton LZM: bắt bu lông', true);
  return undefined;
}

/** Terminals of a ready-made part by its library key. `pe`: its earth terminal. */
export function terminalByPart(key: string | undefined, pe: boolean): PowerTerminal | undefined {
  const ls = lsDevice(key);
  if (ls) {
    if (ls.kind === 'mcb') return clamp('MCB LS: cực kẹp');
    if (ls.kind === 'contactor') return lsContactor(ls.model);
    if (ls.kind === 'thermal') return lsRelay(ls.model, ls.amps);
    return lsMccb(/\d+/.exec(ls.model)?.[0] ?? '103');
  }
  const invt = invtDrive(key);
  if (invt) return invtTerminal(invt.series, invt.kw, pe);
  const schneider = schneiderDrive(key);
  if (schneider) return schneiderTerminal(schneider.series, schneider.kw, schneider.w);
  const abb = abbDrive(key);
  // From R6 on the earth is a bolt for cable lugs; the guide only gives its torque (9.8 N·m).
  if (abb) return pe && abb.frame >= 'R6' ? screw(8, 'Hướng dẫn nhanh ACS580-01: suy từ lực siết 9,8 N·m', true) : clamp('Hướng dẫn nhanh ACS580-01: cực kẹp');
  const fuji = fujiDrive(key);
  if (!fuji) return undefined;
  const type = Number(/\d{4}/.exec(fuji.order)?.[0] ?? 0);
  if (fuji.series === 'AceE3') return screw(pick(type, [[12, 4], [29, 5], [72, 6]]), 'Hướng dẫn FRENIC-Ace E3 (INR-SI47-2550), bảng 2-4');
  // For the others Fuji gives the tightening torque, not the screw: 1.2 / 3.0 / 5.8 / 13.5 / 27 N·m.
  const frame = fuji.series === 'Ace' ? type : fuji.amps;
  const stud = pick(frame, [[12, pe ? 4 : 3.5], [29, 5], [72, 6], [168, 8], [1000, pe ? 8 : 10]]);
  return fuji.series === 'Ace'
    ? screw(stud, 'FRENIC-Ace E2: suy từ lực siết trong phụ lục UL')
    : screw(stud, 'FRENIC-eHVAC: lấy theo FRENIC-Ace E2 cùng dòng', true);
}

function schneiderTerminal(series: string, kw: number, w: number): PowerTerminal {
  if (series === 'ATV212') {
    // The manual gives the tightening torque and the largest conductor, not the screw. The 22 kW comes in two housings.
    const stud = kw === 22 && w > 240 ? 6 : pick(kw, [[5.5, 4], [11, 5], [18.5, 6], [45, 10], [75, 12]]);
    return screw(stud, 'Hướng dẫn ATV212 (S1A53832): suy từ lực siết', true);
  }
  const own = series === 'ATV630';
  const source = own ? 'Hướng dẫn ATV630 (EAV64301)' : 'ATV610: lấy theo ATV630 cùng cỡ';
  return kw <= 90 ? clamp(`${source}: cực kẹp`) : screw(10, source, !own, 24);
}

function invtTerminal(series: string, kw: number, pe: boolean): PowerTerminal {
  if (series === 'GD20') {
    return screw(pick(kw, [[2.2, 3], [5.5, 4], [22, 5], [37, 6], [75, 8], [110, 12]]), 'Hướng dẫn INVT GD20, phụ lục C (trang 157)');
  }
  if (series === 'GD270') {
    const src = 'Hướng dẫn INVT GD270, bảng D.4.3';
    if (kw < 30) return screw(pick(kw, [[4, 4], [15, 5], [22, 6]]), 'GD270 dưới 30 kW: bảng hãng không ghi', true);
    return pe
      ? screw(pick(kw, [[45, 5], [90, 6], [500, 8]]), src)
      : screw(pick(kw, [[45, 6], [90, 8], [500, 12]]), src);
  }
  return gd200a(kw, 'Hướng dẫn INVT GD200A, bảng C-1', false);
}
const gd200a = (kw: number, src: string, assumed: boolean) =>
  screw(pick(kw, [[5.5, 4], [18.5, 5], [30, 6], [55, 8], [110, 10], [500, 12]]), src, assumed);

/** A drive without a known part. */
export const genericDrive = (kw: number | null) => gd200a(kw ?? 7.5, 'Biến tần chưa chọn mã: lấy theo INVT GD200A', true);

export const genericSoftStarter = (kw: number | null): PowerTerminal =>
  (kw ?? 15) <= 22 ? clamp('Khởi động mềm chưa chọn mã', true) : screw(pick(kw!, [[45, 6], [90, 8], [500, 10]]), 'Khởi động mềm chưa chọn mã', true);

/** A moulded case breaker of unknown make. */
export const genericMccb = (amps: number | null) =>
  screw(pick(amps ?? 100, [[60, 5], [250, 8], [800, 10], [1600, 12]]), 'MCCB chưa chọn mã: cỡ vít thường gặp', true);

export const genericClamp = (what: string) => clamp(what, true);

/** Studs of the terminal board of a motor, by power; `pe`: its earth screw. */
export function motorTerminal(kw: number | null, pe: boolean): PowerTerminal {
  const stud = pick(kw ?? 7.5, [[3, 4], [7.5, 5], [22, 6], [45, 8], [90, 10], [500, 12]]);
  return { kind: 'screw', stud: pe ? Math.min(stud, 8) : stud, source: 'Cọc đấu động cơ: cỡ thường gặp theo công suất', assumed: true };
}

/** Busbar / earth bar: bolt by the conductor it takes. */
export const barTerminal = (mm2: number, what: string): PowerTerminal => ({
  kind: 'screw',
  stud: mm2 <= 25 ? 6 : mm2 <= 95 ? 8 : 10,
  source: what,
  assumed: true,
});
