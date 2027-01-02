import { useMemo, useState } from 'react';
import { useStore } from '../store';
import type { Brand } from '../data/motorTables';
import { LugTable } from './LugTable';
import { START_MODE_LABEL, autoStartMode, powerCableSettings, sizeProject, type PowerCircuit, type StartMode } from '../powerCable';

const ROLE_LABEL = { breaker: 'Át', contactor: 'Khởi', thermal: 'RLN', vfd: 'Biến tần', soft: 'KĐ mềm' } as const;

/** Power cable sizing: settings and results. The cables themselves fill the wire list automatically. */
export function PowerCableDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project);
  const setPowerCable = useStore((s) => s.setPowerCable);
  const clearManualCables = useStore((s) => s.clearManualCables);
  const [tab, setTab] = useState<'cable' | 'lug'>('cable');
  const settings = powerCableSettings(project);
  const rows = useMemo(() => sizeProject(project), [project]);
  const manual = project.schematicSheets.reduce((n, sh) => n + sh.wires.filter((w) => w.cableManual).length, 0);

  function setMode(c: PowerCircuit, mode: StartMode) {
    const modes = { ...settings.modes };
    if (mode === autoStartMode(c)) delete modes[c.motor.id];
    else modes[c.motor.id] = mode;
    setPowerCable({ ...settings, modes });
  }

  function show(c: PowerCircuit) {
    const st = useStore.getState();
    st.setActiveTab('wiring');
    st.setActiveSheet(c.sheetId);
    st.select({ kind: 'symbol', id: c.motor.id });
    onClose();
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal power-cable">
        <h3>Cáp và đầu cos động lực (tự tính)</h3>
        <div className="power-cable-tabs">
          <button className={tab === 'cable' ? 'active' : ''} onClick={() => setTab('cable')}>
            Cáp
          </button>
          <button className={tab === 'lug' ? 'active' : ''} onClick={() => setTab('lug')}>
            Đầu cos
          </button>
        </div>
        {tab === 'lug' && <LugTable />}
        {tab === 'cable' && (
          <>
            <p className="palette-hint">
              Cột <b>Loại cáp</b> trong danh sách dây tự điền và tự cập nhật khi bạn vẽ / sửa thông số. Phần mềm dò mạch từ mỗi động cơ
              3 pha ngược lên qua rơ le nhiệt, khởi, biến tần / khởi động mềm, cầu đấu đến át cấp cho nó; tra bảng chọn thiết bị (PKT
              29/11/2012) theo công suất động cơ (<code>7.5kW</code>), biến tần (<code>7.5kW</code>), dòng át (<code>MCCB 3P 50A</code>),
              khởi (<code>LC1D18</code> / <code>18A</code>), rơ le nhiệt (<code>9-13A</code>) — lấy cỡ cáp <b>lớn nhất</b>. Dây nối vào
              động cơ ghi cáp nhiều lõi, dây trong tủ ghi 1 lõi pha. Cáp bạn gõ tay được giữ nguyên; xóa trống ô để tự tính lại.
            </p>
            <div className="field-row">
              <label>
                Hãng thiết bị{' '}
                <select value={settings.brand} onChange={(e) => setPowerCable({ ...settings, brand: e.target.value as Brand })}>
                  <option>Schneider</option>
                  <option>Moeller</option>
                </select>
              </label>
            </div>
            <div className="power-cable-table">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Động cơ</th>
                    <th>Khởi động</th>
                    <th>Thiết bị trong mạch</th>
                    <th>Tính theo</th>
                    <th>Cáp đến động cơ</th>
                    <th>Dây trong tủ</th>
                    <th>Theo bảng (công suất động cơ)</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ c, mode, r }) => (
                    <tr key={c.motor.id}>
                      <td>
                        <a href="#" onClick={(e) => (e.preventDefault(), show(c))} title="Xem trên bản vẽ">
                          <b>{c.motor.tag || '(chưa tên)'}</b>
                        </a>{' '}
                        {c.motor.spec}
                        <div className="muted small">{c.sheetName}</div>
                      </td>
                      <td>
                        <select value={mode} onChange={(e) => setMode(c, e.target.value as StartMode)}>
                          {(Object.keys(START_MODE_LABEL) as StartMode[]).map((m) => (
                            <option key={m} value={m}>
                              {START_MODE_LABEL[m]}
                              {m === autoStartMode(c) ? ' (tự nhận)' : ''}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="small">
                        {c.devices.length === 0 && <span className="muted">(chưa nối dây)</span>}
                        {c.devices.map((d) => (
                          <div key={d.sym.id}>
                            {ROLE_LABEL[d.role]} <b>{d.sym.tag}</b> {d.sym.spec}
                          </div>
                        ))}
                      </td>
                      <td className="small">{r.basis}</td>
                      <td>
                        <b>{r.fieldCable || '—'}</b>
                      </td>
                      <td>
                        {r.coreCable ? (
                          <>
                            {r.coreCable}
                            <div className="muted small">PE {r.peCable}</div>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="small">
                        {r.motorRow ? (
                          <>
                            <div>
                              Át {r.motorRow.breakerA}A {r.motorRow.breaker}
                            </div>
                            {mode !== 'vfd' && mode !== 'soft' && r.motorRow.contactor && (
                              <div>
                                Khởi {r.motorRow.contactor}
                                {mode === 'yd' && r.motorRow.star ? ` ×2 + ${r.motorRow.star} (sao)` : ''}
                              </div>
                            )}
                            {mode !== 'vfd' && mode !== 'soft' && r.motorRow.thermalType && (
                              <div>
                                RLN {r.motorRow.thermal}A {r.motorRow.thermalType}
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="muted">—</span>
                        )}
                        {r.warnings.map((w) => (
                          <div key={w} className="power-cable-warn">
                            ⚠ {w}
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="empty-row">
                        Chưa có động cơ 3 pha nào. Đặt ký hiệu “Động cơ 3 pha M 3~”, ghi công suất (vd 7.5kW) và nối dây từ át → khởi →
                        động cơ.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="palette-hint">
              Biến tần / khởi động mềm: cáp chọn theo bảng khởi động trực tiếp, không cần khởi, rơ le nhiệt; cáp sau biến tần nên dùng
              loại có lưới chống nhiễu. Sao/tam giác: mỗi động cơ 2 sợi cáp.
            </p>
          </>
        )}
        <div className="modal-actions">
          {tab === 'cable' && (
            <button
              disabled={manual === 0}
              title="Bỏ các loại cáp đã gõ tay, để phần mềm tự tính lại"
              onClick={() => confirm(`Bỏ ${manual} loại cáp gõ tay và tự tính lại?`) && clearManualCables()}
            >
              Tính lại cả cáp gõ tay ({manual})
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button className="primary" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
