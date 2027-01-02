import { create } from 'zustand';
import { v4 as uuid } from 'uuid';
import type {
  AccessorySettings,
  LugSettings,
  ActiveTab,
  DeviceInstance,
  DimRef,
  LibraryPart,
  NumberingSettings,
  PanelSection,
  PanelSheet,
  PaperSetting,
  PartGraphic,
  PowerCableSettings,
  Project,
  SchematicSheet,
  SymbolInstance,
  Wire,
  WireEndpoint,
} from './types';
import { SYMBOL_BY_TYPE, SYMBOL_GRID, defOf } from './data/symbolLibrary';
import { assignBoxes, isBlackBox, migrateBoxMembers, renameBoxContents, withBoxContents, withOwnPoints } from './blackBox';
import { DEVICE_BY_TYPE, deviceBox } from './data/deviceLibrary';
import { applyAutoConnect, pairKey, placedPins, symbolBox } from './autoConnect';
import { applyPotentialNumbers, connectionRows, fillConnectionNumbers, wireNets } from './connections';
import { isMultiCore, withCableLength } from './reports';
import { DEFAULT_CABLE, applyPowerCables } from './powerCable';
import type { TerminalPlacement } from './terminalInsert';
import type { CircuitMacro } from './macros';
import { accessorySettings } from './accessories';
import { lugSettings } from './lugs';
import { isStaged, moveToMount, syncLayout } from './layoutSync';
import { deviceMount, mountOf } from './panelArrange';
import { applySections } from './panelSections';
import { nextStarts, plcAddress, type PlcStarts } from './plcAddress';
import { findPart, partDeviceType, partLetter, givePart, partPatch, partSymbols, withProjectPart } from './partLibrary';
import { boardSpot, withBoards } from './s7Boards';
import {
  createSymbolNamer,
  createWireNamer,
  numberFreshPowerWires,
  nextDeviceTag,
  nextName,
  nextSimilarName,
  numberingOf,
  renumberDeviceTags,
  renumberWires,
  symbolCenter,
} from './numbering';

function newSchematicSheet(name: string): SchematicSheet {
  return { id: uuid(), name, symbols: [], wires: [] };
}

function newPanelSheet(name: string): PanelSheet {
  return { id: uuid(), name, widthMm: 800, heightMm: 600, devices: [] };
}

function emptyProject(): Project {
  return {
    id: uuid(),
    name: 'Dự án mới',
    schematicSheets: [newSchematicSheet('Trang 1')],
    panelSheets: [newPanelSheet('Tủ điện 1')],
    boxMembers: true,
  };
}

interface PendingWire {
  from: WireEndpoint;
}

/** What Ctrl+C put aside: symbols with the wires between them, or panel devices. `sourceId` = page copied from. */
export type Clipboard =
  | { kind: 'symbols'; sourceId: string; symbols: SymbolInstance[]; wires: Wire[]; blocked: string[] }
  | { kind: 'devices'; sourceId: string; devices: DeviceInstance[] };

type Selection = { kind: 'symbol' | 'wire' | 'device'; id: string } | null;

interface Store {
  project: Project;
  activeTab: ActiveTab;
  activeSheetId: string;
  activePanelId: string;
  /** The single item shown in the properties panel. */
  selection: Selection;
  /** All selected symbols (wiring tab) or devices (panel tab): marquee, Ctrl+click, Ctrl+A. */
  selectedIds: string[];
  pendingWire: PendingWire | null;
  /** While exporting the PDF: page count of the whole drawing set, shown as {PAGES} in title blocks. */
  printPages: number | null;
  /** EPLAN autoconnect: join facing pins that line up. */
  autoConnect: boolean;
  clipboard: Clipboard | null;

  setAutoConnect: (on: boolean) => void;
  setActiveTab: (tab: ActiveTab) => void;
  setActiveSheet: (id: string) => void;
  setActivePanel: (id: string) => void;
  select: (sel: Selection) => void;
  selectMany: (ids: string[]) => void;

  setNumbering: (settings: NumberingSettings) => void;
  renumberDevices: () => void;
  renumberWires: () => void;

  addSchematicSheet: () => void;
  addPanelSheet: () => void;
  /** Opens the door of a panel, making it first when it has none. */
  addDoorSheet: (panelId: string) => void;
  renameSheet: (kind: 'schematic' | 'panel', id: string, name: string) => void;
  duplicateSheet: (id: string) => void;
  /** Delete a page (a cabinet takes its door with it). The last page of each kind stays. */
  deleteSheet: (kind: 'schematic' | 'panel', id: string) => void;
  duplicatePanel: (id: string) => void;

  addSymbol: (sheetId: string, type: string, x: number, y: number, rotation?: number) => void;
  /** Put ready-made symbols (an imported macro) on a page, keeping their tags unless taken; selects them. */
  insertSymbols: (sheetId: string, symbols: Omit<SymbolInstance, 'id'>[]) => void;
  /**
   * Put terminals onto wires (snapped drop, or a row dragged across wires): the wires they
   * sit on are cut at them. All get strip `tag` (default -X1) and the next numbers; selects them.
   */
  insertTerminals: (sheetId: string, placements: TerminalPlacement[], tag?: string) => void;
  moveSymbols: (sheetId: string, ids: string[], dx: number, dy: number) => void;
  updateSymbol: (sheetId: string, id: string, patch: Partial<SymbolInstance>) => void;
  /** New terminal number per symbol id (one undo step). */
  setTerminalNumbers: (sheetId: string, numbers: Record<string, string>) => void;
  /** Turns each symbol 90° clockwise about its own centre (one undo step). */
  rotateSymbols: (sheetId: string, ids: string[]) => void;
  /** PLC card: number again the address of its points from these start bytes (I8.0 → 8). */
  readdressBox: (sheetId: string, boxId: string, starts: Partial<PlcStarts>) => void;
  removeSymbols: (sheetId: string, ids: string[]) => void;

  startWire: (endpoint: WireEndpoint) => void;
  finishWire: (sheetId: string, endpoint: WireEndpoint) => void;
  cancelWire: () => void;
  updateWire: (sheetId: string, id: string, patch: Partial<Wire>) => void;
  removeWire: (sheetId: string, id: string) => void;
  /** Power cable sizing settings (brand, start mode per motor); cables follow automatically. */
  setPowerCable: (settings: PowerCableSettings) => void;
  /** Let power cable sizing fill again the cables typed by hand. */
  clearManualCables: () => void;
  /** Length of one cable of the cable list (m); undefined clears it. */
  setCableLength: (key: string, meters: number | undefined) => void;
  /** Cable of a motor chosen by hand (e.g. a bigger one for the voltage drop). */
  setMotorCable: (motorId: string, cable: string) => void;
  setAccessories: (patch: Partial<AccessorySettings>) => void;
  setLugs: (patch: Partial<LugSettings>) => void;
  /** Title block templates of the project, the default one, and the field values. */
  setTitleBlock: (patch: Partial<Pick<Project, 'titleBlocks' | 'titleBlockId' | 'titleInfo' | 'revisions'>>) => void;
  /** Title block template of one page (undefined = the project's). */
  setSheetTitleBlock: (sheetId: string, templateId: string | undefined) => void;
  /** Paper size of some pages. */
  setSheetPaper: (sheetIds: string[], paper: PaperSetting) => void;

  addDevice: (panelId: string, type: string, xMm: number, yMm: number) => void;
  moveDevices: (panelId: string, ids: string[], dxMm: number, dyMm: number) => void;
  updateDevice: (panelId: string, id: string, patch: Partial<DeviceInstance>) => void;
  /** Turns each device 90° (one undo step). */
  rotateDevices: (panelId: string, ids: string[]) => void;
  removeDevices: (panelId: string, ids: string[]) => void;
  /**
   * Tick / untick "mounted on the door" for layout devices (any sheet): a device that ends up on the
   * wrong sheet moves to the waiting area of its panel's door (made if needed) or of the plate.
   * `follow`: show the sheet the (first) device is now on.
   */
  setOnDoor: (ids: string[], onDoor: boolean, follow?: boolean) => void;
  /** Turn on/off creating layout parts from the wiring diagram. */
  setLayoutSync: (on: boolean) => void;
  /** Create again the layout part of a diagram tag that was deleted. */
  restoreLayoutTag: (tag: string) => void;
  resizePanel: (panelId: string, widthMm: number, heightMm: number) => void;
  /** Multi-section cabinet: new sections (and so width) of a panel and its door, devices follow. */
  setPanelSections: (panelId: string, sections: PanelSection[]) => void;

  /** Replace the project parts library. */
  setPartLibrary: (parts: LibraryPart[]) => void;
  /**
   * The project's part `key` drawn on the layout with `graphic` (none: a plain box); with `size`
   * the part and every device of it take that footprint.
   */
  setPartGraphic: (key: string, graphic: PartGraphic | undefined, size?: { widthMm: number; heightMm: number }) => void;
  /** Put manufacturer part `key` on a diagram page: its own symbols, or a black box with its connection points. */
  insertPart: (sheetId: string, key: string, x: number, y: number) => void;
  /** Put manufacturer part `key` in a panel at its real size. */
  addPartDevice: (panelId: string, key: string, xMm: number, yMm: number) => void;
  /**
   * Make a diagram symbol / layout device this manufacturer part (undefined = none). The other
   * symbols of the same device (contactor: main contacts and coil) follow.
   */
  assignPart: (target: { kind: 'symbol'; sheetId: string; id: string } | { kind: 'device'; panelId: string; id: string }, key: string | undefined) => void;

  /** Copy the selection (of the active tab) to the clipboard. */
  copySelection: () => void;
  /** Paste the clipboard into the active page; `at` = top-left target (sheet px / panel mm). */
  paste: (at: { x: number; y: number } | null) => void;
  /** Copy + paste the selection next to itself, leaving the clipboard alone. */
  duplicateSelection: () => void;
  /**
   * Put a saved circuit (user or built-in macro) on page `sheetId`, its top-left at `at`
   * (default: the top-left of the drawing area); parts it uses join the project library.
   */
  insertMacro: (sheetId: string, macro: CircuitMacro, at?: { x: number; y: number }) => void;

  loadProject: (project: Project) => void;
  resetProject: () => void;
}

/** Re-evaluate one sheet's auto wires; new ones are numbered by the project's wire rule. */
function autoConnectSheet(project: Project, sheetId: string): Project {
  const nameWire = createWireNamer(project, sheetId);
  const before = wireIds(project, sheetId);
  return withPotentials(
    withFreshPowerNumbers(
      {
        ...project,
        schematicSheets: project.schematicSheets.map((sh) => (sh.id === sheetId ? applyAutoConnect(sh, nameWire) : sh)),
      },
      sheetId,
      before,
    ),
    sheetId,
  );
}

/** Wires on a line with a start point (L1, N…) carry its name as their number. */
function withPotentials(project: Project, sheetId: string): Project {
  return {
    ...project,
    schematicSheets: project.schematicSheets.map((sh) => {
      if (sh.id !== sheetId) return sh;
      const wires = applyPotentialNumbers(sh.symbols, sh.wires);
      return wires === sh.wires ? sh : { ...sh, wires };
    }),
  };
}

/** Apply `update` to one schematic sheet, then (if autoconnect is on) refresh its auto wires. */
function changeSheet(s: Store, sheetId: string, update: (sheet: SchematicSheet) => SchematicSheet): { project: Project } {
  const before = wireIds(s.project, sheetId);
  let project = {
    ...s.project,
    schematicSheets: s.project.schematicSheets.map((sh) => (sh.id === sheetId ? update(sh) : sh)),
  };
  if (s.autoConnect) project = autoConnectSheet(project, sheetId);
  return { project: withPotentials(withFreshPowerNumbers(project, sheetId, before), sheetId) };
}

function wireIds(project: Project, sheetId: string): Set<string> {
  return new Set(project.schematicSheets.find((sh) => sh.id === sheetId)?.wires.map((w) => w.id) ?? []);
}

/** Wires of page `sheetId` that are not in `before` and are power wires get L1-k, L2-k, L3-k. */
function withFreshPowerNumbers(project: Project, sheetId: string, before: Set<string>): Project {
  const fresh = new Set(project.schematicSheets.find((sh) => sh.id === sheetId)?.wires.filter((w) => !before.has(w.id)).map((w) => w.id));
  return numberFreshPowerWires(project, sheetId, fresh);
}

/**
 * A cable typed by hand is kept (power cable sizing leaves it); clearing the field hands it
 * back to the sizing (or the control cable).
 */
function cableEdit(patch: Partial<Wire>): Partial<Wire> {
  if (patch.cableType === undefined) return {};
  if (patch.cableType.trim() === '') return { cableType: DEFAULT_CABLE, cableManual: undefined, cableAuto: true };
  return { cableManual: true, cableAuto: undefined };
}

function changePanel(s: Store, panelId: string, update: (panel: PanelSheet) => PanelSheet): { project: Project } {
  return {
    project: { ...s.project, panelSheets: s.project.panelSheets.map((p) => (p.id === panelId ? update(p) : p)) },
  };
}

function activeSheetId(s: Store): string {
  return s.project.schematicSheets.some((sh) => sh.id === s.activeSheetId)
    ? s.activeSheetId
    : (s.project.schematicSheets[0]?.id ?? '');
}

function activePanelId(s: Store): string {
  return s.project.panelSheets.some((p) => p.id === s.activePanelId) ? s.activePanelId : (s.project.panelSheets[0]?.id ?? '');
}

/** Selection state for a list of ids: the properties panel shows the item when exactly one is picked. */
function selectionFor(kind: 'symbol' | 'device', ids: string[]): Pick<Store, 'selection' | 'selectedIds'> {
  return { selectedIds: ids, selection: ids.length === 1 ? { kind, id: ids[0] } : null };
}

/** "symA:p1|symB:p2" with both symbols remapped, or null if either is outside the copy. */
function remapPairKey(key: string, idMap: Map<string, string>): string | null {
  const ends = key.split('|').map((e) => {
    const i = e.indexOf(':');
    const id = idMap.get(e.slice(0, i));
    return id ? { symbolId: id, pinId: e.slice(i + 1) } : null;
  });
  return ends[0] && ends[1] ? pairKey(ends[0], ends[1]) : null;
}

/**
 * Does a copied connection point / terminal keep its name? Yes for a device's pins and for
 * terminals inside a copied device or named by text; a plain numbered terminal counts on.
 */
function keepsSpecOnCopy(def: { devicePoint?: boolean }, spec: string, inCopiedBox: boolean): boolean {
  const s = spec.trim();
  if (!s) return false;
  return !!def.devicePoint || inCopiedBox || !/^\d+$/.test(s);
}

/**
 * Copies of `symbols` (moved by dx, dy) for page `sheetId`, with new ids, tags by the
 * naming rule (symbols that shared a tag share the new one) and the wires between them
 * renumbered by the wire rule.
 */
function cloneSymbols(
  project: Project,
  sheetId: string,
  symbols: SymbolInstance[],
  wires: Wire[],
  blocked: string[],
  dx: number,
  dy: number,
) {
  const page = project.schematicSheets.findIndex((sh) => sh.id === sheetId) + 1;
  const namer = createSymbolNamer(project);
  const idMap = new Map<string, string>();
  const tagMap = new Map<string, string>();
  const ordered = [...symbols].sort((a, b) => a.x - b.x || a.y - b.y);
  for (const sym of ordered) idMap.set(sym.id, uuid());
  const outSymbols = ordered.map((sym) => {
    const def = SYMBOL_BY_TYPE[sym.type];
    const id = idMap.get(sym.id)!;
    // A member copied with its box stays in the copy of that box; others are placed anew.
    const box = sym.box ? idMap.get(sym.box) : undefined;
    const moved = { ...sym, id, x: sym.x + dx, y: sym.y + dy, box };
    if (!def) return moved;
    if (def.tagPrefix && sym.tag) {
      if (!tagMap.has(sym.tag)) tagMap.set(sym.tag, namer.tag(def, page, symbolCenter(moved).x, sym.tag));
      return { ...moved, tag: tagMap.get(sym.tag)! };
    }
    // Terminal names the user gave stay (PE, L+, or inside a copied device); only a numbered
    // strip counts on (X1:1 → X1:4). Device points keep theirs (tag branch above).
    if (def.autoNumberSpec && keepsSpecOnCopy(def, sym.spec, !!box) === false) return { ...moved, spec: namer.spec(def, sym.tag) };
    return moved;
  });

  const nameWire = createWireNamer(project, sheetId);
  const pinAt = new Map(placedPins(outSymbols).map((p) => [`${p.symbolId}:${p.pinId}`, p]));
  const wireAt = new Map<string, { x: number; y: number }>();
  const copied = wires
    .filter((w) => idMap.has(w.from.symbolId) && idMap.has(w.to.symbolId))
    .map((w) => {
      const from = { symbolId: idMap.get(w.from.symbolId)!, pinId: w.from.pinId };
      const to = { symbolId: idMap.get(w.to.symbolId)!, pinId: w.to.pinId };
      return { w, from, to, at: pinAt.get(`${from.symbolId}:${from.pinId}`) ?? { x: 0, y: 0 } };
    })
    .sort((a, b) => a.at.x - b.at.x || a.at.y - b.at.y)
    .map(({ w, from, to, at }) => {
      const id = uuid();
      wireAt.set(id, at);
      return { ...w, id, from, to, number: '' };
    });
  // Wires joined through a T / angle in the copy share one new number, like the original.
  const outWires = fillConnectionNumbers(outSymbols, copied, new Set(wireAt.keys()), (w) => nameWire(wireAt.get(w.id)!));

  const outBlocked = blocked.map((k) => remapPairKey(k, idMap)).filter((k): k is string => k !== null);
  return { symbols: outSymbols, wires: outWires, blocked: outBlocked };
}

/**
 * Copies of cabinet devices with new ids and tags. EPLAN-style tags ("-Q1", "-2K3") are
 * renamed by the naming rule for cabinet number `page`; free text ("CB-MAIN2") just counts up.
 */
function cloneDevices(project: Project, devices: DeviceInstance[], dxMm: number, dyMm: number, page: number): DeviceInstance[] {
  const used = new Set(project.panelSheets.flatMap((p) => p.devices.map((d) => d.tag)));
  const { tagPattern } = numberingOf(project);
  return [...devices]
    .sort((a, b) => a.xMm - b.xMm || a.yMm - b.yMm)
    .map((d) => {
      const letter = d.tag.startsWith('-') ? /[A-Za-z]+/.exec(d.tag)?.[0] : undefined;
      const tag = letter ? nextName(tagPattern, { letter, page, column: 1 }, used) : nextSimilarName(d.tag, used);
      if (tag) used.add(tag);
      return { ...d, id: uuid(), tag, xMm: d.xMm + dxMm, yMm: d.yMm + dyMm };
    });
}

function clipboardFromSelection(s: Store): Clipboard | null {
  if (s.selectedIds.length === 0) return null;
  let ids = new Set(s.selectedIds);
  if (s.activeTab === 'wiring') {
    const sheet = s.project.schematicSheets.find((sh) => sh.id === activeSheetId(s));
    if (!sheet) return null;
    // Copying a black box copies what is inside it.
    ids = new Set(withBoxContents(sheet.symbols, [...ids]));
    const symbols = sheet.symbols.filter((sym) => ids.has(sym.id));
    if (symbols.length === 0) return null;
    const wires = sheet.wires.filter((w) => ids.has(w.from.symbolId) && ids.has(w.to.symbolId));
    const blocked = (sheet.blockedAutoPairs ?? []).filter((k) => k.split('|').every((e) => ids.has(e.slice(0, e.indexOf(':')))));
    return { kind: 'symbols', sourceId: sheet.id, symbols, wires, blocked };
  }
  const panel = s.project.panelSheets.find((p) => p.id === activePanelId(s));
  const devices = panel?.devices.filter((d) => ids.has(d.id)) ?? [];
  return panel && devices.length ? { kind: 'devices', sourceId: panel.id, devices } : null;
}

/** Paste `clip` into the active page of the active tab. */
function pasteClipboard(s: Store, clip: Clipboard, at: { x: number; y: number } | null): Partial<Store> {
  if (s.activeTab === 'wiring' && clip.kind === 'symbols') return pasteSymbols(s, activeSheetId(s), clip, at);
  return pasteDevices(s, clip, at);
}

/** Put copied symbols (and the wires between them) on page `sheetId`; tags and wire numbers made anew. */
function pasteSymbols(s: Store, sheetId: string, clip: Extract<Clipboard, { kind: 'symbols' }>, at: { x: number; y: number } | null): Partial<Store> {
  {
    const minX = Math.min(...clip.symbols.map((sym) => sym.x));
    const minY = Math.min(...clip.symbols.map((sym) => sym.y));
    // Move in whole grid steps so pins stay on the grid.
    const step = (d: number) => Math.round(d / SYMBOL_GRID) * SYMBOL_GRID;
    // No cursor: same place on another page; on the same page, just right of the group so
    // the copy does not cover the original (and its autoconnect wires).
    const boxes = clip.symbols.map((sym) => symbolBox(sym, defOf(sym)!));
    const groupWidth = Math.max(...boxes.map((b) => b.x2)) - Math.min(...boxes.map((b) => b.x1));
    const offset = clip.sourceId === sheetId ? step(groupWidth) + 2 * SYMBOL_GRID : 0;
    const dx = at ? step(at.x - minX) : offset;
    const dy = at ? step(at.y - minY) : 0;
    const c = cloneSymbols(s.project, sheetId, clip.symbols, clip.wires, clip.blocked, dx, dy);
    return {
      ...changeSheet(s, sheetId, (sh) => ({
        ...sh,
        symbols: assignBoxes(s.project, [...sh.symbols, ...c.symbols], c.symbols.map((sym) => sym.id)),
        wires: [...sh.wires, ...c.wires],
        blockedAutoPairs: [...(sh.blockedAutoPairs ?? []), ...c.blocked],
      })),
      ...selectionFor('symbol', c.symbols.map((sym) => sym.id)),
      pendingWire: null,
    };
  }
}

function pasteDevices(s: Store, clip: Clipboard, at: { x: number; y: number } | null): Partial<Store> {
  if (s.activeTab === 'panel' && clip.kind === 'devices') {
    const panelId = activePanelId(s);
    const minX = Math.min(...clip.devices.map((d) => d.xMm));
    const minY = Math.min(...clip.devices.map((d) => d.yMm));
    const boxes = clip.devices.map((d) => deviceBox(d, DEVICE_BY_TYPE[d.type]));
    const groupWidth = Math.max(...boxes.map((b) => b.x2)) - Math.min(...boxes.map((b) => b.x1));
    const offset = clip.sourceId === panelId ? Math.round(groupWidth) + 10 : 0;
    const dx = at ? Math.round(at.x - minX) : offset;
    const dy = at ? Math.round(at.y - minY) : 0;
    const page = s.project.panelSheets.findIndex((p) => p.id === panelId) + 1;
    const copies = cloneDevices(s.project, clip.devices, dx, dy, page);
    return {
      ...changePanel(s, panelId, (p) => ({ ...p, devices: [...p.devices, ...copies] })),
      ...selectionFor('device', copies.map((d) => d.id)),
    };
  }
  return {};
}

export const useStore = create<Store>((set) => ({
  project: emptyProject(),
  activeTab: 'wiring',
  activeSheetId: '',
  activePanelId: '',
  selection: null,
  selectedIds: [],
  pendingWire: null,
  printPages: null,
  autoConnect: true,
  clipboard: null,

  setAutoConnect: (on) =>
    set((s) => {
      if (!on) return { autoConnect: false };
      // Turning it back on: bring every sheet up to date.
      let project = s.project;
      for (const sh of project.schematicSheets) project = autoConnectSheet(project, sh.id);
      return { autoConnect: true, project };
    }),

  setActiveTab: (tab) => set({ activeTab: tab, selection: null, selectedIds: [], pendingWire: null }),
  setActiveSheet: (id) => set({ activeSheetId: id, selection: null, selectedIds: [], pendingWire: null }),
  setActivePanel: (id) => set({ activePanelId: id, selection: null, selectedIds: [] }),
  select: (sel) => set({ selection: sel, selectedIds: sel && sel.kind !== 'wire' ? [sel.id] : [] }),
  selectMany: (ids) => set((s) => selectionFor(s.activeTab === 'wiring' ? 'symbol' : 'device', ids)),

  setNumbering: (settings) => set((s) => ({ project: { ...s.project, numbering: settings } })),
  renumberDevices: () => set((s) => ({ project: renumberDeviceTags(s.project) })),
  renumberWires: () => set((s) => ({ project: renumberWires(s.project) })),

  addSchematicSheet: () =>
    set((s) => {
      // A new page takes the paper size of the page being viewed.
      const paper = s.project.schematicSheets.find((sh) => sh.id === s.activeSheetId)?.paper;
      const sheet = { ...newSchematicSheet(`Trang ${s.project.schematicSheets.length + 1}`), paper };
      return { project: { ...s.project, schematicSheets: [...s.project.schematicSheets, sheet] } };
    }),

  addPanelSheet: () =>
    set((s) => {
      const panel = newPanelSheet(`Tủ điện ${s.project.panelSheets.length + 1}`);
      return { project: { ...s.project, panelSheets: [...s.project.panelSheets, panel] } };
    }),

  addDoorSheet: (panelId) =>
    set((s) => {
      const panels = s.project.panelSheets;
      const plate = panels.find((p) => p.id === panelId);
      if (!plate) return {};
      const host = plate.door ? panels.find((p) => p.id === plate.ofPanel) : plate;
      if (!host) return {};
      const have = panels.find((p) => p.door && p.ofPanel === host.id);
      if (have) return { activePanelId: have.id, selection: null, selectedIds: [] };
      // Door parts still waiting beside the panel move to the door's waiting area.
      const waits = (d: DeviceInstance) => deviceMount(d) === 'door' && !!DEVICE_BY_TYPE[d.type] && isStaged(d, DEVICE_BY_TYPE[d.type], host);
      const door: PanelSheet = {
        ...newPanelSheet(`${host.name} - Mặt cửa`),
        widthMm: host.widthMm,
        heightMm: host.heightMm,
        sections: host.sections,
        door: true,
        ofPanel: host.id,
        devices: host.devices.filter(waits),
      };
      const plateLeft = { ...host, devices: host.devices.filter((d) => !waits(d)) };
      // the door goes right after its panel
      const at = panels.indexOf(host) + 1;
      const rest = panels.map((p) => (p.id === host.id ? plateLeft : p));
      return {
        project: { ...s.project, panelSheets: [...rest.slice(0, at), door, ...rest.slice(at)] },
        activePanelId: door.id,
        selection: null,
        selectedIds: [],
      };
    }),

  renameSheet: (kind, id, name) =>
    set((s) => {
      if (kind === 'schematic') {
        return {
          project: {
            ...s.project,
            schematicSheets: s.project.schematicSheets.map((sh) => (sh.id === id ? { ...sh, name } : sh)),
          },
        };
      }
      return {
        project: {
          ...s.project,
          panelSheets: s.project.panelSheets.map((p) => (p.id === id ? { ...p, name } : p)),
        },
      };
    }),

  duplicateSheet: (id) =>
    set((s) => {
      const src = s.project.schematicSheets.find((sh) => sh.id === id);
      if (!src) return {};
      // The copy goes at the end, so page numbers of existing pages (and their tags) stay put.
      const copy = { ...newSchematicSheet(`${src.name} (bản sao)`), paper: src.paper, titleBlockId: src.titleBlockId };
      let project = { ...s.project, schematicSheets: [...s.project.schematicSheets, copy] };
      const c = cloneSymbols(project, copy.id, src.symbols, src.wires, src.blockedAutoPairs ?? [], 0, 0);
      project = {
        ...project,
        schematicSheets: project.schematicSheets.map((sh) =>
          sh.id === copy.id ? { ...sh, symbols: c.symbols, wires: c.wires, blockedAutoPairs: c.blocked } : sh,
        ),
      };
      if (s.autoConnect) project = autoConnectSheet(project, copy.id);
      project = withPotentials(withFreshPowerNumbers(project, copy.id, new Set()), copy.id);
      return { project, activeSheetId: copy.id, selection: null, selectedIds: [], pendingWire: null };
    }),

  deleteSheet: (kind, id) =>
    set((s) => {
      if (kind === 'schematic') {
        const list = s.project.schematicSheets;
        const i = list.findIndex((sh) => sh.id === id);
        if (i < 0 || list.length <= 1) return {};
        const rest = list.filter((sh) => sh.id !== id);
        const activeSheetId = s.activeSheetId === id ? rest[Math.min(i, rest.length - 1)].id : s.activeSheetId;
        return {
          project: { ...s.project, schematicSheets: rest },
          activeSheetId,
          selection: null,
          selectedIds: [],
          pendingWire: null,
        };
      }
      const list = s.project.panelSheets;
      const i = list.findIndex((p) => p.id === id);
      const gone = new Set([id, ...list.filter((p) => p.door && p.ofPanel === id).map((p) => p.id)]);
      const rest = list.filter((p) => !gone.has(p.id));
      if (i < 0 || !rest.some((p) => !p.door)) return {};
      const activePanelId = gone.has(s.activePanelId) ? rest[Math.min(i, rest.length - 1)].id : s.activePanelId;
      return { project: { ...s.project, panelSheets: rest }, activePanelId, selection: null, selectedIds: [] };
    }),

  duplicatePanel: (id) =>
    set((s) => {
      const src = s.project.panelSheets.find((p) => p.id === id);
      if (!src) return {};
      const devices = cloneDevices(s.project, src.devices, 0, 0, s.project.panelSheets.length + 1);
      // measured dimensions stay tied to the copies of their devices (same order)
      const newId = new Map(src.devices.map((d, i) => [d.id, devices[i]?.id ?? d.id]));
      const reRef = (r?: DimRef) => (r && r.id !== 'panel' ? { ...r, id: newId.get(r.id) ?? r.id } : r);
      const dims = src.dims?.map((d) => ({ ...d, id: uuid(), aRef: reRef(d.aRef), bRef: reRef(d.bRef) }));
      const copy: PanelSheet = { ...src, id: uuid(), name: `${src.name} (bản sao)`, devices, dims };
      return {
        project: { ...s.project, panelSheets: [...s.project.panelSheets, copy] },
        activePanelId: copy.id,
        selection: null,
        selectedIds: [],
      };
    }),

  addSymbol: (sheetId, type, x, y, rotation = 0) =>
    set((s) => {
      const def = SYMBOL_BY_TYPE[type];
      if (!def) return {};
      const page = s.project.schematicSheets.findIndex((sh) => sh.id === sheetId) + 1;
      const namer = createSymbolNamer(s.project);
      const tag = namer.tag(def, page, x + def.width / 2);
      const spec = namer.spec(def, tag);
      const instance: SymbolInstance = { id: uuid(), type, x, y, rotation, tag, spec };
      // A connection point dropped on a black box becomes the next point of that device.
      return changeSheet(s, sheetId, (sh) => ({ ...sh, symbols: assignBoxes(s.project, [...sh.symbols, instance], [instance.id]) }));
    }),

  insertSymbols: (sheetId, symbols) =>
    set((s) => {
      if (!symbols.length) return {};
      const page = s.project.schematicSheets.findIndex((sh) => sh.id === sheetId) + 1;
      const namer = createSymbolNamer(s.project);
      const used = new Set(s.project.schematicSheets.flatMap((sh) => sh.symbols.map((sym) => sym.tag)));
      // A tag already in the project gets the next free one by the naming rule; every
      // symbol of the macro that shared it (a box and its points) follows.
      const tagMap = new Map<string, string>();
      const added: SymbolInstance[] = symbols.map((sym) => {
        const def = SYMBOL_BY_TYPE[sym.type];
        let tag = sym.tag;
        if (def?.tagPrefix && tag && used.has(tag)) {
          if (!tagMap.has(tag)) tagMap.set(tag, namer.tag(def, page, sym.x + def.width / 2, tag));
          tag = tagMap.get(tag)!;
        } else if (tagMap.has(tag)) tag = tagMap.get(tag)!;
        return { ...sym, id: uuid(), tag };
      });
      return {
        // The points of a macro belong to the box inserted with them.
        ...changeSheet(s, sheetId, (sh) => ({
          ...sh,
          symbols: assignBoxes(
            s.project,
            [...sh.symbols, ...added],
            added.map((sym) => sym.id),
            added.filter(isBlackBox).map((sym) => sym.id),
          ),
        })),
        ...selectionFor('symbol', added.map((sym) => sym.id)),
        pendingWire: null,
      };
    }),

  insertTerminals: (sheetId, placements, tag) =>
    set((s) => {
      const sheet = s.project.schematicSheets.find((sh) => sh.id === sheetId);
      if (!sheet || !placements.length) return {};
      const page = s.project.schematicSheets.findIndex((sh) => sh.id === sheetId) + 1;
      const namer = createSymbolNamer(s.project);
      const first = SYMBOL_BY_TYPE[placements[0].type];
      const strip = tag?.trim() || (first ? namer.tag(first, page, placements[0].x) : '-X1');
      const added: SymbolInstance[] = [];
      const pinOf = new Map<TerminalPlacement, string>();
      for (const p of placements) {
        const def = SYMBOL_BY_TYPE[p.type];
        if (!def) continue;
        const sym: SymbolInstance = { id: uuid(), type: p.type, x: p.x, y: p.y, rotation: p.rotation, tag: strip, spec: namer.spec(def, strip) };
        added.push(sym);
        pinOf.set(p, sym.id);
      }
      // Cut each wire at its terminals, in the order the wire runs through them. Auto wires
      // are left to autoconnect, which re-joins the pins now lined up through the terminal.
      const byWire = new Map<string, TerminalPlacement[]>();
      for (const p of placements) if (pinOf.has(p)) byWire.set(p.wireId, [...(byWire.get(p.wireId) ?? []), p]);
      let wires: Wire[] = [];
      const fresh = new Set<string>();
      for (const w of sheet.wires) {
        const cuts = byWire.get(w.id);
        if (!cuts || (w.auto && s.autoConnect)) {
          wires.push(w);
          continue;
        }
        cuts.sort((a, b) => a.along - b.along);
        let from = w.from;
        cuts.forEach((c, i) => {
          const id = pinOf.get(c)!;
          const piece = i === 0 ? w.id : uuid();
          if (i > 0) fresh.add(piece);
          wires.push({ ...w, id: piece, auto: false, from, to: { symbolId: id, pinId: c.firstPin } });
          from = { symbolId: id, pinId: c.secondPin };
        });
        const last = uuid();
        fresh.add(last);
        wires.push({ ...w, id: last, auto: false, from, to: w.to });
      }
      // The wire keeps its number up to the first terminal; each piece after a terminal is a
      // connection of its own and gets the next number (as autoconnect does).
      const symbols = [...sheet.symbols, ...added];
      const wireNamer = createWireNamer(s.project, sheetId);
      wires = fillConnectionNumbers(symbols, wires, fresh, (w) => {
        const p = placedPins(symbols).find((pp) => pp.symbolId === w.from.symbolId && pp.pinId === w.from.pinId);
        return wireNamer(p ?? { x: 0, y: 0 });
      });
      return {
        ...changeSheet(s, sheetId, (sh) => ({ ...sh, symbols, wires })),
        ...selectionFor('symbol', added.map((sym) => sym.id)),
        pendingWire: null,
      };
    }),

  moveSymbols: (sheetId, ids, dx, dy) =>
    set((s) => {
      if (dx === 0 && dy === 0) return {};
      return changeSheet(s, sheetId, (sh) => {
        // A black box takes what belongs to it along; what was moved itself joins the box
        // it is dropped into (or leaves its box). Symbols the box is dropped over stay free.
        const move = new Set(withBoxContents(sh.symbols, ids));
        const moved = sh.symbols.map((sym) => (move.has(sym.id) ? { ...sym, x: sym.x + dx, y: sym.y + dy } : sym));
        return { ...sh, symbols: assignBoxes(s.project, moved, ids) };
      });
    }),

  updateSymbol: (sheetId, id, patch) =>
    set((s) =>
      changeSheet(s, sheetId, (sh) => {
        const before = sh.symbols.find((sym) => sym.id === id);
        // Renaming a black box renames its connection points (-A1:3 → -A2:3).
        const symbols = before && patch.tag !== undefined ? renameBoxContents(sh.symbols, before, patch.tag) : sh.symbols;
        return { ...sh, symbols: symbols.map((sym) => (sym.id === id ? { ...sym, ...patch } : sym)) };
      }),
    ),

  setTerminalNumbers: (sheetId, numbers) =>
    set((s) =>
      changeSheet(s, sheetId, (sh) => ({
        ...sh,
        symbols: sh.symbols.map((sym) => (numbers[sym.id] !== undefined ? { ...sym, spec: numbers[sym.id] } : sym)),
      })),
    ),

  rotateSymbols: (sheetId, ids) =>
    set((s) => {
      if (!ids.length) return {};
      const turn = new Set(ids);
      return changeSheet(s, sheetId, (sh) => ({
        ...sh,
        symbols: sh.symbols.map((sym) => (turn.has(sym.id) ? { ...sym, rotation: (sym.rotation + 90) % 360 } : sym)),
      }));
    }),

  readdressBox: (sheetId, boxId, starts) =>
    set((s) =>
      changeSheet(s, sheetId, (sh) => ({
        ...sh,
        symbols: sh.symbols.map((sym) => {
          if (sym.box !== boxId || !sym.io || sym.channel === undefined) return sym;
          const start = starts[sym.io];
          return start === undefined ? sym : { ...sym, address: plcAddress(sym.io, sym.channel, start) };
        }),
      })),
    ),

  removeSymbols: (sheetId, ids) =>
    set((s) => {
      // Deleting a black box deletes its connection points (not other symbols drawn in it).
      const sheetNow = s.project.schematicSheets.find((sh) => sh.id === sheetId);
      const withPoints = sheetNow ? withOwnPoints(sheetNow.symbols, ids) : ids;
      const gone = new Set(withPoints);
      const touches = (k: string) => k.split('|').some((e) => gone.has(e.slice(0, e.indexOf(':'))));
      return {
        ...changeSheet(s, sheetId, (sh) => ({
          ...sh,
          symbols: sh.symbols
            .filter((sym) => !gone.has(sym.id))
            .map((sym) => (sym.box && gone.has(sym.box) ? { ...sym, box: undefined } : sym)),
          // With autoconnect on, auto wires to removed symbols are left for it to drop: it then
          // knows their numbers, so taking a T out of wire 109 leaves one wire 109.
          wires: sh.wires.filter((w) => (w.auto && s.autoConnect) || (!gone.has(w.from.symbolId) && !gone.has(w.to.symbolId))),
          blockedAutoPairs: sh.blockedAutoPairs?.filter((k) => !touches(k)),
        })),
        selection: null,
        selectedIds: [],
      };
    }),

  startWire: (endpoint) => set({ pendingWire: { from: endpoint } }),

  finishWire: (sheetId, endpoint) =>
    set((s) => {
      const pending = s.pendingWire;
      if (!pending) return {};
      if (pending.from.symbolId === endpoint.symbolId && pending.from.pinId === endpoint.pinId) {
        return { pendingWire: null };
      }
      const key = pairKey(pending.from, endpoint);
      const sheet = s.project.schematicSheets.find((sh) => sh.id === sheetId);
      if (!sheet) return { pendingWire: null };
      // Already connected (by hand or by autoconnect): don't draw a second wire on top.
      if (sheet.wires.some((w) => pairKey(w.from, w.to) === key)) return { pendingWire: null };
      const start = placedPins(sheet.symbols).find((p) => p.symbolId === pending.from.symbolId && p.pinId === pending.from.pinId);
      const wire: Wire = {
        id: uuid(),
        number: '',
        from: pending.from,
        to: endpoint,
        cableType: DEFAULT_CABLE,
        color: '',
      };
      // A wire to a T / angle / cross (or to a pin already wired) joins that connection's number.
      const wires = fillConnectionNumbers(sheet.symbols, [...sheet.wires, wire], new Set([wire.id]), () =>
        createWireNamer(s.project, sheetId)(start ?? { x: 0, y: 0 }),
      );
      return {
        pendingWire: null,
        project: withPotentials(
          withFreshPowerNumbers(
            {
              ...s.project,
              schematicSheets: s.project.schematicSheets.map((sh) => (sh.id === sheetId ? { ...sh, wires } : sh)),
            },
            sheetId,
            new Set(sheet.wires.map((w) => w.id)),
          ),
          sheetId,
        ),
      };
    }),

  cancelWire: () => set({ pendingWire: null }),

  updateWire: (sheetId, id, patch) =>
    set((s) => ({
      // A line named by a start point keeps that name: rename the point instead.
      project: withPotentials({
        ...s.project,
        schematicSheets: s.project.schematicSheets.map((sh) => {
          if (sh.id !== sheetId) return sh;
          // A new number applies to the whole connection (all wires through the same T / angle
          // and on through terminals).
          const nets = patch.number !== undefined ? wireNets(sh.symbols, sh.wires, { throughTerminals: true }) : null;
          const net = nets?.get(id);
          return {
            ...sh,
            wires: sh.wires.map((w) =>
              w.id === id
                ? { ...w, ...patch, ...cableEdit(patch) }
                : nets && nets.get(w.id) === net
                  ? { ...w, number: patch.number! }
                  : w,
            ),
          };
        }),
      }, sheetId),
    })),

  setPowerCable: (settings) => set((s) => ({ project: { ...s.project, powerCable: settings } })),

  setTitleBlock: (patch) => set((s) => ({ project: { ...s.project, ...patch } })),

  setSheetPaper: (sheetIds, paper) =>
    set((s) => ({
      project: {
        ...s.project,
        schematicSheets: s.project.schematicSheets.map((sh) => (sheetIds.includes(sh.id) ? { ...sh, paper } : sh)),
      },
    })),

  setSheetTitleBlock: (sheetId, templateId) =>
    set((s) => ({
      project: {
        ...s.project,
        schematicSheets: s.project.schematicSheets.map((sh) => (sh.id === sheetId ? { ...sh, titleBlockId: templateId } : sh)),
      },
    })),

  setCableLength: (key, meters) =>
    set((s) => ({ project: { ...s.project, cableLengths: withCableLength(s.project, key, meters) } })),

  setMotorCable: (motorId, cable) =>
    set((s) => ({
      project: {
        ...s.project,
        schematicSheets: s.project.schematicSheets.map((sh) => {
          const ids = new Set(connectionRows(sh.symbols, sh.wires).filter((r) => r.ends?.some((e) => e.symbolId === motorId) && isMultiCore(r.wire.cableType)).map((r) => r.wire.id));
          const on = (w: Wire) => ids.has(w.id) || ((w.from.symbolId === motorId || w.to.symbolId === motorId) && isMultiCore(w.cableType));
          return sh.wires.some(on) ? { ...sh, wires: sh.wires.map((w) => (on(w) ? { ...w, cableType: cable, cableManual: true, cableAuto: undefined } : w)) } : sh;
        }),
      },
    })),

  setLugs: (patch) => set((s) => ({ project: { ...s.project, lugs: { ...lugSettings(s.project), ...patch } } })),
  setAccessories: (patch) =>
    set((s) => ({ project: { ...s.project, accessories: { ...accessorySettings(s.project), ...patch } } })),

  clearManualCables: () =>
    set((s) => ({
      project: {
        ...s.project,
        schematicSheets: s.project.schematicSheets.map((sh) =>
          sh.wires.some((w) => w.cableManual)
            ? { ...sh, wires: sh.wires.map((w) => (w.cableManual ? { ...w, cableManual: undefined } : w)) }
            : sh,
        ),
      },
    })),

  removeWire: (sheetId, id) =>
    set((s) => ({
      ...changeSheet(s, sheetId, (sh) => {
        const wire = sh.wires.find((w) => w.id === id);
        // Deleting an auto wire means "don't connect these two": remember it so it isn't recreated.
        const blocked = wire?.auto ? [...(sh.blockedAutoPairs ?? []), pairKey(wire.from, wire.to)] : sh.blockedAutoPairs;
        return { ...sh, wires: sh.wires.filter((w) => w.id !== id), blockedAutoPairs: blocked };
      }),
      selection: null,
    })),

  addDevice: (panelId, type, xMm, yMm) =>
    set((s) => {
      const tag = nextDeviceTag(s.project, panelId, DEVICE_BY_TYPE[type]?.tagPrefix ?? '');
      const instance: DeviceInstance = { id: uuid(), type, xMm, yMm, rotation: 0, tag, spec: '' };
      return changePanel(s, panelId, (p) => ({ ...p, devices: [...p.devices, instance] }));
    }),

  setPartLibrary: (parts) => set((s) => ({ project: { ...s.project, partLibrary: parts } })),

  setPartGraphic: (key, graphic, size) =>
    set((s) => {
      const partLibrary = (s.project.partLibrary ?? []).map((p) => (p.key === key ? { ...p, graphic, ...size } : p));
      const panelSheets = size
        ? s.project.panelSheets.map((sh) =>
            sh.devices.some((d) => d.part === key)
              ? { ...sh, devices: sh.devices.map((d) => (d.part === key ? { ...d, widthMm: size.widthMm, heightMm: size.heightMm } : d)) }
              : sh,
          )
        : s.project.panelSheets;
      return { project: { ...s.project, partLibrary, panelSheets } };
    }),

  insertPart: (sheetId, key, x, y) => {
    const s = useStore.getState();
    const part = findPart(s.project, key);
    if (!part) return;
    const project = withProjectPart(s.project, key);
    if (project !== s.project) useStore.setState({ project });
    const box = SYMBOL_BY_TYPE.black_box_free;
    const page = project.schematicSheets.findIndex((sh) => sh.id === sheetId) + 1;
    const tag = createSymbolNamer(project).tag({ ...box, tagPrefix: partLetter(part) }, page, x + box.width / 2);
    useStore.getState().insertSymbols(sheetId, partSymbols(part, x, y, tag, nextStarts(project)));
  },

  addPartDevice: (panelId, key, xMm, yMm) =>
    set((s) => {
      const part = findPart(s.project, key);
      if (!part) return {};
      const type = partDeviceType(part);
      const def = DEVICE_BY_TYPE[type];
      const project = withProjectPart(s.project, key);
      // An S7-1200 signal board dropped on a CPU goes into its slot.
      const spot = boardSpot(project.panelSheets.find((p) => p.id === panelId), key, xMm, yMm) ?? { x: xMm, y: yMm };
      const instance: DeviceInstance = {
        id: uuid(),
        type,
        xMm: spot.x,
        yMm: spot.y,
        rotation: 0,
        tag: nextDeviceTag(project, panelId, partLetter(part)),
        spec: '',
        name: part.description,
        part: key,
        widthMm: part.widthMm ?? def?.widthMm,
        heightMm: part.heightMm ?? def?.heightMm,
      };
      return changePanel({ ...s, project }, panelId, (p) => ({ ...p, devices: [...p.devices, instance] }));
    }),

  assignPart: (target, key) =>
    set((s) => {
      const part = findPart(s.project, key);
      const st = { ...s, project: withProjectPart(s.project, key) };
      if (target.kind === 'symbol') {
        const own = s.project.schematicSheets.find((sh) => sh.id === target.sheetId)?.symbols.find((sym) => sym.id === target.id);
        if (!own) return {};
        const tag = own.tag.trim();
        const follows = (sym: SymbolInstance) =>
          sym.id === own.id ||
          (!!tag && sym.tag.trim() === tag && ((!!own.part && sym.part === own.part) || Object.keys(partPatch(part, sym.type)).length > 0));
        const schematicSheets = st.project.schematicSheets.map((sh) =>
          sh.symbols.some(follows) ? { ...sh, symbols: sh.symbols.map((sym) => (follows(sym) ? givePart(sym, part) : sym)) } : sh,
        );
        return { project: { ...st.project, schematicSheets } };
      }
      return changePanel(st, target.panelId, (p) => ({
        ...p,
        devices: p.devices.map((d) => {
          if (d.id !== target.id) return d;
          if (!part) return { ...d, part: undefined };
          const def = DEVICE_BY_TYPE[d.type];
          // A plain device takes the part's kind; ducts, rails and shapes keep theirs.
          const type = def?.resizable ? d.type : partDeviceType(part);
          return {
            ...d,
            type,
            part: part.key,
            name: part.description,
            widthMm: part.widthMm ?? d.widthMm,
            heightMm: part.heightMm ?? d.heightMm,
          };
        }),
      }));
    }),

  moveDevices: (panelId, ids, dxMm, dyMm) =>
    set((s) => {
      if (dxMm === 0 && dyMm === 0) return {};
      return changePanel(s, panelId, (p) => {
        const move = withBoards(p.devices, ids);
        return {
          ...p,
          devices: p.devices.map((d) =>
            move.has(d.id) ? { ...d, xMm: Math.round((d.xMm + dxMm) * 2) / 2, yMm: Math.round((d.yMm + dyMm) * 2) / 2 } : d,
          ),
        };
      });
    }),

  updateDevice: (panelId, id, patch) =>
    set((s) => changePanel(s, panelId, (p) => ({ ...p, devices: p.devices.map((d) => (d.id === id ? { ...d, ...patch } : d)) }))),

  rotateDevices: (panelId, ids) =>
    set((s) => {
      if (!ids.length) return {};
      const turn = new Set(ids);
      return changePanel(s, panelId, (p) => ({
        ...p,
        devices: p.devices.map((d) => (turn.has(d.id) ? { ...d, rotation: (d.rotation + 90) % 360 } : d)),
      }));
    }),

  setOnDoor: (ids, onDoor, follow) =>
    set((s) => {
      const pick = new Set(ids);
      const flagged = s.project.panelSheets.map((p) =>
        p.devices.some((d) => pick.has(d.id))
          ? {
              ...p,
              devices: p.devices.map((d) =>
                pick.has(d.id) ? { ...d, onDoor: (mountOf(d.type) === 'door') === onDoor ? undefined : onDoor } : d,
              ),
            }
          : p,
      );
      const panelSheets = moveToMount(flagged, pick);
      const now = follow ? panelSheets.find((p) => p.devices.some((d) => d.id === ids[0])) : undefined;
      return {
        project: { ...s.project, panelSheets },
        ...(now && now.id !== s.activePanelId ? { activePanelId: now.id } : {}),
      };
    }),

  removeDevices: (panelId, ids) =>
    set((s) => {
      const gone = new Set(ids);
      const panel = s.project.panelSheets.find((p) => p.id === panelId);
      // A part of the wiring diagram deleted on purpose is not created again.
      const ignoredTags = (panel?.devices ?? []).filter((d) => gone.has(d.id) && d.fromSchematic).map((d) => d.tag);
      const changed = changePanel(s, panelId, (p) => ({ ...p, devices: p.devices.filter((d) => !gone.has(d.id)) }));
      if (ignoredTags.length) {
        changed.project = { ...changed.project, layoutIgnore: [...new Set([...(s.project.layoutIgnore ?? []), ...ignoredTags])] };
      }
      return {
        ...changed,
        selection: null,
        selectedIds: [],
      };
    }),

  resizePanel: (panelId, widthMm, heightMm) => set((s) => changePanel(s, panelId, (p) => ({ ...p, widthMm, heightMm }))),
  setPanelSections: (panelId, sections) =>
    set((s) => {
      const panels = s.project.panelSheets;
      const sheet = panels.find((p) => p.id === panelId);
      if (!sheet) return {};
      const plateId = sheet.door ? sheet.ofPanel : sheet.id;
      // the panel and its door are one cabinet: both get the sections
      const ofCabinet = (p: PanelSheet) => p.id === plateId || (p.door && p.ofPanel === plateId) || p.id === sheet.id;
      return {
        project: { ...s.project, panelSheets: panels.map((p) => (ofCabinet(p) ? applySections(p, sections) : p)) },
      };
    }),

  copySelection: () =>
    set((s) => {
      const clip = clipboardFromSelection(s);
      return clip ? { clipboard: clip } : {};
    }),

  paste: (at) => set((s) => (s.clipboard ? pasteClipboard(s, s.clipboard, at) : {})),

  insertMacro: (sheetId, macro, at) =>
    set((s) => {
      if (!macro.symbols.length || !s.project.schematicSheets.some((sh) => sh.id === sheetId)) return {};
      const have = new Set((s.project.partLibrary ?? []).map((p) => p.key));
      const extra = (macro.parts ?? []).filter((p) => !have.has(p.key));
      const base: Store = extra.length ? { ...s, project: { ...s.project, partLibrary: [...(s.project.partLibrary ?? []), ...extra] } } : s;
      const clip: Clipboard = { kind: 'symbols', sourceId: `macro:${macro.id}`, symbols: macro.symbols, wires: macro.wires, blocked: macro.blocked ?? [] };
      const out = pasteSymbols(base, sheetId, clip, at ?? { x: 120, y: 120 });
      return { ...out, activeTab: 'wiring', activeSheetId: sheetId };
    }),

  duplicateSelection: () =>
    set((s) => {
      const clip = clipboardFromSelection(s);
      return clip ? pasteClipboard(s, clip, null) : {};
    }),

  setLayoutSync: (on) => set((s) => ({ project: { ...s.project, layoutSync: on } })),

  restoreLayoutTag: (tag) =>
    set((s) => ({ project: { ...s.project, layoutIgnore: (s.project.layoutIgnore ?? []).filter((t) => t !== tag) } })),

  loadProject: (loaded) => {
    // A file without any page (hand-made / damaged) still opens, with one empty page of each kind.
    const project: Project = {
      ...loaded,
      id: loaded.id || uuid(),
      schematicSheets: loaded.schematicSheets.length
        ? loaded.schematicSheets.map((sh) => ({
            ...sh,
            // Older files: black box members found once by where they were drawn.
            symbols: loaded.boxMembers ? sh.symbols : migrateBoxMembers(sh.symbols),
            wires: applyPotentialNumbers(sh.symbols, sh.wires),
          }))
        : [newSchematicSheet('Trang 1')],
      panelSheets: loaded.panelSheets.length ? loaded.panelSheets : [newPanelSheet('Tủ điện 1')],
      boxMembers: true,
    };
    set({
      project,
      activeSheetId: project.schematicSheets[0].id,
      activePanelId: project.panelSheets[0].id,
      selection: null,
      selectedIds: [],
      pendingWire: null,
    });
  },

  resetProject: () => {
    const project = emptyProject();
    set({
      project,
      activeSheetId: project.schematicSheets[0].id,
      activePanelId: project.panelSheets[0].id,
      selection: null,
      selectedIds: [],
      pendingWire: null,
    });
  },
}));

// Power cables follow the drawing: after every change (new wire, motor kW, breaker rating,
// start mode…) the cable type of each power circuit wire is computed again.
useStore.subscribe((state, prev) => {
  if (state.project === prev.project) return;
  const next = applyPowerCables(state.project);
  if (next !== state.project) useStore.setState({ project: next });
});

// Initialize active ids from the default project.
const init = useStore.getState().project;
useStore.setState({
  activeSheetId: init.schematicSheets[0].id,
  activePanelId: init.panelSheets[0].id,
});

// Wiring diagram → panel layout: every change of the diagram (or of the sync settings)
// adds the parts it is missing to the layout, renames them and refreshes their names.
useStore.subscribe((state, prev) => {
  const p = state.project;
  const q = prev.project;
  if (
    p.schematicSheets === q.schematicSheets &&
    p.layoutSync === q.layoutSync &&
    p.layoutIgnore === q.layoutIgnore &&
    p.partLibrary === q.partLibrary &&
    p.panelSheets.length === q.panelSheets.length
  )
    return;
  const panelId = p.panelSheets.some((x) => x.id === state.activePanelId) ? state.activePanelId : (p.panelSheets[0]?.id ?? '');
  const next = syncLayout(p, p.id === q.id ? q : undefined, panelId);
  if (next !== p) useStore.setState({ project: next });
});
