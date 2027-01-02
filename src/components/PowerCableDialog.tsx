import { useMemo, useState } from 'react';
import { useStore } from '../store';
import type { Brand } from '../data/motorTables';
import { LugTable } from './LugTable';
import { START_MODE_LABEL, autoStartMode, circuitAmps, powerCableSettings, sizePower, vi, type PowerCircuit, type StartMode, type SupplyResult } from '../powerCable';
import { cableList } from '../reports';
import { DEFAULT_DROP_LIMIT, dropLimit, motorDrop, supplyDrop, type DropResult } from '../voltageDrop';
import type { SupplySettings } from '../types';

const ROLE_LABEL = { breaker: 'Át', contactor: 'Khởi', thermal: 'RLN', vfd: 'Biến tần', soft: 'KĐ mềm' } as const;

/** Number typed by the user, taken when leaving the box or on Enter; empty = undefined. */
function NumberBox({ value, onSave, title, placeholder }: { value: number | undefined; onSave: (v: number | undefined) => void; title: string; placeholder?: string }) {
  const shown = value === undefined ? '' : String(value).replace('.', ',');
  const save = (box: HTMLInputElement) => {
    const text = box.value.trim();
    const v = text === '' ? undefined : Number(text.replace(',', '.'));
    if (v !== undefined && !(Number.isFinite(v) && v >= 0)) box.value = shown;
    else if (v !== value) onSave(v);
  };
  return (
    <input
      key={shown}
      className="num-box"
      inputMode="decimal"
      defaultValue={shown}
      title={title}
      aria-label={title}
      placeholder={placeholder}
      onBlur={(e) => save(e.currentTarget)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

/** Voltage drop of one cable: percent, and the size that would do when it is too much. */
function DropCell({ d, onUse }: { d: DropResult | null; onUse?: (cable: string) => void }) {
  if (d?.pct === undefined) return <span className="muted">—</span>;
  return (
    <>
      <b className={d.over ? 'power-cable-warn' : ''}>{vi(d.pct)}%</b>
      {d.over && (
        <div className="power-cable-warn">
          {d.better ? `Cần ${d.better}` : 'Không có cỡ đạt trong bảng'}
          {d.better && onUse && (
            <button className="small" title="Ghi cỡ này cho cáp của động cơ (như cáp gõ tay)" onClick={() => onUse(d.better!)}>
              Dùng cỡ này
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** Power cable sizing: settings and results. The cables themselves fill the wire list automatically. */
export function PowerCableDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project);
  const setPowerCable = useStore((s) => s.setPowerCable);
  const clearManualCables = useStore((s) => s.clearManualCables);
  const [tab, setTab] = useState<'cable' | 'lug'>('cable');
  const settings = powerCableSettings(project);
  const setCableLength = useStore((s) => s.setCableLength);
  const setMotorCable = useStore((s) => s.setMotorCable);
  const { circuits: rows, supplies } = useMemo(() => sizePower(project), [project]);
  const cables = useMemo(() => cableList(project), [project]);
  const manual = project.schematicSheets.reduce((n, sh) => n + sh.wires.filter((w) => w.cableManual).length, 0);

  function setMode(c: PowerCircuit, mode: StartMode) {
    const modes = { ...settings.modes };
    if (mode === autoStartMode(c)) delete modes[c.motor.id];
    else modes[c.motor.id] = mode;
    setPowerCable({ ...settings, modes });
  }

  function setSupply(x: SupplyResult, patch: SupplySettings) {
    const next = { ...settings.supplies?.[x.settingsKey], ...patch };
    setPowerCable({ ...settings, supplies: { ...settings.supplies, [x.settingsKey]: next } });
  }

  function show(c: { sheetId: string; motor: { id: string } }) {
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
              <label>
                Sụt áp cho phép (%){' '}
                <NumberBox
                  value={dropLimit(project)}
                  title={`Sụt áp lớn nhất đến động cơ, mặc định ${DEFAULT_DROP_LIMIT}%`}
                  onSave={(v) => setPowerCable({ ...settings, dropLimit: v || undefined })}
                />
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
                    <th>Dài (m)</th>
                    <th>Sụt áp</th>
                    <th>Dây trong tủ</th>
                    <th>Theo bảng (công suất động cơ)</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ c, mode, r }) => {
                    const d = motorDrop(project, c, cables);
                    const typed = d && d.cable !== r.fieldCable ? d.cable : null;
                    return (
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
                        {typed && <div className="muted small">Trên bản vẽ: {typed}</div>}
                      </td>
                      <td>
                        {d?.key ? (
                          <NumberBox value={d.lengthM} title={`Chiều dài cáp đến ${c.motor.tag || 'động cơ'} (m)`} onSave={(v) => setCableLength(d.key!, v)} />
                        ) : (
                          <span className="muted" title="Chưa có cáp nhiều lõi nối vào động cơ">—</span>
                        )}
                      </td>
                      <td className="small">
                        <DropCell d={d} onUse={(cable) => setMotorCable(c.motor.id, cable)} />
                        {d?.pct !== undefined && <div className="muted">{vi(circuitAmps(c)!)}A</div>}
                      </td>
                      <td>
                        {r.coreCable ? (
                          <>
                            {r.coreCable}
                            {r.lineCable !== r.coreCable && <div className="small">Sau át: {r.lineCable}</div>}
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
                    );
                  })}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={9} className="empty-row">
                        Chưa có động cơ 3 pha nào. Đặt ký hiệu “Động cơ 3 pha M 3~”, ghi công suất (vd 7.5kW) và nối dây từ át → khởi →
                        động cơ.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {supplies.some((x) => x.motorA > 0) && (
              <>
                <h4>Cáp nguồn tổng</h4>
                <div className="power-cable-table supply-table">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Nguồn</th>
                        <th>Động cơ</th>
                        <th>Hệ số đồng thời</th>
                        <th>Tải khác (A)</th>
                        <th>Tổng dòng</th>
                        <th>Cáp nguồn</th>
                        <th>Dây thanh cái trong tủ</th>
                        <th>Dài (m)</th>
                        <th>Sụt áp</th>
                      </tr>
                    </thead>
                    <tbody>
                      {supplies
                        .filter((x) => x.motorA > 0)
                        .map((x) => (
                          <tr key={x.settingsKey}>
                            <td>
                              {x.s.mains.length ? (
                                x.s.mains.map((m) => (
                                  <div key={m.sym.id}>
                                    <a href="#" onClick={(e) => (e.preventDefault(), show({ sheetId: m.sheetId, motor: m.sym }))} title="Xem trên bản vẽ">
                                      <b>{m.sym.tag || '?'}</b>
                                    </a>{' '}
                                    {m.sym.spec}
                                  </div>
                                ))
                              ) : (
                                <span className="muted">Chưa vẽ át tổng</span>
                              )}
                            </td>
                            <td className="small">
                              {x.s.feeders.map((f) => f.sym.tag || '?').join(', ')}
                              <div className="muted">Σ {vi(x.motorA)}A</div>
                              {x.unknown.length > 0 && <div className="power-cable-warn">Chưa tính {x.unknown.join(', ')}: chưa ghi công suất</div>}
                            </td>
                            <td>
                              <NumberBox value={x.demand} title="Phần động cơ chạy cùng lúc: 1 = tất cả; 2 bơm chạy luân phiên = 0,5" onSave={(v) => setSupply(x, { demand: v && v <= 1 ? v : undefined })} />
                            </td>
                            <td>
                              <NumberBox value={x.otherA || undefined} placeholder="0" title="Dòng các tải khác của tủ (A): chiếu sáng, điều khiển, ổ cắm…" onSave={(v) => setSupply(x, { otherA: v || undefined })} />
                            </td>
                            <td>
                              <b>{vi(x.totalA)}A</b>
                              {x.row && <div className="muted small">Át ≥ {x.row.breakerA}A</div>}
                            </td>
                            <td>
                              <b>{x.cable || '—'}</b>
                              <div className="muted small">{x.basis}</div>
                              {x.faults.map((f) => (
                                <div key={f} className="power-cable-warn small">
                                  ⚠ {f}
                                </div>
                              ))}
                            </td>
                            <td>{x.coreCable || '—'}</td>
                            <td>
                              <NumberBox value={x.lenM} title="Chiều dài cáp nguồn đến tủ (m)" onSave={(v) => setSupply(x, { lenM: v || undefined })} />
                            </td>
                            <td className="small">
                              <DropCell d={supplyDrop(project, x)} />
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
                <p className="palette-hint">
                  Tổng dòng = Σ dòng động cơ × hệ số đồng thời + tải khác; cáp lấy theo bảng chọn, không nhỏ hơn dòng át tổng. Dây từ át
                  tổng xuống các át nhánh tự điền cỡ này (trừ dây bạn đã gõ tay). Dòng tải khác chưa ghi thì chưa được tính.
                </p>
              </>
            )}
            <p className="palette-hint">
              Sụt áp: ghi chiều dài cáp thì phần mềm tính theo IEC 60364-5-52 (cáp đồng, 400 V, cosφ 0,8), lấy cáp đang ghi trên bản vẽ.
              Một át cấp nhiều động cơ: dây chung tính theo tổng dòng các động cơ.
            </p>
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
