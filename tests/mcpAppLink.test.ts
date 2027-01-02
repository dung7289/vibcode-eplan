import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
// @ts-expect-error plain JavaScript module of the MCP server
import { createAppLink } from '../mcp/appLink.mjs';

/**
 * Two programs (Claude, Antigravity) draw in the app at once: the second MCP server passes its
 * calls through the first, and takes over when the first ends.
 */
interface Link {
  call(method: string, params?: unknown): Promise<unknown>;
  role: string;
  close(): void;
}

let port = 21000 + Math.floor(Math.random() * 20000);
const open: { close(): void }[] = [];
afterEach(() => open.splice(0).forEach((x) => x.close()));

const until = async (ok: () => boolean) => {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(ok()).toBe(true);
};
const link = (options = {}): Link => {
  const l: Link = createAppLink({ port, waitMs: 1500, retryMs: 50, timeoutMs: 1000, ...options });
  open.push(l);
  return l;
};
/** Stands for the app: answers with its name, the method and the parameters; connects again by itself. */
function app(name = 'app') {
  let ended = false;
  let ws: WebSocket;
  const connect = () => {
    ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: 'http://localhost:5173' });
    ws.on('message', (data) => {
      const { id, method, params } = JSON.parse(String(data));
      if (method === 'silent') return;
      ws.send(JSON.stringify(method === 'bad' ? { id, error: 'Không thấy trang' } : { id, result: [name, method, params] }));
    });
    ws.on('error', () => {});
    ws.on('close', (code) => !ended && code !== 4000 && setTimeout(connect, 30));
  };
  connect();
  open.push({ close: () => ((ended = true), ws.close()) });
}

describe('MCP servers sharing the app', () => {
  it('passes the calls of a second server on through the first', async () => {
    port++;
    const [a] = [link()];
    await until(() => a.role === 'host');
    const b = link();
    const c = link();
    await until(() => b.role === 'relay' && c.role === 'relay');
    app();
    // the same ids on every side: no answer goes to the wrong program
    const answers = await Promise.all([a.call('x', 1), b.call('x', 2), c.call('x', 3), b.call('x', 4), a.call('x', 5)]);
    expect(answers).toEqual([1, 2, 3, 4, 5].map((n) => ['app', 'x', n]));
    await expect(b.call('bad')).rejects.toThrow('Không thấy trang');
    await expect(b.call('silent')).rejects.toThrow('không trả lời');
  });

  it('takes the port over when the first server ends', async () => {
    port++;
    const a = link();
    await until(() => a.role === 'host');
    const b = link();
    await until(() => b.role === 'relay');
    app();
    await b.call('x');
    a.close();
    await until(() => b.role === 'host');
    expect(await b.call('y', 7)).toEqual(['app', 'y', 7]);
  });

  it('says so when the app is not connected', async () => {
    port++;
    const a = link({ waitMs: 100 });
    await until(() => a.role === 'host');
    const b = link({ waitMs: 400 });
    await expect(a.call('x')).rejects.toThrow('Chưa có app');
    await expect(b.call('x')).rejects.toThrow('Chưa có app');
  });

  it('turns away web pages that are not on this computer, also as a relay', async () => {
    port++;
    const a = link();
    await until(() => a.role === 'host');
    const refused = (path: string, origin?: string) =>
      new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, origin ? { origin } : {});
        ws.on('open', () => (ws.close(), resolve(false)));
        ws.on('error', () => resolve(true));
      });
    expect(await refused('/', 'https://example.com')).toBe(true);
    expect(await refused('/relay', 'https://example.com')).toBe(true);
    expect(await refused('/relay', 'http://localhost:5173')).toBe(true);
    // the way an older server sees a relay: not as the app
    expect(await refused('/', 'eplan-relay://mcp')).toBe(true);
  });
});
