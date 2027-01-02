import { beforeEach, describe, expect, it } from 'vitest';
import { IDEC_RELAYS, idecParts, idecRelay } from '../src/data/idecParts';
import { OMRON_SUPPLIES, omronParts, omronSupply, supplyType } from '../src/data/omronParts';
import { builtinParts, cataloguesFor } from '../src/data/builtinParts';
import { partFront } from '../src/data/partFronts';
import { textWidth } from '../src/data/frontDraw';
import { computeAccessories } from '../src/accessories';
import { buildCrossRefs, freeContactPairs } from '../src/crossRef';
import { partDeviceType, partLetter, partPatch, partSymbols } from '../src/partLibrary';
import { syncLayout } from '../src/layoutSync';
import { useStore } from '../src/store';
import type { Project } from '../src/types';

const START = { DI: 0, DQ: 0, AI: 64, AQ: 64 };
const parts = () => [...omronParts(), ...idecParts()];
const isOwn = (key: string) => !!omronSupply(key) || !!idecRelay(key);

describe('thư viện nguồn Omron S8VK, rơ le IDEC RU', () => {
  it('Omron: mỗi dòng từ 2,5 tới 10 A, công suất khớp với mã và dòng', () => {
    const amps = (series: string) => OMRON_SUPPLIES.filter((d) => d.series === series).map((d) => d.amps);
    for (const s of ['S', 'C', 'G']) expect(amps(s)).toEqual([2.5, 5, 10]);
    expect(amps('X')).toEqual([2.5, 3.75, 3.75, 5, 5, 10, 10]);
    expect([amps('T'), amps('WA'), amps('WB')]).toEqual([[5, 10], [10], [10]]);
    for (const d of OMRON_SUPPLIES) {
      // The code is the power in watts, then the 24 V.
      expect(Number(/^S8VK-[A-Z]+(\d{3})24/.exec(d.order)![1]), d.order).toBe(d.watts);
      expect(d.watts, d.order).toBe(d.amps * 24);
      if (d.boost) expect(d.boost, d.order).toBeGreaterThan(d.amps);
    }
  });

  it('IDEC: đủ điện áp cuộn hút, số chân tiếp điểm đúng sơ đồ của hãng', () => {
    expect(IDEC_RELAYS).toHaveLength(84);
    for (const order of ['RU2S-D24', 'RU2S-A220', 'RU4S-D24', 'RU4S-CD-D24', 'RU4S-R-A220']) expect(idecRelay(`IDEC.${order}`), order).toBeTruthy();
    const d2 = idecRelay('IDEC.RU2S-D24')!;
    expect(d2).toMatchObject({ no: [['5', '9'], ['8', '12']], nc: [['1', '9'], ['4', '12']], spec: '24VDC' });
    expect(idecRelay('IDEC.RU4S-A220')).toMatchObject({
      no: [['5', '9'], ['6', '10'], ['7', '11'], ['8', '12']],
      nc: [['1', '9'], ['2', '10'], ['3', '11'], ['4', '12']],
      spec: '220-240VAC',
    });
  });

  it('mã không trùng; hình mặt trước nằm gọn trong kích thước thật', () => {
    const keys = builtinParts().map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const p of parts()) {
      const g = p.graphic!;
      expect([g.w, g.h]).toEqual([p.widthMm, p.heightMm]);
      expect(partFront(p.key)).toMatchObject({ w: p.widthMm, h: p.heightMm });
      const inside = (x: number, y: number) => x >= -0.01 && x <= g.w + 0.01 && y >= -0.01 && y <= g.h + 0.01;
      const bad: string[] = [];
      for (const l of g.lines) for (let i = 0; i < l.length; i += 2) if (!inside(l[i], l[i + 1])) bad.push(`line ${l}`);
      for (const [x, y, r] of g.arcs) if (!(inside(x - r, y - r) && inside(x + r, y + r))) bad.push(`arc ${x},${y},${r}`);
      for (const t of g.texts) if (!inside(t.x, t.y) || !inside(t.x + textWidth(t.s, t.h), t.y)) bad.push(`text "${t.s}"`);
      expect(bad, p.orderNr).toEqual([]);
      const names = p.connections.map((c) => c.designation);
      expect(new Set(names).size, p.orderNr).toBe(names.length);
    }
  });

  it('kéo vào sơ đồ: nguồn 1 pha / 3 pha, rơ le là cuộn hút kèm tiếp điểm', () => {
    for (const p of omronParts()) {
      const d = omronSupply(p.key)!;
      expect(partSymbols(p, 200, 200, '-V1', START)).toMatchObject([{ type: supplyType(d), tag: '-V1', part: p.key, spec: d.spec }]);
      expect([partDeviceType(p), partLetter(p)]).toEqual(['power_supply', 'V']);
    }
    for (const p of idecParts()) {
      const d = idecRelay(p.key)!;
      const list = partSymbols(p, 200, 200, '-K1', START);
      expect(list).toMatchObject([{ type: 'relay_coil', part: p.key, spec: d.volts, auxContacts: { no: d.poles, nc: d.poles } }]);
      expect([partDeviceType(p), partLetter(p)]).toEqual(['relay', 'K']);
    }
    const wa = omronParts().find((p) => p.orderNr === 'S8VK-WA24024')!;
    expect(partPatch(wa, 'power_supply').spec).toBe('220VAC/24VDC 10A');
    expect(partPatch(wa, 'power_supply_3p').spec).toBe('3P 220VAC/24VDC 10A');
  });

  it('chọn mã hãng: nguồn theo số pha, trong layout thì mọi loại', () => {
    const keys = (type: string, layout = false) => cataloguesFor(type, layout).flatMap((c) => c.groups.flatMap((g) => g.parts.map((p) => p.key))).filter(isOwn);
    const supplies = (ok: (d: (typeof OMRON_SUPPLIES)[number]) => boolean) => OMRON_SUPPLIES.filter(ok).map((d) => d.key);
    expect(keys('power_supply')).toEqual(supplies((d) => !d.threePhase || d.series === 'WA'));
    expect(keys('power_supply_3p')).toEqual(supplies((d) => d.threePhase));
    expect(keys('power_supply', true)).toEqual(supplies(() => true));
    for (const type of ['relay_coil', 'contactor_no', 'contactor_nc', 'relay']) expect(keys(type), type).toHaveLength(84);
    for (const type of ['mccb', 'vfd', 'contactor_coil', 'contactor_3p', 'plc_io']) expect(keys(type), type).toEqual([]);
  });
});

describe('Omron, IDEC trong bản vẽ', () => {
  let sheetId = '';
  const project = () => useStore.getState().project;
  beforeEach(() => {
    const st = useStore.getState();
    const empty: Project = {
      ...st.project,
      partLibrary: [],
      schematicSheets: st.project.schematicSheets.slice(0, 1).map((s) => ({ ...s, symbols: [], wires: [] })),
      panelSheets: st.project.panelSheets.slice(0, 1).map((p) => ({ ...p, devices: [] })),
    };
    useStore.setState({ project: empty });
    sheetId = empty.schematicSheets[0].id;
  });

  it('tiếp điểm RU2S chỉ có 2 cặp, đánh số 5-9, 8-12 và 1-9, 4-12', () => {
    useStore.getState().insertPart(sheetId, 'IDEC.RU2S-D24', 200, 200);
    const tag = project().schematicSheets[0].symbols[0].tag;
    const free = (kind: 'no' | 'nc') => freeContactPairs(project().schematicSheets, tag, kind, undefined, 9);
    expect(free('no')).toEqual([['5', '9'], ['8', '12']]);
    expect(free('nc')).toEqual([['1', '9'], ['4', '12']]);
    expect([...buildCrossRefs(project().schematicSheets).coils.values()]).toHaveLength(1);
  });

  it('sang layout đúng kích thước; đế rơ le được đếm theo mã thiết bị', () => {
    const keys = ['OMRON.S8VK-C12024', 'OMRON.S8VK-T24024', 'IDEC.RU2S-D24', 'IDEC.RU2S-A220', 'IDEC.RU4S-D24'];
    keys.forEach((key, i) => useStore.getState().insertPart(sheetId, key, 200 + i * 200, 200));
    const synced = syncLayout(project(), undefined, project().panelSheets[0].id);
    const own = synced.panelSheets[0].devices.filter((d) => d.part && isOwn(d.part));
    expect(own.map((d) => [d.part, d.type, d.widthMm, d.heightMm]).sort()).toEqual(
      [
        [keys[0], 'power_supply', 40, 125],
        [keys[1], 'power_supply', 60, 125],
        [keys[2], 'relay', 22, 69.5],
        [keys[3], 'relay', 22, 69.5],
        [keys[4], 'relay', 29, 69.5],
      ].sort(),
    );
    // Counted once though a relay is both in the diagram and in the layout.
    const sockets = computeAccessories(synced).filter((a) => a.id.startsWith('socket:'));
    expect(sockets.map((a) => [a.id, a.qty])).toEqual([['socket:SM2S-05D', 2], ['socket:SY4S-05D', 1]]);
  });
});
