// GitHub Actions 錄影：連續取樣數分鐘的即時交通，與網頁一起輸出到 site/（再由 Pages 發佈）
//   node tools/snapshot.mjs site            # 預設 54 格 × 10 秒 ≈ 9 分鐘
// 環境變數：SNAP_FRAMES、SNAP_STEP_S、OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET（選用，GitHub Secrets）
import fs from 'node:fs';
import path from 'node:path';
import { createTraffic } from '../lib/traffic.mjs';
import { createSchedule, fileStore } from '../lib/schedule.mjs';
import { createRoutes } from '../lib/routes.mjs';

const OUT = path.resolve(process.argv[2] || 'site');
const FRAMES = Number(process.env.SNAP_FRAMES || 54), STEP = Number(process.env.SNAP_STEP_S || 10)*1000;
const auth = !!(process.env.OPENSKY_CLIENT_ID && process.env.OPENSKY_CLIENT_SECRET);
const traffic = createTraffic({ ...process.env, OPENSKY_TTL_S: auth ? '20' : '90', ADSBFI_TTL_S: '9' });
const r = (v, k) => v == null ? v : Math.round(v*k)/k;
const sleep = ms => new Promise(res => setTimeout(res, ms));

const frames = [];
for (let i = 0; i < FRAMES; i++) {
  const t0 = Date.now();
  try {
    const f = await traffic.get();
    frames.push({ now: f.now, sources: f.sources, ac: f.ac.map(a => ({ ...a, lat: r(a.lat, 1e5), lon: r(a.lon, 1e5), alt: r(a.alt, 1), gs: r(a.gs, 10), trk: r(a.trk, 10), vr: r(a.vr, 100), age: r(a.age, 10) })) });
    console.log(`frame ${i + 1}/${FRAMES}: ${f.ac.length} targets · opensky ${f.sources.opensky.ok ? 'ok' : f.sources.opensky.err} · adsb.fi ${f.sources.adsbfi.ok ? 'ok' : f.sources.adsbfi.err}`);
  } catch (e) { console.log(`frame ${i + 1}: ${e}`); }
  if (i < FRAMES - 1) await sleep(Math.max(0, STEP - (Date.now() - t0)));
}

fs.mkdirSync(path.join(OUT, 'data'), { recursive: true });
for (const f of ['index.html', '.nojekyll']) fs.copyFileSync(f, path.join(OUT, f));
const ok = frames.filter(f => f.ac.length);
// 航線（adsbdb）：.cache/routes.json 跨次保留，每次最多補查 40 個新呼號
const routes = await createRoutes({ ROUTES_MAX_PER_CALL: '40' }, undefined, await fileStore(path.resolve('.cache', 'routes.json')))
  .lookup(ok.flatMap(f => f.ac.map(a => a.cs)), true).catch(() => ({}));
console.log(`routes: ${Object.keys(routes).length} known`);
fs.writeFileSync(path.join(OUT, 'data', 'traffic.json'), JSON.stringify({
  snapshot: true, recorded: ok.length ? [ok[0].now, ok[ok.length - 1].now] : [Date.now(), Date.now()], routes, frames: ok,
}));
console.log(`wrote ${ok.length} frames → ${path.join(OUT, 'data', 'traffic.json')}`);
// 時刻表（選用）：.cache/schedule.json 由 actions/cache 跨次保留，3 小時才向 AeroDataBox 取一次
const sched = await createSchedule(process.env, undefined, await fileStore(path.resolve('.cache', 'schedule.json'))).get();
fs.writeFileSync(path.join(OUT, 'data', 'schedule.json'), JSON.stringify(sched));
console.log(`schedule: ${sched.ok ? sched.flights.length + ' departures' : sched.err}`);
