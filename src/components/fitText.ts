import Konva from 'konva';

const cache = new Map<string, { width: number; lines: number }>();

/**
 * Size of a text as drawn in a box at most `maxWidth` wide. Konva takes the mouse on the
 * whole box of a text, not only on its letters: labels are given this width so that they do
 * not take the clicks meant for the device beside them.
 */
export function fitText(text: string, maxWidth: number, fontSize: number, fontStyle = 'normal'): { width: number; lines: number } {
  const key = `${maxWidth}|${fontSize}|${fontStyle}|${text}`;
  const known = cache.get(key);
  if (known) return known;
  const probe = new Konva.Text({ text, width: maxWidth, fontSize, fontStyle, fontFamily: 'Arial' });
  const widest = Math.max(0, ...probe.textArr.map((l) => l.width));
  const size = { width: Math.min(maxWidth, Math.ceil(widest) + 1), lines: Math.max(1, probe.textArr.length) };
  probe.destroy();
  if (cache.size > 5000) cache.clear();
  cache.set(key, size);
  return size;
}
