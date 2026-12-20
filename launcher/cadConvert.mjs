// Bộ chuyển DWG ⇄ DXF cho module CAD, dùng chung cho "npm run dev" (vite.config.ts) và launcher (server.mjs).
// Dùng ODA File Converter (nếu đã cài) hoặc LibreDWG (giải nén ở tools/libredwg hoặc có trong PATH).
//   GET  /api/cad/status              → { available, tool, message }
//   POST /api/cad/convert?to=dxf|dwg  (body: file) → file đã chuyển
//   GET  /api/font/arial.ttf          → phông Arial của Windows, để nhúng vào PDF dạng vector
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX = 200 * 1024 * 1024;

function onPath(name) {
  const dirs = (process.env.PATH ?? '').split(path.delimiter);
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const d of dirs) {
    if (!d) continue;
    for (const e of exts) {
      const p = path.join(d.replace(/"/g, ''), name + e);
      if (existsSync(p)) return p;
    }
  }
  return null;
}

function findOda() {
  const roots = [process.env['ProgramFiles'] ?? 'C:\\Program Files', process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'];
  for (const root of roots) {
    const oda = path.join(root, 'ODA');
    if (!existsSync(oda)) continue;
    try {
      // Bản mới nhất trước ("ODAFileConverter 25.12.0").
      const dirs = readdirSync(oda).filter((d) => /ODAFileConverter/i.test(d)).sort().reverse();
      for (const d of dirs) {
        const exe = path.join(oda, d, 'ODAFileConverter.exe');
        if (existsSync(exe)) return exe;
      }
    } catch {
      /* không có quyền đọc */
    }
  }
  return onPath('ODAFileConverter');
}

/** LibreDWG giải nén trong dự án (tools/libredwg), nếu không thì tìm trong PATH. */
function findLibre(name) {
  const local = path.join(PROJECT, 'tools', 'libredwg', name + (process.platform === 'win32' ? '.exe' : ''));
  return existsSync(local) ? local : onPath(name);
}

function findTool() {
  const exe = findOda();
  if (exe) return { kind: 'oda', exe };
  const d2d = findLibre('dwg2dxf');
  if (d2d) return { kind: 'libredwg', dwg2dxf: d2d, dxf2dwg: findLibre('dxf2dwg') };
  return null;
}

const NO_TOOL =
  'Chưa cài công cụ chuyển DWG. Cài "ODA File Converter" (miễn phí, opendesign.com/guestfiles/oda_file_converter) ' +
  'hoặc LibreDWG (giải nén vào thư mục tools/libredwg của dự án), rồi mở lại phần mềm. Trong lúc chờ: lưu/mở file .DXF.';

function run(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 120_000, windowsHide: true }, (err, _out, stderr) => {
      if (err) reject(new Error(String(stderr || err.message)));
      else resolve();
    });
  });
}

async function convert(tool, input, to) {
  const from = to === 'dxf' ? 'dwg' : 'dxf';
  const work = await mkdtemp(path.join(os.tmpdir(), 'eplan-cad-'));
  try {
    const inDir = path.join(work, 'in');
    const outDir = path.join(work, 'out');
    await Promise.all([mkdir(inDir), mkdir(outDir)]);
    const inFile = path.join(inDir, `drawing.${from}`);
    await writeFile(inFile, input);
    if (tool.kind === 'oda') {
      // ODAFileConverter "in" "out" version type recurse audit filter
      await run(tool.exe, [inDir, outDir, 'ACAD2018', to.toUpperCase(), '0', '1', `*.${from.toUpperCase()}`]);
    } else if (to === 'dxf') {
      await run(tool.dwg2dxf, ['-y', '-o', path.join(outDir, 'drawing.dxf'), inFile]);
    } else {
      if (!tool.dxf2dwg) throw new Error('LibreDWG trên máy này không có dxf2dwg: không lưu được DWG, hãy lưu DXF.');
      // R2000 là đời LibreDWG ghi ổn định nhất.
      await run(tool.dxf2dwg, ['-y', '--as', 'r2000', '-o', path.join(outDir, 'drawing.dwg'), inFile]);
    }
    const files = (await readdir(outDir)).filter((f) => f.toLowerCase().endsWith('.' + to));
    if (!files.length) throw new Error('Công cụ chuyển không tạo ra file kết quả (file nguồn có thể bị lỗi).');
    return await readFile(path.join(outDir, files[0]));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

function json(res, code, body) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

/** Xử lý /api/cad/*; trả về true nếu đã xử lý yêu cầu này. */
/** Arial files the PDF export may embed (Vietnamese text as real text, not pictures). */
const FONTS = new Set(['arial.ttf', 'arialbd.ttf', 'ariali.ttf', 'arialbi.ttf']);

function serveFont(res, name) {
  const dir = path.join(process.env.WINDIR ?? 'C:\\Windows', 'Fonts');
  readFile(path.join(dir, name))
    .then((buf) => {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'font/ttf');
      res.setHeader('Cache-Control', 'max-age=86400');
      res.end(buf);
    })
    .catch(() => json(res, 404, { error: 'Không có phông ' + name }));
}

export function handleCadApi(req, res) {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname.startsWith('/api/font/')) {
    const name = url.pathname.slice('/api/font/'.length).toLowerCase();
    if (!FONTS.has(name) || req.method !== 'GET') return json(res, 404, { error: 'Không có phông này' }), true;
    serveFont(res, name);
    return true;
  }
  if (url.pathname === '/api/cad/status') {
    const tool = findTool();
    json(
      res,
      200,
      tool
        ? { available: true, tool: tool.kind === 'oda' ? 'ODA File Converter' : 'LibreDWG', message: 'Sẵn sàng đọc/lưu DWG' }
        : { available: false, tool: null, message: NO_TOOL },
    );
    return true;
  }
  if (url.pathname !== '/api/cad/convert') return false;
  if (req.method !== 'POST') return json(res, 405, { error: 'Chỉ nhận POST' }), true;
  const to = url.searchParams.get('to') === 'dwg' ? 'dwg' : 'dxf';
  const tool = findTool();
  if (!tool) return json(res, 501, { error: NO_TOOL }), true;
  const chunks = [];
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size <= MAX) chunks.push(c);
  });
  req.on('end', () => {
    if (size > MAX) return json(res, 413, { error: 'File quá lớn (tối đa 200 MB).' });
    if (!size) return json(res, 400, { error: 'Không có dữ liệu file.' });
    convert(tool, Buffer.concat(chunks), to)
      .then((out) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', to === 'dxf' ? 'application/dxf' : 'application/acad');
        res.end(out);
      })
      .catch((e) => json(res, 500, { error: `Chuyển ${to === 'dxf' ? 'DWG → DXF' : 'DXF → DWG'} thất bại: ${e.message}` }));
  });
  return true;
}
