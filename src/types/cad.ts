// 2D CAD drawing (panel layout, imported DXF/DWG). Engineering coordinates: Y up, units mm.

export type CadLineType = 'CONTINUOUS' | 'DASHED' | 'CENTER';

export interface CadLayer {
  name: string;
  /** Hex colour "#rrggbb". */
  color: string;
  visible: boolean;
  locked: boolean;
  lineType: CadLineType;
}

export interface CadPoint {
  x: number;
  y: number;
}

interface CadBase {
  id: string;
  layer: string;
  /** Own colour; empty = the layer's (BYLAYER). */
  color?: string;
}

export interface CadLine extends CadBase {
  type: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface CadPolyline extends CadBase {
  type: 'polyline';
  points: CadPoint[];
  closed: boolean;
}

export interface CadCircle extends CadBase {
  type: 'circle';
  cx: number;
  cy: number;
  r: number;
}

export interface CadArc extends CadBase {
  type: 'arc';
  cx: number;
  cy: number;
  r: number;
  /** Degrees, counter-clockwise from +X; the arc runs CCW from start to end. */
  startAngle: number;
  endAngle: number;
}

export interface CadRect extends CadBase {
  type: 'rect';
  /** Corner the rectangle is built from (lower-left when not rotated). */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees CCW around (x, y). */
  rotation?: number;
}

export interface CadText extends CadBase {
  type: 'text';
  /** Left end of the base line. */
  x: number;
  y: number;
  text: string;
  /** Capital height in mm (as AutoCAD). */
  height: number;
  rotation?: number;
}

/** Aligned dimension between two points; offset = distance of the dimension line (+ left of 1→2). */
export interface CadDimension extends CadBase {
  type: 'dimension';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  offset: number;
}

/** Device of the wiring diagram drawn at its real size (mm), linked back to the diagram. */
export interface CadDeviceBlock extends CadBase {
  type: 'device_block';
  /** Diagram symbol that is the device (jump back to it). */
  componentId: string;
  pageId: string;
  deviceTag: string;
  symbolType: string;
  label: string;
  specsText?: string;
  /** Lower-left corner when not rotated. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees CCW around (x, y): 0 / 90 / 180 / 270. */
  rotation: number;
  categoryColor: string;
}

export type CadEntity = CadLine | CadPolyline | CadCircle | CadArc | CadRect | CadText | CadDimension | CadDeviceBlock;

export type CadEntityType = CadEntity['type'];

export interface CadDocument {
  name: string;
  units: 'mm';
  layers: CadLayer[];
  entities: CadEntity[];
  activeLayer: string;
}

export interface CadBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
