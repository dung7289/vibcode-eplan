import { useState } from 'react';
import { useStore } from '../store';
import { useShallow } from 'zustand/react/shallow';
import { DEVICE_BY_TYPE } from '../data/deviceLibrary';
import { deviceMount } from '../panelArrange';
import { defOf, TERMINAL_CATEGORY } from '../data/symbolLibrary';
import { PX_PER_MM } from './SheetFrame';
import { CrossRefPanel } from './CrossRefPanel';
import { contactKind, freeContactPairs } from '../crossRef';
import type { SymbolInstance } from '../types';
import { netPotentials, wireNets } from '../connections';
import { terminalDevice } from '../blackBox';
import { splitNumbers, terminalsInLine, terminalsOfOneStrip } from '../terminalInsert';
import { PartPicker } from './PartPicker';
import { BoxAddressFields, DevicePointFields, PlcLinkFields } from './PlcPointFields';

/**
 * A size in mm, set when the field is left or Enter is pressed: it snaps to the grid, so
 * setting it on every key would change "6" to "8" before the "2" of "62" is typed.
 */
function MmInput({ label, px, minPx, onSet }: { label: string; px: number; minPx: number; onSet: (px: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const mm = Number(text.replace(',', '.'));
    setText(null);
    if (!Number.isFinite(mm) || text.trim() === '') return;
    const next = Math.max(minPx, Math.round((mm * PX_PER_MM) / 20) * 20);
    if (next !== px) onSet(next);
  };
  return (
    <div className="field">
      <label>{label}</label>
      <input
        inputMode="decimal"
        value={text ?? String(px / PX_PER_MM)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setText(null);
        }}
      />
    </div>
  );
}

/** Usual line names for start points. */
const POTENTIAL_NAMES = ['L', 'N', 'L1', 'L2', 'L3', 'PE', '+24V', '0V'];

export function PropertiesPanel({ sheetId }: { sheetId: string }) {
  const selection = useStore((s) => s.selection);
  const selectedIds = useStore((s) => s.selectedIds);
  const sheet = useStore((s) => s.project.schematicSheets.find((sh) => sh.id === sheetId));
  const updateSymbol = useStore((s) => s.updateSymbol);
  const updateWire = useStore((s) => s.updateWire);
  const removeSymbols = useStore((s) => s.removeSymbols);
  const removeWire = useStore((s) => s.removeWire);
  const copySelection = useStore((s) => s.copySelection);
  const duplicateSelection = useStore((s) => s.duplicateSelection);
  const assignPart = useStore((s) => s.assignPart);

  if (sheet && selectedIds.length > 1) {
    const count = sheet.symbols.filter((s) => selectedIds.includes(s.id)).length;
    const terminals = terminalsOfOneStrip(sheet.symbols, selectedIds);
    return (
      <div className="properties">
        <h3>Đang chọn {count} ký hiệu</h3>
        <p className="palette-hint">
          Kéo một ký hiệu đã chọn để di chuyển cả nhóm. Phím mũi tên dịch theo lưới (Shift = 5 ô).
        </p>
        {terminals.length > 1 && <TerminalNumbersField sheetId={sheetId} label="Số các cầu đấu đang chọn" terminals={terminals} />}
        <div className="field-row">
          <button onClick={copySelection}>Copy</button>
          <button onClick={duplicateSelection}>Nhân bản</button>
          <button className="danger" onClick={() => removeSymbols(sheetId, selectedIds)}>
            Xóa
          </button>
        </div>
      </div>
    );
  }

  if (!selection || !sheet) {
    return (
      <div className="properties">
        <h3>Thuộc tính</h3>
        <p className="palette-hint">Chọn một ký hiệu hoặc dây để chỉnh sửa. Kéo chuột trên vùng trống để quét chọn nhiều.</p>
      </div>
    );
  }

  if (selection.kind === 'symbol') {
    const symbol = sheet.symbols.find((s) => s.id === selection.id);
    if (!symbol) return null;
    const def = defOf(symbol);
    if (!def) return null;
    const device = terminalDevice(sheet.symbols, symbol);
    const row = terminalsInLine(sheet.symbols, symbol, 'row');
    const column = terminalsInLine(sheet.symbols, symbol, 'col');
    return (
      <div className="properties">
        <h3>Thuộc tính ký hiệu</h3>
        <div className="field">
          <label>Loại</label>
          <div>{def.label}</div>
        </div>
        {device ? (
          <p className="palette-hint">
            Cầu đấu của thiết bị {device.tag || '(chưa đặt mã)'}: không cần tên dãy, chỉ cần số cầu đấu (ghi là{' '}
            {device.tag}:{symbol.spec || '…'}).
          </p>
        ) : (
          <div className="field">
            <label>{def.potential ? 'Tên đường dây (cũng là số dây)' : 'Mã hiệu (tag)'}</label>
            <input value={symbol.tag} onChange={(e) => updateSymbol(sheetId, symbol.id, { tag: e.target.value })} />
          </div>
        )}
        {def.potential ? (
          <>
            <div className="potential-names">
              {POTENTIAL_NAMES.map((n) => (
                <button key={n} className={symbol.tag === n ? 'on' : ''} onClick={() => updateSymbol(sheetId, symbol.id, { tag: n })}>
                  {n}
                </button>
              ))}
            </div>
            <p className="palette-hint">
              Mọi dây nối với đường này (qua điểm chia T, góc…) đều mang số "{symbol.tag}". Đặt điểm ngắt cùng tên ở cuối
              đường và điểm bắt đầu cùng tên ở trang khác: hai điểm tự ghi tham chiếu trang.cột cho nhau.
            </p>
          </>
        ) : def.devicePoint ? (
          <DevicePointFields sheet={sheet} symbol={symbol} />
        ) : def.plcPoint ? (
          <PlcLinkFields sheet={sheet} symbol={symbol} io={def.plcPoint} />
        ) : (
          <div className="field">
            <label>{def.category === TERMINAL_CATEGORY ? 'Số cầu đấu' : 'Thông số / công dụng'}</label>
            {def.autoNumberSpec || def.category === TERMINAL_CATEGORY ? (
              <input value={symbol.spec} onChange={(e) => updateSymbol(sheetId, symbol.id, { spec: e.target.value })} />
            ) : (
              <textarea
                rows={Math.max(2, symbol.spec.split('\n').length)}
                value={symbol.spec}
                placeholder={'vd: 220V 5A\nEnter để xuống dòng'}
                title="Nhấn Enter để xuống dòng: mỗi dòng ghi thành một dòng dưới mã thiết bị"
                onChange={(e) => updateSymbol(sheetId, symbol.id, { spec: e.target.value })}
              />
            )}
          </div>
        )}
        {row.length > 1 && <TerminalNumbersField sheetId={sheetId} label="Số cả hàng" terminals={row} current={symbol.id} />}
        {column.length > 1 && <TerminalNumbersField sheetId={sheetId} label="Số cả cột" terminals={column} current={symbol.id} />}
        {def.tagPrefix && !def.devicePoint && !def.plcPoint && !def.potential && (
          <PartPicker type={symbol.type} value={symbol.part} onChange={(key) => assignPart({ kind: 'symbol', sheetId, id: symbol.id }, key)} />
        )}
        {def.tagPrefix && !def.devicePoint && !def.plcPoint && !def.potential && <DoorMountField tag={symbol.tag} />}
        {def.resizable && symbol.part && <BoxAddressFields sheet={sheet} box={symbol} />}
        {def.resizable && (
          <>
            <div className="field-row">
              <MmInput
                key={`w-${symbol.id}`}
                label="Rộng (mm)"
                px={def.width}
                minPx={def.resizable.minWidth}
                onSet={(width) => updateSymbol(sheetId, symbol.id, { width })}
              />
              <MmInput
                key={`h-${symbol.id}`}
                label="Cao (mm)"
                px={def.height}
                minPx={def.resizable.minHeight}
                onSet={(height) => updateSymbol(sheetId, symbol.id, { height })}
              />
            </div>
            <p className="palette-hint">
              Hộp đen ban đầu trống. Kéo "Chân thiết bị" hoặc cầu đấu từ thư viện thả lên cạnh hộp: điểm nối tự lấy tên
              hộp ({symbol.tag}) và tự đánh số chân. Di chuyển / copy / xóa hộp thì các điểm bên trong đi theo. Kéo ô vuông ở
              góc dưới phải để đổi kích thước.
            </p>
          </>
        )}
        {def.pins.some((p) => p.label) && <PinLabelsField key={symbol.id} sheetId={sheetId} symbol={symbol} />}
        <CrossRefPanel sheetId={sheetId} symbol={symbol} />
        <div className="field-row">
          {!def.resizable && (
            <button onClick={() => updateSymbol(sheetId, symbol.id, { rotation: (symbol.rotation + 90) % 360 })}>
              Xoay 90°
            </button>
          )}
          <button onClick={duplicateSelection}>Nhân bản</button>
          <button className="danger" onClick={() => removeSymbols(sheetId, [symbol.id])}>
            Xóa
          </button>
        </div>
      </div>
    );
  }

  const wire = sheet.wires.find((w) => w.id === selection.id);
  if (!wire) return null;
  const nets = wireNets(sheet.symbols, sheet.wires, { throughTerminals: true });
  const lineName = netPotentials(sheet.symbols, sheet.wires, nets).names.get(nets.get(wire.id)!);
  return (
    <div className="properties">
      <h3>Thuộc tính dây</h3>
      <div className="field">
        <label>Số dây</label>
        <input
          value={wire.number}
          readOnly={lineName !== undefined}
          onChange={(e) => updateWire(sheetId, wire.id, { number: e.target.value })}
        />
      </div>
      {lineName !== undefined && (
        <p className="palette-hint">Dây thuộc đường "{lineName}" (theo điểm bắt đầu). Muốn đổi số thì đổi tên điểm bắt đầu.</p>
      )}
      <div className="field">
        <label>Loại cáp</label>
        <input value={wire.cableType} onChange={(e) => updateWire(sheetId, wire.id, { cableType: e.target.value })} />
      </div>
      <div className="field-row">
        <button className="danger" onClick={() => removeWire(sheetId, wire.id)}>
          Xóa dây
        </button>
      </div>
    </div>
  );
}

/**
 * Numbers of several terminals in one field, "1, 2, 3" in the order they stand on the page.
 * Saved on Enter / leaving the field; a number left out keeps that terminal's old one.
 */
function TerminalNumbersField({
  sheetId,
  label,
  terminals,
  current,
}: {
  sheetId: string;
  label: string;
  terminals: SymbolInstance[];
  current?: string;
}) {
  const setTerminalNumbers = useStore((s) => s.setTerminalNumbers);
  const [draft, setDraft] = useState<string | null>(null);
  const shown = terminals.map((t) => t.spec).join(', ');
  const save = () => {
    if (draft === null) return;
    setDraft(null);
    const parts = splitNumbers(draft);
    const numbers: Record<string, string> = {};
    terminals.forEach((t, i) => {
      if (parts[i] && parts[i] !== t.spec) numbers[t.id] = parts[i];
    });
    if (Object.keys(numbers).length) setTerminalNumbers(sheetId, numbers);
  };
  const typed = draft === null ? terminals.length : splitNumbers(draft).length;
  const place = current ? terminals.findIndex((t) => t.id === current) + 1 : 0;
  return (
    <div className="field">
      <label>
        {label} ({terminals.length} cầu đấu)
      </label>
      <input
        value={draft ?? shown}
        title="Theo thứ tự trái sang phải (hàng) hoặc trên xuống dưới (cột), cách nhau dấu phẩy. Enter để ghi, Esc để bỏ"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
      <p className="palette-hint">
        {typed < terminals.length
          ? `Mới có ${typed}/${terminals.length} số: các cầu đấu còn lại giữ số cũ.`
          : typed > terminals.length
            ? `Thừa ${typed - terminals.length} số: chỉ lấy ${terminals.length} số đầu.`
            : `Cách nhau dấu phẩy, Enter để ghi.${place ? ` Cái đang chọn đứng thứ ${place}.` : ''}`}
      </p>
    </div>
  );
}

/** "Mounted on the door" of the layout part with this tag (the wiring diagram's device). */
function DoorMountField({ tag }: { tag: string }) {
  const devices = useStore(
    useShallow((s) =>
      s.project.panelSheets.flatMap((p) => p.devices.filter((d) => d.tag === tag && tag && DEVICE_BY_TYPE[d.type] && !DEVICE_BY_TYPE[d.type].noBom)),
    ),
  );
  const setOnDoor = useStore((s) => s.setOnDoor);
  if (!devices.length) {
    return <p className="palette-hint">Chưa có thiết bị {tag} trên layout tủ (bật "Đồng bộ layout" để tự tạo).</p>;
  }
  const on = devices.every((d) => deviceMount(d) === 'door');
  return (
    <label className="check-row" title="Thiết bị lắp trên cánh cửa tủ: tự sinh trên trang Mặt cửa của layout">
      <input type="checkbox" checked={on} onChange={(e) => setOnDoor(devices.map((d) => d.id), e.target.checked)} /> Lắp trên mặt
      tủ (cửa)
    </label>
  );
}

/**
 * "Số chân": typed freely (a pin may be cleared while typing), saved on Enter / leaving the
 * field; an empty pin goes back to the symbol's own number. A contact of a coil also lists
 * the number pairs its device still has free.
 */
function PinLabelsField({ sheetId, symbol }: { sheetId: string; symbol: SymbolInstance }) {
  const updateSymbol = useStore((s) => s.updateSymbol);
  const sheets = useStore((s) => s.project.schematicSheets);
  const def = defOf(symbol)!;
  const shown = def.pins.map((p, i) => symbol.pinLabels?.[i] || p.label || '').join(',');
  const [draft, setDraft] = useState<string | null>(null);
  const save = (text: string) => {
    setDraft(null);
    const parts = text.split(',').map((t) => t.trim());
    const labels = def.pins.map((p, i) => (parts[i] && parts[i] !== p.label ? parts[i] : ''));
    updateSymbol(sheetId, symbol.id, { pinLabels: labels.some(Boolean) ? labels : undefined });
  };
  const kind = contactKind(symbol.type);
  const current = shown.split(',').slice(0, 2).join('-');
  const free = (kind && kind !== 'main' && symbol.tag.trim() ? freeContactPairs(sheets, symbol.tag, kind, symbol.id) : []).filter(
    (p) => p.join('-') !== current,
  );
  return (
    <div className="field">
      <label>Số chân (cách nhau dấu phẩy)</label>
      <input
        value={draft ?? shown}
        placeholder={def.pins.map((p) => p.label ?? '').join(',')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== null && save(draft)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
      {free.length > 0 && def.pins.length === 2 && (
        <select
          className="pin-pairs"
          value=""
          onChange={(e) => e.target.value && save(e.target.value)}
          title="Các cặp số chân thiết bị này còn chưa dùng"
        >
          <option value="">Đổi sang cặp còn trống… (đang {current})</option>
          {free.map(([a, b]) => (
            <option key={`${a}-${b}`} value={`${a},${b}`}>
              {a}-{b}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
