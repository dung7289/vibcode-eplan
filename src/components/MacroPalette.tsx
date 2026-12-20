import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store';
import { BUILTIN_MACROS, macroFromSelection, macrosFromFile, macrosToFile, useMacros, type CircuitMacro } from '../macros';
import { downloadText } from '../persistence/projectFile';

function startDrag(e: React.DragEvent, m: CircuitMacro) {
  e.dataTransfer.setData('macro-id', m.id);
  e.dataTransfer.effectAllowed = 'copy';
}

/** "Mạch mẫu" group at the top of the symbol palette: drag onto the page, or click to place. */
export function MacroPalette({ filter }: { filter: string }) {
  const own = useMacros((s) => s.macros);
  const [open, setOpen] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const q = filter.trim().toLowerCase();
  const show = (m: CircuitMacro) => !q || m.name.toLowerCase().includes(q) || 'mạch mẫu'.includes(q);
  const builtins = BUILTIN_MACROS.filter(show);
  const mine = own.filter(show);
  if (q && !builtins.length && !mine.length) return null;

  const place = (m: CircuitMacro) => {
    const s = useStore.getState();
    const sheetId = s.project.schematicSheets.some((sh) => sh.id === s.activeSheetId) ? s.activeSheetId : s.project.schematicSheets[0]?.id;
    if (sheetId) s.insertMacro(sheetId, m);
  };

  const row = (m: CircuitMacro) => (
    <div
      key={m.id}
      className="palette-item macro-item"
      draggable
      onDragStart={(e) => startDrag(e, m)}
      title={`${m.note ?? m.name}\n${m.symbols.length} ký hiệu · ${m.wires.length} dây. Kéo vào bản vẽ, hoặc bấm "Đặt".`}
    >
      <span className="macro-name">{m.name}</span>
      <button className="macro-btn" onClick={() => place(m)} title="Đặt vào góc trên bên trái trang đang mở">
        Đặt
      </button>
      {!m.builtin && (
        <>
          <button
            className="macro-btn"
            title="Đổi tên"
            onClick={() => {
              const name = window.prompt('Tên mạch mẫu', m.name)?.trim();
              if (name) useMacros.getState().rename(m.id, name);
            }}
          >
            ✎
          </button>
          <button
            className="macro-btn"
            title="Xóa khỏi thư viện trên máy này"
            onClick={() => window.confirm(`Xóa mạch mẫu "${m.name}" khỏi thư viện?`) && useMacros.getState().remove(m.id)}
          >
            ✕
          </button>
        </>
      )}
    </div>
  );

  return (
    <div className="palette-group">
      <div className="palette-group-title macro-title" onClick={() => setOpen(!open)}>
        {open ? '▾' : '▸'} Mạch mẫu
      </div>
      {open && (
        <>
          {builtins.map(row)}
          {mine.length > 0 && <div className="macro-sub">Của tôi</div>}
          {mine.map(row)}
          {!own.length && !q && <p className="palette-hint">Chọn một cụm ký hiệu trên bản vẽ, bấm "Lưu mạch mẫu" để dùng lại ở dự án khác.</p>}
          <div className="macro-actions">
            <button
              disabled={!own.length}
              title="Lưu các mạch mẫu của tôi ra file để chép sang máy khác"
              onClick={() => downloadText(macrosToFile(own), 'mach-mau.json', 'application/json')}
            >
              Xuất file
            </button>
            <button title="Thêm mạch mẫu từ file (mach-mau.json)" onClick={() => fileRef.current?.click()}>
              Nhập file
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  const n = useMacros.getState().importAll(macrosFromFile(await file.text()));
                  window.alert(`Đã thêm ${n} mạch mẫu.`);
                } catch (err) {
                  window.alert(`Không đọc được file: ${err instanceof Error ? err.message : String(err)}`);
                }
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}

/** "Lưu mạch mẫu": name the selected circuit and keep it in the library of this computer. */
export function SaveMacroDialog({ sheetId, ids, onClose }: { sheetId: string; ids: string[]; onClose: () => void }) {
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const project = useStore((s) => s.project);
  const preview = macroFromSelection(project, sheetId, ids, name);
  const save = () => {
    if (!preview || !name.trim()) return;
    useMacros.getState().add({ ...preview, name: name.trim(), note: note.trim() || undefined });
    onClose();
  };
  return createPortal(
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal macro-dialog" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <h3>Lưu mạch mẫu</h3>
        <p className="tb-hint">
          {preview ? `${preview.symbols.length} ký hiệu, ${preview.wires.length} dây.` : 'Chưa chọn ký hiệu nào.'} Mạch được lưu trên máy này và
          dùng được ở mọi dự án (nhóm "Mạch mẫu" bên trái). Khi đặt, tên thiết bị và số dây được đánh lại theo quy tắc.
        </p>
        <label>
          Tên mạch
          <input autoFocus value={name} placeholder="vd Khởi động sao - tam giác 15kW" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </label>
        <label>
          Ghi chú
          <input value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </label>
        <div className="modal-actions">
          <button onClick={onClose}>Hủy</button>
          <button className="primary" disabled={!preview || !name.trim()} onClick={save}>
            Lưu
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
