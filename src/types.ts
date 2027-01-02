import type { CadDocument } from './types/cad';
// Core data model for wiring diagrams and panel layout.

/** Direction a wire leaves a connection point: up, down, left, right. */
export type PinDir = 'U' | 'D' | 'L' | 'R';

export interface Pin {
  id: string;
  /** Position relative to the symbol's own origin (px, at 1x symbol scale). */
  x: number;
  y: number;
  label?: string;
  /** Wire exit direction (unrotated). Default: the nearest edge of the symbol box. */
  dir?: PinDir;
}

export interface SymbolDef {
  type: string;
  label: string;
  /** Category used to group the palette. */
  category: string;
  width: number;
  height: number;
  pins: Pin[];
  /** Konva-renderable shape description, drawn in local coordinates. */
  draw: SymbolShape[];
  /** EPLAN/IEC 81346 letter code: new symbols get tags like "-Q1", "-K2". */
  tagPrefix?: string;
  /** Tag used when there is no prefix (e.g. "L1" for a potential arrow, "-X1" for terminals). */
  defaultTag?: string;
  defaultSpec?: string;
  /** Terminals: each new one gets the next number as its spec (1, 2, 3 ...). */
  autoNumberSpec?: boolean;
  /** Which side of the symbol the tag/spec block is written on. Default: left (EPLAN style). */
  tagSide?: 'left' | 'right' | 'top' | 'bottom';
  /**
   * Potential / interruption point (EPLAN "Unterbrechungsstelle"): its tag (L1, N, -ACL1…)
   * names the line, so every wire of the connection it is on carries that name as its
   * number. `start` begins the line on this page, `end` carries it on to another place.
   */
  potential?: 'start' | 'end';
  /** Draw the spec inside the symbol (PLC address, terminal number) instead of under the tag. */
  specInside?: { x: number; y: number; width: number; align?: 'left' | 'center' | 'right' };
  /**
   * Connection point (angle, T, cross, dot): all its pins are one electrical point, so the
   * wires meeting there form one connection and share one wire number (EPLAN T-node).
   */
  connection?: boolean;
  /**
   * One PLC point (DI, DQ, AI, AQ) drawn on its own: linked to the card point with the same
   * tag and address, whose terminal number, description and function text it shows.
   */
  plcPoint?: PlcIo;
  /**
   * Signal symbol (PLC point, bus port): wires on pin i are numbered after the symbol's
   * spec plus this suffix, e.g. IW64+ / IW64- or RS485+ / RS485-.
   */
  wireSuffix?: string[];
  /** Short glyph shown on the palette tile instead of the label (e.g. "├"). */
  icon?: string;
  /** Kept only so older drawings still open; not offered in the palette. */
  hidden?: boolean;
  /**
   * Black box (EPLAN "Black Box"): an empty frame whose size each instance sets
   * (SymbolInstance.width / height). `shape` draws it for a given size.
   */
  resizable?: {
    minWidth: number;
    minHeight: number;
    shape: (width: number, height: number) => Pick<SymbolDef, 'draw' | 'specInside'>;
  };
  /**
   * Device connection point (EPLAN "Geräteanschlusspunkt"): placed on the edge of a black box
   * it becomes one of that device's connection points and takes the box's tag.
   */
  devicePoint?: boolean;
}

export type SymbolShape =
  | { kind: 'line'; points: number[]; closed?: boolean; dash?: number[]; fill?: boolean }
  | { kind: 'circle'; x: number; y: number; radius: number; fill?: boolean; dash?: number[] }
  | { kind: 'rect'; x: number; y: number; width: number; height: number; fill?: boolean; dash?: number[] }
  | {
      kind: 'text';
      x: number;
      y: number;
      text: string;
      fontSize?: number;
      width?: number;
      align?: 'left' | 'center' | 'right';
      bold?: boolean;
    };

export interface SymbolInstance {
  id: string;
  type: string;
  x: number;
  y: number;
  rotation: number;
  tag: string;
  /** Free-form spec text shown under the tag, e.g. "220V 5A". */
  spec: string;
  /** Per-instance connection point designations overriding the library ones (e.g. 13,14 → 23,24). */
  pinLabels?: string[];
  /** Coil: auxiliary contacts the real device has (overrides the library default), `pairs`: by the maker's numbers. */
  auxContacts?: { no: number; nc: number; pairs?: { no: [string, string][]; nc: [string, string][] } };
  /** Black box: its size in px (multiples of the 20 px grid). */
  width?: number;
  height?: number;
  /** Manufacturer part (LibraryPart.key) this device is: BOM order number, real size in the layout. */
  part?: string;
  /** Device connection point: its function text ("DI a.0", "L+"), written along the point inside the box. */
  funcText?: string;
  /** Device connection point: plug it is on ("X10"), shown in its properties only. */
  plug?: string;
  /** Device connection point of a PLC: address ("I0.0", "Q0.5", "IW64"). */
  address?: string;
  /** Device connection point of a PLC: kind and channel, used to (re)number its address. */
  io?: PlcIo;
  channel?: number;
  /** Device connection point: function text typed by the user ("TỪ XA"), written beside the point. */
  note?: string;
  /**
   * Id of the black box this symbol belongs to: it moves, copies and is renamed with that
   * box. Set when the symbol is placed or dropped into the box, never by moving the box.
   */
  box?: string;
}

export interface WireEndpoint {
  symbolId: string;
  pinId: string;
}

export interface Wire {
  id: string;
  number: string;
  from: WireEndpoint;
  to: WireEndpoint;
  cableType: string;
  color: string;
  /** Created by autoconnect (pins facing each other in line); removed when they no longer line up. */
  auto?: boolean;
  /** Cable type computed from the power circuit (motor kW, breaker, contactor, drive). */
  cableAuto?: boolean;
  /** Cable type typed by the user: power cable sizing leaves it alone. */
  cableManual?: boolean;
}

/** Power cable sizing settings (bảng chọn thiết bị): brand, and start mode per motor id. */
export interface PowerCableSettings {
  brand: 'Schneider' | 'Moeller';
  modes: Record<string, 'direct' | 'yd' | 'vfd' | 'soft'>;
  /** Settings of each supply (by the symbol id of its main breaker, or of one of its feeder breakers). */
  supplies?: Record<string, SupplySettings>;
  /** Highest voltage drop up to the motor (%), default 5. */
  dropLimit?: number;
}

/** A supply of motor feeders: what the drawing does not tell. */
export interface SupplySettings {
  /** Share of the motors running at once, 1 = all. */
  demand?: number;
  /** Other loads on it (A). */
  otherA?: number;
  /** Length of its supply cable (m). */
  lenM?: number;
}

export interface SchematicSheet {
  id: string;
  name: string;
  symbols: SymbolInstance[];
  wires: Wire[];
  /** Pin pairs whose auto wire the user deleted: autoconnect leaves them unconnected. */
  blockedAutoPairs?: string[];
  /** Title block template of this page; empty = the project's. */
  titleBlockId?: string;
  /** Paper size of this page (default A3 landscape). */
  paper?: PaperSetting;
}

export type PaperSize = 'A0' | 'A1' | 'A2' | 'A3' | 'A4';

export interface PaperSetting {
  size: PaperSize;
  orientation: 'landscape' | 'portrait';
}

/** A shape drawn inside a device footprint, in percent of its width/height (0-100). */
export type DeviceShape =
  | { kind: 'rect'; xPct: number; yPct: number; wPct: number; hPct: number; fill?: string; radiusPct?: number }
  | { kind: 'circle'; xPct: number; yPct: number; rPct: number; fill?: string }
  | { kind: 'line'; pointsPct: number[]; closed?: boolean; stroke?: string; fill?: string }
  | { kind: 'text'; xPct: number; yPct: number; text: string; fontSizePct?: number };

export interface DeviceDef {
  type: string;
  label: string;
  category: string;
  /** IEC 81346 letter code used for new tags (Q, K, F…); empty = no tag. */
  tagPrefix?: string;
  /** Real-world footprint in millimeters. */
  widthMm: number;
  heightMm: number;
  color: string;
  /** Detail shapes drawn over the body rect to resemble the real device. */
  draw: DeviceShape[];
  /**
   * Special body drawn from the real size instead of stretched percent shapes:
   * duct (máng điện, slots every 12 mm), rail (DIN rail), or a plain outline shape.
   */
  body?: 'duct' | 'rail' | 'rect' | 'ellipse' | 'line' | 'text';
  /** Width/height set freely per instance (ducts, rails, shapes): a resize handle is shown. */
  resizable?: boolean;
  /** Drawing aid only (shapes): not a part, left out of the BOM. */
  noBom?: boolean;
}

export interface DeviceInstance {
  id: string;
  type: string;
  /** Position in millimeters from the panel's top-left origin. */
  xMm: number;
  yMm: number;
  rotation: number;
  tag: string;
  spec: string;
  /** Real size of this device when it differs from the library footprint (mm). */
  widthMm?: number;
  heightMm?: number;
  /** Device code / type text shown in the BOM ("MCCB 3P 50A 16kA"); empty = library label. */
  name?: string;
  /** Created from the wiring diagram (same tag as the schematic device). */
  fromSchematic?: boolean;
  /** Name / spec typed by hand: the wiring diagram no longer overwrites them. */
  manual?: boolean;
  /** Manufacturer part (LibraryPart.key): order number in the BOM, real size. */
  part?: string;
  /**
   * Mounted on the panel door (front face): true / false chosen by the user,
   * undefined = by its kind (lamps, buttons, switches, meters, HMI go on the door).
   */
  onDoor?: boolean;
  /** Door cut-out typed by the user: "Ø22,5" (round) or "68x68" (rectangle); empty = by its kind. */
  cutout?: string;
}

export interface PanelSheet {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  devices: DeviceInstance[];
  /** Door of a panel (front view): lamps, buttons, meters cut into it; no DIN rails. */
  door?: boolean;
  /** For a door: the panel it closes. */
  ofPanel?: string;
  /** Dimension lines the user placed with the measure tool (mm, panel coordinates). */
  dims?: PanelDim[];
  /**
   * Multi-section cabinet (tủ ghép nhiều khoang): sections side by side from the left, their
   * widths adding up to widthMm. Absent = one cabinet. A door sheet mirrors its panel's.
   */
  sections?: PanelSection[];
}

/** One section of a multi-section cabinet: its own enclosure and door, all of one height. */
export interface PanelSection {
  id: string;
  /** Location name, e.g. "+A1". */
  name: string;
  widthMm: number;
}

/**
 * A measured dimension between points a and b. 'h' = horizontal distance with the dimension
 * line at y = ay + pos; 'v' = vertical distance with the line at x = ax + pos; 'a' = true
 * distance along a→b, the line offset by pos to the left of a→b.
 * aRef / bRef tie a point to a device (or the panel): the dimension follows it when it is moved
 * or resized; ax..by then hold the last known position (used if the device is deleted).
 */
export interface PanelDim {
  id: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  kind: 'h' | 'v' | 'a';
  pos: number;
  aRef?: DimRef;
  bRef?: DimRef;
}

/** Point on a device's box: fx / fy = 0 left/top, 0.5 middle, 1 right/bottom. id 'panel' = the panel. */
export interface DimRef {
  id: string;
  fx: number;
  fy: number;
}

/** One revision of the drawing set. */
export interface Revision {
  id: string;
  /** Revision mark: "A", "B"… or "00", "01"… */
  rev: string;
  date: string;
  desc: string;
  by: string;
}

/** Lugs of the power circuits. */
export interface LugSettings {
  /** Lug of wires up to 6 mm² on small screws (M3-M5): fork, ferrule or ring. */
  small: 'fork' | 'ferrule' | 'ring';
  /** The overload relay plugs straight into the contactor: no wire, no lugs between them. */
  plugRelay: boolean;
  /** Terminals set by hand, by LugTerminalRow.key: "clamp" or "M8". */
  terminals: Record<string, string>;
}

/** How the accessory materials are estimated. */
export interface AccessorySettings {
  /** Average length of one wire inside the panel (m). */
  wireLenM: number;
  /** Spare added to wires, cables, lugs and labels (%). */
  sparePct: number;
}

export interface BomRow {
  id: string;
  tag: string;
  type: string;
  spec: string;
  qty: number;
  /** Unit of qty: "cái", or "thanh" for DIN rails and ducts (2 m bars). */
  unit?: string;
  /** Manufacturer and order number, when the devices are library parts. */
  manufacturer?: string;
  orderNr?: string;
}

/** One connection point of a manufacturer part (EPLAN function template). */
export interface PartConnection {
  /** Connection point designation ("1", "L+", "13"). */
  designation: string;
  /** Function text ("DI a.0", "24V DC"). */
  text?: string;
  /** Plug / terminal row it is on ("X10"). */
  group?: string;
  /** PLC point kind: digital / analog input or output; none = supply, FE… */
  io?: PlcIo;
  /** Channel of its kind on the card: DI a.0 = 0, DI b.0 = 8, AI 1 = 1. */
  channel?: number;
  /** Edge of the real device the point is on (EDZ connection point positions). */
  side?: 'top' | 'bottom';
}

export type PlcIo = 'DI' | 'DQ' | 'AI' | 'AQ';

/**
 * Manufacturer part (EPLAN "Artikel"), imported from an EPLAN Data Portal .edz or a parts
 * .xml: order number, real size, connection points. Kept in the project (travels with it)
 * or in the global library of this computer.
 */
export interface LibraryPart {
  /** EPLAN part number, unique: "SIE.6ES7212-1AE40-0XB0". */
  key: string;
  /** Long name: "Siemens". */
  manufacturer: string;
  /** Short code: "SIE". */
  manufacturerCode?: string;
  /** Order number: "6ES7212-1AE40-0XB0". */
  orderNr: string;
  typeNr?: string;
  /** "CPU 1212C, DC/DC/DC, 8DI/6DO/2AI". */
  description: string;
  /** Product series: "SIMATIC, S7-1200". */
  series?: string;
  widthMm?: number;
  heightMm?: number;
  depthMm?: number;
  /** IEC 81346 letter of new tags (K, Q…). */
  codeLetter?: string;
  /** Layout device kind it is drawn as (plc, mcb…); empty = guessed. */
  deviceType?: string;
  connections: PartConnection[];
  datasheet?: string;
  /** File it came from. */
  source?: string;
  importedAt?: string;
  /** Front view of the real device, drawn in the panel layout instead of the generic shape. */
  graphic?: PartGraphic;
}

/**
 * Front view of a manufacturer part at its real size: millimetres from the top-left corner,
 * y pointing down. From the maker's DXF drawing (the exact one), the EPLAN panel-layout
 * macro in the .edz, or drawn by the app for its ready-made parts (builtin).
 */
export interface PartGraphic {
  /** Size of the view (mm). */
  w: number;
  h: number;
  src: 'dxf' | 'edz' | 'builtin';
  /** File it came from. */
  file?: string;
  /** Polylines: x1, y1, x2, y2 … */
  lines: number[][];
  /** Arcs and circles: cx, cy, r, start, end (degrees, drawn clockwise on screen from start to end). */
  arcs: number[][];
  /** x, y: left end of the base line; h: font size (mm); r: degrees clockwise. Lines split at \n. */
  texts: { x: number; y: number; s: string; h: number; r?: number }[];
}

/**
 * Naming rules (EPLAN "numbering formats"). Placeholders:
 * {P} letter code (Q, K, F…), {S} page number, {SS} page number 2 digits,
 * {C} frame column 0–9, {N} counter, {NN}/{NNN} counter padded to 2/3 digits.
 */
export interface NumberingSettings {
  tagPattern: string;
  wirePattern: string;
  /**
   * Power circuit wires (motor feeders) numbered by phase: L1-1, L2-1, L3-1 between two
   * devices, L1-2, L2-2, L3-2 after the next one… Default on.
   */
  powerByPhase?: boolean;
  /** Power wire numbers start with the page number and restart on every page: 3L1-1, 3L1-2… Default on. */
  powerByPage?: boolean;
}

export interface Project {
  /** Stable id: links the copy saved in the browser with the .json file in the project folder. */
  id?: string;
  /** ISO time of the last change saved (newest copy wins between browser and folder). */
  updatedAt?: string;
  /** Format of the .json file (FORMAT_VERSION); only in saved files, absent in older ones. */
  formatVersion?: number;
  name: string;
  schematicSheets: SchematicSheet[];
  panelSheets: PanelSheet[];
  numbering?: NumberingSettings;
  powerCable?: PowerCableSettings;
  /** Title block templates used by this project (copies, so the drawing looks the same on any machine). */
  titleBlocks?: TitleBlockTemplate[];
  /** Template of every page that does not choose its own. */
  titleBlockId?: string;
  /** Revision history, oldest first; the last one fills {REVISION} and {REVISION_DATE}. */
  revisions?: Revision[];
  /** Values of the title block fields ({COMPANY}, {DESIGNER}…), by field key. */
  titleInfo?: Record<string, string>;
  /** Devices drawn in the wiring diagram appear in the panel layout by themselves (default on). */
  layoutSync?: boolean;
  /** Diagram tags whose layout part was deleted on purpose: not created again. */
  layoutIgnore?: string[];
  /** Project parts library: manufacturer parts used or kept for this project. */
  partLibrary?: LibraryPart[];
  /** Black box members are stored in SymbolInstance.box (older files: found by position once on load). */
  boxMembers?: boolean;
  /** Cable lengths typed in the cable list (m), by CableRow.key (its two ends + cable type). */
  cableLengths?: Record<string, number>;
  /** Accessory estimate settings (wires inside the panel, lugs, labels, DIN end stops). */
  accessories?: AccessorySettings;
  /** Lugs of the power circuits: kind for small screws, terminals set by hand. */
  lugs?: LugSettings;
  /** 2D CAD drawing (cabinet layout, imported DXF/DWG), mm, Y up. */
  cadDocument?: CadDocument;
}

/** One box of a title block. Sizes in mm, from the top-left corner of the title block. */
export interface TitleBlockCell {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Small label in the top-left corner ("Thiết kế", "Dự án"…). */
  caption?: string;
  /** Content; {FIELD} placeholders are replaced ({PROJECT}, {PAGE}, {COMPANY}…). */
  text: string;
  /** Text height in mm. */
  size: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  align?: 'left' | 'center' | 'right';
  /** Draw the box outline (default true). */
  border?: boolean;
  /** Picture (logo, signature) as a data URL, or {LOGO}: the project's logo; fitted into the box. */
  image?: string;
}

export interface TitleBlockTemplate {
  id: string;
  name: string;
  /** Boxes inside the title block area: 410 × 30 mm along the bottom of the A3 frame. */
  cells: TitleBlockCell[];
  /** No line across the whole page above the title block: the boxes sit in a corner. */
  corner?: boolean;
}

export type ActiveTab = 'wiring' | 'panel';
