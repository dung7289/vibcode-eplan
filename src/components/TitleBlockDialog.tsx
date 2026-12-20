import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useStore } from '../store';
import {
  AUTO_FIELDS,
  DEFAULT_TEMPLATE_ID,
  LOGO_FIELD,
  cellImage,
  INFO_FIELDS,
  TB_H,
  TB_W,
  cloneTemplate,
  downloadTemplate,
  fieldLabel,
  fillText,
  isBuiltin,
  loadLibrary,
  newCellId,
  projectTemplates,
  readTemplateFile,
  saveLibrary,
  sheetTemplate,
  templateFields,
  titleValues,
} from '../titleBlock';
import type { Revision, TitleBlockCell, TitleBlockTemplate } from '../types';
import { v4 as uuid } from 'uuid';
import { nextRevMark, withRevisions } from '../revisions';

const SNAP = 1;

const snap = (v: number) => Math.round(v / SNAP) * SNAP;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Read-only preview of a title block (new project dialog). */
export function TitleBlockPreview({ tpl, values, k }: { tpl: TitleBlockTemplate; values: Record<string, string>; k: number }) {
  return <Preview k={k} tpl={tpl} values={values} selected={null} editable={false} onSelect={() => {}} onChangeCell={() => {}} />;
}

function Preview({
  k: K,
  tpl,
  values,
  selected,
  editable,
  onSelect,
  onChangeCell,
}: {
  k: number;
  tpl: TitleBlockTemplate;
  values: Record<string, string>;
  selected: string | null;
  editable: boolean;
  onSelect: (id: string | null) => void;
  onChangeCell: (id: string, patch: Partial<TitleBlockCell>) => void;
}) {
  const drag = useRef<{ id: string; mode: 'move' | 'size'; sx: number; sy: number; cell: TitleBlockCell } | null>(null);

  function start(e: ReactPointerEvent, cell: TitleBlockCell, mode: 'move' | 'size') {
    e.stopPropagation();
    onSelect(cell.id);
    if (!editable) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: cell.id, mode, sx: e.clientX, sy: e.clientY, cell };
  }
  function move(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.sx) / K;
    const dy = (e.clientY - d.sy) / K;
    const c = d.cell;
    if (d.mode === 'move') {
      onChangeCell(d.id, { x: clamp(snap(c.x + dx), 0, TB_W - c.w), y: clamp(snap(c.y + dy), 0, TB_H - c.h) });
    } else {
      onChangeCell(d.id, { w: clamp(snap(c.w + dx), 2, TB_W - c.x), h: clamp(snap(c.h + dy), 2, TB_H - c.y) });
    }
  }
  function end() {
    drag.current = null;
  }

  return (
    <div className="tb-preview" style={{ width: TB_W * K, height: TB_H * K }} onPointerDown={() => onSelect(null)}>
      {tpl.cells.map((c) => {
        const caption = c.caption ? fillText(c.caption, values) : '';
        const pic = cellImage(c.image, values);
        return (
          <div
            key={c.id}
            className={`tb-cell${c.border === false ? ' no-border' : ''}${selected === c.id ? ' selected' : ''}${editable ? ' editable' : ''}`}
            style={{ left: c.x * K, top: c.y * K, width: c.w * K, height: c.h * K }}
            onPointerDown={(e) => start(e, c, 'move')}
            onPointerMove={move}
            onPointerUp={end}
          >
            {pic.src && <img src={pic.src} alt="" draggable={false} />}
            {caption && <span className="tb-caption">{caption}</span>}
            <span
              className="tb-text"
              style={{
                fontSize: c.size * K,
                fontWeight: c.bold ? 700 : 400,
                fontStyle: c.italic ? 'italic' : 'normal',
                textDecoration: c.underline ? 'underline' : 'none',
                textAlign: c.align ?? 'center',
                justifyContent: c.align === 'left' ? 'flex-start' : c.align === 'right' ? 'flex-end' : 'center',
                paddingTop: caption ? 7 : 0,
              }}
            >
              {pic.hidesText ? '' : fillText(c.text, values)}
            </span>
            {editable && selected === c.id && (
              <span className="tb-handle" onPointerDown={(e) => start(e, c, 'size')} onPointerMove={move} onPointerUp={end} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function CellEditor({
  cell,
  fields,
  onChange,
  onRemove,
  onDuplicate,
}: {
  cell: TitleBlockCell;
  fields: string[];
  onChange: (patch: Partial<TitleBlockCell>) => void;
  onRemove: () => void;
  onDuplicate: () => void;
}) {
  const imgRef = useRef<HTMLInputElement>(null);
  const num = (key: 'x' | 'y' | 'w' | 'h' | 'size', label: string, step = 1) => (
    <label className="tb-num">
      {label}
      <input type="number" step={step} value={cell[key]} onChange={(e) => onChange({ [key]: Number(e.target.value) || 0 })} />
    </label>
  );
  return (
    <div className="tb-cell-editor">
      <div className="tb-row">
        <label className="tb-grow">
          Nhãn nhỏ (góc trên)
          <input value={cell.caption ?? ''} onChange={(e) => onChange({ caption: e.target.value || undefined })} />
        </label>
        <label className="tb-grow">
          Chèn trường
          <select
            value=""
            onChange={(e) => e.target.value && onChange({ text: `${cell.text}{${e.target.value}}` })}
          >
            <option value="">— chọn để chèn vào nội dung —</option>
            {fields.map((f) => (
              <option key={f} value={f}>
                {fieldLabel(f)} {'{' + f + '}'}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Nội dung (chữ cố định, hoặc trường dạng {'{COMPANY}'}; Enter để xuống dòng)
        <textarea rows={2} value={cell.text} onChange={(e) => onChange({ text: e.target.value })} />
      </label>
      <div className="tb-row">
        {num('x', 'X (mm)')}
        {num('y', 'Y (mm)')}
        {num('w', 'Rộng')}
        {num('h', 'Cao')}
        {num('size', 'Cỡ chữ (mm)', 0.2)}
        <label className="tb-num">
          Căn
          <select value={cell.align ?? 'center'} onChange={(e) => onChange({ align: e.target.value as TitleBlockCell['align'] })}>
            <option value="left">Trái</option>
            <option value="center">Giữa</option>
            <option value="right">Phải</option>
          </select>
        </label>
        <label className="tb-check">
          <input type="checkbox" checked={!!cell.bold} onChange={(e) => onChange({ bold: e.target.checked })} /> Đậm
        </label>
        <label className="tb-check">
          <input type="checkbox" checked={!!cell.italic} onChange={(e) => onChange({ italic: e.target.checked || undefined })} /> Nghiêng
        </label>
        <label className="tb-check">
          <input type="checkbox" checked={!!cell.underline} onChange={(e) => onChange({ underline: e.target.checked || undefined })} /> Gạch chân
        </label>
        <label className="tb-check">
          <input type="checkbox" checked={cell.border !== false} onChange={(e) => onChange({ border: e.target.checked ? undefined : false })} /> Viền
        </label>
      </div>
      <div className="tb-row">
        <button onClick={() => imgRef.current?.click()}>{cell.image ? 'Đổi ảnh' : 'Chèn ảnh (logo, chữ ký)'}</button>
        {cell.image !== `{${LOGO_FIELD}}` && (
          <button title="Ô hiện logo khai báo trong thông tin dự án; chữ của ô hiện khi dự án chưa có logo" onClick={() => onChange({ image: `{${LOGO_FIELD}}` })}>
            Dùng logo của dự án
          </button>
        )}
        {cell.image && <button onClick={() => onChange({ image: undefined })}>Bỏ ảnh</button>}
        <input
          ref={imgRef}
          type="file"
          accept="image/png,image/jpeg,image/svg+xml,image/gif,image/webp"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            if (f.size > 1.5 * 1024 * 1024) {
              alert('Ảnh lớn quá 1,5 MB. Hãy dùng ảnh logo nhỏ hơn.');
              return;
            }
            onChange({ image: await readImage(f) });
          }}
        />
        <span className="tb-spacer" />
        <button onClick={onDuplicate}>Nhân bản ô</button>
        <button className="danger" onClick={onRemove}>
          Xóa ô
        </button>
      </div>
    </div>
  );
}

/** Company logo of the project: shown by every title block cell whose picture is {LOGO}. */
export function LogoField({ value, onChange }: { value: string | undefined; onChange: (v: string | undefined) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <label className="tb-logo">
      Logo công ty
      <span className="tb-logo-row">
        {value ? <img src={value} alt="Logo" /> : <span className="tb-logo-empty">Chưa có logo</span>}
        <button type="button" onClick={() => ref.current?.click()}>
          {value ? 'Đổi logo' : 'Chọn ảnh logo…'}
        </button>
        {value && (
          <button type="button" onClick={() => onChange(undefined)}>
            Bỏ
          </button>
        )}
      </span>
      <input
        ref={ref}
        type="file"
        accept="image/png,image/jpeg,image/svg+xml,image/gif,image/webp"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          if (f.size > 1.5 * 1024 * 1024) {
            alert('Ảnh lớn quá 1,5 MB. Hãy dùng ảnh logo nhỏ hơn.');
            return;
          }
          onChange(await readImage(f));
        }}
      />
    </label>
  );
}

/** Revision history: the newest (last) row fills {REVISION} / {REVISION_DATE} of the title block. */
function RevisionTable({ today }: { today: string }) {
  const project = useStore((s) => s.project);
  const setTitleBlock = useStore((s) => s.setTitleBlock);
  const list = project.revisions ?? [];
  const save = (next: Revision[]) => setTitleBlock(withRevisions(project, next));
  const change = (id: string, patch: Partial<Revision>) => save(list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const add = () => {
    const last = list[list.length - 1];
    const rev = nextRevMark(last?.rev ?? (list.length ? undefined : project.titleInfo?.REVISION || undefined));
    save([...list, { id: uuid(), rev, date: today, desc: list.length ? '' : 'Phát hành lần đầu', by: project.titleInfo?.DESIGNER ?? '' }]);
  };
  return (
    <fieldset className="numbering-field">
      <legend>Lịch sử sửa đổi (revision)</legend>
      <table className="data-table rev-table">
        <thead>
          <tr>
            <th>Lần</th>
            <th>Ngày</th>
            <th>Nội dung sửa đổi</th>
            <th>Người sửa</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.id}>
              <td>
                <input className="rev-mark" value={r.rev} onChange={(e) => change(r.id, { rev: e.target.value })} />
              </td>
              <td>
                <input className="rev-date" value={r.date} onChange={(e) => change(r.id, { date: e.target.value })} />
              </td>
              <td>
                <input className="rev-desc" value={r.desc} onChange={(e) => change(r.id, { desc: e.target.value })} />
              </td>
              <td>
                <input className="rev-by" value={r.by} onChange={(e) => change(r.id, { by: e.target.value })} />
              </td>
              <td>
                <button title="Xoá lần sửa đổi này" onClick={() => save(list.filter((x) => x.id !== r.id))}>
                  ✕
                </button>
              </td>
            </tr>
          ))}
          {list.length === 0 && (
            <tr>
              <td colSpan={5} className="empty-row">
                Chưa có lần sửa đổi nào.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="tb-row">
        <button onClick={add}>+ Thêm lần sửa đổi</button>
      </div>
      <p className="tb-hint">
        Lần sửa đổi cuối cùng tự điền vào ô "Lần sửa đổi" và "Ngày sửa đổi" của khung tên. Cả bảng được in trên trang bìa
        của bộ PDF.
      </p>
    </fieldset>
  );
}

export function TitleBlockDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project);
  const activeSheetId = useStore((s) => s.activeSheetId);
  const setTitleBlock = useStore((s) => s.setTitleBlock);
  const setSheetTitleBlock = useStore((s) => s.setSheetTitleBlock);

  const sheetIndex = Math.max(0, project.schematicSheets.findIndex((sh) => sh.id === activeSheetId));
  const sheet = project.schematicSheets[sheetIndex];
  const templates = projectTemplates(project);
  const [editId, setEditId] = useState(() => sheetTemplate(project, sheet).id);
  const [selected, setSelected] = useState<string | null>(null);
  const [library, setLibrary] = useState(loadLibrary);
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  // Preview scale (px per mm): the title block fills the dialog width.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(2.6);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setK(Math.max(1.2, (el.clientWidth - 4) / TB_W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const tpl = templates.find((t) => t.id === editId) ?? sheetTemplate(project, sheet);
  const builtin = isBuiltin(tpl.id);
  const today = useMemo(() => new Date().toLocaleDateString('vi-VN'), []);
  const values = titleValues(project, sheetIndex, today);
  const info = project.titleInfo ?? {};
  const allFields = [...new Set([...Object.keys(INFO_FIELDS), ...Object.keys(AUTO_FIELDS), ...Object.keys(info)])];
  const tplFields = templateFields(tpl);
  // {SHEET_NO} is made of the drawing prefix and the page number.
  if (tplFields.includes('SHEET_NO')) tplFields.push('DRAWING_NO');
  const usedFields = tplFields.filter((k) => !(k in AUTO_FIELDS) || k === 'DATE');
  const infoKeys = [...new Set([...usedFields, ...Object.keys(INFO_FIELDS)])];
  const cell = tpl.cells.find((c) => c.id === selected) ?? null;
  const ownIds = new Set((project.titleBlocks ?? []).map((t) => t.id));

  function flash(text: string) {
    setMsg(text);
    setTimeout(() => setMsg(''), 3000);
  }

  function saveTemplate(next: TitleBlockTemplate) {
    const own = project.titleBlocks ?? [];
    setTitleBlock({ titleBlocks: own.some((t) => t.id === next.id) ? own.map((t) => (t.id === next.id ? next : t)) : [...own, next] });
  }
  function changeCell(id: string, patch: Partial<TitleBlockCell>) {
    saveTemplate({ ...tpl, cells: tpl.cells.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  }
  /** Add a template to the project and show it on the current page (and project if none). */
  function adopt(next: TitleBlockTemplate) {
    const own = project.titleBlocks ?? [];
    setTitleBlock({ titleBlocks: [...own.filter((t) => t.id !== next.id), next] });
    setEditId(next.id);
    setSelected(null);
  }
  function copyForEdit() {
    const copy = cloneTemplate(tpl, `${tpl.name} (bản sửa)`);
    const own = project.titleBlocks ?? [];
    const usedByProject = sheetTemplate(project, undefined).id === tpl.id;
    setTitleBlock({
      titleBlocks: [...own, copy],
      titleBlockId: usedByProject ? copy.id : project.titleBlockId,
    });
    if (sheet?.titleBlockId === tpl.id) setSheetTitleBlock(sheet.id, copy.id);
    setEditId(copy.id);
    setSelected(null);
  }
  function removeTemplate() {
    if (!confirm(`Xóa mẫu "${tpl.name}" khỏi dự án? Các trang đang dùng sẽ quay về mẫu mặc định.`)) return;
    setTitleBlock({
      titleBlocks: (project.titleBlocks ?? []).filter((t) => t.id !== tpl.id),
      titleBlockId: project.titleBlockId === tpl.id ? undefined : project.titleBlockId,
    });
    for (const sh of project.schematicSheets) if (sh.titleBlockId === tpl.id) setSheetTitleBlock(sh.id, undefined);
    setEditId(templates.find((t) => t.id !== tpl.id)!.id);
    setSelected(null);
  }
  function toLibrary() {
    const next = [...library.filter((t) => t.id !== tpl.id), tpl];
    saveLibrary(next);
    setLibrary(next);
    flash(`Đã lưu "${tpl.name}" vào thư viện: dùng được cho mọi dự án trên máy này.`);
  }

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal title-block-dialog">
        <h3>Khung tên</h3>

        <div className="tb-row">
          <label className="tb-grow">
            Mẫu của cả dự án
            <select
              value={project.titleBlockId ?? DEFAULT_TEMPLATE_ID}
              onChange={(e) => {
                setTitleBlock({ titleBlockId: e.target.value });
                setEditId(e.target.value);
                setSelected(null);
              }}
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="tb-grow">
            Riêng trang đang mở ({sheet?.name})
            <select
              value={sheet?.titleBlockId ?? ''}
              onChange={(e) => {
                setSheetTitleBlock(sheet.id, e.target.value || undefined);
                if (e.target.value) setEditId(e.target.value);
                setSelected(null);
              }}
            >
              <option value="">Theo mẫu của dự án</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <fieldset className="numbering-field">
          <legend>Thông tin điền vào khung tên</legend>
          <div className="tb-info">
            <label>
              {fieldLabel('PROJECT')}
              <input value={project.name} onChange={(e) => useStore.setState({ project: { ...project, name: e.target.value } })} />
            </label>
            <LogoField value={info[LOGO_FIELD]} onChange={(v) => {
              const { [LOGO_FIELD]: _old, ...rest } = info;
              setTitleBlock({ titleInfo: v ? { ...rest, [LOGO_FIELD]: v } : rest });
            }} />
            {infoKeys.filter((k) => k !== LOGO_FIELD).map((k) => (
              <label key={k} className={usedFields.includes(k) ? '' : 'tb-unused'} title={usedFields.includes(k) ? '' : 'Mẫu đang xem không dùng trường này'}>
                {fieldLabel(k)}
                <input
                  value={info[k] ?? ''}
                  placeholder={k === 'DATE' ? today : ''}
                  onChange={(e) => setTitleBlock({ titleInfo: { ...info, [k]: e.target.value } })}
                />
              </label>
            ))}
          </div>
          <p className="tb-hint">Tên trang, số trang, tổng số trang được điền tự động.</p>
        </fieldset>

        <RevisionTable today={today} />

        <fieldset className="numbering-field">
          <legend>Sửa mẫu</legend>
          <div className="tb-row">
            <label className="tb-grow">
              Mẫu đang xem
              <select value={tpl.id} onChange={(e) => { setEditId(e.target.value); setSelected(null); }}>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {isBuiltin(t.id) ? ' (có sẵn)' : ''}
                  </option>
                ))}
              </select>
            </label>
            {!builtin && (
              <label className="tb-grow">
                Tên mẫu
                <input value={tpl.name} onChange={(e) => saveTemplate({ ...tpl, name: e.target.value })} />
              </label>
            )}
          </div>
          <div className="tb-row">
            <button className={builtin ? 'primary' : ''} onClick={copyForEdit}>
              {builtin ? 'Tạo bản sao để sửa' : 'Nhân bản mẫu'}
            </button>
            {!builtin && (
              <button
                onClick={() => {
                  const c: TitleBlockCell = { id: newCellId(), x: 0, y: 0, w: 40, h: 10, text: 'Chữ mới', size: 2.6, align: 'center' };
                  saveTemplate({ ...tpl, cells: [...tpl.cells, c] });
                  setSelected(c.id);
                }}
              >
                + Thêm ô
              </button>
            )}
            <button onClick={toLibrary} title="Lưu mẫu vào thư viện của máy này để dùng cho dự án khác">
              Lưu vào thư viện
            </button>
            <button onClick={() => downloadTemplate(tpl)} title="Tải mẫu về file .json để gửi đồng nghiệp">
              Xuất file mẫu
            </button>
            <button onClick={() => fileRef.current?.click()}>Nhập file mẫu</button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  adopt(await readTemplateFile(f));
                  flash('Đã nhập mẫu vào dự án.');
                } catch (err) {
                  alert(err instanceof Error ? err.message : String(err));
                }
              }}
            />
            {!builtin && ownIds.has(tpl.id) && (
              <button className="danger" onClick={removeTemplate}>
                Xóa mẫu
              </button>
            )}
          </div>
          {builtin && <p className="tb-hint">Mẫu có sẵn không sửa trực tiếp: bấm "Tạo bản sao để sửa", bản sao sẽ được dùng cho dự án.</p>}
          {!builtin && <p className="tb-hint">Bấm chọn một ô để sửa; kéo ô để di chuyển, kéo góc dưới phải để đổi kích thước (bước 1 mm). Khung tên rộng {TB_W} mm, cao {TB_H} mm.</p>}

          <div className="tb-preview-wrap" ref={wrapRef}>
            <Preview k={k} tpl={tpl} values={values} selected={selected} editable={!builtin} onSelect={setSelected} onChangeCell={changeCell} />
          </div>

          {cell && !builtin && (
            <CellEditor
              cell={cell}
              fields={allFields}
              onChange={(patch) => changeCell(cell.id, patch)}
              onRemove={() => {
                saveTemplate({ ...tpl, cells: tpl.cells.filter((c) => c.id !== cell.id) });
                setSelected(null);
              }}
              onDuplicate={() => {
                const c = { ...cell, id: newCellId(), x: clamp(cell.x + 5, 0, TB_W - cell.w), y: clamp(cell.y, 0, TB_H - cell.h) };
                saveTemplate({ ...tpl, cells: [...tpl.cells, c] });
                setSelected(c.id);
              }}
            />
          )}
        </fieldset>

        {library.length > 0 && (
          <fieldset className="numbering-field">
            <legend>Thư viện khung tên (dùng chung mọi dự án trên máy này)</legend>
            <table className="tb-library">
              <tbody>
                {library.map((t) => (
                  <tr key={t.id}>
                    <td>{t.name}</td>
                    <td>{t.cells.length} ô</td>
                    <td>
                      <button
                        onClick={() => {
                          setTitleBlock({ titleBlocks: [...(project.titleBlocks ?? []).filter((x) => x.id !== t.id), t], titleBlockId: t.id });
                          setEditId(t.id);
                          setSelected(null);
                          flash(`Dự án dùng mẫu "${t.name}".`);
                        }}
                      >
                        Dùng cho dự án
                      </button>{' '}
                      <button
                        className="danger"
                        onClick={() => {
                          if (!confirm(`Xóa "${t.name}" khỏi thư viện? (Dự án đang dùng vẫn giữ bản của nó.)`)) return;
                          const next = library.filter((x) => x.id !== t.id);
                          saveLibrary(next);
                          setLibrary(next);
                        }}
                      >
                        Xóa
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </fieldset>
        )}

        <div className="modal-actions">
          {msg && <span className="modal-status">{msg}</span>}
          <span className="tb-spacer" />
          <button className="primary" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
