import { useStore } from '../store';
import { computeBom } from '../bom';

export function BomPanel() {
  const project = useStore((s) => s.project);
  const rows = computeBom(project);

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
              <td>{r.qty}</td>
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
    </div>
  );
}
