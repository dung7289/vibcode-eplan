import { useStore } from '../store';
import { computeBom } from '../bom';
import { accessorySettings, computeAccessories } from '../accessories';
import { estimateJson } from '../export/estimate';
import { downloadText } from '../persistence/projectFile';

export function BomPanel() {
  const project = useStore((s) => s.project);
  const setAccessories = useStore((s) => s.setAccessories);
  const rows = computeBom(project);
  const extras = computeAccessories(project);
  const set = accessorySettings(project);
  const num = (v: string, min: number, max: number) => {
    const n = Number(v.replace(',', '.'));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined;
  };

  return (
    <div className="data-table-wrap">
      <h3>Danh sách vật tư (BOM)</h3>
      <table className="data-table">
        <thead>
          <tr>
            <th>Loại thiết bị</th>
            <th>Mã hiệu</th>
            <th>Thông số</th>
            <th>Hãng</th>
            <th>Mã đặt hàng</th>
            <th>Số lượng</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.type}</td>
              <td>{r.tag}</td>
              <td>{r.spec || '—'}</td>
              <td>{r.manufacturer || '—'}</td>
              <td>{r.orderNr || '—'}</td>
              <td>
                {r.qty} {r.unit === 'thanh' ? 'thanh' : ''}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={6} className="empty-row">
                Chưa có thiết bị nào trong layout tủ điện.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <h3 className="bom-extra-title">Vật tư phụ (ước tính từ bản vẽ)</h3>
      <div className="bom-extra-settings">
        <label>
          Dài trung bình 1 dây trong tủ (m)
          <input
            type="number"
            min={0.1}
            step={0.1}
            value={set.wireLenM}
            onChange={(e) => {
              const v = num(e.target.value, 0.1, 50);
              if (v !== undefined) setAccessories({ wireLenM: v });
            }}
          />
        </label>
        <label>
          Dự phòng (%)
          <input
            type="number"
            min={0}
            max={100}
            step={5}
            value={set.sparePct}
            onChange={(e) => {
              const v = num(e.target.value, 0, 100);
              if (v !== undefined) setAccessories({ sparePct: v });
            }}
          />
        </label>
        <button
          title="File nhập cho công cụ lập dự toán theo mẫu công ty: tên, đơn vị, khối lượng; đơn giá để trống (0)"
          onClick={() => downloadText(estimateJson(project), `${project.name || 'du-an'} - du toan.json`, 'application/json')}
        >
          Xuất JSON dự toán
        </button>
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th>Vật tư</th>
            <th>Đơn vị</th>
            <th>Số lượng</th>
            <th>Cách tính</th>
            <th>Ghi chú</th>
          </tr>
        </thead>
        <tbody>
          {extras.map((r) => (
            <tr key={r.id}>
              <td>{r.name}</td>
              <td>{r.unit}</td>
              <td>{r.qty}</td>
              <td>{r.calc}</td>
              <td>{r.note || '—'}</td>
            </tr>
          ))}
          {extras.length === 0 && (
            <tr>
              <td colSpan={5} className="empty-row">
                Chưa có dây, cáp hay thanh DIN nào để tính.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="bom-extra-hint">
        Dây đơn: mỗi kết nối giữa hai thiết bị là một dây. Cáp nhiều lõi lấy chiều dài nhập ở bảng Cáp. Đầu cos 2 cái mỗi lõi;
        mạch động lực chọn theo cực đấu thiết bị (nút Tính cáp, đầu cos, thẻ Đầu cos),
        ống lồng số dây 2 cái mỗi dây có số, chặn DIN 2 cái mỗi thanh. Xuất Excel có thêm sheet "Vật tư phụ" và "Tiên lượng"
        (cột Đơn giá để trống, Thành tiền tính bằng công thức).
      </p>
    </div>
  );
}
