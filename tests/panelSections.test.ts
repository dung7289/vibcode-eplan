import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../src/store';
import { addSection, deviceSectionOf, panelSections } from '../src/panelSections';
import { panelLegend } from '../src/reports';
import type { DeviceInstance, PanelSheet } from '../src/types';

const dev = (id: string, tag: string, xMm: number): DeviceInstance => ({ id, type: 'mcb', xMm, yMm: 100, rotation: 0, tag, spec: '' });
// Tủ 800 mm: -1Q1 trong tủ, -2Q1 còn ở khu chờ bên phải.
const plate: PanelSheet = { id: 'pl', name: 'Tủ điện 1', widthMm: 800, heightMm: 600, devices: [dev('a', '-1Q1', 100), dev('w', '-2Q1', 900)] };
const door: PanelSheet = { id: 'dr', name: 'Tủ điện 1 - Mặt cửa', widthMm: 800, heightMm: 600, devices: [], door: true, ofPanel: 'pl' };
const panel = (id: string) => useStore.getState().project.panelSheets.find((p) => p.id === id)!;

beforeEach(() => {
  const s = useStore.getState();
  useStore.setState({ project: { ...s.project, panelSheets: [plate, door] }, activePanelId: 'pl' });
});

describe('tủ ghép nhiều khoang', () => {
  it('thêm khoang: tủ cũ thành +A1, khoang mới +A2 bên phải; cửa theo cùng; khu chờ dời ra ngoài', () => {
    useStore.getState().setPanelSections('pl', addSection(plate, 600));
    const p = panel('pl');
    expect(p.widthMm).toBe(1400);
    expect(panelSections(p).map((s) => [s.name, s.x, s.widthMm])).toEqual([
      ['+A1', 0, 800],
      ['+A2', 800, 600],
    ]);
    expect(panel('dr').widthMm).toBe(1400);
    expect(panelSections(panel('dr'))).toHaveLength(2);
    // thiết bị trong tủ đứng yên, thiết bị ở khu chờ không rơi vào khoang mới
    expect(p.devices.find((d) => d.id === 'a')!.xMm).toBe(100);
    expect(p.devices.find((d) => d.id === 'w')!.xMm).toBe(1500);
  });

  it('đổi rộng khoang đầu: thiết bị khoang sau dời theo; chú thích ghi +A2-…', () => {
    useStore.getState().setPanelSections('pl', addSection(plate, 600));
    const withB = { ...panel('pl'), devices: [...panel('pl').devices, dev('b', '-3Q1', 900)] };
    useStore.setState({ project: { ...useStore.getState().project, panelSheets: [withB, panel('dr')] } });
    const secs = panelSections(withB).map(({ x: _x, ...s }) => s);
    useStore.getState().setPanelSections('pl', [{ ...secs[0], widthMm: 1000 }, secs[1]]);
    const p = panel('pl');
    expect(p.widthMm).toBe(1600);
    expect(p.devices.find((d) => d.id === 'a')!.xMm).toBe(100);
    expect(p.devices.find((d) => d.id === 'b')!.xMm).toBe(1100);
    expect(deviceSectionOf(p, p.devices.find((d) => d.id === 'b')!)?.name).toBe('+A2');
    const tags = panelLegend(useStore.getState().project, p).map((r) => r[0]);
    expect(tags).toEqual(['+A1-1Q1', '+A2-3Q1']);
  });

  it('bỏ hết khoang còn một: thành tủ thường', () => {
    useStore.getState().setPanelSections('pl', addSection(plate, 600));
    const [first] = panelSections(panel('pl')).map(({ x: _x, ...s }) => s);
    useStore.getState().setPanelSections('pl', [first]);
    expect(panel('pl').sections).toBeUndefined();
    expect(panel('pl').widthMm).toBe(800);
    expect(panelLegend(useStore.getState().project, panel('pl')).map((r) => r[0])).toEqual(['-1Q1']);
  });
});
