import { describe, expect, it } from 'vitest';
import { emaLayoutGraphic } from '../src/import/partGraphic';

// Panel-layout variant of an EPLAN macro: placement area 80 × 125 mm (top-left at 0/0, y up).
const ema = (body: string) =>
  `<MacroVariant MacroFuncType="6"><S89x5 A411="308" A1651="0/-125" A1652="80/0"/>${body}</MacroVariant>`;
const line = (x1: number, y1: number, x2: number, y2: number) => `<S31x5 A411="100" A531="${x1}/${y1}" A532="${x2}/${y2}"/>`;

describe('hình mặt trước từ file EDZ', () => {
  it('bỏ nét lạc ra xa ngoài thiết bị (elip dẹt dài 800 mm của S7-1200 G2)', () => {
    const flatEllipse =
      '<S32x5 A411="100" A553="0.0676127642085957" A554="3.07397988938122" A555="44.32236452239/-62.4989913740881" A556="5.43565192833263e-13/399.999999895456" A557="0.00436100000000006"/>';
    const g = emaLayoutGraphic(ema(line(0, 0, 80, 0) + line(0, -125, 80, -125) + flatEllipse))!;
    expect(g.w).toBe(80);
    expect(g.h).toBe(125);
    expect(g.lines).toHaveLength(2);
    const ys = g.lines.flatMap((l) => l.filter((_, i) => i % 2 === 1));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(125);
  });

  it('giữ nét nhô ra một chút khỏi khung (tay gạt, cầu đấu)', () => {
    const g = emaLayoutGraphic(ema(line(0, 0, 80, 0) + line(40, 0, 40, 4)))!;
    expect(g.lines).toHaveLength(2);
  });
});
