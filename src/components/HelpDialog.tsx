import { useState } from 'react';

type Row = [keys: string, what: string];

const SHORTCUTS: { title: string; rows: Row[] }[] = [
  {
    title: 'Chung',
    rows: [
      ['Ctrl+S', 'Lưu ngay (trình duyệt + thư mục dự án)'],
      ['Ctrl+Z', 'Hoàn tác (100 bước)'],
      ['Ctrl+Y · Ctrl+Shift+Z', 'Làm lại'],
      ['Ctrl+F', 'Tìm thiết bị, số dây, địa chỉ PLC, mã đặt hàng trong cả dự án'],
      ['F1', 'Mở trang trợ giúp này'],
      ['Esc', 'Bỏ chọn · hủy dây đang vẽ · đóng hộp thoại'],
    ],
  },
  {
    title: 'Bản vẽ (sơ đồ và layout tủ)',
    rows: [
      ['Lăn chuột', 'Phóng to / thu nhỏ tại con trỏ'],
      ['Giữ chuột giữa · Space + kéo', 'Di chuyển màn hình'],
      ['Kéo vùng trống sang phải', 'Chọn các hình nằm trọn trong khung'],
      ['Kéo vùng trống sang trái', 'Chọn các hình chạm khung'],
      ['Shift / Ctrl + bấm', 'Thêm / bớt hình khỏi vùng chọn'],
      ['Ctrl+A', 'Chọn tất cả trên trang'],
      ['Ctrl+C · Ctrl+X · Ctrl+V', 'Copy · cắt · dán tại con trỏ chuột'],
      ['Ctrl+D', 'Nhân bản vùng chọn'],
      ['Delete', 'Xóa hình / dây / kích thước đang chọn'],
      ['Phím mũi tên', 'Dịch vùng chọn 1 ô lưới (layout: 1 mm)'],
      ['Shift + mũi tên', 'Dịch 5 ô lưới (layout: 10 mm)'],
      ['Tab', 'Xoay 90° thiết bị đang chọn, hoặc ký hiệu đang cầm để đặt'],
    ],
  },
  {
    title: 'Riêng layout tủ',
    rows: [
      ['M', 'Bật / tắt công cụ đo kích thước'],
      ['Ctrl+] · Ctrl+[', 'Đưa thiết bị lên / xuống một lớp'],
      ['Ctrl+Shift+] · Ctrl+Shift+[', 'Đưa lên trên cùng / xuống dưới cùng'],
    ],
  },
];

const GUIDE: { title: string; steps: string[] }[] = [
  {
    title: 'Bắt đầu một dự án',
    steps: [
      'Bấm "Mới", điền tên dự án, công ty, logo: thông tin này tự vào khung tên mọi trang. Chọn "Dự án mẫu" để có sẵn các trang và một mạch tủ bơm.',
      'Trong "📂 Dự án", nên chọn một thư mục lưu: dự án được ghi thành file .json trong thư mục đó mỗi khi lưu, không chỉ nằm trong trình duyệt.',
      'Hai máy dùng chung thư mục đó: bản mới hơn được tự mở; nếu cả hai cùng sửa, phần mềm hỏi dùng bản nào và giữ bản còn lại thành dự án riêng.',
      'Chưa chọn thư mục thì thỉnh thoảng bấm "Xuất JSON" (hoặc nút "⚠ Nên sao lưu" khi nó hiện) để có bản dự phòng.',
    ],
  },
  {
    title: 'Vẽ sơ đồ đấu nối',
    steps: [
      'Kéo ký hiệu từ cột trái vào trang. Mã thiết bị (-Q1, -K1…) tự đánh theo "Quy tắc đánh số".',
      'Cần đặt nhiều lần (điểm chia T, điểm ngắt…): bấm 1 lần vào ký hiệu ở cột trái, rồi bấm lên bản vẽ ở từng chỗ cần đặt. Esc hoặc chuột phải để thôi.',
      'Cầu đấu: bấm vào cầu đấu ở cột trái, rồi giữ chuột kéo một đường cắt ngang các dây; mỗi dây tự được chèn một cầu đấu, đánh số theo chiều kéo. Muốn nối tiếp dải khác (-X2…) thì chọn một cầu đấu của dải đó trước.',
      'Sửa số cầu đấu: bấm vào một cầu đấu, ô "Số cả hàng" / "Số cả cột" bên phải liệt kê số của mọi cầu đấu cùng dải trên hàng, cột đó (vd 1, 2, 3); sửa rồi nhấn Enter.',
      'Bấm vào chấm nối của một ký hiệu rồi bấm chấm nối khác để vẽ dây; chân thẳng hàng nhau được tự nối.',
      'Các trang nằm trong cây bên trái: đổi tên, thêm trang, nhân bản trang tại đó.',
      '"Mạch mẫu" ở đầu cột ký hiệu: kéo vào trang để chèn cả mạch (mã và số dây tự đánh tiếp). Chọn một cụm rồi bấm "Lưu mạch mẫu" để dùng lại.',
      'Tab "Kiểm tra" dưới bản vẽ liệt kê lỗi (trùng mã, chân chưa đấu…); bấm vào dòng để tới chỗ đó.',
      'Mạch động lực: tab "Kiểm tra" cũng báo át, khởi, rơ le nhiệt, biến tần không hợp động cơ. Công suất vượt bảng thì dây ghi "chưa chọn cỡ cáp", bạn tự tính và gõ tay.',
      'Cáp nguồn tổng: bảng dưới trong "Tính cáp, đầu cos" cộng dòng các động cơ lấy điện cùng thanh cái (cả ở trang khác, qua điểm ngắt cùng tên 1L1, 1L2, 1L3). Ghi hệ số đồng thời và dòng tải khác ngay trong bảng.',
      'Sụt áp: ghi chiều dài cáp ở cột "Dài (m)". Khi vượt mức cho phép, bấm "Dùng cỡ này" để lấy cỡ cáp đạt.',
    ],
  },
  {
    title: 'Bố trí tủ điện',
    steps: [
      'Thiết bị vẽ trên sơ đồ tự xuất hiện ở khu chờ bên phải tủ.',
      'Bấm "▤ Khung ray & máng" để tạo nhanh máng và thanh DIN theo kích thước tủ, rồi "⚡ Tự xếp lên DIN".',
      'Đèn báo, nút nhấn, đồng hồ tự vào trang mặt cửa; thiết bị khác có thể tích "Lắp trên mặt cửa" trong thuộc tính.',
      'Mặt cửa có bản vẽ khoét lỗ (xuất PDF và DXF cho máy CNC).',
      'Đầu cos động lực: bấm "Tính cáp, đầu cos" rồi chọn thẻ "Đầu cos". Loại cos lấy theo cỡ dây và cực đấu của át, khởi, rơ le nhiệt, biến tần, động cơ; cực nào ghi "giả định" thì đối chiếu thiết bị thật và chọn lại cỡ vít ngay trong bảng.',
      'Dưới trang tủ là BOM và "Vật tư phụ": dây theo mét, đầu cos, nhãn, chặn DIN. Chỉnh chiều dài dây trung bình và % dự phòng tại đó.',
    ],
  },
  {
    title: 'Báo cáo và xuất bản vẽ',
    steps: [
      'Danh sách dây, địa chỉ PLC, hàng kẹp, danh sách cáp nằm ở các tab dưới bản vẽ. Nhập chiều dài cáp ngay trong danh sách cáp.',
      '"Xuất PDF": bộ bản vẽ đầy đủ (bìa, mục lục, sơ đồ, layout, khoét lỗ, hàng kẹp, cáp). Trang sơ đồ ra dạng vector, phóng to vẫn nét. Bấm ▾ cạnh nút để in thêm bảng vật tư, danh sách dây, địa chỉ PLC.',
      'Các nút trên bản vẽ là biểu tượng: trỏ chuột vào để xem tên và cách dùng. Kéo đường viền giữa các khung (cây trang, thư viện, bảng dưới, thuộc tính) để đổi kích thước; bấm đúp đường viền để về mặc định.',
      'Ở chế độ "CAD 2D & Layout tủ", nút "Xuất PDF (CAD)" xuất riêng bản vẽ CAD ra một file PDF khác (A3, vector, có tỉ lệ và khung tên).',
      '"Xuất Excel": danh sách thiết bị, dây, PLC, hàng kẹp, cáp và tổng hợp cáp theo loại.',
      '"Xuất DXF": trang đang mở thành file AutoCAD.',
      'File Excel có sheet "Tiên lượng" theo mẫu công ty; nút "Xuất JSON dự toán" cho file khối lượng để lập dự toán.',
      'Mỗi lần sửa bản vẽ đã phát hành: vào "Khung tên" → "Lịch sử sửa đổi" → "+ Thêm lần sửa đổi". Ô Rev trên khung tên và bìa PDF tự cập nhật.',
      'Sau lần mở đầu, phần mềm chạy được khi mất mạng; trên Chrome/Edge có thể "Cài đặt ứng dụng" từ thanh địa chỉ.',
    ],
  },
];

/** F1 / "?": keyboard shortcuts and a short how-to. */
export function HelpDialog({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'keys' | 'guide'>('keys');
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="modal help-dialog" tabIndex={-1} ref={(el) => el?.focus()}>
        <div className="help-head">
          <h2>Trợ giúp</h2>
          <div className="search-filters">
            <button className={tab === 'keys' ? 'active' : ''} onClick={() => setTab('keys')}>
              Phím tắt
            </button>
            <button className={tab === 'guide' ? 'active' : ''} onClick={() => setTab('guide')}>
              Hướng dẫn nhanh
            </button>
          </div>
        </div>
        <div className="help-body">
          {tab === 'keys'
            ? SHORTCUTS.map((g) => (
                <section key={g.title}>
                  <h3>{g.title}</h3>
                  <table className="help-keys">
                    <tbody>
                      {g.rows.map(([k, w]) => (
                        <tr key={k}>
                          <td>
                            {k.split(' · ').map((x, i) => (
                              <span key={x}>
                                {i > 0 && ' hoặc '}
                                <kbd>{x}</kbd>
                              </span>
                            ))}
                          </td>
                          <td>{w}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))
            : GUIDE.map((g) => (
                <section key={g.title}>
                  <h3>{g.title}</h3>
                  <ol>
                    {g.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                </section>
              ))}
        </div>
        <div className="modal-actions">
          <span className="muted small">Rê chuột lên nút bất kỳ để xem giải thích của nút đó.</span>
          <button className="primary" onClick={onClose}>
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
