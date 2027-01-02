import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { useFocus } from '../focus';
import { symbolCentre } from './SearchDialog';
import { DEVICE_BY_TYPE, deviceBox } from '../data/deviceLibrary';
import { cableList, cableTotals, checkProject, LEVEL_LABEL, terminalDiagram, type Issue, type IssueLevel } from '../reports';

/** Jump to a symbol / wire of a schematic page (or a panel) from a report row. */
function useJump() {
  const setActiveSheet = useStore((s) => s.setActiveSheet);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const setActivePanel = useStore((s) => s.setActivePanel);
  const select = useStore((s) => s.select);
  return (t: { sheetId?: string; symbolId?: string; wireId?: string; panelId?: string; deviceId?: string }) => {
    if (t.panelId) {
      setActiveTab('panel');
      setActivePanel(t.panelId);
      if (t.deviceId) {
        select({ kind: 'device', id: t.deviceId });
        const d = useStore.getState().project.panelSheets.find((p) => p.id === t.panelId)?.devices.find((x) => x.id === t.deviceId);
        const def = d && DEVICE_BY_TYPE[d.type];
        if (d && def) {
          const b = deviceBox(d, def);
          useFocus.getState().focus({ page: t.panelId, x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });
        }
      }
      return;
    }
    if (!t.sheetId) return;
    setActiveTab('wiring');
    setActiveSheet(t.sheetId);
    if (t.symbolId) select({ kind: 'symbol', id: t.symbolId });
    else if (t.wireId) select({ kind: 'wire', id: t.wireId });
    // scroll the page to it: the symbol, or the first end of the wire
    const sheet = useStore.getState().project.schematicSheets.find((s) => s.id === t.sheetId);
    const symId = t.symbolId ?? sheet?.wires.find((w) => w.id === t.wireId)?.from.symbolId;
    const sym = sheet?.symbols.find((s) => s.id === symId);
    if (sheet && sym) useFocus.getState().focus({ page: sheet.id, ...symbolCentre(sym) });
  };
}

/** Terminal diagram: one table per strip, both sides of every terminal. */
export function TerminalPanel() {
  const project = useStore((s) => s.project);
  const jump = useJump();
  const strips = useMemo(() => terminalDiagram(project), [project]);
  const [only, setOnly] = useState('');
  const shown = only ? strips.filter((s) => s.tag === only) : strips;

  return (
    <div className="data-table-wrap">
      <div className="io-list-head">
        <h3>Sơ đồ hàng kẹp (terminal diagram)</h3>
        <select value={only} onChange={(e) => setOnly(e.target.value)}>
          <option value="">Tất cả dãy ({strips.length})</option>
          {strips.map((s) => (
            <option key={s.tag} value={s.tag}>
              {s.tag} · {s.rows.length} kẹp
            </option>
          ))}
        </select>
      </div>
      {shown.length === 0 && <p className="muted small">Chưa có cầu đấu nào trên sơ đồ. Đặt ký hiệu "Cầu đấu" (nhóm Cầu đấu) để có bảng này.</p>}
      {shown.map((strip) => (
        <table key={strip.tag} className="data-table report-table">
          <thead>
            <tr>
              <th colSpan={3} className="report-group">Phía trong tủ (đầu trên)</th>
              <th rowSpan={2} className="report-strip">
                {strip.tag}
                <br />
                Số kẹp
              </th>
              <th colSpan={3} className="report-group">Phía ngoài / hiện trường (đầu dưới)</th>
              <th rowSpan={2}>Cầu nối</th>
              <th rowSpan={2}>Loại</th>
              <th rowSpan={2}>Vị trí</th>
            </tr>
            <tr>
              <th>Đấu đến</th>
              <th>Số dây</th>
              <th>Cáp</th>
              <th>Đấu đến</th>
              <th>Số dây</th>
              <th>Cáp</th>
            </tr>
          </thead>
          <tbody>
            {strip.rows.map((r) => (
              <tr key={r.symbolId} onClick={() => jump(r)}>
                <td>{r.inner.targets.join(', ')}</td>
                <td>{r.inner.wireNumbers.join(', ')}</td>
                <td>{r.inner.cables.join(', ')}</td>
                <td className="report-strip">
                  <b>{r.number || '?'}</b>
                </td>
                <td>{r.outer.targets.join(', ')}</td>
                <td>{r.outer.wireNumbers.join(', ')}</td>
                <td>{r.outer.cables.join(', ')}</td>
                <td>{r.bridges.join(', ')}</td>
                <td className="muted">{r.kind}</td>
                <td>{r.place}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

/** Cable list: every multi-core cable (field cables), grouped by its two ends. */
export function CablePanel() {
  const project = useStore((s) => s.project);
  const setCableLength = useStore((s) => s.setCableLength);
  const jump = useJump();
  const rows = useMemo(() => cableList(project), [project]);
  const totals = useMemo(() => cableTotals(rows), [rows]);
  return (
    <div className="data-table-wrap">
      <h3>Danh sách cáp (cable list) · {rows.length} cáp</h3>
      <table className="data-table">
        <thead>
          <tr>
            <th>Mã cáp</th>
            <th>Loại cáp</th>
            <th>Từ</th>
            <th>Đến</th>
            <th>Số lõi dùng</th>
            <th>Số dây</th>
            <th>Lõi đấu</th>
            <th>Trang</th>
            <th title="Chiều dài MỘT sợi cáp, đo tại hiện trường hoặc ước tính, mét. Loại cáp ghi &quot;2 cáp …&quot; hay &quot;2x(…)&quot; thì bảng tổng tự nhân số sợi. Được lưu theo hai đầu cáp + loại cáp.">
              Dài 1 sợi (m)
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} onClick={() => jump(r)}>
              <td>
                <b>{r.tag}</b>
              </td>
              <td>{r.type}</td>
              <td>{r.from}</td>
              <td>{r.to}</td>
              <td>{r.cores}</td>
              <td>{r.wireNumbers.join(', ')}</td>
              <td className="small">{r.conductors.join('; ')}</td>
              <td>{r.pages.join(', ')}</td>
              <td onClick={(e) => e.stopPropagation()}>
                <LengthInput value={r.length} onChange={(m) => setCableLength(r.key, m)} />
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={9} className="empty-row">
                Chưa có cáp nhiều lõi. Cáp là các dây có "Loại cáp" nhiều lõi (vd. 4x2.5mm2, 3x6+1x4mm2): đặt trong danh sách dây hoặc dùng "Tính cáp, đầu cos".
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {totals.length > 0 && (
        <table className="data-table cable-totals">
          <thead>
            <tr>
              <th>Loại cáp</th>
              <th>Số sợi</th>
              <th>Tổng dài (m)</th>
              <th>Chưa nhập dài</th>
            </tr>
          </thead>
          <tbody>
            {totals.map((t) => (
              <tr key={t.type}>
                <td>
                  <b>{t.type}</b>
                </td>
                <td>{t.count}</td>
                <td>{fmtM(t.length)}</td>
                <td className={t.missing ? 'warn-text' : 'muted'}>{t.missing ? `${t.missing} sợi` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Metres with a decimal comma. */
export const fmtM = (m: number) => (Math.round(m * 10) / 10).toLocaleString('vi-VN');

/** Number box saved on blur / Enter (so typing "1," does not get rewritten mid-way). */
function LengthInput({ value, onChange }: { value: number | undefined; onChange: (m: number | undefined) => void }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value ? String(value).replace('.', ',') : '');
  const commit = () => {
    if (text === null) return;
    const n = Number(text.replace(',', '.').trim());
    onChange(Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined);
    setText(null);
  };
  return (
    <input
      className="length-input"
      inputMode="decimal"
      placeholder="—"
      value={shown}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setText(null);
      }}
    />
  );
}

const LEVEL_CLASS: Record<IssueLevel, string> = { error: 'issue-error', warn: 'issue-warn', info: 'issue-info' };

export function useIssues(): Issue[] {
  const project = useStore((s) => s.project);
  return useMemo(() => checkProject(project), [project]);
}

/** Design check: errors, warnings and notes of the whole project; click a row to go there. */
export function CheckPanel() {
  const issues = useIssues();
  const jump = useJump();
  const [level, setLevel] = useState<IssueLevel | ''>('');
  const count = (l: IssueLevel) => issues.filter((i) => i.level === l).length;
  const shown = level ? issues.filter((i) => i.level === level) : issues;
  return (
    <div className="data-table-wrap">
      <div className="io-list-head">
        <h3>Kiểm tra bản vẽ</h3>
        {(['error', 'warn', 'info'] as IssueLevel[]).map((l) => (
          <button key={l} className={`small issue-filter ${LEVEL_CLASS[l]} ${level === l ? 'active' : ''}`} onClick={() => setLevel(level === l ? '' : l)}>
            {LEVEL_LABEL[l]}: {count(l)}
          </button>
        ))}
        <span className="muted small">Bấm vào một dòng để tới chỗ đó trên bản vẽ.</span>
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th style={{ width: 80 }}>Mức</th>
            <th style={{ width: 150 }}>Loại</th>
            <th>Nội dung</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((i, n) => (
            <tr key={n} onClick={() => jump(i)}>
              <td className={LEVEL_CLASS[i.level]}>{LEVEL_LABEL[i.level]}</td>
              <td>{i.rule}</td>
              <td>{i.text}</td>
            </tr>
          ))}
          {issues.length === 0 && (
            <tr>
              <td colSpan={3} className="empty-row">
                ✓ Không phát hiện lỗi nào.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
