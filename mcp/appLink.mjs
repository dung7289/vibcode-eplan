// The link from MCP servers to the app, for several programs at once (Claude, Antigravity…).
//
//   program 1 ──▶ server A (host) ──WebSocket ws://127.0.0.1:7357──▶ the app
//   program 2 ──▶ server B (relay) ──ws://127.0.0.1:7357/relay──▶ server A
//
// Every program starts a server of its own, but the app connects to one port only. The first
// server holds the port; the next ones find it taken and pass their calls on through it. When
// the host ends, one of them takes the port and the app comes back to it by itself.
import { WebSocket, WebSocketServer } from 'ws';

const RELAY_PATH = '/relay';
/**
 * Origin of a relay. No web page can send it, and a host of an older version, which would take
 * a relay for the app, turns it away.
 */
const RELAY_ORIGIN = 'eplan-relay://mcp';

const NO_APP =
  'Chưa có app EPLAN-lite nào kết nối. Mở app trong trình duyệt và bật nút "Claude" (Kết nối Claude/MCP) trên thanh công cụ.';

function localOrigin(origin) {
  if (!origin) return true; // non-browser test clients
  try {
    const h = new URL(origin).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost');
  } catch {
    return false;
  }
}

/** Calls sent over one socket and waiting for their answer. */
function caller(timeoutMs) {
  let nextId = 1;
  const pending = new Map();
  return {
    send(ws, method, params) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`App không trả lời sau ${timeoutMs / 1000}s (${method}).`));
        }, timeoutMs);
        pending.set(id, { ws, resolve, reject, timer });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    answer(ws, data) {
      let msg;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      const p = pending.get(msg?.id);
      if (!p || p.ws !== ws) return;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error));
      else p.resolve(msg.result);
    },
    drop(ws) {
      for (const [id, p] of pending) {
        if (p.ws !== ws) continue;
        pending.delete(id);
        clearTimeout(p.timer);
        p.reject(new Error('App đã ngắt kết nối giữa chừng.'));
      }
    },
  };
}

/**
 * @param {{port: number, log?: (...a: unknown[]) => void, timeoutMs?: number, waitMs?: number, retryMs?: number}} options
 *   waitMs: how long a call waits for a connection (the app tries again every 3 s).
 */
export function createAppLink({ port, log = () => {}, timeoutMs = 20000, waitMs = 4000, retryMs = 1000 }) {
  /** @type {'starting' | 'host' | 'relay' | 'closed'} */
  let role = 'starting';
  /** @type {WebSocketServer | null} */
  let wss = null;
  /** The app (host) or the host (relay). @type {WebSocket | null} */
  let peer = null;
  let problem = '';
  let retry = null;
  const calls = caller(timeoutMs);

  const again = () => {
    if (role === 'closed') return;
    role = 'starting';
    // A little apart, so that two relays do not race for the port for long.
    retry = setTimeout(host, retryMs * (0.5 + Math.random()));
  };

  function host() {
    const server = new WebSocketServer({
      host: '127.0.0.1',
      port,
      verifyClient: ({ origin, req }) => (req.url === RELAY_PATH ? origin === RELAY_ORIGIN : localOrigin(origin)),
    });
    server.on('listening', () => {
      if (role === 'closed') return void server.close();
      wss = server;
      role = 'host';
      problem = '';
      log(`đang chờ app tại ws://127.0.0.1:${port}`);
    });
    server.on('error', (e) => {
      if (wss === server) return log(String(e.message ?? e));
      if (e.code === 'EADDRINUSE') return relay();
      problem = String(e.message ?? e);
      log(problem);
      again();
    });
    server.on('connection', (ws, req) => {
      ws.on('error', () => {});
      if (req.url === RELAY_PATH) return serveRelay(ws);
      if (peer?.readyState === WebSocket.OPEN) peer.close(4000, 'Một tab khác đã kết nối');
      peer = ws;
      log('app đã kết nối');
      ws.on('message', (data) => calls.answer(ws, data));
      ws.on('close', () => {
        if (peer === ws) peer = null;
        calls.drop(ws);
      });
    });
  }

  function serveRelay(ws) {
    log('thêm một phần mềm khác dùng chung kết nối');
    ws.on('message', async (data) => {
      let msg;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      if (typeof msg?.method !== 'string') return;
      let reply;
      try {
        reply = { id: msg.id, result: await call(msg.method, msg.params) };
      } catch (e) {
        reply = { id: msg.id, error: e.message || String(e) };
      }
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(reply));
    });
  }

  function relay() {
    if (role === 'closed') return;
    const ws = new WebSocket(`ws://127.0.0.1:${port}${RELAY_PATH}`, { origin: RELAY_ORIGIN, handshakeTimeout: 5000 });
    ws.on('open', () => {
      if (role === 'closed') return ws.close();
      role = 'relay';
      problem = '';
      peer = ws;
      log(`cổng ${port} do phần mềm khác giữ: dùng chung kết nối của nó`);
    });
    ws.on('message', (data) => calls.answer(ws, data));
    ws.on('error', () => {
      if (peer === ws) return;
      const text = `Cổng ${port} đang bị chương trình khác giữ mà không dùng chung được (có thể là MCP server bản cũ: khởi động lại phần mềm đang dùng nó).`;
      if (problem !== text) log(text);
      problem = text;
    });
    ws.on('close', () => {
      if (peer === ws) peer = null;
      calls.drop(ws);
      again();
    });
  }

  async function call(method, params = {}) {
    const end = Date.now() + waitMs;
    while (peer?.readyState !== WebSocket.OPEN) {
      if (Date.now() >= end) throw new Error(problem || NO_APP);
      await new Promise((r) => setTimeout(r, 50));
    }
    return calls.send(peer, method, params);
  }

  host();

  return {
    call,
    get role() {
      return role;
    },
    close() {
      role = 'closed';
      clearTimeout(retry);
      peer?.close();
      for (const c of wss?.clients ?? []) c.terminate();
      wss?.close();
    },
  };
}
