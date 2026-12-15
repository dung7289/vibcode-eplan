import type { LibraryPart, PartConnection, PlcIo } from '../types';
import { emaLayoutGraphic } from './partGraphic';

/**
 * Manufacturer parts from EPLAN files:
 * - .edz (EPLAN Data Portal package): a 7-Zip archive with manifest.xml, the part
 *   (items/partxml/<KEY>.part.xml), its manufacturer and macros. Unpacked here in the
 *   browser by 7-Zip (WebAssembly, loaded only when needed); the .xml files are read, and the
 *   2D macros (.ema) for the device's front view in the panel layout.
 * - .xml parts export (<partsmanagement> with one or more <part>), or a .part.xml.
 */

/**
 * EPLAN multilingual text ("de_DE@Text;en_US@Text;" or "??_??@{{Text}};"): Vietnamese,
 * else English, else the language-neutral text, else the first one.
 */
export function pickLang(value: string | null | undefined): string {
  if (!value) return '';
  const texts = new Map<string, string>();
  const re = /([a-z?]{2}_[A-Z?]{2})@(\{\{[\s\S]*?\}\}|[^;]*);?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) {
    const text = m[2].replace(/^\{\{|\}\}$/g, '').trim();
    if (!texts.has(m[1])) texts.set(m[1], text);
  }
  if (!texts.size) return value.trim();
  const text = texts.get('vi_VN') ?? texts.get('en_US') ?? texts.get('??_??') ?? texts.get('en_GB') ?? [...texts.values()][0];
  return text.replace(/\s*\n\s*/g, ' ').replace(/\s+,\s*/g, ', ').trim();
}

function num(v: string | null): number | undefined {
  const n = Number((v ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text.replace(/^﻿/, ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('File XML hỏng hoặc không đúng định dạng.');
  return doc;
}

/** Manufacturer names in a parts / manufacturer .xml: short code → long name. */
export function parseManufacturers(xml: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const a of Array.from(parseXml(xml).getElementsByTagName('address'))) {
    const short = a.getAttribute('P_PART_ADDRESS_SHORTNAME')?.trim();
    const long = a.getAttribute('P_PART_ADDRESS_LONGNAME')?.trim() || a.getAttribute('P_PART_ADDRESS_NAME1')?.trim();
    if (short && long) names.set(short, long);
  }
  return names;
}

/** Parts in an EPLAN parts .xml (<partsmanagement><part …>). */
export function parsePartsXml(
  xml: string,
  manufacturers = new Map<string, string>(),
  source?: string,
  /** Filled with part key → file name of its 2D macro (the one with the panel-layout view). */
  macros?: Map<string, string>,
): LibraryPart[] {
  const doc = parseXml(xml);
  for (const [k, v] of parseManufacturers(xml)) if (!manufacturers.has(k)) manufacturers.set(k, v);
  const lengthUnit = doc.documentElement.getAttribute('length-unit') || 'mm';
  const scale = lengthUnit === 'cm' ? 10 : lengthUnit === 'm' ? 1000 : lengthUnit === 'in' || lengthUnit === 'inch' ? 25.4 : 1;
  const size = (v: string | null) => {
    const n = num(v);
    return n === undefined ? undefined : Math.round(n * scale * 10) / 10;
  };

  const parts: LibraryPart[] = [];
  for (const el of Array.from(doc.getElementsByTagName('part'))) {
    const a = (name: string) => el.getAttribute(name);
    const key = a('P_ARTICLE_PARTNR')?.trim();
    if (!key) continue;
    const code = a('P_ARTICLE_MANUFACTURER')?.trim() || key.split('.')[0];
    const orderNr = a('P_ARTICLE_ORDERNR')?.trim() || key.replace(/^[^.]+\./, '');

    // Connection points of the first variant: function templates with a designation.
    const connections: PartConnection[] = [];
    const variant = el.getElementsByTagName('variant')[0];
    if (variant) {
      const templates = Array.from(variant.getElementsByTagName('functiontemplate')).sort(
        (x, y) => Number(x.getAttribute('pos') ?? 0) - Number(y.getAttribute('pos') ?? 0),
      );
      for (const t of templates) {
        const designation = t.getAttribute('connectionDesignation')?.trim();
        if (!designation) continue;
        const text = pickLang(t.getAttribute('connectiondescription')) || undefined;
        // "n.c.": a terminal with nothing behind it, not drawn (EPLAN leaves it out too).
        if (text && /^n\.?\s?c\.?$/i.test(text)) continue;
        const io = plcIo(text);
        for (const d of designation.split('¶')) {
          if (!d.trim()) continue;
          connections.push({
            designation: d.trim(),
            text,
            group: t.getAttribute('terminalNr')?.trim() || undefined,
            io,
            channel: io ? plcChannel(text, t.getAttribute('idx1')) : undefined,
          });
        }
      }
    }

    const macro = (a('P_ARTICLE_GROUPSYMBOLMACRO') || a('P_ARTICLE_MACRO'))?.trim();
    if (macro && macros) macros.set(key, macro.split(/[\\/]/).pop()!.toLowerCase());

    const doc1 = a('P_ARTICLE_EXTERNAL_DOCUMENT_1')?.split('\n')[0]?.trim();
    parts.push({
      key,
      manufacturer: manufacturers.get(code) ?? code,
      manufacturerCode: code,
      orderNr,
      typeNr: a('P_ARTICLE_TYPENR')?.trim() || undefined,
      description: pickLang(a('P_ARTICLE_DESCR1')) || pickLang(a('P_ARTICLE_NOTE')) || orderNr,
      series: pickLang(a('P_ARTICLE_DESCR2')) || undefined,
      widthMm: size(a('P_ARTICLE_WIDTH')),
      heightMm: size(a('P_ARTICLE_HEIGHT')),
      depthMm: size(a('P_ARTICLE_DEPTH')),
      codeLetter: a('P_ARTICLE_CODELETTER')?.trim() || undefined,
      connections,
      datasheet: doc1 && /^https?:\/\//.test(doc1) ? doc1 : undefined,
      source,
      importedAt: new Date().toISOString(),
    });
  }
  return parts;
}

/** PLC point kind from its connection description: "DI a.0", "DQ a.1" / "DO 3", "AI 0", "AQ 1" / "AO 1". */
export function plcIo(text: string | undefined): PlcIo | undefined {
  const m = /^\s*%?(D|A)([IQO])\b/i.exec(text ?? '');
  if (!m) return undefined;
  return `${m[1].toUpperCase()}${m[2].toUpperCase() === 'I' ? 'I' : 'Q'}` as PlcIo;
}

/** Channel of a PLC point: "DI b.3" = 11 (byte a, b… of 8 bits), "AI 1" = 1, else EPLAN's idx1. */
export function plcChannel(text: string | undefined, idx1: string | null): number | undefined {
  const bit = /\b([a-z])\.(\d)\b/i.exec(text ?? '');
  if (bit) return (bit[1].toLowerCase().charCodeAt(0) - 97) * 8 + Number(bit[2]);
  const n = /\b(\d+)\s*$/.exec(text ?? '');
  if (n) return Number(n[1]);
  const i = Number(idx1);
  return idx1 != null && Number.isFinite(i) ? i : undefined;
}

/**
 * Edge of the real device each point is on, from the EDZ .connectionpoints.xml (positions
 * in mm, y counted up from the bottom): part key → "X10:1" → top / bottom.
 */
export function parseConnectionPoints(xml: string, heights: Map<string, number>): Map<string, Map<string, 'top' | 'bottom'>> {
  const out = new Map<string, Map<string, 'top' | 'bottom'>>();
  for (const term of Array.from(parseXml(xml).getElementsByTagName('terminal'))) {
    const key = term.getAttribute('P_PART_TERMINAL_NAME')?.trim();
    if (!key) continue;
    const ps = Array.from(term.getElementsByTagName('terminalPosition'));
    const ys = ps.map((p) => Number(p.getAttribute('ypos'))).filter(Number.isFinite);
    if (!ys.length) continue;
    // Middle of the device: its height, else halfway between the lowest and highest point.
    const mid = (heights.get(key) ?? Math.min(...ys) + Math.max(...ys)) / 2;
    const sides = new Map<string, 'top' | 'bottom'>();
    for (const p of ps) {
      const y = Number(p.getAttribute('ypos'));
      const name = p.getAttribute('name')?.trim();
      if (!name || !Number.isFinite(y)) continue;
      sides.set(`${p.getAttribute('devicetag')?.trim() ?? ''}:${name}`, y >= mid ? 'top' : 'bottom');
    }
    out.set(key, sides);
  }
  return out;
}

// ---------------------------------------------------------------------------
// .edz: 7-Zip in WebAssembly
// ---------------------------------------------------------------------------

let wasmBinary: Promise<ArrayBuffer> | null = null;

/** The .xml and 2D macro (.ema) files of a 7-Zip archive, path → text. */
async function unpackXml(data: Uint8Array): Promise<Map<string, string>> {
  const [{ default: SevenZip }, { default: wasmUrl }] = await Promise.all([
    import('7z-wasm'),
    import('7z-wasm/7zz.wasm?url'),
  ]);
  wasmBinary ??= fetch(wasmUrl).then((r) => {
    if (!r.ok) throw new Error('Không tải được bộ giải nén 7-Zip.');
    return r.arrayBuffer();
  });
  // A new 7-Zip each time: its main() may be run only once.
  const sz = await SevenZip({ wasmBinary: await wasmBinary, print: () => {}, printErr: () => {} });
  const stream = sz.FS.open('/in.edz', 'w+');
  sz.FS.write(stream, data, 0, data.length);
  sz.FS.close(stream);
  sz.FS.mkdir('/out');
  // Macros too (case-insensitive names), not the 3D ones: big and without the front view.
  sz.callMain(['x', '/in.edz', '-o/out', '-y', '-r', '-ssc-', '*.xml', '*.ema', '-xr!*_3d.ema']);

  const files = new Map<string, string>();
  const walk = (dir: string) => {
    for (const name of sz.FS.readdir(dir)) {
      if (name === '.' || name === '..') continue;
      const path = `${dir}/${name}`;
      if (sz.FS.isDir(sz.FS.stat(path).mode)) walk(path);
      else if (/\.(xml|ema)$/i.test(name)) files.set(path.slice('/out/'.length), sz.FS.readFile(path, { encoding: 'utf8' }));
    }
  };
  walk('/out');
  return files;
}

/** Parts of an .edz package. */
export async function parseEdz(data: Uint8Array, source?: string): Promise<LibraryPart[]> {
  if (data[0] !== 0x37 || data[1] !== 0x7a || data[2] !== 0xbc || data[3] !== 0xaf) {
    throw new Error('Không phải file .edz (7-Zip) hợp lệ.');
  }
  const files = await unpackXml(data);
  const manufacturers = new Map<string, string>();
  for (const [path, text] of files) if (/manufacturer\.xml$/i.test(path)) for (const [k, v] of parseManufacturers(text)) manufacturers.set(k, v);
  const parts: LibraryPart[] = [];
  const macros = new Map<string, string>();
  for (const [path, text] of files) {
    if (/\.part\.xml$/i.test(path)) parts.push(...parsePartsXml(text, manufacturers, source, macros));
  }
  // The device's front as drawn in its panel-layout macro: the part's own macro, else the one
  // named by its order number, else the only one in the package.
  const emas = [...files].filter(([path]) => /\.ema$/i.test(path));
  const byName = new Map(emas.map(([path, text]) => [path.split('/').pop()!.toLowerCase(), { path, text }]));
  for (const part of parts) {
    const own = macros.get(part.key);
    const order = part.orderNr.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const hit =
      (own && byName.get(own)) ||
      [...byName.entries()].find(([n]) => n.replace(/\.ema$/, '').replace(/[^a-z0-9]+/g, '') === order)?.[1] ||
      (emas.length === 1 && parts.length === 1 ? { path: emas[0][0], text: emas[0][1] } : undefined);
    if (!hit) continue;
    try {
      const graphic = emaLayoutGraphic(hit.text, hit.path.split('/').pop());
      if (graphic) part.graphic = graphic;
    } catch {
      // A macro not read: the device is drawn as a box.
    }
  }
  // Which edge every point is on, as on the real device (AI on top of a CPU, DQ below…).
  const heights = new Map(parts.filter((p) => p.heightMm).map((p) => [p.key, p.heightMm!]));
  for (const [path, text] of files) {
    if (!/\.connectionpoints\.xml$/i.test(path)) continue;
    for (const [key, sides] of parseConnectionPoints(text, heights)) {
      const part = parts.find((p) => p.key === key);
      if (!part) continue;
      for (const c of part.connections) {
        const side = sides.get(`${c.group ?? ''}:${c.designation}`);
        if (side) c.side = side;
      }
    }
  }
  return parts;
}

export interface ImportResult {
  parts: LibraryPart[];
  errors: string[];
}

/** Parts in the files the user chose (.edz, .xml). */
export async function importPartFiles(files: File[]): Promise<ImportResult> {
  const parts: LibraryPart[] = [];
  const errors: string[] = [];
  for (const file of files) {
    try {
      let found: LibraryPart[];
      if (/\.edz$/i.test(file.name)) found = await parseEdz(new Uint8Array(await file.arrayBuffer()), file.name);
      else if (/\.xml$/i.test(file.name)) found = parsePartsXml(await file.text(), new Map(), file.name);
      else throw new Error('chỉ nhận file .edz hoặc .xml');
      if (!found.length) throw new Error('không có linh kiện nào trong file');
      parts.push(...found);
    } catch (err) {
      errors.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { parts, errors };
}
