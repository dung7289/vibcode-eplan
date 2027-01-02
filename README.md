# Vẽ điện: sơ đồ đấu nối và layout tủ điện

Phần mềm chạy trên trình duyệt để vẽ sơ đồ đấu nối dây và bố trí tủ điện, kiểu EPLAN rút gọn. Nó xuất bộ bản vẽ PDF, bảng Excel và file AutoCAD DXF. Dữ liệu nằm trên máy của bạn (trong trình duyệt và, nếu chọn, trong một thư mục dự án). Không có gì được gửi lên mạng.

## Cài đặt trên Windows

1. Cài [Node.js](https://nodejs.org) bản LTS.
2. Chạy **`CAI DAT.bat`**. Lần đầu sẽ mất vài phút để tải thư viện và build.
3. Mở phần mềm bằng biểu tượng **Vẽ điện** ngoài Desktop hoặc trong Start Menu.

Sau khi cập nhật mã nguồn (ví dụ `git pull`), chạy lại `CAI DAT.bat` để build bản mới.

**Dùng không cần mạng (offline):** sau lần mở đầu tiên, phần mềm được lưu sẵn trong trình duyệt và mở được cả khi mất mạng. Trên Chrome/Edge có thể bấm biểu tượng **Cài đặt ứng dụng** ở thanh địa chỉ để có cửa sổ riêng như phần mềm thường. Chương trình nền (launcher) chỉ còn cần cho việc mở file DWG và lấy phông Arial lần đầu (để xuất PDF vector).

Cho người phát triển:

```powershell
npm install
npm run dev      # bản phát triển, tự tải lại khi sửa mã
npm run build    # kiểm tra kiểu và build vào thư mục dist
npm run lint
npm test         # kiểm thử tự động: đánh số, tham chiếu chéo, tính cáp, đọc/ghi DXF, vật tư phụ
```

## Tính năng chính

**Sơ đồ đấu nối**
- Thư viện ký hiệu IEC: át, contactor, rơ le, động cơ, đèn, nút, cầu đấu, PLC, biến tần…
- Kéo thả ký hiệu vào trang, hoặc bấm 1 lần vào ký hiệu rồi bấm lên bản vẽ để đặt liên tục nhiều cái (điểm chia T, điểm ngắt…). Esc hoặc chuột phải để thôi.
- Tự đánh mã thiết bị (-Q1, -K1…) và số dây theo quy tắc riêng: theo trang, theo cột…
- Tham chiếu chéo cuộn hút và tiếp điểm, điểm ngắt và điện thế, black box, điểm PLC.
- Trang được xếp thành cây thư mục, có số thứ tự và tên bản vẽ. Mỗi trang chọn được khổ giấy.
- Tính cáp động lực theo bảng chọn thiết bị (Schneider / Moeller), kèm bảng đầu cos (loại, số lượng) theo cỡ dây và cực đấu thiết bị.
  - **Một át cấp nhiều động cơ**: dây chung tính theo tổng dòng, và báo khi át nhỏ hơn tổng dòng.
  - **Cáp nguồn tổng**: cộng dòng mọi động cơ lấy điện từ cùng thanh cái (kể cả ở trang khác, qua điểm ngắt cùng tên như 1L1, 1L2, 1L3), có hệ số đồng thời và tải khác; dây từ át tổng xuống các át nhánh tự điền cỡ này.
  - **Sụt áp** theo IEC 60364-5-52: ghi chiều dài cáp thì phần mềm tính %, và gợi ý cỡ cáp đạt khi vượt mức cho phép (mặc định 5%).
- **Mạch mẫu**: nhóm đầu tiên ở cột ký hiệu có sẵn mạch khởi động trực tiếp, biến tần, chạy/dừng. Chọn một cụm ký hiệu rồi bấm **Lưu mạch mẫu** để dùng lại ở dự án khác; khi chèn, mã thiết bị và số dây tự đánh tiếp. Mạch mẫu xuất/nhập được ra file `.json` để chép sang máy khác.
- **Dự án mẫu** khi bấm *Mới*: tủ bơm cơ bản (trang Cấp nguồn, Động lực, Điều khiển, PLC, có sẵn mạch và tủ 800×600 với ray DIN, máng) hoặc chỉ chia trang.
- Thư viện linh kiện hãng: nhập file EPLAN `.edz` / `.xml`, và hình mặt trước thiết bị từ file DXF của hãng.

**Layout tủ điện**
- Thiết bị trên sơ đồ tự xuất hiện ở khu chờ cạnh tủ.
- **Khung ray & máng**: tạo nhanh máng điện và thanh DIN theo kích thước tủ.
- **Tự xếp lên DIN**: xếp thiết bị lên các thanh DIN.
- Có trang mặt cửa cho đèn, nút nhấn và đồng hồ, kèm bản vẽ khoét lỗ (PDF và DXF cho máy CNC).
- Có công cụ đo và ghi kích thước. Kích thước bám theo thiết bị khi thiết bị di chuyển.

**Báo cáo**
- Các bảng dưới bản vẽ: danh sách dây, địa chỉ PLC (I/Q), sơ đồ hàng kẹp, danh sách cáp (có cột chiều dài và tổng theo loại cáp), kiểm tra thiết kế.
- **Xuất PDF**: bìa, mục lục, sơ đồ, layout, khoét lỗ, hàng kẹp, cáp. Mọi trang có khung tên của công ty. Trang sơ đồ ra dạng vector: phóng to vẫn nét, chữ chọn và tìm được trong PDF (dùng phông Arial của Windows; nếu không lấy được phông thì ra dạng ảnh như cũ). Ở chế độ **CAD 2D & Layout tủ**, nút **Xuất PDF (CAD)** xuất riêng bản vẽ CAD ra một file khác (khổ A3, vector, tự chọn tỉ lệ chuẩn, có khung tên), không gộp vào bộ bản vẽ chính. Mũi tên **▾** cạnh nút Xuất PDF chọn in thêm bảng vật tư, danh sách dây, địa chỉ PLC.
- **Vật tư phụ** (dưới trang layout tủ, cạnh BOM): ước tính dây đơn theo mét, cáp theo bảng chiều dài, đầu cos theo tiết diện, ống lồng số dây, nhãn thiết bị/cáp/mica mặt cửa, chặn cuối thanh DIN. Chỉnh được chiều dài dây trung bình và % dự phòng.
- **Xuất Excel**: thiết bị (BOM), vật tư phụ, **Tiên lượng** theo mẫu công ty (STT, MSCV, diễn giải khối lượng, công thức làm tròn, thành tiền, cộng hạng mục), dây, PLC, hàng kẹp, cáp, tổng hợp cáp, kết quả kiểm tra.
- **Xuất JSON dự toán**: file khối lượng để đưa vào công cụ lập dự toán (điền đơn giá).
- **Sửa đổi (revision)**: trong **Khung tên** có bảng lịch sử sửa đổi; lần sửa mới nhất tự vào ô Rev của khung tên, và bìa PDF in bảng lịch sử.
- **Xuất DXF**: trang đang mở.

**Tiện ích**
- `Ctrl+F` tìm thiết bị, số dây, địa chỉ PLC hoặc mã đặt hàng trong cả dự án, rồi nhảy tới vị trí đó. Gõ không dấu cũng tìm được.
- `F1` hoặc nút **❓ Trợ giúp** mở bảng phím tắt và hướng dẫn nhanh.
- Màn hình nhỏ: thanh công cụ tự thu gọn, các nút ít dùng vào mục **Thêm ▾**. Mũi tên ở mép mỗi cột (và bảng dưới) để gập cột đó, lấy chỗ cho bản vẽ.
- Tự động lưu, hoàn tác 100 bước, và nhắc sao lưu.

## Cho Claude vẽ trực tiếp (MCP)

Claude Code có thể điều khiển app đang mở trong trình duyệt: thêm trang, đặt thiết bị, nối dây, sửa mã, đặt layout tủ, kiểm tra lỗi. Mọi thao tác hiện ngay trên bản vẽ và hoàn tác được bằng Ctrl+Z.

1. Mở thư mục dự án này trong Claude Code. File `.mcp.json` khai báo server `eplan-lite` (`node mcp/server.mjs`); lần đầu Claude Code hỏi cho phép dùng server này.
2. Chạy app (`npm run dev`), bấm nút **Claude** trên thanh công cụ. Chấm xanh: đã kết nối; chấm vàng nhấp nháy: đang chờ server (server chạy khi Claude Code mở phiên).
3. Nhờ Claude vẽ, ví dụ: "trang mới: mạch khởi động trực tiếp động cơ 3 pha, có nút start/stop và đèn báo".

**Nhiều phần mềm cùng lúc** (ví dụ Claude và Antigravity): mỗi phần mềm tự chạy một server riêng. Server đầu giữ cổng, các server sau tự dùng chung kết nối của nó; phần mềm đầu tắt thì phần mềm khác tự nhận cổng. Sau khi cập nhật mã nguồn cần khởi động lại cả hai phần mềm.

**Thiết bị thật của hãng**: các lệnh `list_parts` (tìm mã), `add_part` (đặt lên sơ đồ), `add_device` với `part` (đặt vào tủ đúng kích thước), `update_symbol` / `update_device` với `part` (gán mã cho thiết bị đã vẽ).

Server chỉ nghe ở `ws://127.0.0.1:7357` (máy này), chỉ nhận trang chạy ở localhost. Đổi cổng bằng biến môi trường `EPLAN_MCP_PORT` (phải sửa cả `MCP_PORT` trong `src/bridge/mcpBridge.ts`).

## Lưu trữ và sao lưu

- Dự án được **tự động lưu trong trình duyệt** sau mỗi thay đổi.
- Nên vào **📂 Dự án → chọn thư mục lưu**. Khi đó mỗi lần lưu, dự án được ghi thêm thành file `.json` trong thư mục đó, và bạn sao lưu được bằng OneDrive, Google Drive, USB…
- Hai máy dùng chung thư mục đó: phần mềm tự mở bản mới hơn. Nếu cả hai máy cùng sửa, phần mềm không ghi đè mà hỏi dùng bản nào, bản còn lại được giữ thành dự án riêng.
- Chưa chọn thư mục thì phần mềm hiện nút **⚠ Nên sao lưu** khi đã quá 7 ngày chưa tải bản `.json`.
- Mở một file `.json` trùng với dự án đang có trong máy: phần mềm hỏi trước, mặc định là **mở thành bản sao**, để không ghi đè nhầm bản mới hơn.
- Mở cùng một dự án ở hai tab: tab mở sau giữ quyền sửa. Tab cũ ngừng lưu để hai tab không ghi đè lẫn nhau.

## Cấu trúc mã

| Thư mục / tệp | Nội dung |
|---|---|
| `src/store.ts` | Trạng thái dự án (zustand) và mọi thao tác sửa |
| `src/types.ts` | Mô hình dữ liệu: trang, ký hiệu, dây, tủ, thiết bị |
| `src/components/` | Giao diện: canvas sơ đồ, canvas tủ, bảng, hộp thoại |
| `src/data/` | Thư viện ký hiệu và thiết bị |
| `src/reports.ts` | Hàng kẹp, danh sách cáp, kiểm tra thiết kế |
| `src/export/` | Xuất PDF, Excel, tiên lượng |
| `src/macros.ts`, `src/projectTemplates.ts` | Mạch mẫu, dự án mẫu |
| `src/accessories.ts`, `src/revisions.ts` | Vật tư phụ, lịch sử sửa đổi |
| `src/powerCable.ts`, `src/voltageDrop.ts` | Tính cáp động lực, cáp nguồn tổng, sụt áp |
| `mcp/` | Server MCP cho Claude, Antigravity… điều khiển app |
| `pwa/sw.js` | Service worker cho chạy offline (build sinh `dist/sw.js`) |
| `tests/` | Kiểm thử tự động (vitest) |
| `src/persistence/` | Lưu trình duyệt (IndexedDB), thư mục dự án, đồng bộ giữa các tab |
| `launcher/` | Máy chủ nhỏ chạy bản build và chuyển đổi DWG (LibreDWG) |

Công nghệ: React 19, TypeScript, Vite, Konva, zustand, jsPDF, SheetJS.
