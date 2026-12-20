import { describe, expect, it } from 'vitest';
import { parseAmps, parseKw, splitCable } from '../src/powerCable';

describe('đọc thông số', () => {
  it('parseKw', () => {
    expect(parseKw('7,5kW')).toBe(7.5);
    expect(parseKw('Bơm 15 kW 380V')).toBe(15);
    expect(parseKw('380V')).toBeNull();
  });

  it('parseAmps', () => {
    expect(parseAmps('MCCB 3P 50A 16kA')).toBe(50);
    expect(parseAmps('LC1D18')).toBe(18);
    expect(parseAmps('9-13A')).toBe(13);
    expect(parseAmps('MC-32a')).toBeNull();
  });

  it('splitCable', () => {
    expect(splitCable('3x6+1x4')).toEqual({ core: '1x6', pe: '1x4' });
    expect(splitCable('2x(3x120+1x95)')).toEqual({ core: '2x(1x120)', pe: '2x(1x95)' });
    expect(splitCable('4x1.5')).toEqual({ core: '1x1.5', pe: '1x1.5' });
  });
});
