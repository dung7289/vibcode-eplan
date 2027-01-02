import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from '../src/store';

// The bridge reads its on/off switch from the browser's storage.
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
const { run } = await import('../src/bridge/mcpBridge');

type Found = { total: number; note?: string; parts: { part: string; orderNr: string; widthMm: number }[] };
type Sym = { id: string; type: string; tag: string; spec: string; part?: string };
const st = () => useStore.getState();
const list = (query: string, limit?: number) => run('list_parts', { query, limit }) as Found;

beforeEach(() => st().resetProject());

describe('MCP: thiết bị hãng', () => {
  it('tìm theo mọi từ và giới hạn số mã', () => {
    const cpu = list('siemens 1214c dc/dc/dc');
    expect(cpu.total).toBeGreaterThan(0);
    expect(cpu.parts.every((p) => p.orderNr.startsWith('6ES7'))).toBe(true);
    const many = list('ls', 5);
    expect(many.parts).toHaveLength(5);
    expect(many.total).toBeGreaterThan(5);
    expect(many.note).toContain('5 mã đầu');
    expect(list('khong-co-ma-nay').total).toBe(0);
    expect(() => list('  ')).toThrow('Thiếu query');
  });

  it('đặt biến tần lên sơ đồ với ký hiệu và mã chung', () => {
    const { part } = list('FRN0044E3S-4G').parts[0];
    const r = run('add_part', { part, x: 403, y: 396, tag: '-T1' }) as { symbols: Sym[] };
    expect(r.symbols.length).toBeGreaterThan(1);
    expect(r.symbols[0].type).toBe('vfd');
    expect(r.symbols.every((s) => s.tag === '-T1' && s.part === part)).toBe(true);
    // the drawing opens the same on any computer
    expect(st().project.partLibrary?.some((p) => p.key === part)).toBe(true);
  });

  it('đặt vào tủ đúng kích thước thật, gọi bằng mã đặt hàng viết liền', () => {
    const cpu = list('1214c dc/dc/dc').parts[0];
    const d = run('add_device', { part: cpu.orderNr.replace(/-/g, '').toLowerCase(), x: 50, y: 60, tag: '-A1' }) as { part: string; tag: string; w: number; x: number };
    expect(d).toMatchObject({ part: cpu.part, tag: '-A1', x: 50, w: cpu.widthMm });
    expect(() => run('add_device', { x: 0, y: 0 })).toThrow('list_device_types');
    expect(() => run('add_device', { part: 'KHONG-CO', x: 0, y: 0 })).toThrow('list_parts');
  });

  it('gán và bỏ gán cho thiết bị đã vẽ', () => {
    const { part } = list('FRN0044E3S-4G').parts[0];
    const sym = run('add_symbol', { type: 'vfd', x: 400, y: 400, tag: '-T1' }) as Sym;
    const given = run('update_symbol', { symbol: '-T1', part }) as Sym;
    expect(given.part).toBe(part);
    expect(given.spec).not.toBe(sym.spec);
    // a given rating goes before the part's own
    expect((run('update_symbol', { symbol: '-T1', part, spec: 'BƠM 1' }) as Sym).spec).toBe('BƠM 1');
    expect((run('update_symbol', { symbol: '-T1', part: '' }) as Sym).part).toBeUndefined();

    run('add_device', { type: 'vfd', x: 0, y: 0, tag: '-T1' });
    expect(run('update_device', { device: '-T1', part })).toMatchObject({ part, tag: '-T1' });
    expect(run('update_device', { device: '-T1', spec: 'BƠM 1' })).toMatchObject({ part, spec: 'BƠM 1' });
  });
});
