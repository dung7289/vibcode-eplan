// Live bridge to the EPLAN-lite MCP server (mcp/server.mjs): when turned on, the app connects to
// ws://127.0.0.1:7357 and runs the commands Claude sends on the store, so they show at once on
// the drawing and can be undone like any edit.
import { create } from 'zustand';
import { useStore } from '../store';
import { SYMBOL_LIBRARY, SYMBOL_BY_TYPE, SYMBOL_GRID, defOf } from '../data/symbolLibrary';
import { DEVICE_LIBRARY, DEVICE_BY_TYPE, deviceSize } from '../data/deviceLibrary';
import { getPinAbsolute, getPinLabel, snapSymbolPosition } from '../geometry';
import { checkProject } from '../reports';
import { frameGeom } from '../paper';
import { undo } from '../history';
import { partByName, searchParts } from '../partLibrary';
import type { LibraryPart, PanelSheet, SchematicSheet, SymbolInstance, Wire } from '../types';

export const MCP_PORT = 7357;
const STORAGE_KEY = 'vedien.mcpBridge';

type BridgeStatus = 'off' | 'connecting' | 'connected';

interface BridgeState {
  enabled: boolean;
  status: BridgeStatus;
  /** Commands run since connecting. */
  count: number;
  setEnabled: (on: boolean) => void;
}

export const useMcpBridge = create<BridgeState>((set) => ({
  enabled: localStorage.getItem(STORAGE_KEY) === '1',
  status: 'off',
  count: 0,
  setEnabled: (on) => {
    localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
    set({ enabled: on });
    if (on) connect();
    else disconnect();
  },
}));

// ---- connection ---------------------------------------------------------------------------

let ws: WebSocket | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;

function connect() {
  if (ws || !useMcpBridge.getState().enabled) return;
  useMcpBridge.setState({ status: 'connecting' });
  const sock = new WebSocket(`ws://127.0.0.1:${MCP_PORT}`);
  ws = sock;
  sock.onopen = () => useMcpBridge.setState({ status: 'connected', count: 0 });
  sock.onmessage = (ev) => {
    let msg: { id: number; method: string; params?: Record<string, unknown> };
    try {
      msg = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    let reply: { id: number; result?: unknown; error?: string };
    try {
      reply = { id: msg.id, result: run(msg.method, msg.params ?? {}) };
    } catch (e) {
      reply = { id: msg.id, error: e instanceof Error ? e.message : String(e) };
    }
    useMcpBridge.setState((s) => ({ count: s.count + 1 }));
    sock.send(JSON.stringify(reply));
  };
  sock.onclose = () => {
    if (ws === sock) ws = null;
    if (!useMcpBridge.getState().enabled) {
      useMcpBridge.setState({ status: 'off' });
      return;
    }
    // MCP server not running yet (Claude starts it): keep trying quietly.
    useMcpBridge.setState({ status: 'connecting' });
    retry = setTimeout(() => {
      retry = null;
      connect();
    }, 3000);
  };
}

function disconnect() {
  if (retry) clearTimeout(retry);
  retry = null;
  const sock = ws;
  ws = null;
  sock?.close();
  useMcpBridge.setState({ status: 'off' });
}

/** Called once at start-up: reconnects when the bridge was left on. */
export function initMcpBridge() {
  if (useMcpBridge.getState().enabled) connect();
}

// ---- lookups ------------------------------------------------------------------------------

type P = Record<string, unknown>;
const S = () => useStore.getState();
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function findSheet(ref: unknown): SchematicSheet {
  const { project, activeSheetId } = S();
  const r = str(ref);
  const sheets = project.schematicSheets;
  if (!r) return sheets.find((sh) => sh.id === activeSheetId) ?? sheets[0];
  const hit =
    sheets.find((sh) => sh.id === r) ??
    sheets.find((sh) => sh.name.toLowerCase() === r.toLowerCase()) ??
    (/^\d+$/.test(r) ? sheets[Number(r) - 1] : undefined);
  if (!hit) throw new Error(`Không thấy trang sơ đồ "${r}". Các trang: ${sheets.map((sh) => sh.name).join(', ')}`);
  return hit;
}

function findPanel(ref: unknown): PanelSheet {
  const { project, activePanelId } = S();
  const r = str(ref);
  const panels = project.panelSheets;
  if (!r) return panels.find((p) => p.id === activePanelId) ?? panels[0];
  const hit = panels.find((p) => p.id === r) ?? panels.find((p) => p.name.toLowerCase() === r.toLowerCase());
  if (!hit) throw new Error(`Không thấy trang tủ "${r}". Các trang: ${panels.map((p) => p.name).join(', ')}`);
  return hit;
}

/** By id, else by tag (the first one on the page when a tag is on several symbols, e.g. coil + contacts). */
function findSymbol(sheet: SchematicSheet, ref: unknown): SymbolInstance {
  const r = str(ref);
  if (!r) throw new Error('Thiếu thiết bị.');
  const hit = sheet.symbols.find((s) => s.id === r) ?? sheet.symbols.find((s) => s.tag === r) ?? sheet.symbols.find((s) => s.tag === `-${r}`);
  if (!hit) throw new Error(`Không thấy thiết bị "${r}" trên trang "${sheet.name}".`);
  return hit;
}

function findPin(sym: SymbolInstance, ref: unknown): string {
  const def = defOf(sym);
  const r = str(ref);
  if (!def || !r) throw new Error('Thiếu chân.');
  const byId = def.pins.find((p) => p.id === r);
  if (byId) return byId.id;
  const byLabel = def.pins.find((p) => getPinLabel(sym, def, p.id) === r);
  if (byLabel) return byLabel.id;
  const list = def.pins.map((p) => `${p.id}${getPinLabel(sym, def, p.id) ? `(${getPinLabel(sym, def, p.id)})` : ''}`).join(', ');
  throw new Error(`${sym.tag || sym.type} không có chân "${r}". Chân: ${list}`);
}

function findWire(sheet: SchematicSheet, ref: unknown): Wire {
  const r = str(ref);
  const hit = sheet.wires.find((w) => w.id === r) ?? sheet.wires.find((w) => w.number === r);
  if (!hit) throw new Error(`Không thấy dây "${r}" trên trang "${sheet.name}".`);
  return hit;
}

// ---- descriptions -------------------------------------------------------------------------

function describeSymbol(sym: SymbolInstance, withPins = true) {
  const def = defOf(sym);
  const out: P = {
    id: sym.id,
    type: sym.type,
    tag: sym.tag,
    spec: sym.spec,
    part: sym.part,
    x: sym.x,
    y: sym.y,
    rotation: sym.rotation,
  };
  if (!def) return out;
  const w = sym.rotation % 180 ? def.height : def.width;
  const h = sym.rotation % 180 ? def.width : def.height;
  const cx = sym.x + def.width / 2;
  const cy = sym.y + def.height / 2;
  out.box = { x: cx - w / 2, y: cy - h / 2, w, h };
  if (withPins) {
    out.pins = def.pins.map((p) => {
      const a = getPinAbsolute(sym, def, p);
      return { id: p.id, label: getPinLabel(sym, def, p.id), x: Math.round(a.x), y: Math.round(a.y) };
    });
  }
  return out;
}

function describeWire(sheet: SchematicSheet, w: Wire) {
  const end = (e: Wire['from']) => {
    const sym = sheet.symbols.find((s) => s.id === e.symbolId);
    const def = sym && defOf(sym);
    return { symbol: sym?.tag || e.symbolId, symbolId: e.symbolId, pin: e.pinId, label: sym && def ? getPinLabel(sym, def, e.pinId) : '' };
  };
  return { id: w.id, number: w.number, from: end(w.from), to: end(w.to), cableType: w.cableType, color: w.color, auto: !!w.auto };
}

function describeDevice(panel: PanelSheet, id: string) {
  const d = panel.devices.find((x) => x.id === id);
  if (!d) return null;
  const def = DEVICE_BY_TYPE[d.type];
  const size = def ? deviceSize(d, def) : { widthMm: d.widthMm, heightMm: d.heightMm };
  return { id: d.id, type: d.type, tag: d.tag, spec: d.spec, part: d.part, x: d.xMm, y: d.yMm, w: size.widthMm, h: size.heightMm, rotation: d.rotation };
}

function matches(q: string | undefined, ...fields: string[]) {
  if (!q) return true;
  const needle = q.toLowerCase();
  return fields.some((f) => f.toLowerCase().includes(needle));
}

function idsOf(sheet: SchematicSheet, refs: unknown) {
  if (!Array.isArray(refs) || !refs.length) throw new Error('Thiếu danh sách thiết bị.');
  return [...new Set(refs.map((r) => findSymbol(sheet, r).id))];
}

function deviceIds(panel: PanelSheet, refs: unknown) {
  if (!Array.isArray(refs) || !refs.length) throw new Error('Thiếu danh sách thiết bị.');
  return [
    ...new Set(
      refs.map((r) => {
        const hit = panel.devices.find((d) => d.id === r) ?? panel.devices.find((d) => d.tag === r);
        if (!hit) throw new Error(`Không thấy thiết bị "${String(r)}" trên tủ "${panel.name}".`);
        return hit.id;
      }),
    ),
  ];
}

function getPart(ref: unknown): LibraryPart {
  const hit = partByName(S().project, str(ref) ?? '');
  if (!hit) throw new Error(`Không có thiết bị hãng "${String(ref)}". Dùng list_parts để tìm mã.`);
  return hit;
}

const sheetNow = (id: string) => S().project.schematicSheets.find((sh) => sh.id === id)!;
const panelNow = (id: string) => S().project.panelSheets.find((p) => p.id === id)!;

/** Show the page being drawn on, so the user sees the change. */
function show(kind: 'schematic' | 'panel', id: string) {
  const s = S();
  if (kind === 'schematic') {
    if (s.activeTab !== 'wiring') s.setActiveTab('wiring');
    if (S().activeSheetId !== id) S().setActiveSheet(id);
  } else {
    if (s.activeTab !== 'panel') s.setActiveTab('panel');
    if (S().activePanelId !== id) S().setActivePanel(id);
  }
}

// ---- commands -----------------------------------------------------------------------------

/** Runs one command on the store. */
export function run(method: string, p: P): unknown {
  switch (method) {
    case 'status': {
      const s = S();
      return {
        project: s.project.name,
        activeTab: s.activeTab,
        activeSheet: s.project.schematicSheets.find((sh) => sh.id === s.activeSheetId)?.name,
        activePanel: s.project.panelSheets.find((x) => x.id === s.activePanelId)?.name,
        schematicSheets: s.project.schematicSheets.length,
        panelSheets: s.project.panelSheets.length,
        grid: SYMBOL_GRID,
      };
    }

    case 'list_sheets': {
      const { project } = S();
      return {
        schematic: project.schematicSheets.map((sh, i) => ({
          page: i + 1,
          id: sh.id,
          name: sh.name,
          symbols: sh.symbols.length,
          wires: sh.wires.length,
        })),
        panel: project.panelSheets.map((x) => ({
          id: x.id,
          name: x.name,
          door: !!x.door,
          widthMm: x.widthMm,
          heightMm: x.heightMm,
          devices: x.devices.length,
        })),
      };
    }

    case 'get_sheet': {
      const sheet = findSheet(p.sheet);
      const g = frameGeom(sheet.paper);
      return {
        id: sheet.id,
        name: sheet.name,
        frame: { w: g.w, h: g.h },
        symbols: sheet.symbols.map((s) => describeSymbol(s, p.includePins !== false)),
        wires: sheet.wires.map((w) => describeWire(sheet, w)),
      };
    }

    case 'list_symbol_types': {
      const q = str(p.query);
      const withPins = p.withPins ?? !!q;
      return SYMBOL_LIBRARY.filter((d) => matches(q, d.type, d.label, d.category)).map((d) => ({
        type: d.type,
        label: d.label,
        category: d.category,
        w: d.width,
        h: d.height,
        tagPrefix: d.tagPrefix,
        ...(withPins ? { pins: d.pins.map((pin) => ({ id: pin.id, x: pin.x, y: pin.y, label: pin.label ?? '' })) } : {}),
      }));
    }

    case 'list_device_types': {
      const q = str(p.query);
      return DEVICE_LIBRARY.filter((d) => matches(q, d.type, d.label, d.category)).map((d) => ({
        type: d.type,
        label: d.label,
        category: d.category,
        widthMm: d.widthMm,
        heightMm: d.heightMm,
        tagPrefix: d.tagPrefix,
      }));
    }

    case 'list_parts': {
      const q = str(p.query)?.trim();
      if (!q) throw new Error('Thiếu query: thư viện hãng lớn, cần từ khoá để lọc.');
      const hits = searchParts(S().project, q);
      const limit = num(p.limit) ?? 40;
      return {
        total: hits.length,
        ...(hits.length > limit ? { note: `Chỉ hiện ${limit} mã đầu; thêm từ khoá để lọc hẹp hơn.` } : {}),
        parts: hits.slice(0, limit).map((x) => ({
          part: x.key,
          manufacturer: x.manufacturer,
          orderNr: x.orderNr,
          description: x.description,
          widthMm: x.widthMm,
          heightMm: x.heightMm,
        })),
      };
    }

    case 'set_active': {
      if (p.kind === 'panel') show('panel', findPanel(p.sheet).id);
      else show('schematic', findSheet(p.sheet).id);
      return 'ok';
    }

    case 'add_sheet': {
      const kind = p.kind === 'panel' ? 'panel' : 'schematic';
      const name = str(p.name);
      if (kind === 'schematic') {
        S().addSchematicSheet();
        const sh = S().project.schematicSheets.at(-1)!;
        if (name) S().renameSheet('schematic', sh.id, name);
        show('schematic', sh.id);
        return { id: sh.id, name: name ?? sh.name };
      }
      S().addPanelSheet();
      const panel = S().project.panelSheets.filter((x) => !x.door).at(-1)!;
      if (name) S().renameSheet('panel', panel.id, name);
      show('panel', panel.id);
      return { id: panel.id, name: name ?? panel.name };
    }

    case 'rename_sheet': {
      const id = p.kind === 'panel' ? findPanel(p.sheet).id : findSheet(p.sheet).id;
      S().renameSheet(p.kind === 'panel' ? 'panel' : 'schematic', id, String(p.name ?? ''));
      return 'ok';
    }

    case 'add_symbol': {
      const sheet = findSheet(p.sheet);
      const type = str(p.type) ?? '';
      const def = SYMBOL_BY_TYPE[type];
      if (!def) throw new Error(`Không có ký hiệu "${type}". Dùng list_symbol_types để tìm.`);
      const rotation = (((num(p.rotation) ?? 0) % 360) + 360) % 360;
      const at = snapSymbolPosition(def, rotation, num(p.x) ?? 0, num(p.y) ?? 0, SYMBOL_GRID);
      const before = new Set(sheet.symbols.map((s) => s.id));
      show('schematic', sheet.id);
      S().addSymbol(sheet.id, type, at.x, at.y, rotation);
      const added = sheetNow(sheet.id).symbols.find((s) => !before.has(s.id));
      if (!added) throw new Error('Không đặt được ký hiệu.');
      const patch: Partial<SymbolInstance> = {};
      if (str(p.tag) !== undefined) patch.tag = str(p.tag);
      if (str(p.spec) !== undefined) patch.spec = str(p.spec);
      if (Object.keys(patch).length) S().updateSymbol(sheet.id, added.id, patch);
      const now = sheetNow(sheet.id);
      const sym = now.symbols.find((s) => s.id === added.id)!;
      // autoconnect may have joined it to neighbours already
      const autoWires = now.wires.filter((w) => w.from.symbolId === sym.id || w.to.symbolId === sym.id).map((w) => describeWire(now, w));
      return { ...describeSymbol(sym), wires: autoWires };
    }

    case 'add_part': {
      const sheet = findSheet(p.sheet);
      const part = getPart(p.part);
      const grid = (v: unknown) => Math.round((num(v) ?? 0) / SYMBOL_GRID) * SYMBOL_GRID;
      const before = new Set(sheet.symbols.map((s) => s.id));
      show('schematic', sheet.id);
      S().insertPart(sheet.id, part.key, grid(p.x), grid(p.y));
      const ids = sheetNow(sheet.id).symbols.filter((s) => !before.has(s.id)).map((s) => s.id);
      if (!ids.length) throw new Error('Không đặt được thiết bị.');
      const tag = str(p.tag);
      if (tag !== undefined) for (const id of ids) S().updateSymbol(sheet.id, id, { tag });
      const now = sheetNow(sheet.id);
      return {
        part: part.key,
        symbols: now.symbols.filter((s) => ids.includes(s.id)).map((s) => describeSymbol(s)),
        wires: now.wires.filter((w) => ids.includes(w.from.symbolId) || ids.includes(w.to.symbolId)).map((w) => describeWire(now, w)),
      };
    }

    case 'update_symbol': {
      const sheet = findSheet(p.sheet);
      const sym = findSymbol(sheet, p.symbol);
      // the part first: it brings a rating, that a given spec overrides
      if (str(p.part) !== undefined) S().assignPart({ kind: 'symbol', sheetId: sheet.id, id: sym.id }, p.part ? getPart(p.part).key : undefined);
      const patch: Partial<SymbolInstance> = {};
      if (str(p.tag) !== undefined) patch.tag = str(p.tag);
      if (str(p.spec) !== undefined) patch.spec = str(p.spec);
      if (Array.isArray(p.pinLabels)) patch.pinLabels = p.pinLabels.map(String);
      if (Object.keys(patch).length) S().updateSymbol(sheet.id, sym.id, patch);
      return describeSymbol(sheetNow(sheet.id).symbols.find((s) => s.id === sym.id)!);
    }

    case 'move_symbols': {
      const sheet = findSheet(p.sheet);
      const ids = idsOf(sheet, p.symbols);
      let dx = num(p.dx) ?? 0;
      let dy = num(p.dy) ?? 0;
      if (ids.length === 1 && (num(p.x) !== undefined || num(p.y) !== undefined)) {
        const sym = sheet.symbols.find((s) => s.id === ids[0])!;
        const def = defOf(sym)!;
        const at = snapSymbolPosition(def, sym.rotation, num(p.x) ?? sym.x, num(p.y) ?? sym.y, SYMBOL_GRID);
        dx = at.x - sym.x;
        dy = at.y - sym.y;
      }
      show('schematic', sheet.id);
      S().moveSymbols(sheet.id, ids, dx, dy);
      return sheetNow(sheet.id).symbols.filter((s) => ids.includes(s.id)).map((s) => describeSymbol(s, false));
    }

    case 'rotate_symbols': {
      const sheet = findSheet(p.sheet);
      const ids = idsOf(sheet, p.symbols);
      show('schematic', sheet.id);
      for (let i = 0; i < (num(p.times) ?? 1); i++) S().rotateSymbols(sheet.id, ids);
      return sheetNow(sheet.id).symbols.filter((s) => ids.includes(s.id)).map((s) => describeSymbol(s));
    }

    case 'remove_symbols': {
      const sheet = findSheet(p.sheet);
      const ids = idsOf(sheet, p.symbols);
      S().removeSymbols(sheet.id, ids);
      return { removed: ids.length };
    }

    case 'connect': {
      const sheet = findSheet(p.sheet);
      const a = findSymbol(sheet, p.from);
      const b = findSymbol(sheet, p.to);
      const from = { symbolId: a.id, pinId: findPin(a, p.fromPin) };
      const to = { symbolId: b.id, pinId: findPin(b, p.toPin) };
      const before = new Set(sheet.wires.map((w) => w.id));
      show('schematic', sheet.id);
      S().startWire(from);
      S().finishWire(sheet.id, to);
      if (S().pendingWire) S().cancelWire();
      const now = sheetNow(sheet.id);
      const added = now.wires.find((w) => !before.has(w.id));
      if (added) return describeWire(now, added);
      const same = now.wires.find(
        (w) =>
          (w.from.symbolId === from.symbolId && w.from.pinId === from.pinId && w.to.symbolId === to.symbolId && w.to.pinId === to.pinId) ||
          (w.to.symbolId === from.symbolId && w.to.pinId === from.pinId && w.from.symbolId === to.symbolId && w.from.pinId === to.pinId),
      );
      if (same) return { ...describeWire(now, same), note: 'Dây này đã có sẵn.' };
      throw new Error('Không nối được (hai chân trùng nhau hoặc app từ chối).');
    }

    case 'update_wire': {
      const sheet = findSheet(p.sheet);
      const w = findWire(sheet, p.wire);
      const patch: Partial<Wire> = {};
      if (str(p.number) !== undefined) patch.number = str(p.number);
      if (str(p.cableType) !== undefined) patch.cableType = str(p.cableType);
      if (str(p.color) !== undefined) patch.color = str(p.color);
      S().updateWire(sheet.id, w.id, patch);
      const now = sheetNow(sheet.id);
      return describeWire(now, now.wires.find((x) => x.id === w.id)!);
    }

    case 'remove_wire': {
      const sheet = findSheet(p.sheet);
      S().removeWire(sheet.id, findWire(sheet, p.wire).id);
      return 'ok';
    }

    case 'get_panel': {
      const panel = findPanel(p.panel);
      return {
        id: panel.id,
        name: panel.name,
        door: !!panel.door,
        widthMm: panel.widthMm,
        heightMm: panel.heightMm,
        devices: panel.devices.map((d) => describeDevice(panel, d.id)),
      };
    }

    case 'add_device': {
      const panel = findPanel(p.panel);
      const part = str(p.part) ? getPart(p.part) : undefined;
      const type = str(p.type) ?? '';
      if (!part && !DEVICE_BY_TYPE[type]) throw new Error(`Không có thiết bị layout "${type}". Dùng list_device_types để tìm.`);
      const before = new Set(panel.devices.map((d) => d.id));
      show('panel', panel.id);
      if (part) S().addPartDevice(panel.id, part.key, num(p.x) ?? 0, num(p.y) ?? 0);
      else S().addDevice(panel.id, type, num(p.x) ?? 0, num(p.y) ?? 0);
      const added = panelNow(panel.id).devices.find((d) => !before.has(d.id));
      if (!added) throw new Error('Không đặt được thiết bị.');
      if (str(p.tag) !== undefined) S().updateDevice(panel.id, added.id, { tag: str(p.tag) });
      return describeDevice(panelNow(panel.id), added.id);
    }

    case 'update_device': {
      const panel = findPanel(p.panel);
      const [id] = deviceIds(panel, [p.device]);
      if (str(p.part) !== undefined) S().assignPart({ kind: 'device', panelId: panel.id, id }, p.part ? getPart(p.part).key : undefined);
      const patch: { tag?: string; spec?: string } = {};
      if (str(p.tag) !== undefined) patch.tag = str(p.tag);
      if (str(p.spec) !== undefined) patch.spec = str(p.spec);
      if (Object.keys(patch).length) S().updateDevice(panel.id, id, patch);
      return describeDevice(panelNow(panel.id), id);
    }

    case 'move_devices': {
      const panel = findPanel(p.panel);
      const ids = deviceIds(panel, p.devices);
      let dx = num(p.dx) ?? 0;
      let dy = num(p.dy) ?? 0;
      if (ids.length === 1 && (num(p.x) !== undefined || num(p.y) !== undefined)) {
        const d = panel.devices.find((x) => x.id === ids[0])!;
        dx = (num(p.x) ?? d.xMm) - d.xMm;
        dy = (num(p.y) ?? d.yMm) - d.yMm;
      }
      show('panel', panel.id);
      S().moveDevices(panel.id, ids, dx, dy);
      return ids.map((id) => describeDevice(panelNow(panel.id), id));
    }

    case 'rotate_devices': {
      const panel = findPanel(p.panel);
      const ids = deviceIds(panel, p.devices);
      show('panel', panel.id);
      S().rotateDevices(panel.id, ids);
      return ids.map((id) => describeDevice(panelNow(panel.id), id));
    }

    case 'remove_devices': {
      const panel = findPanel(p.panel);
      const ids = deviceIds(panel, p.devices);
      S().removeDevices(panel.id, ids);
      return { removed: ids.length };
    }

    case 'renumber': {
      const both = p.devices === undefined && p.wires === undefined;
      if (both || p.devices) S().renumberDevices();
      if (both || p.wires) S().renumberWires();
      return 'ok';
    }

    case 'check_project': {
      const { project } = S();
      const names = new Map(project.schematicSheets.map((sh) => [sh.id, sh.name]));
      return checkProject(project).map((i) => ({
        level: i.level,
        rule: i.rule,
        text: i.text,
        sheet: i.sheetId ? names.get(i.sheetId) : undefined,
        symbolId: i.symbolId,
        wireId: i.wireId,
      }));
    }

    case 'undo': {
      for (let i = 0; i < (num(p.steps) ?? 1); i++) undo();
      return 'ok';
    }

    default:
      throw new Error(`Lệnh không hỗ trợ: ${method}`);
  }
}
