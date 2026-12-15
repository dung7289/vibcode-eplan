import { useState } from 'react';
import { useStore } from '../store';
import { DEVICE_BY_TYPE, deviceSize } from '../data/deviceLibrary';
import { PartPicker } from './PartPicker';
import { deviceMount } from '../panelArrange';
import { cutoutText, defaultCutout, parseCutout } from '../cutout';
import { useGlobalParts } from '../partLibrary';
import { PartDxfDialog, graphicLabel } from './PartDxfDialog';

/** Bodies drawn as they are (no maker's drawing): ducts, rails, lines, texts. */
const NO_GRAPHIC = new Set(['duct', 'rail', 'line', 'text']);

/** Number input that applies its value on Enter or when it loses focus (not on every keystroke). */
function MmField({ label, value, onCommit }: { label: string; value: number; onCommit: (v: string) => void }) {
  const [text, setText] = useState(String(value));
  return (
    <div className="field">
      <label>{label}</label>
      <input
        type="number"
        min={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text === String(value)) return;
          onCommit(text);
          setText(String(value)); // shown again if the input was rejected; a real change remounts via key
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </div>
  );
}

export function DevicePropertiesPanel({ panelId }: { panelId: string }) {
  const selection = useStore((s) => s.selection);
  const selectedIds = useStore((s) => s.selectedIds);
  const panel = useStore((s) => s.project.panelSheets.find((p) => p.id === panelId));
  const updateDevice = useStore((s) => s.updateDevice);
  const assignPart = useStore((s) => s.assignPart);
  const removeDevices = useStore((s) => s.removeDevices);
  const resizePanel = useStore((s) => s.resizePanel);
  const copySelection = useStore((s) => s.copySelection);
  const duplicateSelection = useStore((s) => s.duplicateSelection);
  const setOnDoor = useStore((s) => s.setOnDoor);
  const projectParts = useStore((s) => s.project.partLibrary);
  const globalParts = useGlobalParts((s) => s.parts);
  const [dxfFor, setDxfFor] = useState<string | null>(null);

  if (!panel) return null;

  if (selectedIds.length > 1) {
    return (
      <div className="properties">
        <h3>Nhiều thiết bị</h3>
        <p className="selection-count">Đã chọn {selectedIds.length} thiết bị.</p>
        <div className="field-row">
          <button onClick={copySelection}>Copy</button>
          <button onClick={duplicateSelection}>Nhân bản</button>
          <button className="danger" onClick={() => removeDevices(panelId, selectedIds)}>
            Xóa
          </button>
        </div>
        <div className="field-row">
          {panel.door ? (
            <button title="Bỏ tích 'Lắp trên mặt tủ': chuyển về khu chờ của tấm lắp" onClick={() => setOnDoor(selectedIds, false)}>
              Đưa về tấm lắp
            </button>
          ) : (
            <button title="Tích 'Lắp trên mặt tủ': chuyển sang khu chờ của mặt cửa" onClick={() => setOnDoor(selectedIds, true)}>
              Đưa lên mặt tủ
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!selection || selection.kind !== 'device') {
    return (
      <div className="properties">
        <h3>Kích thước tủ</h3>
        <div className="field">
          <label>Rộng (mm)</label>
          <input
            type="number"
            value={panel.widthMm}
            onChange={(e) => resizePanel(panelId, Number(e.target.value) || panel.widthMm, panel.heightMm)}
          />
        </div>
        <div className="field">
          <label>Cao (mm)</label>
          <input
            type="number"
            value={panel.heightMm}
            onChange={(e) => resizePanel(panelId, panel.widthMm, Number(e.target.value) || panel.heightMm)}
          />
        </div>
        <p className="palette-hint">
          Chọn một thiết bị trên mặt tủ để sửa mã hiệu, thông số và kích thước. Kéo vùng trống để quét chọn nhiều thiết bị.
        </p>
      </div>
    );
  }

  const device = panel.devices.find((d) => d.id === selection.id);
  if (!device) return null;
  const def = DEVICE_BY_TYPE[device.type];
  const size = deviceSize(device, def);
  const custom = device.widthMm !== undefined || device.heightMm !== undefined;
  const shape = !!def.noBom;
  const rack = def.body === 'duct' || def.body === 'rail';
  const graphic = device.part
    ? (projectParts?.find((p) => p.key === device.part)?.graphic ?? globalParts.find((p) => p.key === device.part)?.graphic)
    : undefined;

  /** Size in mm to store: undefined = library footprint (also for empty/invalid input). */
  const sizeValue = (value: string, libraryValue: number) => {
    const n = Math.round(Number(value));
    if (!value.trim() || !Number.isFinite(n) || n <= 0) return undefined;
    return n === libraryValue ? undefined : n;
  };

  return (
    <div className="properties">
      <h3>Thuộc tính thiết bị</h3>
      <div className="field">
        <label>Loại</label>
        <div>{def.label}</div>
      </div>
      {shape ? (
        def.body === 'text' && (
          <div className="field">
            <label>Nội dung chữ</label>
            <input value={device.spec} onChange={(e) => updateDevice(panelId, device.id, { spec: e.target.value })} />
          </div>
        )
      ) : (
        <>
          {device.fromSchematic && (
            <p className="palette-hint">
              Tạo tự động từ sơ đồ mạch (DT {device.tag}).{' '}
              {device.manual ? (
                <button className="small" onClick={() => updateDevice(panelId, device.id, { manual: undefined })}>
                  Lấy lại theo sơ đồ
                </button>
              ) : (
                'Mã thiết bị và thông số tự cập nhật theo sơ đồ.'
              )}
            </p>
          )}
          {!rack && (
            <div className="field">
              <label>Mã hiệu (DT)</label>
              <input value={device.tag} onChange={(e) => updateDevice(panelId, device.id, { tag: e.target.value })} />
            </div>
          )}
          <PartPicker value={device.part} onChange={(key) => assignPart({ kind: 'device', panelId, id: device.id }, key)} />
          {device.part && !NO_GRAPHIC.has(def.body ?? '') && (
            <div className="field">
              <label>Hình trên layout</label>
              <div className="part-graphic-row">
                <span className={`graphic-badge ${graphic?.src ?? ''}`}>{graphic ? graphic.src.toUpperCase() : 'Khối'}</span>
                <span className="part-dim" title={graphicLabel(graphic)}>
                  {graphicLabel(graphic)}
                </span>
                <button className="small" onClick={() => setDxfFor(device.part!)} title="Lấy hình mặt trước từ bản vẽ DXF của hãng">
                  Gán file DXF…
                </button>
              </div>
            </div>
          )}
          {dxfFor && <PartDxfDialog partKey={dxfFor} onClose={() => setDxfFor(null)} />}
          <div className="field">
            <label>Loại / mã thiết bị (BOM)</label>
            <input
              value={device.name ?? ''}
              placeholder={rack ? def.label : 'vd: MCCB 3P 50A 16kA'}
              onChange={(e) => updateDevice(panelId, device.id, { name: e.target.value, manual: device.fromSchematic ? true : undefined })}
            />
          </div>
          <div className="field">
            <label>Thông số</label>
            <input
              value={device.spec}
              placeholder={rack ? 'vd: 40x60 răng lược' : 'vd: 50A, 16kA'}
              onChange={(e) => updateDevice(panelId, device.id, { spec: e.target.value, manual: device.fromSchematic ? true : undefined })}
            />
          </div>
        </>
      )}
      {!shape && !rack && (
        <label className="check-row" title="Thiết bị lắp trên cánh cửa tủ: tự sinh trên trang Mặt cửa (khoét lỗ)">
          <input
            type="checkbox"
            checked={deviceMount(device) === 'door'}
            onChange={(e) => setOnDoor([device.id], e.target.checked, true)}
          />{' '}
          Lắp trên mặt tủ (cửa)
        </label>
      )}
      {!shape && !rack && deviceMount(device) === 'door' && (
        <div className="field">
          <label>Lỗ khoét trên cửa</label>
          <input
            value={device.cutout ?? ''}
            placeholder={`${cutoutText(defaultCutout(device))} (mặc định)`}
            title="Ø22,5 = lỗ tròn; 68x68 = lỗ chữ nhật. Để trống = theo loại thiết bị."
            style={device.cutout && !parseCutout(device.cutout) ? { borderColor: '#dc2626' } : undefined}
            onChange={(e) => updateDevice(panelId, device.id, { cutout: e.target.value || undefined })}
          />
        </div>
      )}
      <div className="size-row">
        <MmField
          key={`w-${device.id}-${size.widthMm}`}
          label="Rộng (mm)"
          value={size.widthMm}
          onCommit={(v) => updateDevice(panelId, device.id, { widthMm: sizeValue(v, def.widthMm) })}
        />
        <MmField
          key={`h-${device.id}-${size.heightMm}`}
          label="Cao (mm)"
          value={size.heightMm}
          onCommit={(v) => updateDevice(panelId, device.id, { heightMm: sizeValue(v, def.heightMm) })}
        />
      </div>
      <p className="palette-hint">
        {def.resizable ? 'Kéo ô vuông góc dưới-phải để đổi kích thước. ' : ''}Mặc định thư viện: {def.widthMm}×{def.heightMm} mm.{' '}
        {custom && (
          <button className="small" onClick={() => updateDevice(panelId, device.id, { widthMm: undefined, heightMm: undefined })}>
            Về mặc định
          </button>
        )}
      </p>
      <div className="field-row">
        <button onClick={() => updateDevice(panelId, device.id, { rotation: (device.rotation + 90) % 360 })}>
          Xoay 90°
        </button>
        <button title="Ctrl+D" onClick={duplicateSelection}>
          Nhân bản
        </button>
        <button className="danger" onClick={() => removeDevices(panelId, [device.id])}>
          Xóa
        </button>
      </div>
    </div>
  );
}
