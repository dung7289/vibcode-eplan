import * as XLSX from 'xlsx';
import type { Project } from '../types';
import { computeBom } from '../bom';
import { connectionRows } from '../connections';
import { plcAddressRows, STATUS_LABEL } from '../plcList';
import { cableList, cableTotals, checkProject, LEVEL_LABEL, terminalDiagram } from '../reports';
import { accessorySettings, computeAccessories } from '../accessories';
import { computePowerLugs, placesText, terminalText } from '../lugs';
import { estimateSheetRows } from './estimate';

/** Sheet from rows where strings starting with "=" are formulas. */
function sheetWithFormulas(rows: (string | number)[][]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  rows.forEach((row, r) =>
    row.forEach((v, c) => {
      if (typeof v === 'string' && v.startsWith('=')) ws[XLSX.utils.encode_cell({ r, c })] = { t: 'n', f: v.slice(1) };
    }),
  );
  return ws;
}

export function exportProjectToExcel(project: Project): void {
  const wb = XLSX.utils.book_new();

  const wireRows: Record<string, string>[] = [];
  for (const sheet of project.schematicSheets) {
    // Wires through T / angle points: one row per pair of devices they join.
    for (const row of connectionRows(sheet.symbols, sheet.wires)) {
      wireRows.push({
        'Trang': sheet.name,
        'Số dây': row.number,
        'Từ': row.from,
        'Đến': row.to,
        'Loại cáp': row.wire.cableType,
      });
    }
  }
  const wireSheet = XLSX.utils.json_to_sheet(wireRows);
  XLSX.utils.book_append_sheet(wb, wireSheet, 'Wire List');

  const bomRows = computeBom(project).map((r) => ({
    'Loại thiết bị': r.type,
    'Mã hiệu': r.tag,
    'Thông số': r.spec,
    'Hãng': r.manufacturer ?? '',
    'Mã đặt hàng': r.orderNr ?? '',
    'Số lượng': r.qty,
  }));
  const bomSheet = XLSX.utils.json_to_sheet(bomRows);
  XLSX.utils.book_append_sheet(wb, bomSheet, 'BOM');

  // Accessories estimated from the drawing (wires, cables, lugs, labels, DIN end stops).
  const aHeader = ['Vật tư', 'Đơn vị', 'Số lượng', 'Cách tính', 'Ghi chú'];
  const aRows = computeAccessories(project).map((a) => ({ 'Vật tư': a.name, 'Đơn vị': a.unit, 'Số lượng': a.qty, 'Cách tính': a.calc, 'Ghi chú': a.note ?? '' }));
  if (aRows.length) {
    const aSheet = XLSX.utils.json_to_sheet(aRows, { header: aHeader });
    aSheet['!cols'] = [44, 8, 10, 30, 36].map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, aSheet, 'Vật tư phụ');
  }

  // Lugs of the power circuits, then the terminals they were chosen for.
  const sparePct = accessorySettings(project).sparePct;
  const lugs = computePowerLugs(project, sparePct);
  if (lugs.rows.length) {
    const lSheet = XLSX.utils.aoa_to_sheet([
      ['Loại đầu cos', 'Tên', 'Dây (mm²)', 'Cần (cái)', `Đặt mua (+${sparePct}%)`, 'Dùng ở'],
      ...lugs.rows.map((r) => [r.code, r.name, r.mm2, r.qty, r.order, placesText(r)]),
      [],
      ['Thiết bị', 'Mã / thông số', 'Cực đấu', 'Đầu cos', 'Ký hiệu', 'Căn cứ'],
      ...lugs.terminals.map((t) => [t.device + (t.pe ? ' (cực PE)' : ''), t.model, terminalText(t.terminal), t.lugs.join(', '), t.tags.join(', '), (t.terminal.assumed ? 'GIẢ ĐỊNH. ' : '') + t.terminal.source]),
      ...(lugs.warnings.length + lugs.notes.length ? [[], ['Lưu ý'], ...[...lugs.warnings, ...lugs.notes].map((w) => [w])] : []),
    ]);
    lSheet['!cols'] = [20, 50, 26, 16, 18, 60].map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, lSheet, 'Đầu cos');
  }

  // Bill of quantities in the estimate layout: prices to fill in, amounts by formula.
  const eSheet = sheetWithFormulas(estimateSheetRows(project));
  eSheet['!cols'] = [5, 6, 60, 8, 30, 11, 13, 15, 36].map((wch) => ({ wch }));
  eSheet['!merges'] = [XLSX.utils.decode_range('A1:I1'), XLSX.utils.decode_range('A2:I2')];
  XLSX.utils.book_append_sheet(wb, eSheet, 'Tiên lượng');

  // PLC address list (I/Q), in address order.
  const ioRows = plcAddressRows(project).map((r, i) => ({
    'STT': i + 1,
    'Địa chỉ': r.address,
    'Loại': r.io,
    'Card PLC': r.card,
    'Mô tả card': r.cardSpec,
    'Mã đặt hàng': r.orderNr,
    'Cầu đấu': r.terminal,
    'Kênh': r.channel,
    'Chức năng': r.note,
    'Số dây': r.wires.join(', '),
    'Vị trí (trang.cột)': r.refs.filter(Boolean).join(', '),
    'Trạng thái': STATUS_LABEL[r.status],
  }));
  const ioSheet = XLSX.utils.json_to_sheet(ioRows, {
    header: ['STT', 'Địa chỉ', 'Loại', 'Card PLC', 'Mô tả card', 'Mã đặt hàng', 'Cầu đấu', 'Kênh', 'Chức năng', 'Số dây', 'Vị trí (trang.cột)', 'Trạng thái'],
  });
  ioSheet['!cols'] = [5, 10, 6, 10, 34, 22, 10, 10, 30, 14, 16, 14].map((wch) => ({ wch }));
  ioSheet['!autofilter'] = { ref: `A1:L${ioRows.length + 1}` };
  XLSX.utils.book_append_sheet(wb, ioSheet, 'Địa chỉ PLC (I-Q)');

  // Terminal diagram: one block of rows per strip, both sides of each terminal.
  const tHeader = ['Dãy', 'Số kẹp', 'Trong tủ: đấu đến', 'Trong tủ: số dây', 'Trong tủ: cáp', 'Ngoài: đấu đến', 'Ngoài: số dây', 'Ngoài: cáp', 'Cầu nối', 'Loại', 'Vị trí'];
  const tRows = terminalDiagram(project).flatMap((s) =>
    s.rows.map((r) => ({
      'Dãy': s.tag,
      'Số kẹp': r.number,
      'Trong tủ: đấu đến': r.inner.targets.join(', '),
      'Trong tủ: số dây': r.inner.wireNumbers.join(', '),
      'Trong tủ: cáp': r.inner.cables.join(', '),
      'Ngoài: đấu đến': r.outer.targets.join(', '),
      'Ngoài: số dây': r.outer.wireNumbers.join(', '),
      'Ngoài: cáp': r.outer.cables.join(', '),
      'Cầu nối': r.bridges.join(', '),
      'Loại': r.kind,
      'Vị trí': r.place,
    })),
  );
  const tSheet = XLSX.utils.json_to_sheet(tRows, { header: tHeader });
  tSheet['!cols'] = [8, 8, 26, 14, 14, 26, 14, 14, 14, 28, 9].map((wch) => ({ wch }));
  tSheet['!autofilter'] = { ref: `A1:K${tRows.length + 1}` };
  XLSX.utils.book_append_sheet(wb, tSheet, 'Hàng kẹp');

  // Cable list: multi-core cables with the lengths typed in the app (empty = to measure on site).
  const cables = cableList(project);
  const cHeader = ['Mã cáp', 'Loại cáp', 'Từ', 'Đến', 'Số lõi dùng', 'Số dây', 'Lõi đấu', 'Trang', 'Dài 1 sợi (m)'];
  const cRows = cables.map((r) => ({
    'Mã cáp': r.tag,
    'Loại cáp': r.type,
    'Từ': r.from,
    'Đến': r.to,
    'Số lõi dùng': r.cores,
    'Số dây': r.wireNumbers.join(', '),
    'Lõi đấu': r.conductors.join('; '),
    'Trang': r.pages.join(', '),
    'Dài 1 sợi (m)': r.length ?? '',
  }));
  const cSheet = XLSX.utils.json_to_sheet(cRows, { header: cHeader });
  cSheet['!cols'] = [8, 16, 12, 12, 10, 18, 50, 8, 12].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, cSheet, 'Danh sách cáp');

  // Totals per cable type, for ordering.
  const sRows = cableTotals(cables).map((t) => ({
    'Loại cáp': t.type,
    'Số sợi': t.count,
    'Tổng dài (m)': Math.round(t.length * 100) / 100,
    'Số sợi chưa nhập dài': t.missing,
  }));
  if (sRows.length) {
    const sSheet = XLSX.utils.json_to_sheet(sRows, { header: ['Loại cáp', 'Số sợi', 'Tổng dài (m)', 'Số sợi chưa nhập dài'] });
    sSheet['!cols'] = [20, 8, 14, 20].map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, sSheet, 'Tổng hợp cáp');
  }

  // Design check results.
  const kRows = checkProject(project).map((i, n) => ({ 'STT': n + 1, 'Mức': LEVEL_LABEL[i.level], 'Loại': i.rule, 'Nội dung': i.text }));
  const kSheet = XLSX.utils.json_to_sheet(kRows, { header: ['STT', 'Mức', 'Loại', 'Nội dung'] });
  kSheet['!cols'] = [5, 10, 20, 90].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, kSheet, 'Kiểm tra');

  XLSX.writeFile(wb, `${project.name || 'du-an'}.xlsx`);
}
