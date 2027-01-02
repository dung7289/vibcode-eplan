#!/usr/bin/env node
// EPLAN-lite MCP server: a live bridge between Claude (stdio MCP) and the app open in a browser.
//
//   Claude ──stdio──▶ this server ──WebSocket ws://127.0.0.1:7357──▶ the app (tab with "Kết nối Claude" on)
//
// Several programs (Claude, Antigravity…) may be connected at once: see appLink.mjs.
//
// Each tool call is forwarded as {id, method, params}; the app runs it on its store (so it shows up
// on the drawing at once, with undo) and answers {id, result} or {id, error}.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createAppLink } from './appLink.mjs';

const PORT = Number(process.env.EPLAN_MCP_PORT ?? 7357);
const log = (...a) => console.error('[eplan-lite mcp]', ...a);

const link = createAppLink({ port: PORT, log });

// ---- MCP side -----------------------------------------------------------------------------

const server = new McpServer(
  { name: 'eplan-lite', version: '0.1.0' },
  {
    instructions: [
      'Điều khiển trực tiếp app EPLAN-lite (sơ đồ điện + layout tủ) đang mở trong trình duyệt.',
      'Toạ độ sơ đồ tính bằng px, lưới 20 px; chân thiết bị nằm trên lưới. Khung trang A3 ngang là 2100×1485 px (get_sheet → frame); khung tên ở mép dưới, nên đặt thiết bị trong vùng y < 1250.',
      'Quy trình: list_sheets → list_symbol_types (lọc theo từ khoá) → add_symbol → get_sheet để lấy chân (toạ độ tuyệt đối) → connect để nối dây.',
      'Thiết bị có thể gọi bằng id hoặc mã (tag, ví dụ "-Q1"). Chân gọi bằng id chân hoặc nhãn chân (ví dụ "13", "A1", "L1").',
      'Đặt thiết bị thẳng hàng theo chân đối diện thì app tự nối (autoconnect). Mọi thao tác đều hoàn tác được (Ctrl+Z) trong app.',
      'Layout tủ: toạ độ mm, gốc ở góc trên trái tấm lắp.',
      'Thiết bị thật của hãng (át LS, biến tần Fuji/INVT/Schneider/ABB, PLC Siemens, nguồn Omron, rơ le IDEC, và phần người dùng nhập): list_parts để tìm mã, rồi add_part (sơ đồ), add_device với part (tủ), hoặc gán part cho thiết bị đã vẽ bằng update_symbol / update_device.',
      'Có thể có phần mềm khác cũng đang vẽ vào app: nên ghi rõ tên trang (sheet, panel) ở mỗi lệnh thay vì dựa vào trang đang mở.',
    ].join('\n'),
  },
);

const ok = (result) => ({ content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 1) }] });
const fail = (e) => ({ content: [{ type: 'text', text: `Lỗi: ${e.message ?? e}` }], isError: true });

/** Register a tool that just forwards its arguments to the app method of the same name. */
function tool(name, description, shape) {
  server.registerTool(name, { description, inputSchema: shape }, async (args) => {
    try {
      return ok(await link.call(name, args ?? {}));
    } catch (e) {
      return fail(e);
    }
  });
}

const sheet = z.string().optional().describe('id hoặc tên trang sơ đồ; bỏ trống = trang đang mở');
const panel = z.string().optional().describe('id hoặc tên trang layout tủ; bỏ trống = tủ đang mở');
const ref = z.string().describe('id hoặc mã thiết bị (ví dụ "-K1")');
const part = z.string().describe('part hoặc mã đặt hàng trong list_parts');
const refs = z.array(z.string()).min(1).describe('danh sách id hoặc mã thiết bị');

tool('status', 'Trạng thái app: tên dự án, tab đang mở, trang đang mở, số trang.', {});
tool('list_sheets', 'Danh sách trang sơ đồ và trang layout tủ (id, tên, số thiết bị, số dây).', {});
tool(
  'get_sheet',
  'Nội dung một trang sơ đồ: thiết bị (id, loại, mã, thông số, x, y, góc xoay, khung bao, chân với toạ độ tuyệt đối và nhãn) và dây (số dây, từ/đến).',
  { sheet, includePins: z.boolean().optional().describe('kèm danh sách chân (mặc định true)') },
);
tool(
  'list_symbol_types',
  'Thư viện ký hiệu sơ đồ: type, tên, nhóm, kích thước, chân. Nên lọc bằng query vì thư viện lớn.',
  {
    query: z.string().optional().describe('lọc theo type/tên/nhóm, không phân biệt hoa thường'),
    withPins: z.boolean().optional().describe('kèm chân (id, x, y, nhãn tương đối); mặc định true khi có query'),
  },
);
tool('list_device_types', 'Thư viện thiết bị layout tủ (type, tên, nhóm, kích thước mm).', {
  query: z.string().optional(),
});
tool(
  'list_parts',
  'Thư viện thiết bị thật của hãng: part (mã để dùng ở lệnh khác), hãng, mã đặt hàng, mô tả, kích thước mm. Thư viện có hàng nghìn mã nên phải lọc bằng query, mỗi từ đều phải khớp, ví dụ "LS 50A 3P", "frenic ace 22kW", "1214C".',
  {
    query: z.string().describe('các từ cần tìm: hãng, mã, dòng, thông số'),
    limit: z.number().int().min(1).max(200).optional().describe('số mã tối đa trả về, mặc định 40'),
  },
);
tool('set_active', 'Mở một trang (sơ đồ hoặc layout) để người dùng thấy.', {
  kind: z.enum(['schematic', 'panel']),
  sheet: z.string().describe('id hoặc tên trang'),
});
tool('add_sheet', 'Thêm trang mới (sơ đồ hoặc tủ) ở cuối, có thể đặt tên. Trả về id.', {
  kind: z.enum(['schematic', 'panel']).optional(),
  name: z.string().optional(),
});
tool('rename_sheet', 'Đổi tên trang.', { kind: z.enum(['schematic', 'panel']), sheet: z.string(), name: z.string() });

tool(
  'add_symbol',
  'Đặt một ký hiệu lên trang sơ đồ tại (x, y) px (góc trên trái, tự bắt lưới theo chân). Trả về id, mã tự đặt và các chân.',
  {
    sheet,
    type: z.string().describe('type trong list_symbol_types, ví dụ "contactor_coil", "mcb_1p"'),
    x: z.number(),
    y: z.number(),
    rotation: z.number().optional().describe('0, 90, 180, 270'),
    tag: z.string().optional().describe('mã muốn đặt, ví dụ "-K1"; bỏ trống = tự đánh'),
    spec: z.string().optional().describe('thông số / công dụng hiện dưới mã, xuống dòng bằng \\n'),
  },
);
tool(
  'add_part',
  'Đặt thiết bị thật của hãng lên trang sơ đồ tại (x, y) px: ra các ký hiệu của nó (contactor: tiếp điểm chính và cuộn hút; biến tần: động lực và điều khiển; PLC: hộp đen với đủ chân). Trả về các ký hiệu đã đặt.',
  { sheet, part, x: z.number(), y: z.number(), tag: z.string().optional().describe('mã muốn đặt; bỏ trống = tự đánh') },
);
tool('update_symbol', 'Sửa mã, thông số, nhãn chân của một thiết bị, hoặc gán thiết bị thật của hãng (part) cho nó.', {
  sheet,
  symbol: ref,
  part: part.optional().describe('mã trong list_parts; chuỗi rỗng = bỏ gán'),
  tag: z.string().optional(),
  spec: z.string().optional(),
  pinLabels: z.array(z.string()).optional().describe('nhãn chân theo thứ tự chân của ký hiệu'),
});
tool('move_symbols', 'Dời thiết bị đi (dx, dy) px, hoặc tới (x, y) nếu chỉ một thiết bị.', {
  sheet,
  symbols: refs,
  dx: z.number().optional(),
  dy: z.number().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
});
tool('rotate_symbols', 'Xoay thiết bị 90° theo chiều kim đồng hồ (times lần).', {
  sheet,
  symbols: refs,
  times: z.number().int().min(1).max(3).optional(),
});
tool('remove_symbols', 'Xoá thiết bị (kèm dây nối vào chúng).', { sheet, symbols: refs });

tool(
  'connect',
  'Nối dây giữa hai chân. Chân ghi theo id chân hoặc nhãn chân. Trả về dây mới (id, số dây).',
  {
    sheet,
    from: ref,
    fromPin: z.string(),
    to: ref,
    toPin: z.string(),
  },
);
tool('update_wire', 'Sửa số dây, loại cáp, màu của một dây.', {
  sheet,
  wire: z.string().describe('id dây hoặc số dây'),
  number: z.string().optional(),
  cableType: z.string().optional(),
  color: z.string().optional(),
});
tool('remove_wire', 'Xoá một dây.', { sheet, wire: z.string().describe('id dây hoặc số dây') });

tool('get_panel', 'Nội dung trang layout tủ: kích thước, thiết bị (id, loại, mã, x, y mm, rộng, cao, xoay).', { panel });
tool('add_device', 'Đặt thiết bị lên layout tủ tại (x, y) mm: loại chung (type) hoặc thiết bị thật của hãng đúng kích thước (part). Trả về id.', {
  panel,
  type: z.string().optional().describe('type trong list_device_types; không cần khi có part'),
  part: part.optional(),
  x: z.number(),
  y: z.number(),
  tag: z.string().optional(),
});
tool('update_device', 'Sửa mã, thông số của một thiết bị trên layout tủ, hoặc gán thiết bị thật của hãng (part) cho nó.', {
  panel,
  device: ref,
  tag: z.string().optional(),
  spec: z.string().optional(),
  part: part.optional().describe('mã trong list_parts; chuỗi rỗng = bỏ gán'),
});
tool('move_devices', 'Dời thiết bị layout đi (dx, dy) mm, hoặc tới (x, y) nếu chỉ một thiết bị.', {
  panel,
  devices: refs,
  dx: z.number().optional(),
  dy: z.number().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
});
tool('rotate_devices', 'Xoay thiết bị layout 90°.', { panel, devices: refs });
tool('remove_devices', 'Xoá thiết bị layout.', { panel, devices: refs });

tool('renumber', 'Đánh lại mã thiết bị và/hoặc số dây theo quy tắc của dự án.', {
  devices: z.boolean().optional(),
  wires: z.boolean().optional(),
});
tool('check_project', 'Kiểm tra dự án (trùng mã, chân chưa đấu, …). Trả về danh sách lỗi/cảnh báo.', {});
tool('undo', 'Hoàn tác thao tác cuối trong app (như Ctrl+Z).', { steps: z.number().int().min(1).max(50).optional() });

await server.connect(new StdioServerTransport());
log('MCP sẵn sàng (stdio)');
