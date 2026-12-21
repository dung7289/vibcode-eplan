import { useMemo, useState } from 'react';
import { newProject } from '../persistence/projectSync';
import { AUTO_FIELDS, BUILTIN_TEMPLATES, LOGO_FIELD, NEW_PROJECT_TEMPLATE_ID, TB_W, fieldLabel, loadLibrary, pageValues, templateFields } from '../titleBlock';
import type { TitleBlockTemplate } from '../types';
import { LogoField, TitleBlockPreview } from './TitleBlockDialog';
import { PROJECT_TEMPLATES, applyProjectTemplate } from '../projectTemplates';

// "Dự án mới": the project's name and the title block information (company, logo,
// customer, people who sign) asked once, before the empty project is made. The company
// part is remembered on this machine for the next project.

const DEFAULTS_KEY = 'vedien.newProjectDefaults';

/** Fields kept for the next new project (same company, same people). */
const REMEMBERED = ['COMPANY', LOGO_FIELD, 'DRAWING_NO', 'DESIGNER', 'CHECKER', 'APPROVER', 'DEPARTMENT', 'MANAGER'];

interface Remembered {
  info: Record<string, string>;
  templateId: string;
}

function loadDefaults(): Remembered {
  try {
    const raw = localStorage.getItem(DEFAULTS_KEY);
    const d = raw ? (JSON.parse(raw) as Remembered) : null;
    if (d && typeof d === 'object') return { info: d.info ?? {}, templateId: d.templateId ?? NEW_PROJECT_TEMPLATE_ID };
  } catch {
    // ignore: start empty
  }
  return { info: {}, templateId: NEW_PROJECT_TEMPLATE_ID };
}

function saveDefaults(d: Remembered) {
  try {
    localStorage.setItem(DEFAULTS_KEY, JSON.stringify(d));
  } catch {
    // Storage full (big logo): the project itself still has it.
  }
}

const TEXT_FIELDS: { key: string; label: string; placeholder?: string }[] = [
  { key: 'CUSTOMER', label: 'Khách hàng / Chủ đầu tư' },
  { key: 'PRODUCT', label: 'Tên sản phẩm', placeholder: 'vd Tủ điều khiển bơm' },
  { key: 'COMPANY', label: 'Tên công ty', placeholder: 'Hiện ở chỗ logo khi chưa có logo' },
  { key: 'DRAWING_NO', label: 'Ký hiệu bản vẽ', placeholder: 'vd +ED → số bản vẽ +ED/1, +ED/2…' },
  { key: 'DESIGNER', label: 'Thiết kế' },
  { key: 'CHECKER', label: 'Kiểm tra' },
  { key: 'APPROVER', label: 'Phê duyệt' },
  { key: 'REVISION', label: 'Lần sửa đổi' },
];

export function NewProjectDialog({ onClose, onDone }: { onClose: () => void; onDone?: () => void }) {
  const [defaults] = useState(loadDefaults);
  const [name, setName] = useState('Dự án mới');
  const [info, setInfo] = useState<Record<string, string>>(() => defaults.info);
  const library = useMemo(loadLibrary, []);
  const templates: TitleBlockTemplate[] = useMemo(
    () => [...BUILTIN_TEMPLATES, ...library.filter((t) => !BUILTIN_TEMPLATES.some((b) => b.id === t.id))],
    [library],
  );
  const [templateId, setTemplateId] = useState(() =>
    templates.some((t) => t.id === defaults.templateId) ? defaults.templateId : NEW_PROJECT_TEMPLATE_ID,
  );
  const [busy, setBusy] = useState(false);
  const [structure, setStructure] = useState('empty');
  const tpl = templates.find((t) => t.id === templateId) ?? templates[0];
  const today = useMemo(() => new Date().toLocaleDateString('vi-VN'), []);
  const values = pageValues(info, name, 'Trang 1', 0, 1, today);
  // Fields only the chosen template uses (vd Hạng mục, Trưởng phòng).
  const extraFields = templateFields(tpl).filter(
    (k) => !(k in AUTO_FIELDS) && k !== LOGO_FIELD && !TEXT_FIELDS.some((f) => f.key === k),
  );

  const set = (k: string, v: string | undefined) => {
    const { [k]: _old, ...rest } = info;
    setInfo(v ? { ...rest, [k]: v } : rest);
  };

  async function create() {
    setBusy(true);
    const titleInfo = Object.fromEntries(Object.entries(info).filter(([, v]) => v.trim()));
    // Library templates are copied into the project so it looks the same on any machine.
    const own = BUILTIN_TEMPLATES.some((b) => b.id === tpl.id) ? undefined : [tpl];
    try {
      await newProject({ name: name.trim() || 'Dự án mới', titleInfo, titleBlockId: tpl.id, titleBlocks: own });
      applyProjectTemplate(structure);
      saveDefaults({ info: Object.fromEntries(REMEMBERED.filter((k) => titleInfo[k]).map((k) => [k, titleInfo[k]])), templateId: tpl.id });
      onDone?.();
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal title-block-dialog new-project-dialog">
        <h3>Tạo dự án mới</h3>
        <p className="tb-hint">Dự án đang mở đã được tự lưu. Các thông tin dưới đây hiện trên khung tên mọi trang, sửa lại được trong "Khung tên".</p>
        <div className="tb-info">
          <label style={{ gridColumn: '1 / -1' }}>
            Tên dự án
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
          </label>
          {TEXT_FIELDS.map((f) => (
            <label key={f.key}>
              {f.label}
              <input value={info[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
            </label>
          ))}
          {extraFields.map((k) => (
            <label key={k}>
              {fieldLabel(k)}
              <input value={info[k] ?? ''} onChange={(e) => set(k, e.target.value)} />
            </label>
          ))}
          <LogoField value={info[LOGO_FIELD]} onChange={(v) => set(LOGO_FIELD, v)} />
          <label title={PROJECT_TEMPLATES.find((t) => t.id === structure)?.note}>
            Dự án mẫu
            <select value={structure} onChange={(e) => setStructure(e.target.value)}>
              {PROJECT_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Mẫu khung tên
            <select value={tpl.id} onChange={(e) => setTemplateId(e.target.value)}>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="tb-preview-wrap">
          <TitleBlockPreview tpl={tpl} values={values} k={720 / TB_W} />
        </div>
        <p className="tb-hint">Công ty, logo, ký hiệu bản vẽ và người ký được nhớ cho lần tạo dự án sau trên máy này.</p>
        <div className="modal-actions">
          <span className="tb-spacer" />
          <button onClick={onClose}>Hủy</button>
          <button className="primary" disabled={busy} onClick={() => void create()}>
            Tạo dự án
          </button>
        </div>
      </div>
    </div>
  );
}
