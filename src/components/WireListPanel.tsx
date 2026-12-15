import { useStore } from '../store';
import { connectionRows, netPotentials, wireNets } from '../connections';
import type { SchematicSheet } from '../types';

export function WireListPanel({ sheet }: { sheet: SchematicSheet }) {
  const updateWire = useStore((s) => s.updateWire);
  const select = useStore((s) => s.select);
  const removeWire = useStore((s) => s.removeWire);
  // Wires through T / angle points are listed device to device, as EPLAN's connection list does.
  const rows = connectionRows(sheet.symbols, sheet.wires);
  // Lines named by a start point (L1, N…) take its name; rename the point to change them.
  const nets = wireNets(sheet.symbols, sheet.wires);
  const named = netPotentials(sheet.symbols, sheet.wires, nets).names;

  return (
    <div className="data-table-wrap">
      <h3>Danh sách dây (Wire list) — {sheet.name}</h3>
      <table className="data-table">
        <thead>
          <tr>
            <th>Số dây</th>
            <th>Từ</th>
            <th>Đến</th>
            <th>Loại cáp</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.wire.id}-${i}`} onClick={() => select({ kind: 'wire', id: r.wire.id })}>
              <td>
                <input
                  value={r.number}
                  readOnly={named.has(nets.get(r.wire.id)!)}
                  title={named.has(nets.get(r.wire.id)!) ? 'Số theo tên điểm bắt đầu: đổi tên điểm bắt đầu để đổi số' : undefined}
                  onChange={(e) => updateWire(sheet.id, r.wire.id, { number: e.target.value })}
                />
              </td>
              <td>{r.from}</td>
              <td>{r.to}</td>
              <td>
                <input
                  className={r.wire.cableAuto ? 'cable-auto' : r.wire.cableManual ? 'cable-manual' : undefined}
                  title={
                    r.wire.cableAuto
                      ? 'Tự tính theo mạch động lực (động cơ, át, khởi, biến tần). Gõ để đặt tay.'
                      : r.wire.cableManual
                        ? 'Cáp gõ tay: giữ nguyên. Xóa trống ô để phần mềm tự tính lại.'
                        : undefined
                  }
                  placeholder="tự tính"
                  value={r.wire.cableType}
                  onChange={(e) => r.wireIds.forEach((id) => updateWire(sheet.id, id, { cableType: e.target.value }))}
                />
              </td>
              <td>
                {r.wireIds.length === 1 ? (
                  <button className="danger small" onClick={() => removeWire(sheet.id, r.wire.id)}>
                    Xóa
                  </button>
                ) : (
                  <span className="muted small" title="Dây đi qua điểm chia: chọn đoạn dây trên bản vẽ để xóa">
                    qua điểm chia
                  </span>
                )}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={5} className="empty-row">
                Chưa có dây nào. Click vào chấm nối trên ký hiệu để bắt đầu vẽ dây.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
