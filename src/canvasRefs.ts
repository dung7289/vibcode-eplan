import type Konva from 'konva';

// Registry of mounted Konva stages, keyed e.g. "wiring:<sheetId>" or "panel:<panelId>",
// so the PDF exporter can grab a snapshot of a sheet after switching to it.
const stageRefs = new Map<string, Konva.Stage>();

export function registerStage(key: string, stage: Konva.Stage | null) {
  if (stage) stageRefs.set(key, stage);
  else stageRefs.delete(key);
}

export function getStage(key: string): Konva.Stage | undefined {
  return stageRefs.get(key);
}
