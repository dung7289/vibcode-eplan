import { defOf, SYMBOL_BY_TYPE, TERMINAL_CATEGORY } from './data/symbolLibrary';
import { DEVICE_BY_TYPE, deviceBox, deviceSize } from './data/deviceLibrary';
import { findPart } from './partLibrary';
import { endpointLabel, getPinLabel } from './geometry';
import { frameColumnAt } from './paper';
import { connectionRows, isConnectionSymbol, netPotentials, wireNets } from './connections';
import { buildCrossRefs, contactKind } from './crossRef';
import { terminalDevice } from './blackBox';
import { deviceSectionOf } from './panelSections';
import { plcAddressRows } from './plcList';
import { isStaged, schematicParts } from './layoutSync';
import { isBoardOnCpu } from './s7Boards';
import type { DeviceInstance, PanelSheet, Project, SchematicSheet, SymbolInstance, Wire, WireEndpoint } from './types';

// Reports built from the wiring diagram, EPLAN style: terminal diagram (Klemmenplan),
// cable list (Kabelübersicht) and the design check (Prüfläufe).

const natural = (a: string, b: string) => a.localeCompare(b, 'vi', { numeric: true });

/** "/page.column" of a symbol, as cross-references write it. */
function placeOf(sheets: SchematicSheet[], sheetIndex: number, sym: SymbolInstance): string {
  const def = defOf(sym);
  const sheet = sheets[sheetIndex];
  return `/${sheetIndex + 1}.${frameColumnAt(sym.x + (def?.width ?? 0) / 2, sheet.paper)}`;
}

/** Device tag of a connection label: "-K1:13" → "-K1", "-A1-X10:1" → "-A1-X10", "L1" → "L1". */
export function tagOfLabel(label: string): string {
  const i = label.lastIndexOf(':');
  return i > 0 ? label.slice(0, i) : label;
}

interface NetIndex {
  /** pin key "symbolId:pinId" → net ids of the wires on it. */
  netsOfPin: Map<string, Set<string>>;
  /** net id → device pins on it (not connection points). */
  pinsOfNet: Map<string, WireEndpoint[]>;
  /** net id → its wires. */
  wiresOfNet: Map<string, Wire[]>;
}

function indexNets(sheet: SchematicSheet): NetIndex {
  const nets = wireNets(sheet.symbols, sheet.wires);
  const byId = new Map(sheet.symbols.map((s) => [s.id, s]));
  const netsOfPin = new Map<string, Set<string>>();
  const pinsOfNet = new Map<string, WireEndpoint[]>();
  const wiresOfNet = new Map<string, Wire[]>();
  for (const w of sheet.wires) {
    const net = nets.get(w.id)!;
    wiresOfNet.set(net, [...(wiresOfNet.get(net) ?? []), w]);
    for (const e of [w.from, w.to]) {
      const key = `${e.symbolId}:${e.pinId}`;
      const set = netsOfPin.get(key) ?? new Set<string>();
      set.add(net);
      netsOfPin.set(key, set);
      if (isConnectionSymbol(byId.get(e.symbolId)?.type ?? '')) continue;
      const list = pinsOfNet.get(net) ?? [];
      if (!list.some((p) => p.symbolId === e.symbolId && p.pinId === e.pinId)) list.push(e);
      pinsOfNet.set(net, list);
    }
  }
  return { netsOfPin, pinsOfNet, wiresOfNet };
}

// ---------------------------------------------------------------- terminal diagram

export interface TerminalSide {
  /** Devices this side of the terminal is wired to ("-K1:13", "-M1:U"). */
  targets: string[];
  wireNumbers: string[];
  cables: string[];
}

export interface TerminalRow {
  strip: string;
  number: string;
  kind: string;
  /** "/2.5": page and frame column. */
  place: string;
  sheetId: string;
  symbolId: string;
  /** Top (or left) connection: usually the panel side. */
  inner: TerminalSide;
  /** Bottom (or right) connection: usually the field side. */
  outer: TerminalSide;
  /** Bridged to other terminals of the same strip (jumper). */
  bridges: string[];
}

export interface TerminalStrip {
  tag: string;
  rows: TerminalRow[];
}

const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];

export function terminalDiagram(project: Project): TerminalStrip[] {
  const sheets = project.schematicSheets;
  const rows: TerminalRow[] = [];
  sheets.forEach((sheet, si) => {
    const idx = indexNets(sheet);
    const label = (e: WireEndpoint) => endpointLabel(sheet.symbols, e.symbolId, e.pinId, SYMBOL_BY_TYPE);
    for (const sym of sheet.symbols) {
      const def = defOf(sym);
      if (!def || def.category !== TERMINAL_CATEGORY) continue;
      if (terminalDevice(sheet.symbols, sym)) continue; // a point of a device, not a strip
      const strip = sym.tag.trim() || '(chưa đặt tên)';
      const side = (pinIds: string[]): TerminalSide & { bridges: string[] } => {
        const out = { targets: [] as string[], wireNumbers: [] as string[], cables: [] as string[], bridges: [] as string[] };
        for (const pinId of pinIds) {
          for (const net of idx.netsOfPin.get(`${sym.id}:${pinId}`) ?? []) {
            for (const w of idx.wiresOfNet.get(net) ?? []) {
              out.wireNumbers.push(w.number);
              out.cables.push(w.cableType);
            }
            for (const p of idx.pinsOfNet.get(net) ?? []) {
              if (p.symbolId === sym.id) continue;
              const other = sheet.symbols.find((s) => s.id === p.symbolId);
              const otherDef = other && defOf(other);
              const text = label(p);
              if (otherDef?.category === TERMINAL_CATEGORY && other!.tag.trim() === sym.tag.trim()) out.bridges.push(text);
              else out.targets.push(text);
            }
          }
        }
        return out;
      };
      const pins = def.pins.map((p) => p.id);
      // Top / left pins are one side, bottom / right the other (terminal_4: p1+p3 | p2+p4).
      const innerIds = pins.filter((_, i) => i % 2 === 0);
      const outerIds = pins.filter((_, i) => i % 2 === 1);
      const a = side(innerIds);
      const b = side(outerIds);
      rows.push({
        strip,
        number: sym.spec.trim(),
        kind: def.label.replace(/\s*\(.*?\)\s*/g, ' ').trim(),
        place: placeOf(sheets, si, sym),
        sheetId: sheet.id,
        symbolId: sym.id,
        inner: { targets: uniq(a.targets), wireNumbers: uniq(a.wireNumbers), cables: uniq(a.cables) },
        outer: { targets: uniq(b.targets), wireNumbers: uniq(b.wireNumbers), cables: uniq(b.cables) },
        bridges: uniq([...a.bridges, ...b.bridges]),
      });
    }
  });
  const strips = new Map<string, TerminalRow[]>();
  for (const r of rows) strips.set(r.strip, [...(strips.get(r.strip) ?? []), r]);
  return [...strips.entries()]
    .sort((x, y) => natural(x[0], y[0]))
    .map(([tag, list]) => ({ tag, rows: list.sort((x, y) => natural(x.number, y.number) || natural(x.place, y.place)) }));
}

// ---------------------------------------------------------------- cable list

export interface CableRow {
  /** Cable designation, numbered -W1, -W2 … in reading order. */
  tag: string;
  /** Stable id of the cable (its two ends + type): keeps its typed length when cables are renumbered. */
  key: string;
  type: string;
  from: string;
  to: string;
  /** Conductors of the cable used (wires drawn). */
  cores: number;
  wireNumbers: string[];
  /** Conductor ends: "-Q1:2 → -M1:U". */
  conductors: string[];
  pages: string[];
  sheetId: string;
  wireId: string;
  /** Length typed by the user (m). */
  length?: number;
}

/** A multi-core cable ("4x2.5mm2", "3x6+1x4mm2", "CVV 2x1.5"), not a single wire ("1x1mm2"). */
export function isMultiCore(cable: string): boolean {
  const c = cable.trim();
  if (!c) return false;
  return !/^(\d+\s*x\s*\()?\s*1\s*x/i.test(c);
}

export function cableList(project: Project): CableRow[] {
  const cables = new Map<string, Omit<CableRow, 'tag' | 'key'>>();
  project.schematicSheets.forEach((sheet, si) => {
    for (const r of connectionRows(sheet.symbols, sheet.wires)) {
      const type = r.wire.cableType.trim();
      if (!isMultiCore(type)) continue;
      const [a, b] = [tagOfLabel(r.from), tagOfLabel(r.to)];
      // One cable per pair of devices and cable type, whichever way its wires were drawn;
      // its ends are named as the first wire runs (usually panel → field).
      const [from, to] = [a, b];
      const key = `${[a, b].sort(natural).join('|')}|${type.toUpperCase()}`;
      const c = cables.get(key) ?? { type, from, to, cores: 0, wireNumbers: [], conductors: [], pages: [], sheetId: sheet.id, wireId: r.wire.id };
      const conductor = `${r.from} → ${r.to}`;
      if (!c.conductors.includes(conductor)) {
        c.conductors.push(conductor);
        c.cores += 1;
      }
      if (r.number && !c.wireNumbers.includes(r.number)) c.wireNumbers.push(r.number);
      if (!c.pages.includes(String(si + 1))) c.pages.push(String(si + 1));
      cables.set(key, c);
    }
  });
  const lengths = project.cableLengths ?? {};
  return [...cables.entries()].map(([key, c], i) => ({ tag: `-W${i + 1}`, key, ...c, length: lengths[key] }));
}

/** Total length per cable type (m), for ordering: only cables whose length is typed. */
export function cableTotals(rows: CableRow[]): { type: string; count: number; length: number; missing: number }[] {
  const by = new Map<string, { type: string; count: number; length: number; missing: number }>();
  for (const r of rows) {
    const k = r.type.toUpperCase().replace(/\s+/g, '');
    const t = by.get(k) ?? { type: r.type, count: 0, length: 0, missing: 0 };
    t.count += 1;
    if (r.length) t.length += r.length;
    else t.missing += 1;
    by.set(k, t);
  }
  return [...by.values()].sort((a, b) => a.type.localeCompare(b.type, 'vi', { numeric: true }));
}

// ---------------------------------------------------------------- design check

export type IssueLevel = 'error' | 'warn' | 'info';

export interface Issue {
  level: IssueLevel;
  /** Short group name: "Trùng mã thiết bị", "Chân chưa đấu"… */
  rule: string;
  text: string;
  /** Where to jump: a symbol or wire of a schematic page, or a panel. */
  sheetId?: string;
  symbolId?: string;
  wireId?: string;
  panelId?: string;
  /** A device of that panel to select. */
  deviceId?: string;
  place?: string;
}

export const LEVEL_LABEL: Record<IssueLevel, string> = { error: 'Lỗi', warn: 'Cảnh báo', info: 'Lưu ý' };

/**
 * Switches built from contact blocks (selector switch, push button, emergency stop): one
 * device is drawn once per block, all with its tag (-S3 13-14 here, -S3 23-24 there).
 * Only the same block twice (same contact numbers) is a fault.
 */
const CONTACT_BLOCKS = new Set(['selector_switch', 'push_button_no', 'push_button_nc', 'emergency_stop']);

export function checkProject(project: Project): Issue[] {
  const issues: Issue[] = [];
  const sheets = project.schematicSheets;

  // 1. Same tag on two devices of the same kind (contacts of one coil may share it).
  const devices = new Map<string, { sheetId: string; sym: SymbolInstance; place: string }[]>();
  // 2. Same terminal number twice on one strip.
  const terminals = new Map<string, { sheetId: string; sym: SymbolInstance; place: string; label?: string }[]>();
  sheets.forEach((sheet, si) => {
    for (const sym of sheet.symbols) {
      const def = defOf(sym);
      if (!def) continue;
      const place = placeOf(sheets, si, sym);
      const tag = sym.tag.trim();
      if (def.connection || def.potential || def.devicePoint || def.plcPoint) continue;
      if (def.category === TERMINAL_CATEGORY) {
        const device = terminalDevice(sheet.symbols, sym);
        if (device) {
          // Terminals of a device need only their number, unique within that device.
          const name = device.tag.trim() || 'thiết bị';
          if (!sym.spec.trim())
            issues.push({ level: 'warn', rule: 'Thiếu số kẹp', text: `Cầu đấu trong ${name} ${place} chưa có số kẹp`, sheetId: sheet.id, symbolId: sym.id, place });
          else {
            const k = `box:${device.id}:${sym.spec.trim().toUpperCase()}`;
            terminals.set(k, [...(terminals.get(k) ?? []), { sheetId: sheet.id, sym, place, label: `${name}:${sym.spec.trim()}` }]);
          }
          continue;
        }
        if (!tag) issues.push({ level: 'error', rule: 'Thiếu mã', text: `Cầu đấu ${place} chưa có mã dãy (vd. -X1)`, sheetId: sheet.id, symbolId: sym.id, place });
        else if (!sym.spec.trim())
          issues.push({ level: 'warn', rule: 'Thiếu số kẹp', text: `Cầu đấu ${tag} ${place} chưa có số kẹp`, sheetId: sheet.id, symbolId: sym.id, place });
        else {
          const k = `${tag.toUpperCase()}:${sym.spec.trim().toUpperCase()}`;
          terminals.set(k, [...(terminals.get(k) ?? []), { sheetId: sheet.id, sym, place }]);
        }
        continue;
      }
      if (!def.tagPrefix) continue;
      if (!tag) {
        issues.push({ level: 'error', rule: 'Thiếu mã', text: `${def.label} ${place} chưa có mã thiết bị`, sheetId: sheet.id, symbolId: sym.id, place });
        continue;
      }
      if (contactKind(sym.type)) continue;
      const block = CONTACT_BLOCKS.has(sym.type) ? `|${def.pins.map((p) => getPinLabel(sym, def, p.id)).join('-')}` : '';
      const k = `${tag.toUpperCase()}|${sym.type}${block}`;
      devices.set(k, [...(devices.get(k) ?? []), { sheetId: sheet.id, sym, place }]);
    }
  });
  for (const list of devices.values()) {
    if (list.length < 2) continue;
    const def = defOf(list[0].sym)!;
    const block = CONTACT_BLOCKS.has(list[0].sym.type);
    for (const e of list.slice(1)) {
      const pins = def.pins.map((p) => getPinLabel(e.sym, def, p.id)).join('-');
      issues.push({
        level: 'error',
        rule: block ? 'Trùng tiếp điểm' : 'Trùng mã thiết bị',
        text: block
          ? `${e.sym.tag} (${def.label}) dùng tiếp điểm ${pins} 2 lần: ${list[0].place} và ${e.place} (khối tiếp điểm khác thì đổi số chân, vd. ${pins.replace(/\b(\d)(\d)\b/g, (_, a: string, b: string) => `${Number(a) + 1}${b}`)})`
          : `${e.sym.tag} (${def.label}) vẽ 2 lần: ${list[0].place} và ${e.place}`,
        sheetId: e.sheetId,
        symbolId: e.sym.id,
        place: e.place,
      });
    }
  }
  for (const list of terminals.values()) {
    if (list.length < 2) continue;
    for (const e of list.slice(1)) {
      issues.push({
        level: 'error',
        rule: 'Trùng số kẹp',
        text: `${e.label ?? `${e.sym.tag}:${e.sym.spec}`} dùng 2 lần: ${list[0].place} và ${e.place}`,
        sheetId: e.sheetId,
        symbolId: e.sym.id,
        place: e.place,
      });
    }
  }

  // 3. Coils / contacts / interruption points (cross-references).
  const refs = buildCrossRefs(sheets);
  const symAt = new Map<string, { sheetId: string; sym: SymbolInstance; place: string }>();
  sheets.forEach((sheet, si) => sheet.symbols.forEach((sym) => symAt.set(sym.id, { sheetId: sheet.id, sym, place: placeOf(sheets, si, sym) })));
  for (const [id, info] of refs.contacts) {
    const at = symAt.get(id);
    if (!info.problem || !at) continue;
    issues.push({ level: 'error', rule: 'Tiếp điểm', text: `${at.sym.tag} ${at.place}: ${info.problem}`, sheetId: at.sheetId, symbolId: id, place: at.place });
  }
  for (const [id, info] of refs.potentials) {
    const at = symAt.get(id);
    if (!at) continue;
    if (info.problem) issues.push({ level: 'error', rule: 'Chạm 2 điện thế', text: `${at.place}: ${info.problem}`, sheetId: at.sheetId, symbolId: id, place: at.place });
  }

  // 4. Wires: missing ends, missing numbers, one number on two different connections.
  sheets.forEach((sheet, si) => {
    const byId = new Map(sheet.symbols.map((s) => [s.id, s]));
    const nets = wireNets(sheet.symbols, sheet.wires);
    const named = netPotentials(sheet.symbols, sheet.wires, nets).names;
    // A wire number may continue through a terminal (U1 in, U1 out): the two sides count as one.
    const root = joinThroughTerminals(sheet, nets);
    const netOfNumber = new Map<string, string>();
    const reported = new Set<string>();
    for (const w of sheet.wires) {
      const missing = [w.from, w.to].some((e) => {
        const s = byId.get(e.symbolId);
        return !s || !defOf(s)?.pins.some((p) => p.id === e.pinId);
      });
      if (missing) {
        issues.push({ level: 'error', rule: 'Dây hở', text: `Dây ${w.number || '(chưa số)'} trang ${si + 1} nối vào ký hiệu đã xóa`, sheetId: sheet.id, wireId: w.id });
        continue;
      }
      const net = nets.get(w.id)!;
      if (!w.number.trim()) {
        if (!reported.has(net)) issues.push({ level: 'warn', rule: 'Dây chưa đánh số', text: `Trang ${si + 1}: dây ${connectionText(sheet, w)} chưa có số`, sheetId: sheet.id, wireId: w.id });
        reported.add(net);
        continue;
      }
      if (named.has(net)) continue;
      const k = w.number.trim().toUpperCase();
      const group = root(net);
      const first = netOfNumber.get(k);
      if (first === undefined) netOfNumber.set(k, group);
      else if (first !== group && !reported.has(`n:${k}:${group}`)) {
        reported.add(`n:${k}:${group}`);
        issues.push({
          level: 'error',
          rule: 'Trùng số dây',
          text: `Trang ${si + 1}: số dây ${w.number} dùng cho 2 mạch khác nhau (${connectionText(sheet, w)})`,
          sheetId: sheet.id,
          wireId: w.id,
        });
      }
    }

    // 5. Device pins with no wire.
    const wired = new Set(sheet.wires.flatMap((w) => [`${w.from.symbolId}:${w.from.pinId}`, `${w.to.symbolId}:${w.to.pinId}`]));
    for (const sym of sheet.symbols) {
      const def = defOf(sym);
      // Spare points of a PLC card / black box are normal; a terminal_4's side points are optional.
      if (!def || def.devicePoint || def.resizable || terminalDevice(sheet.symbols, sym)) continue;
      let pins = def.pins;
      if (sym.type === 'terminal_4') pins = pins.slice(0, 2);
      const open = pins.filter((p) => !wired.has(`${sym.id}:${p.id}`));
      if (open.length === 0) continue;
      const place = placeOf(sheets, si, sym);
      if (def.connection) {
        issues.push({ level: 'warn', rule: 'Điểm chia hở', text: `Điểm chia ${place} có nhánh chưa nối`, sheetId: sheet.id, symbolId: sym.id, place });
        continue;
      }
      if (open.length === pins.length && def.category === TERMINAL_CATEGORY) {
        issues.push({ level: 'info', rule: 'Cầu đấu dự phòng', text: `${sym.tag}:${sym.spec} ${place} chưa đấu dây (dự phòng?)`, sheetId: sheet.id, symbolId: sym.id, place });
        continue;
      }
      const names = open.map((p) => endpointLabel(sheet.symbols, sym.id, p.id, SYMBOL_BY_TYPE).split(':').pop()).join(', ');
      issues.push({
        level: 'warn',
        rule: 'Chân chưa đấu',
        text: `${sym.tag || def.label} ${place}: chân ${names} chưa đấu dây`,
        sheetId: sheet.id,
        symbolId: sym.id,
        place,
      });
    }
  });

  // 6. PLC addresses used twice.
  for (const r of plcAddressRows(project)) {
    if (r.status !== 'duplicate') continue;
    issues.push({ level: 'error', rule: 'Trùng địa chỉ PLC', text: `Địa chỉ ${r.address} (${r.card}) dùng nhiều lần`, sheetId: r.sheetId, symbolId: r.symbolId });
  }

  // 7. Devices of the diagram not yet placed in a panel.
  const parts = schematicParts(sheets);
  const placed = new Set<string>();
  const waiting = new Map<string, string>();
  for (const panel of project.panelSheets) {
    for (const d of panel.devices) {
      const tag = d.tag.trim().toUpperCase();
      const def = DEVICE_BY_TYPE[d.type];
      if (!tag || !def) continue;
      if (isStaged(d, def, panel)) waiting.set(tag, panel.id);
      else placed.add(tag);
    }
  }
  const notPlaced = [...parts.keys()].filter((t) => !placed.has(t.toUpperCase())).sort(natural);
  if (notPlaced.length) {
    issues.push({
      level: 'info',
      rule: 'Chưa bố trí vào tủ',
      text: `${notPlaced.length} thiết bị chưa đặt vào tủ: ${notPlaced.join(', ')}`,
      panelId: waiting.get(notPlaced[0].toUpperCase()) ?? project.panelSheets[0]?.id,
    });
  }

  issues.push(...panelIssues(project));

  const order: Record<IssueLevel, number> = { error: 0, warn: 1, info: 2 };
  return issues.sort((a, b) => order[a.level] - order[b.level]);
}

/**
 * Layout checks of every panel: parts sticking out of the panel, parts on top of each
 * other, parts on a wiring duct. A part may sit on a DIN rail (that is what rails are for);
 * staged parts (outside the panel) and drawing shapes are left out.
 */
function panelIssues(project: Project): Issue[] {
  const issues: Issue[] = [];
  const EPS = 0.5; // mm of touching allowed
  for (const panel of project.panelSheets) {
    type Item = { id: string; name: string; kind: 'part' | 'rail' | 'duct'; b: ReturnType<typeof deviceBox>; d: DeviceInstance };
    const items: Item[] = [];
    for (const d of panel.devices) {
      const def = DEVICE_BY_TYPE[d.type];
      if (!def || def.noBom || isStaged(d, def, panel)) continue;
      const kind = def.body === 'rail' ? 'rail' : def.body === 'duct' ? 'duct' : 'part';
      const name = d.tag || (kind === 'rail' ? 'Thanh DIN' : kind === 'duct' ? 'Máng điện' : def.label);
      const b = deviceBox(d, def);
      items.push({ id: d.id, name, kind, b, d });
      if (b.x1 < -EPS || b.y1 < -EPS || b.x2 > panel.widthMm + EPS || b.y2 > panel.heightMm + EPS) {
        issues.push({
          level: 'error',
          rule: 'Lọt ra ngoài tủ',
          text: `${name} (${panel.name}) nằm một phần ra ngoài ${panel.door ? 'mặt cửa' : 'tấm lắp'} ${panel.widthMm} × ${panel.heightMm} mm`,
          panelId: panel.id,
          deviceId: d.id,
        });
      }
    }
    const overlap = (a: Item['b'], b: Item['b']) =>
      Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > EPS && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > EPS;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const kinds = [a.kind, b.kind].sort().join('-');
        // parts sit on rails; rails crossing each other or meeting a duct at its end are left alone
        if (kinds === 'part-rail' || kinds === 'rail-rail' || kinds === 'duct-duct') continue;
        if (!overlap(a.b, b.b)) continue;
        // a signal board plugged into its CPU
        if (isBoardOnCpu(a.d, b.d) || isBoardOnCpu(b.d, a.d)) continue;
        const onDuct = kinds === 'duct-part' || kinds === 'duct-rail';
        issues.push({
          level: 'warn',
          rule: onDuct ? 'Đè lên máng điện' : 'Chồng lấn thiết bị',
          text: onDuct
            ? `${a.kind === 'duct' ? b.name : a.name} đè lên máng điện (${panel.name})`
            : `${a.name} chồng lên ${b.name} (${panel.name})`,
          panelId: panel.id,
          deviceId: a.kind === 'duct' ? b.id : a.id,
        });
      }
    }
  }
  return issues;
}

function connectionText(sheet: SchematicSheet, w: Wire): string {
  const label = (e: WireEndpoint) => endpointLabel(sheet.symbols, e.symbolId, e.pinId, SYMBOL_BY_TYPE);
  return `${label(w.from)} → ${label(w.to)}`;
}

/** net id → id of the group of nets joined through terminals (all pins of a terminal are one point). */
function joinThroughTerminals(sheet: SchematicSheet, nets: Map<string, string>): (net: string) => string {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  const terminalNets = new Map<string, string[]>();
  const byId = new Map(sheet.symbols.map((s) => [s.id, s]));
  for (const w of sheet.wires) {
    for (const e of [w.from, w.to]) {
      const sym = byId.get(e.symbolId);
      if (!sym || defOf(sym)?.category !== TERMINAL_CATEGORY) continue;
      terminalNets.set(sym.id, [...(terminalNets.get(sym.id) ?? []), nets.get(w.id)!]);
    }
  }
  for (const list of terminalNets.values()) {
    for (const n of list.slice(1)) {
      const a = find(list[0]);
      const b = find(n);
      if (a !== b) parent.set(b, a);
    }
  }
  return find;
}

/**
 * Device legend of one panel or door (the parts placed on it, not those still waiting):
 * [tag, device, order number or spec, quantity]. Parts are listed by tag; untagged equal
 * parts are counted together; DIN rails and ducts are summed by length at the end.
 */
export function panelLegend(project: Project, panel: PanelSheet): string[][] {
  const parts = new Map<string, string[]>();
  const racks = new Map<string, { name: string; length: number; count: number }>();
  for (const d of panel.devices) {
    const def = DEVICE_BY_TYPE[d.type];
    if (!def || def.noBom || isStaged(d, def, panel)) continue;
    if (def.body === 'rail' || def.body === 'duct') {
      const { widthMm, heightMm } = deviceSize(d, def);
      const name = d.name?.trim() || (def.body === 'duct' ? `Máng điện ${Math.min(widthMm, heightMm)} mm` : 'Thanh DIN 35 mm');
      const r = racks.get(name) ?? { name, length: 0, count: 0 };
      r.length += Math.max(widthMm, heightMm);
      r.count++;
      racks.set(name, r);
      continue;
    }
    const part = findPart(project, d.part);
    const name = d.name?.trim() || part?.description || def.label;
    const code = part?.orderNr || d.spec.trim();
    // multi-section cabinet: the section's name before the tag (+A1-1Q1), counted per section
    const where = deviceSectionOf(panel, d)?.name.trim() ?? '';
    const key = d.tag ? `t:${d.tag}:${d.id}` : `n:${where}:${name}:${code}`;
    const row = parts.get(key);
    if (row) row[3] = String(Number(row[3]) + 1);
    else parts.set(key, [d.tag ? `${where}${d.tag}` : where, name, code, '1']);
  }
  const rows = [...parts.values()].sort((a, b) => (!a[0] ? 1 : !b[0] ? -1 : 0) || natural(a[0], b[0]) || natural(a[1], b[1]));
  for (const r of racks.values()) rows.push(['', r.name, `tổng dài ${Math.round(r.length)} mm`, String(r.count)]);
  return rows;
}
