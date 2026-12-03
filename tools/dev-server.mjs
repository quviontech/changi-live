// 本地開發伺服器（Node，無外部套件）：靜態檔案（no-cache）+ /api/traffic 即時交通代理
//   node tools/dev-server.mjs                 # 埠 8124，全部網卡（區域網路可用 iPad 測試）
//   node tools/dev-server.mjs 8125 127.0.0.1  # 只限本機
// OpenSky 帳戶（選用）：在專案根目錄建立 .dev.vars（已列入 .gitignore）：
//   OPENSKY_CLIENT_ID=...
//   OPENSKY_CLIENT_SECRET=...
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTraffic } from '../lib/traffic.mjs';
import { createSchedule, fileStore } from '../lib/schedule.mjs';
import { createRoutes } from '../lib/routes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv[2] || 8124), HOST = process.argv[3] || '0.0.0.0';
const env = { ...process.env };
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.dev.vars'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m) env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
} catch { /* 沒有 .dev.vars：匿名模式 */ }
const traffic = createTraffic(env);
const routes = createRoutes(env, undefined, await fileStore(path.join(ROOT, '.cache', 'routes.json')));
const schedule = createSchedule(env, undefined, await fileStore(path.join(ROOT, '.cache', 'schedule.json')));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/schedule') {
    const body = JSON.stringify(await schedule.get());
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    res.end(body); return;
  }
  if (url.pathname === '/api/traffic') {
    try {
      const d = await traffic.get();
      d.routes = routes.lookup(d.ac.map(a => a.cs));               // 航班號 → 航線（已快取的；缺的背景補查）
      const body = JSON.stringify(d);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
      res.end(body);
    } catch (e) { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: String(e) })); }
    return;
  }
  let p = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
  if (!p.startsWith(ROOT) || /[\\/]\.(dev\.vars|git|cache)/.test(p)) { res.writeHead(403); res.end(); return; }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(PORT, HOST, () => {
  console.log(`changi-live dev server  http://127.0.0.1:${PORT}/   (OpenSky ${env.OPENSKY_CLIENT_ID ? '已登入' : '匿名，約每 4 分鐘更新'})`);
  if (HOST === '0.0.0.0') for (const list of Object.values(os.networkInterfaces())) for (const a of list || [])
    if (a.family === 'IPv4' && !a.internal) console.log(`  區域網路：http://${a.address}:${PORT}/`);
});
