import type { Pin, SymbolDef, SymbolInstance } from './types';

/** Rotate point (x,y) by `deg` degrees around the origin. */
export function rotatePoint(x: number, y: number, deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/** Absolute canvas position of a symbol's pin, accounting for rotation around its center. */
export function getPinAbsolute(symbol: Pick<SymbolInstance, 'x' | 'y' | 'rotation'>, def: SymbolDef, pin: Pin): { x: number; y: number } {
  const cx = def.width / 2;
  const cy = def.height / 2;
  const rotated = rotatePoint(pin.x - cx, pin.y - cy, symbol.rotation);
  return { x: symbol.x + cx + rotated.x, y: symbol.y + cy + rotated.y };
}

/**
 * Snap a symbol's top-left so its first pin lands on the grid. All library pins are
 * on a common grid relative to each other, so the remaining pins land on it too.
 */
export function snapSymbolPosition(def: SymbolDef, rotation: number, x: number, y: number, grid: number) {
  const pin = def.pins[0];
  if (!pin) return { x: Math.round(x / grid) * grid, y: Math.round(y / grid) * grid };
  const offset = getPinAbsolute({ x: 0, y: 0, rotation }, def, pin);
  return {
    x: Math.round((x + offset.x) / grid) * grid - offset.x,
    y: Math.round((y + offset.y) / grid) * grid - offset.y,
  };
}

/** Connection point designation shown on the drawing (instance override, else library default). */
export function getPinLabel(symbol: SymbolInstance, def: SymbolDef, pinId: string): string {
  const index = def.pins.findIndex((p) => p.id === pinId);
  if (index < 0) return '';
  const override = symbol.pinLabels?.[index];
  return override !== undefined && override !== '' ? override : def.pins[index].label ?? '';
}

/** "Tag:connection point" as in an EPLAN wire list, e.g. "-Q1:2", terminals "-X1:5". */
export function endpointLabel(symbols: SymbolInstance[], symbolId: string, pinId: string, defs: Record<string, SymbolDef>): string {
  const symbol = symbols.find((s) => s.id === symbolId);
  if (!symbol) return '?';
  const def = defs[symbol.type];
  if (!def) return symbol.tag;
  const point = def.autoNumberSpec ? symbol.spec : getPinLabel(symbol, def, pinId);
  // A point on a plug: "-A1-X11:1", so X10:1 / X11:1 / X12:1 of one card stay apart in lists.
  let tag = (def.devicePoint || def.plcPoint) && symbol.plug ? `${symbol.tag}-${symbol.plug}` : symbol.tag;
  // A terminal inside a device (black box) is a point of that device: "-A1:R".
  if (def.autoNumberSpec && symbol.box) {
    const box = symbols.find((s) => s.id === symbol.box);
    if (box && defs[box.type]?.resizable) tag = box.tag;
  }
  return point ? `${tag}:${point}` : tag;
}

/** Orthogonal (EPLAN-like) route between two pins: vertical – horizontal – vertical. */
export function routeWire(a: { x: number; y: number }, b: { x: number; y: number }): number[] {
  if (Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5) return [a.x, a.y, b.x, b.y];
  const midY = Math.round((a.y + b.y) / 2);
  return [a.x, a.y, a.x, midY, b.x, midY, b.x, b.y];
}
