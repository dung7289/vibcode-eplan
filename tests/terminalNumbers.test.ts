import { describe, expect, it } from 'vitest';
import { useStore } from '../src/store';
import { renumberWires } from '../src/numbering';
import { fillConnectionNumbers, wireNets } from '../src/connections';
import type { SchematicSheet, SymbolInstance, Wire } from '../src/types';

const sym = (id: string, type: string, tag: string, y: number, spec = ''): SymbolInstance => ({ id, type, x: 200, y, rotation: 0, tag, spec });
const wire = (id: string, a: string, ap: string, b: string, bp: string, number = ''): Wire => ({
  id,
  number,
  from: { symbolId: a, pinId: ap },
  to: { symbolId: b, pinId: bp },
  cableType: '',
  color: '',
});

// -K1 (13-14) → -X1:1 → -K2 (13-14), and -K1 → -X1:2 → -K3 on a second terminal.
const symbols = [
  sym('k1', 'contactor_no', '-K1', 100),
  sym('x1', 'terminal', '-X1', 200, '1'),
  sym('k2', 'contactor_no', '-K2', 300),
  sym('x2', 'terminal', '-X1', 200, '2'),
  sym('k3', 'contactor_no', '-K3', 300),
];
const wires = [
  wire('a', 'k1', 'p2', 'x1', 'p1'),
  wire('b', 'x1', 'p2', 'k2', 'p1'),
  wire('c', 'k3', 'p1', 'x2', 'p2'),
  wire('d', 'x2', 'p1', 'k2', 'p2'),
];

describe('số dây qua cầu đấu', () => {
  it('dây trên và dưới cầu đấu cùng một số khi đánh số lại', () => {
    const base = useStore.getState().project;
    const sheet: SchematicSheet = { id: 'sh', name: 'Trang', symbols, wires };
    const out = renumberWires({ ...base, schematicSheets: [sheet] }).schematicSheets[0].wires;
    const n = Object.fromEntries(out.map((w) => [w.id, w.number]));
    expect(n.a).toBeTruthy();
    expect(n.a).toBe(n.b);
    expect(n.c).toBe(n.d);
    expect(n.a).not.toBe(n.c);
  });

  it('dây mới nối vào cầu đấu lấy số của dây phía bên kia', () => {
    const before = [wire('a', 'k1', 'p2', 'x1', 'p1', '1-7'), wire('b', 'x1', 'p2', 'k2', 'p1')];
    const out = fillConnectionNumbers(symbols, before, new Set(['b']), () => 'MỚI');
    expect(out.find((w) => w.id === 'b')!.number).toBe('1-7');
  });

  it('danh sách dây vẫn tách riêng từng đoạn qua cầu đấu', () => {
    const nets = wireNets(symbols, wires);
    expect(nets.get('a')).not.toBe(nets.get('b'));
    const through = wireNets(symbols, wires, { throughTerminals: true });
    expect(through.get('a')).toBe(through.get('b'));
  });
});
