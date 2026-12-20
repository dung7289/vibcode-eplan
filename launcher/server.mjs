// Chạy phần mềm từ bản build (thư mục dist) tại http://localhost:5173 rồi mở cửa sổ ứng dụng.
// Giữ cổng 5173 để dữ liệu lưu trong trình duyệt (IndexedDB) không bị đổi chỗ.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleCadApi } from './cadConvert.mjs';

const PORT = Number(process.env.VE_DIEN_PORT) || 5173;
const URL_APP = `http://localhost:${PORT}/`;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const noBrowser = process.argv.includes('--no-browser');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.ttf': 'font/ttf', '.map': 'application/json', '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
};

function openApp() {
  if (noBrowser) return;
  const edges = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  const chromes = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  const exe = [...edges, ...chromes].find((p) => existsSync(p));
  if (exe) {
    // --app: mở như một phần mềm riêng (không thanh địa chỉ).
    spawn(exe, [`--app=${URL_APP}`, '--start-maximized'], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('cmd', ['/c', 'start', '', URL_APP], { detached: true, stdio: 'ignore' }).unref();
  }
}

async function alreadyRunning() {
  try {
    const r = await fetch(URL_APP, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

async function handle(req, res) {
  try {
    if (handleCadApi(req, res)) return; // đọc/lưu DWG của module CAD
    const path = decodeURIComponent(new URL(req.url, URL_APP).pathname);
    let file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    let info = await stat(file).catch(() => null);
    if (info?.isDirectory()) { file = join(file, 'index.html'); info = await stat(file).catch(() => null); }
    if (!info) { file = join(ROOT, 'index.html'); } // ứng dụng một trang
    const body = await readFile(file);
    // Only the hashed build files never change; index.html, sw.js, the manifest and icons may.
    const hashed = file.startsWith(join(ROOT, 'assets'));
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(body);
  } catch (e) {
    res.writeHead(500).end(String(e));
  }
}

function listen(host) {
  return new Promise((resolve, reject) => {
    const srv = createServer(handle);
    srv.once('error', reject);
    srv.listen(PORT, host, () => resolve(srv));
  });
}

if (!existsSync(join(ROOT, 'index.html'))) {
  console.error('Chưa có bản build (dist). Hãy chạy "CAI DAT.bat" trước.');
  process.exit(1);
}

if (await alreadyRunning()) {
  openApp();
  process.exit(0);
}

try {
  await listen('127.0.0.1');
} catch (e) {
  if (e.code === 'EADDRINUSE') { openApp(); process.exit(0); }
  throw e;
}
await listen('::1').catch(() => {}); // IPv6 có thể bị tắt
console.log(`Đang chạy tại ${URL_APP}`);
openApp();
