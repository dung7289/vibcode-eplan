import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../src/store';
import { getPinAbsolute } from '../src/geometry';
import { SYMBOL_BY_TYPE } from '../src/data/symbolLibrary';
import { isThroughTerminal, snapTerminalToWire, splitNumbers, terminalsAcross, terminalsInLine, terminalsOfOneStrip, wireSegments } from '../src/terminalInsert';
import type { SchematicSheet, SymbolInstance, Wire } from '../src/types';

const at = (id: string, x: number, y: number, type = 'terminal_4'): SymbolInstance => ({ id, type, x, y, rotation: 0, tag: '-X9', spec: '1' });
const wire = (id: string, a: string, ap: string, b: string, bp: string): Wire => ({
  id,
  number: '',
  from: { symbolId: a, pinId: ap },
  to: { symbolId: b, pinId: bp },
  cableType: '',
  color: '',
});

// Three vertical wires at x = 120, 220, 320 (y 140…400) and a horizontal one at y = 620 (x 140…400).
const symbols = [
  ...[1, 2, 3].flatMap((n) => [at(`t${n}`, n * 100, 100), at(`b${n}`, n * 100, 400)]),
  at('l', 100, 600),
  at('r', 400, 600),
];
const wires = [1, 2, 3].map((n) => wire(`w${n}`, `t${n}`, 'p2', `b${n}`, 'p1'));
wires.push(wire('h', 'l', 'p4', 'r', 'p3'));
const segments = wireSegments(symbols, wires);
const cut = { x1: 60, y1: 260, x2: 380, y2: 280 };

describe('kéo cầu đấu cắt ngang các dây', () => {
  it('mỗi dây một cầu đấu, theo chiều kéo', () => {
    expect(terminalsAcross(cut, segments, 20, 'terminal').map((p) => p.wireId)).toEqual(['w1', 'w2', 'w3']);
    const back = { x1: cut.x2, y1: cut.y2, x2: cut.x1, y2: cut.y1 };
    expect(terminalsAcross(back, segments, 20, 'terminal').map((p) => p.wireId)).toEqual(['w3', 'w2', 'w1']);
  });

  it('đúng loại đã chọn, hai chân nằm trên dây dù dây dọc hay ngang', () => {
    for (const type of ['terminal', 'terminal_h', 'terminal_4', 'terminal_pe', 'terminal_n', 'terminal_fuse', 'terminal_led', 'plug_socket']) {
      expect(isThroughTerminal(type)).toBe(true);
      const all = [...terminalsAcross(cut, segments, 20, type), ...terminalsAcross({ x1: 260, y1: 560, x2: 270, y2: 680 }, segments, 20, type)];
      expect(all.map((p) => p.wireId)).toEqual(['w1', 'w2', 'w3', 'h']);
      for (const p of all) {
        if (!type.match(/^terminal(_h)?$/)) expect(p.type).toBe(type);
        const def = SYMBOL_BY_TYPE[p.type];
        for (const id of [p.firstPin, p.secondPin]) {
          const pin = getPinAbsolute(p, def, def.pins.find((d) => d.id === id)!);
          expect(p.wireId === 'h' ? pin.y : pin.x).toBeCloseTo(p.wireId === 'h' ? 620 : Number(p.wireId[1]) * 100 + 20);
        }
      }
    }
    expect(isThroughTerminal('terminal_1')).toBe(false);
    expect(isThroughTerminal('mcb_1p')).toBe(false);
  });

  it('không cắt dây chạy gần song song với đường kéo', () => {
    expect(terminalsAcross({ x1: 120, y1: 615, x2: 420, y2: 625 }, segments, 20, 'terminal')).toEqual([]);
  });

  it('bấm trúng dây ngang thì cầu đấu dọc tự xoay; chỉ gần thì không', () => {
    expect(snapTerminalToWire('terminal_pe', { x: 260, y: 622 }, segments, 20)).toMatchObject({ wireId: 'h', rotation: 90 });
    expect(snapTerminalToWire('terminal_pe', { x: 260, y: 640 }, segments, 20)).toBeNull();
    expect(snapTerminalToWire('terminal_pe', { x: 138, y: 260 }, segments, 20)).toMatchObject({ wireId: 'w1', rotation: 0 });
  });
});

describe('chèn vào trang', () => {
  beforeEach(() => {
    const s = useStore.getState();
    const sheet: SchematicSheet = { id: 'sh', name: 'Trang', symbols, wires };
    useStore.setState({ project: { ...s.project, schematicSheets: [sheet] }, autoConnect: false });
  });

  it('đánh số liên tiếp, dây tách đôi tại mỗi cầu đấu', () => {
    const st = useStore.getState();
    st.insertTerminals('sh', terminalsAcross(cut, segments, 20, 'terminal_fuse'));
    st.insertTerminals('sh', terminalsAcross({ x1: 260, y1: 560, x2: 270, y2: 680 }, segments, 20, 'terminal_fuse'));
    const sh = useStore.getState().project.schematicSheets[0];
    const added = sh.symbols.filter((s) => s.type === 'terminal_fuse');
    expect(added.map((s) => `${s.tag}:${s.spec}@${s.rotation}`)).toEqual(['-X1:1@0', '-X1:2@0', '-X1:3@0', '-X1:4@90']);
    expect(sh.wires).toHaveLength(8);
    for (const s of added) expect(sh.wires.filter((w) => w.from.symbolId === s.id || w.to.symbolId === s.id)).toHaveLength(2);
  });
});

describe('sửa số cả hàng, cả cột', () => {
  const x = (id: string, px: number, py: number, spec: string, tag = '-X1', type = 'terminal'): SymbolInstance => ({ id, type, x: px, y: py, rotation: 0, tag, spec });
  // A row at y = 200 (one fuse terminal, half a step lower at its centre) and a column at x = 100.
  const terms = [x('c', 400, 200, '3'), x('a', 100, 200, '1'), x('b', 120, 200, '2', '-X1', 'terminal_fuse'), x('d', 100, 400, '4'), x('o', 200, 200, '1', '-X2')];
  const ids = (list: SymbolInstance[]) => list.map((s) => s.id);

  it('chỉ lấy cầu đấu cùng dải, theo thứ tự trên bản vẽ', () => {
    expect(ids(terminalsInLine(terms, terms[1], 'row'))).toEqual(['a', 'b', 'c']);
    expect(ids(terminalsInLine(terms, terms[1], 'col'))).toEqual(['a', 'd']);
    expect(ids(terminalsInLine(terms, terms[4], 'row'))).toEqual(['o']);
    expect(ids(terminalsOfOneStrip(terms, ['c', 'a']))).toEqual(['a', 'c']);
    expect(terminalsOfOneStrip(terms, ['a', 'o'])).toEqual([]);
  });

  it('tách số theo dấu phẩy, chấm phẩy hoặc khoảng trắng', () => {
    expect(splitNumbers('1, 2 ,3')).toEqual(['1', '2', '3']);
    expect(splitNumbers('1;2;3;')).toEqual(['1', '2', '3']);
    expect(splitNumbers('10 11  12')).toEqual(['10', '11', '12']);
    expect(splitNumbers('1,,3')).toEqual(['1', '', '3']);
    expect(splitNumbers('  ')).toEqual([]);
  });

  it('ghi một lần cho nhiều cầu đấu', () => {
    const s = useStore.getState();
    useStore.setState({ project: { ...s.project, schematicSheets: [{ id: 'sh', name: 'Trang', symbols: terms, wires: [] }] } });
    useStore.getState().setTerminalNumbers('sh', { a: '11', c: 'PE' });
    expect(useStore.getState().project.schematicSheets[0].symbols.map((t) => t.spec)).toEqual(['PE', '11', '2', '4', '1']);
  });
});
