import { useMemo, useState } from 'react';
import { DEVICE_BY_TYPE, DEVICE_LIBRARY } from '../data/deviceLibrary';
import { useStore } from '../store';
import { isStaged, schematicParts } from '../layoutSync';
import { PartPalette } from './PartPalette';

const CATEGORIES = Array.from(new Set(DEVICE_LIBRARY.map((d) => d.category)));

type Status = 'placed' | 'waiting' | 'deleted' | 'orphan';
const STATUS_LABEL: Record<Status, string> = {
  placed: 'Đã bố trí',
  waiting: 'Chờ bố trí',
  deleted: 'Đã xóa',
  orphan: 'Không còn trên sơ đồ',
};

/** Diagram devices (DT) and where they are in the panel layout: nothing gets forgotten. */
function SchematicDeviceList() {
  const project = useStore((s) => s.project);
  const activePanelId = useStore((s) => s.activePanelId);
  const setActivePanel = useStore((s) => s.setActivePanel);
  const select = useStore((s) => s.select);
  const setLayoutSync = useStore((s) => s.setLayoutSync);
  const restoreLayoutTag = useStore((s) => s.restoreLayoutTag);
  const [open, setOpen] = useState(true);
  const syncOn = project.layoutSync !== false;

  const rows = useMemo(() => {
    const parts = schematicParts(project.schematicSheets);
    const ignored = new Set(project.layoutIgnore ?? []);
    const where = new Map<string, { panelId: string; deviceId: string; staged: boolean }>();
    for (const panel of project.panelSheets) {
      for (const d of panel.devices) {
        const def = DEVICE_BY_TYPE[d.type];
        if (!def || !d.tag || where.has(d.tag)) continue;
        if (!parts.has(d.tag) && !d.fromSchematic) continue;
        where.set(d.tag, { panelId: panel.id, deviceId: d.id, staged: isStaged(d, def, panel) });
      }
    }
    const list: { tag: string; name: string; status: Status; at?: { panelId: string; deviceId: string } }[] = [];
    for (const part of parts.values()) {
      const at = where.get(part.tag);
      const status: Status = at ? (at.staged ? 'waiting' : 'placed') : ignored.has(part.tag) ? 'deleted' : 'waiting';
      list.push({ tag: part.tag, name: part.name, status, at });
    }
    for (const [tag, at] of where) {
      if (!parts.has(tag)) list.push({ tag, name: '', status: 'orphan', at });
    }
    const order: Record<Status, number> = { waiting: 0, orphan: 1, deleted: 2, placed: 3 };
    return list.sort((a, b) => order[a.status] - order[b.status] || a.tag.localeCompare(b.tag, undefined, { numeric: true }));
  }, [project]);

  const placed = rows.filter((r) => r.status === 'placed').length;
  const total = rows.filter((r) => r.status !== 'orphan').length;

  return (
    <div className="palette-group dt-list">
      <div className="palette-group-title dt-head" onClick={() => setOpen(!open)}>
        <span>
          {open ? '▾' : '▸'} Thiết bị từ sơ đồ (DT)
        </span>
        <span className={placed === total ? 'dt-count ok' : 'dt-count'}>
          {placed}/{total}
        </span>
      </div>
      {open && (
        <>
          <label className="dt-sync">
            <input type="checkbox" checked={syncOn} onChange={(e) => setLayoutSync(e.target.checked)} />
            Tự sinh thiết bị khi vẽ sơ đồ mạch
          </label>
          {rows.length === 0 && <p className="palette-hint">Chưa có thiết bị nào trên sơ đồ mạch.</p>}
          {rows.map((r) => (
            <div
              key={r.tag}
              className={`dt-row ${r.status}`}
              title={`${STATUS_LABEL[r.status]}${r.name ? ` · ${r.name}` : ''}`}
              onClick={() => {
                if (!r.at) return;
                if (r.at.panelId !== activePanelId) setActivePanel(r.at.panelId);
                select({ kind: 'device', id: r.at.deviceId });
              }}
            >
              <span className="dt-dot" />
              <b>{r.tag}</b>
              <span className="dt-name">{r.name || STATUS_LABEL[r.status]}</span>
              {r.status === 'deleted' && (
                <button
                  className="small"
                  onClick={(e) => {
                    e.stopPropagation();
                    restoreLayoutTag(r.tag);
                  }}
                >
                  Tạo lại
                </button>
              )}
            </div>
          ))}
          {total > placed && (
            <p className="palette-hint">Thiết bị chờ bố trí nằm bên phải mặt tủ (khung đỏ): kéo vào trong tủ.</p>
          )}
        </>
      )}
    </div>
  );
}

export function DevicePalette() {
  return (
    <div className="palette">
      <h3>Thiết bị</h3>
      <SchematicDeviceList />
      <PartPalette target="panel" />
      {CATEGORIES.map((cat) => (
        <div key={cat} className="palette-group">
          <div className="palette-group-title">{cat}</div>
          {DEVICE_LIBRARY.filter((d) => d.category === cat).map((d) => (
            <div
              key={d.type}
              className="palette-item"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('device-type', d.type);
                e.dataTransfer.effectAllowed = 'copy';
              }}
            >
              {d.label}
              <span className="palette-dim">
                {d.widthMm}×{d.heightMm}mm
              </span>
            </div>
          ))}
        </div>
      ))}
      <p className="palette-hint">
        Kéo thả thiết bị vào mặt tủ. Kích thước theo tỉ lệ mm thực tế. Máng, thanh DIN và hình học: chọn rồi kéo ô vuông góc để đổi kích thước.
      </p>
    </div>
  );
}
