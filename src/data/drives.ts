import { ABB_SERIES, abbDrive } from './abbParts';
import { FUJI_SERIES, fujiDrive } from './fujiParts';
import { INVT_SERIES, invtDrive } from './invtParts';
import { SCHNEIDER_SERIES, schneiderDrive } from './schneiderParts';

/** What the diagram and the layout need to know of a ready-made drive, of any maker. */
export interface DriveInfo {
  order: string;
  /** Rating written at the power terminals ("7.5kW 18.5A"). */
  spec: string;
  description: string;
  /** Name of the series, and its diagram symbol with the control terminals. */
  name: string;
  control: string;
}

/** The ready-made drive (Fuji, INVT, Schneider, ABB) a part key stands for. */
export function driveInfo(key: string | undefined): DriveInfo | undefined {
  const fuji = fujiDrive(key);
  if (fuji) return { ...pick(fuji), ...series(FUJI_SERIES[fuji.series]) };
  const invt = invtDrive(key);
  if (invt) return { ...pick(invt), ...series(INVT_SERIES[invt.series]) };
  const schneider = schneiderDrive(key);
  if (schneider) return { ...pick(schneider), ...series(SCHNEIDER_SERIES[schneider.series]) };
  const abb = abbDrive(key);
  return abb && { ...pick(abb), ...series(ABB_SERIES[abb.series]) };
}
const pick = ({ order, spec, description }: DriveInfoOf<'order' | 'spec' | 'description'>) => ({ order, spec, description });
const series = ({ name, control }: DriveInfoOf<'name' | 'control'>) => ({ name, control });
type DriveInfoOf<K extends keyof DriveInfo> = Pick<DriveInfo, K>;
