#!/usr/bin/env node
// EPLAN-lite MCP server: a live bridge between Claude (stdio MCP) and the app open in a browser.
//
//   Claude ──stdio──▶ this server ──WebSocket ws://127.0.0.1:7357──▶ the app (tab with "Kết nối Claude" on)
//
// Each tool call is forwarded as {id, method, params}; the app runs it on its store (so it shows up
// on the drawing at once, with undo) and answers {id, result} or {id, error}.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { WebSocketServer } from 'ws';
import { z } from 'zod';

const PORT = Number(process.env.EPLAN_MCP_PORT ?? 7357);
const TIMEOUT_MS = 20000;
const log = (...a) => console.error('[eplan-lite mcp]', ...a);

// ---- WebSocket side (the app connects here) -----------------------------------------------

/** @type {import('ws').WebSocket | null} */
let app = null;
let wsError = null;
let nextId = 1;
const pending = new Map();

function localOrigin(origin) {
  if (!origin) return true; // non-browser test clients
  try {
    const h = new URL(origin).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost');
  } catch {
    return false;
  }
}

const wss = new WebSocketServer({
  host: '127.0.0.1',
  port: PORT,
  verifyClient: ({ origin }) => localOrigin(origin),
});
wss.on('listening', () => log(`đang chờ app tại ws://127.0.0.1:${PORT}`));
wss.on('error', (e) => {
  wsError = e.code === 'EADDRINUSE' ? `Cổng ${PORT} đang bị chiếm (có thể một MCP server khác đang chạy).` : String(e.message ?? e);
  log(wsError);
});
wss.on('connection', (ws) => {
  if (app && app.readyState === app.OPEN) app.close(4000, 'Một tab khác đã kết nối');
  app = ws;
  log('app đã kết nối');
  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error) p.reject(new Error(msg.error));
    else p.resolve(msg.result);
  });
  ws.on('close', () => {
    if (app === ws) app = null;
    for (const [id, p] of pending) {
      clearTimeout(p.timer);
      p.reject(new Error('App đã ngắt kết nối giữa chừng.'));
      pending.delete(id);
    }
  });
});

function call(method, params = {}) {
  if (wsError) return Promise.reject(new Error(wsError));
  if (!app || app.readyState !== app.OPEN) {
    return Promise.reject(
      new Error(
        'Chưa có app EPLAN-lite nào kết nối. Mở app trong trình duyệt và bật nút "Claude" (Kết nối Claude/MCP) trên thanh công cụ.',
      ),
    );
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`App không trả lời sau ${TIMEOUT_MS / 1000}s (${method}).`));
    }, TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    app.send(JSON.stringify({ id, method, params }));
  });
}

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
    ].join('\n'),
  },
);

const ok = (result) => ({ content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 1) }] });
const fail = (e) => ({ content: [{ type: 'text', text: `Lỗi: ${e.message ?? e}` }], isError: true });

/** Register a tool that just forwards its arguments to the app method of the same name. */
function tool(name, description, shape) {
  server.registerTool(name, { description, inputSchema: shape }, async (args) => {
    try {
      return ok(await call(name, args ?? {}));
    } catch (e) {
      return fail(e);
    }
  });
}

const sheet = z.string().optional().describe('id hoặc tên trang sơ đồ; bỏ trống = trang đang mở');
const panel = z.string().optional().describe('id hoặc tên trang layout tủ; bỏ trống = tủ đang mở');
const ref = z.string().describe('id hoặc mã thiết bị (ví dụ "-K1")');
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
tool('update_symbol', 'Sửa mã, thông số, nhãn chân của một thiết bị.', {
  sheet,
  symbol: ref,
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
tool('add_device', 'Đặt thiết bị lên layout tủ tại (x, y) mm. Trả về id.', {
  panel,
  type: z.string().describe('type trong list_device_types'),
  x: z.number(),
  y: z.number(),
  tag: z.string().optional(),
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
