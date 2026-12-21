import { useState } from 'react';
import { useStore } from '../store';
import { TAG_PRESETS, WIRE_PRESETS, numberingOf, previewName } from '../numbering';

function PatternField({
  title,
  value,
  presets,
  letter,
  onChange,
}: {
  title: string;
  value: string;
  presets: { pattern: string; label: string }[];
  letter: string;
  onChange: (v: string) => void;
}) {
  const preset = presets.find((p) => p.pattern === value);
  const examples = [
    { page: 1, column: 2 },
    { page: 2, column: 5 },
  ].map((c) => `Trang ${c.page}, cột ${c.column}: ${previewName(value, { letter, ...c }).join(', ')}`);
  return (
    <fieldset className="numbering-field">
      <legend>{title}</legend>
      <div className="field">
        <label>Kiểu đánh số</label>
        <select value={preset ? value : ''} onChange={(e) => e.target.value && onChange(e.target.value)}>
          {presets.map((p) => (
            <option key={p.pattern} value={p.pattern}>
              {p.label}
            </option>
          ))}
          <option value="">Tự định nghĩa…</option>
        </select>
      </div>
      <div className="field">
        <label>Mẫu</label>
        <input value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
      </div>
      <div className="numbering-preview">
        {examples.map((ex) => (
          <div key={ex}>{ex}</div>
        ))}
      </div>
    </fieldset>
  );
}

export function NumberingDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project);
  const setNumbering = useStore((s) => s.setNumbering);
  const renumberDevices = useStore((s) => s.renumberDevices);
  const renumberWires = useStore((s) => s.renumberWires);
  const [draft, setDraft] = useState(() => numberingOf(project));
  const [done, setDone] = useState('');

  const valid = draft.tagPattern.trim() !== '' && draft.wirePattern.trim() !== '';

  function save() {
    setNumbering({ tagPattern: draft.tagPattern.trim(), wirePattern: draft.wirePattern.trim(), powerByPhase: draft.powerByPhase, powerByPage: draft.powerByPage });
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h3>Quy tắc đánh số</h3>
        <p className="palette-hint">
          Áp dụng cho thiết bị/dây vẽ mới, khi dán và khi copy trang. Ký hiệu: <code>{'{P}'}</code> chữ mã thiết bị (Q, K,
          F…), <code>{'{S}'}</code> số trang, <code>{'{SS}'}</code> số trang 2 chữ số, <code>{'{C}'}</code> cột khung bản vẽ
          (0–9), <code>{'{N}'}</code> số đếm, <code>{'{NN}'}</code>/<code>{'{NNN}'}</code> số đếm 2/3 chữ số.
        </p>
        <PatternField
          title="Tên thiết bị (tag)"
          value={draft.tagPattern}
          presets={TAG_PRESETS}
          letter="K"
          onChange={(v) => setDraft((d) => ({ ...d, tagPattern: v }))}
        />
        <PatternField
          title="Số dây"
          value={draft.wirePattern}
          presets={WIRE_PRESETS}
          letter=""
          onChange={(v) => setDraft((d) => ({ ...d, wirePattern: v }))}
        />
        <label className="numbering-check" title="Dây mạch động lực động cơ (aptomat → contactor → rơ le nhiệt → động cơ) đánh theo pha, mỗi đoạn giữa hai thiết bị một số">
          <input
            type="checkbox"
            checked={draft.powerByPhase !== false}
            onChange={(e) => setDraft((d) => ({ ...d, powerByPhase: e.target.checked }))}
          />
          Dây động lực đánh theo pha: L1-1, L2-1, L3-1 → L1-2, L2-2, L3-2… (khi đánh số lại dây)
        </label>
        <label className="numbering-check" title="Số dây động lực bắt đầu bằng số trang, mỗi trang đếm lại từ 1">
          <input
            type="checkbox"
            disabled={draft.powerByPhase === false}
            checked={draft.powerByPage !== false}
            onChange={(e) => setDraft((d) => ({ ...d, powerByPage: e.target.checked }))}
          />
          Kèm số trang: trang 3 là 3L1-1, 3L1-2… (mỗi trang đếm lại)
        </label>
        <div className="modal-actions">
          <button
            disabled={!valid}
            title="Lưu quy tắc rồi đặt lại tên mọi thiết bị có mã chữ theo thứ tự trang → cột → trên xuống"
            onClick={() => {
              if (!confirm('Đánh số lại tên TẤT CẢ thiết bị theo quy tắc mới? Thiết bị cùng tên (cuộn hút + tiếp điểm) vẫn giữ chung tên.')) return;
              save();
              renumberDevices();
              setDone('Đã đánh số lại thiết bị.');
            }}
          >
            Đánh số lại thiết bị
          </button>
          <button
            disabled={!valid}
            title="Lưu quy tắc rồi đánh lại số mọi dây theo thứ tự trang → cột → trên xuống"
            onClick={() => {
              if (!confirm('Đánh lại số TẤT CẢ dây theo quy tắc mới?')) return;
              save();
              renumberWires();
              setDone('Đã đánh số lại dây.');
            }}
          >
            Đánh số lại dây
          </button>
          <span className="modal-status">{done}</span>
          <span style={{ flex: 1 }} />
          <button onClick={onClose}>Hủy</button>
          <button
            className="primary"
            disabled={!valid}
            onClick={() => {
              save();
              onClose();
            }}
          >
            Lưu
          </button>
        </div>
      </div>
    </div>
  );
}
