// Cloudflare Worker：公開版的 /api/traffic 代理（與本地 tools/dev-server.mjs 共用 lib/traffic.mjs）
//   - 為瀏覽器加上 CORS（OpenSky / adsb.fi 不允許網頁直接呼叫）
//   - 收起 OpenSky 帳戶金鑰（wrangler secret put OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET）
//   - 以 Cache API 快取 5 秒，多人同時觀看也只向上游取一次
import { createTraffic } from '../lib/traffic.mjs';

let traffic = null;
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const cors = { 'Access-Control-Allow-Origin': env.ALLOW_ORIGIN || '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (url.pathname !== '/api/traffic') return new Response('changi-live traffic proxy · GET /api/traffic', { headers: cors });
    const cache = caches.default, key = new Request(url.origin + '/api/traffic');
    let res = await cache.match(key);
    if (!res) {
      traffic ||= createTraffic(env);
      res = new Response(JSON.stringify(await traffic.get()), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=5' } });
      ctx.waitUntil(cache.put(key, res.clone()));
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  },
};
