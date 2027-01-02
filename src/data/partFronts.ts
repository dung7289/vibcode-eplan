import { paintAbb } from './abbFronts';
import { abbDrive } from './abbParts';
import { paintFuji } from './fujiFronts';
import { fujiDrive } from './fujiParts';
import { paintIdec } from './idecFronts';
import { idecRelay } from './idecParts';
import { paintInvt } from './invtFronts';
import { invtDrive } from './invtParts';
import { lsDevice } from './lsParts';
import { paintLs } from './lsFronts';
import { paintOmron } from './omronFronts';
import { omronSupply } from './omronParts';
import { s7Module } from './s71200Parts';
import { paintS71200 } from './s71200Fronts';
import { paintSchneider } from './schneiderFronts';
import { schneiderDrive } from './schneiderParts';

/** A ready-made front: its true size and how to paint it in mm (texts under `minSize` mm are left out). */
export interface PartFrontDrawing {
  w: number;
  h: number;
  paint: (c: CanvasRenderingContext2D, minSize: number) => void;
}

/** The shaded front that comes with ready-made part `key` (S7-1200 with its doors closed, LS switchgear, drives, relays, power supplies). */
export function partFront(key: string | undefined): PartFrontDrawing | undefined {
  const s7 = s7Module(key);
  if (s7) return { w: s7.w, h: s7.h, paint: (c, minSize) => paintS71200(c, s7, minSize) };
  const ls = lsDevice(key);
  if (ls) return { w: ls.w, h: ls.h, paint: (c, minSize) => paintLs(c, ls, minSize) };
  const fuji = fujiDrive(key);
  if (fuji) return { w: fuji.w, h: fuji.h, paint: (c, minSize) => paintFuji(c, fuji, minSize) };
  const invt = invtDrive(key);
  if (invt) return { w: invt.w, h: invt.h, paint: (c, minSize) => paintInvt(c, invt, minSize) };
  const schneider = schneiderDrive(key);
  if (schneider) return { w: schneider.w, h: schneider.h, paint: (c, minSize) => paintSchneider(c, schneider, minSize) };
  const abb = abbDrive(key);
  if (abb) return { w: abb.w, h: abb.h, paint: (c, minSize) => paintAbb(c, abb, minSize) };
  const omron = omronSupply(key);
  if (omron) return { w: omron.w, h: omron.h, paint: (c, minSize) => paintOmron(c, omron, minSize) };
  const idec = idecRelay(key);
  if (idec) return { w: idec.w, h: idec.h, paint: (c, minSize) => paintIdec(c, idec, minSize) };
  return undefined;
}
