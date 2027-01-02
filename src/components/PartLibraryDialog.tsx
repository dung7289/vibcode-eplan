import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import type { LibraryPart } from '../types';
import { DEVICE_LIBRARY } from '../data/deviceLibrary';
import { importPartFiles } from '../import/partImport';
import {
  graphicBadge,
  loadGlobalParts,
  mergeParts,
  partDeviceType,
  refreshedPart,
  setGlobalParts,
  useGlobalParts,
  usedPartKeys,
  type PartScope,
} from '../partLibrary';
import { builtinParts } from '../data/builtinParts';
import { PartDxfDialog, graphicLabel, savePartGraphic } from './PartDxfDialog';

const LAYOUT_KINDS = DEVICE_LIBRARY.filter((d) => !d.resizable && !d.noBom);

function size(p: LibraryPart): string {
  if (!p.widthMm && !p.heightMm) return '—';
  return [p.widthMm, p.heightMm, p.depthMm].map((v) => v ?? '?').join('×');
}

/** Manufacturer parts library: project and global, import EPLAN .edz / .xml, copy between them. */
export function PartLibraryDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project);
  const setPartLibrary = useStore((s) => s.setPartLibrary);
  const globalParts = useGlobalParts((s) => s.parts);
  const [scope, setScope] = useState<PartScope | 'builtin'>('project');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dxfFor, setDxfFor] = useState<string | null>(null);

  useEffect(() => {
    void loadGlobalParts();
  }, []);

  const projectParts = useMemo(() => project.partLibrary ?? [], [project.partLibrary]);
  const used = useMemo(() => usedPartKeys(project), [project]);
  /** Ready-made parts are read only: copied into the project to change them. */
  const fixed = scope === 'builtin';
  const list = scope === 'project' ? projectParts : fixed ? builtinParts() : globalParts;
  const save = (scopeOf: PartScope, parts: LibraryPart[]) => (scopeOf === 'project' ? setPartLibrary(parts) : setGlobalParts(parts));

  const q = query.trim().toLowerCase();
  const shown = list.filter(
    (p) => !q || [p.manufacturer, p.orderNr, p.description, p.series, p.typeNr].some((t) => t?.toLowerCase().includes(q)),
  );

  async function onFiles(files: File[]) {
    if (!files.length || scope === 'builtin') return;
    setBusy(true);
    setNote('');
    setErrors([]);
    try {
      const { parts, errors } = await importPartFiles(files);
      setErrors(errors);
      if (parts.length) {
        save(scope, mergeParts(list, parts));
        // Imported again into the global library: the project's copy of the same part follows
        // (newer data: which edge each point is on, PLC kinds).
        const byKey = new Map(parts.map((p) => [p.key, p]));
        if (scope === 'global' && projectParts.some((p) => byKey.has(p.key))) {
          setPartLibrary(projectParts.map((p) => (byKey.has(p.key) ? refreshedPart(p, byKey.get(p.key)!) : p)));
        }
        setNote(
          `Đã nhập ${parts.length} linh kiện vào ${scope === 'project' ? 'thư viện dự án' : 'thư viện chung'}: ${parts
            .map((p) => p.orderNr)
            .join(', ')}`,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  function update(key: string, patch: Partial<LibraryPart>) {
    if (scope === 'builtin') return;
    save(scope, list.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  }

  function remove(p: LibraryPart) {
    if (scope === 'builtin') return;
    if (scope === 'project' && used.has(p.key)) {
      window.alert(`${p.orderNr} đang được dùng trong bản vẽ: bỏ gán mã ở thiết bị trước khi xóa khỏi thư viện dự án.`);
      return;
    }
    if (!window.confirm(`Xóa ${p.manufacturer} ${p.orderNr} khỏi ${scope === 'project' ? 'thư viện dự án' : 'thư viện chung'}?`)) return;
    save(scope, list.filter((x) => x.key !== p.key));
  }

  function openDxf(p: LibraryPart) {
    setDxfFor(p.key);
  }

  function dropGraphic(p: LibraryPart) {
    if (!window.confirm(`Bỏ hình layout của ${p.orderNr} (cả thư viện dự án và thư viện chung)? Thiết bị sẽ vẽ bằng khối chữ nhật.`)) return;
    savePartGraphic(p.key, undefined);
  }

  function copyOver(p: LibraryPart) {
    if (scope === 'project') setGlobalParts(mergeParts(globalParts, [p]));
    else setPartLibrary(mergeParts(projectParts, [p]));
    setNote(`Đã chép ${p.orderNr} sang ${scope === 'project' ? 'thư viện chung' : 'thư viện dự án'}.`);
  }

  return (
    <>
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal part-library">
        <h3>Thư viện linh kiện hãng</h3>
        <p className="part-lib-intro">
          Nhập file EPLAN của hãng (<code>.edz</code> tải từ EPLAN Data Portal, hoặc <code>.xml</code> xuất từ quản lý linh kiện):
          lấy mã đặt hàng, mô tả, kích thước thật và danh sách chân đấu. <b>Thư viện dự án</b> lưu trong file dự án (mang sang máy
          khác vẫn đủ); <b>thư viện chung</b> dùng cho mọi dự án trên máy này. Linh kiện dùng trong bản vẽ tự được chép vào thư
          viện dự án.
        </p>
        <div className="part-lib-tabs" role="tablist">
          <button className={scope === 'project' ? 'active' : ''} onClick={() => setScope('project')}>
            Thư viện dự án ({projectParts.length})
          </button>
          <button className={scope === 'global' ? 'active' : ''} onClick={() => setScope('global')}>
            Thư viện chung máy này ({globalParts.length})
          </button>
          <button className={fixed ? 'active' : ''} onClick={() => setScope('builtin')}>
            Có sẵn trong app ({builtinParts().length})
          </button>
        </div>
        <div className="part-lib-bar">
          {!fixed && (
            <button className="primary" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? 'Đang đọc file…' : `Nhập file .edz / .xml vào ${scope === 'project' ? 'dự án' : 'thư viện chung'}…`}
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".edz,.xml"
            style={{ display: 'none' }}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              void onFiles(files);
            }}
          />
          <input className="part-lib-search" placeholder="Tìm theo hãng, mã, mô tả…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {note && <div className="modal-status">{note}</div>}
        {errors.map((e) => (
          <div key={e} className="part-lib-error">
            ⚠ {e}
          </div>
        ))}
        <div
          className="part-lib-table"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void onFiles(Array.from(e.dataTransfer.files));
          }}
        >
          <table className="data-table">
            <thead>
              <tr>
                <th>Hãng</th>
                <th>Mã đặt hàng</th>
                <th>Mô tả (tên trong BOM)</th>
                <th title="Rộng × cao × sâu (mm)">Kích thước</th>
                <th>Chân</th>
                <th>Chữ DT</th>
                <th>Vẽ trên layout như</th>
                <th title="Hình mặt trước vẽ trên layout tủ: từ bản vẽ DXF của hãng (chuẩn nhất) hoặc từ file EDZ">Hình layout</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.key}>
                  <td>{p.manufacturer}</td>
                  <td>
                    <b>{p.orderNr}</b>
                    {scope === 'project' && used.has(p.key) && <span className="part-used"> · đang dùng</span>}
                    {p.series && <div className="part-dim">{p.series}</div>}
                    {p.datasheet && (
                      <div>
                        <a href={p.datasheet} target="_blank" rel="noreferrer">
                          datasheet
                        </a>
                      </div>
                    )}
                  </td>
                  <td>
                    <input value={p.description} readOnly={fixed} onChange={(e) => update(p.key, { description: e.target.value })} />
                  </td>
                  <td>{size(p)}</td>
                  <td title={p.connections.map((c) => `${c.group ? c.group + ':' : ''}${c.designation}${c.text ? ' ' + c.text : ''}`).join('\n')}>
                    {p.connections.length}
                  </td>
                  <td>
                    <input
                      className="part-letter"
                      value={p.codeLetter ?? ''}
                      maxLength={3}
                      readOnly={fixed}
                      onChange={(e) => update(p.key, { codeLetter: e.target.value.toUpperCase() || undefined })}
                    />
                  </td>
                  <td>
                    <select value={partDeviceType(p)} disabled={fixed} onChange={(e) => update(p.key, { deviceType: e.target.value })}>
                      {LAYOUT_KINDS.map((d) => (
                        <option key={d.type} value={d.type}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="part-graphic-cell" title={graphicLabel(p.graphic)}>
                    <span className={`graphic-badge ${p.graphic?.src ?? ''}`}>{graphicBadge(p.graphic)}</span>
                    {!fixed && (
                      <button className="small" onClick={() => openDxf(p)} title="Lấy hình mặt trước từ bản vẽ DXF của hãng">
                        DXF…
                      </button>
                    )}
                    {!fixed && p.graphic && (
                      <button className="small" onClick={() => dropGraphic(p)} title="Bỏ hình: vẽ bằng khối chữ nhật">
                        ✕
                      </button>
                    )}
                  </td>
                  <td className="part-actions">
                    <button className="small" onClick={() => copyOver(p)} title={scope === 'project' ? 'Chép sang thư viện chung (dùng cho dự án khác)' : 'Chép vào thư viện dự án'}>
                      {scope === 'project' ? '→ Chung' : '→ Dự án'}
                    </button>
                    {!fixed && (
                      <button className="small" onClick={() => remove(p)}>
                        Xóa
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={9} className="empty-row">
                    {list.length ? 'Không có linh kiện khớp.' : 'Chưa có linh kiện. Bấm "Nhập file" hoặc kéo thả file .edz vào đây.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="palette-hint">
          Dùng: kéo linh kiện từ mục <b>Thiết bị hãng</b> ở bảng ký hiệu (sơ đồ mạch: hộp đen đủ chân, tên chức năng) hoặc ở bảng
          thiết bị (layout: đúng kích thước). Hoặc chọn một thiết bị đã vẽ rồi gán mã ở ô <b>Mã vật tư hãng</b>.
        </p>
        <div className="modal-actions">
          <button onClick={onClose}>Đóng</button>
        </div>
      </div>
    </div>
    {dxfFor && <PartDxfDialog partKey={dxfFor} onClose={() => setDxfFor(null)} />}
    </>
  );
}
