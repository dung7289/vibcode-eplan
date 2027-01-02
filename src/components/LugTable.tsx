import { useMemo } from 'react';
import { useStore } from '../store';
import { accessorySettings } from '../accessories';
import { TERMINAL_CHOICES, computePowerLugs, lugSettings, placesText, terminalText } from '../lugs';
import type { LugSettings } from '../types';

const choiceText = (c: string) => (c === 'clamp' ? 'Cực kẹp' : `Vít ${c.replace('.', ',')}`);

/** Lugs of the power circuits: how many of each, and the terminals they were chosen for. */
export function LugTable() {
  const project = useStore((s) => s.project);
  const setLugs = useStore((s) => s.setLugs);
  const setAccessories = useStore((s) => s.setAccessories);
  const settings = lugSettings(project);
  const { sparePct } = accessorySettings(project);
  const lugs = useMemo(() => computePowerLugs(project, sparePct), [project, sparePct]);

  function setTerminal(key: string, value: string) {
    const terminals = { ...settings.terminals };
    if (value) terminals[key] = value;
    else delete terminals[key];
    setLugs({ terminals });
  }

  return (
    <>
      <p className="palette-hint">
        Mỗi đầu dây động lực là một đầu cos. Loại cos chọn theo <b>cỡ dây</b> (thẻ Cáp) và <b>cực đấu</b> của thiết bị: cực kẹp dùng cos
        pin rỗng; cực bắt vít dùng cos lỗ đúng cỡ vít (dây trên 6 mm² là cos bít đồng SC). Dòng ghi <b>giả định</b> là chưa có số liệu
        của hãng, hãy đối chiếu thiết bị thật và chọn lại ở cột Cực đấu.
      </p>
      <div className="field-row lug-settings">
        <label>
          Dây đến 6 mm² ở cực vít{' '}
          <select value={settings.small} onChange={(e) => setLugs({ small: e.target.value as LugSettings['small'] })}>
            <option value="fork">Cos chữ Y (SV)</option>
            <option value="ring">Cos tròn (RV)</option>
            <option value="ferrule">Cos pin rỗng</option>
          </select>
        </label>
        <label title="Chân rơ le nhiệt cắm vào khởi, không có dây giữa hai thiết bị. Bỏ tích nếu rơ le lắp rời.">
          <input type="checkbox" checked={settings.plugRelay} onChange={(e) => setLugs({ plugRelay: e.target.checked })} /> Rơ le nhiệt cắm
          thẳng vào khởi{lugs.plugged > 0 && ` (bỏ ${lugs.plugged} dây)`}
        </label>
        <label>
          Dự phòng{' '}
          <input type="number" min={0} max={100} value={sparePct} onChange={(e) => setAccessories({ sparePct: Math.max(0, Number(e.target.value) || 0) })} /> %
        </label>
      </div>
      <div className="power-cable-table">
        <table className="data-table">
          <thead>
            <tr>
              <th>Loại</th>
              <th>Tên</th>
              <th>Cần (cái)</th>
              <th>Đặt mua</th>
              <th>Dùng ở (số đầu)</th>
            </tr>
          </thead>
          <tbody>
            {lugs.rows.map((r) => (
              <tr key={r.code}>
                <td>
                  <b>{r.code}</b>
                </td>
                <td>{r.name}</td>
                <td>{r.qty}</td>
                <td>
                  <b>{r.order}</b>
                </td>
                <td className="small">{placesText(r)}</td>
              </tr>
            ))}
            {lugs.rows.length === 0 && (
              <tr>
                <td colSpan={5} className="empty-row">
                  Chưa có mạch động lực nào được tính cáp. Nối dây từ át → khởi → động cơ 3 pha trước.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {[...lugs.warnings, ...lugs.notes].map((w) => (
          <div key={w} className="power-cable-warn small">
            ⚠ {w}
          </div>
        ))}
        {lugs.terminals.length > 0 && (
          <>
            <h4>Cực đấu của thiết bị</h4>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Thiết bị</th>
                  <th>Mã / thông số</th>
                  <th>Ký hiệu</th>
                  <th>Cực đấu</th>
                  <th>Đầu cos</th>
                  <th>Căn cứ</th>
                </tr>
              </thead>
              <tbody>
                {lugs.terminals.map((t) => (
                  <tr key={t.key}>
                    <td>
                      {t.device}
                      {t.pe && ' (cực PE)'}
                    </td>
                    <td>{t.model || '—'}</td>
                    <td className="small">{t.tags.join(', ')}</td>
                    <td>
                      <select value={settings.terminals[t.key] ?? ''} onChange={(e) => setTerminal(t.key, e.target.value)}>
                        <option value="">{t.manual ? 'Tự chọn lại' : terminalText(t.terminal)}</option>
                        {TERMINAL_CHOICES.map((c) => (
                          <option key={c} value={c}>
                            {choiceText(c)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>{t.lugs.join(', ')}</td>
                    <td className="small">
                      {t.terminal.assumed && <span className="lug-assumed">Giả định. </span>}
                      {t.terminal.source}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </>
  );
}
