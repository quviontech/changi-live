// 航班號（呼號）→ 航線：adsbdb（https://www.adsbdb.com，免費、免金鑰）。
// 航線很少變，所以長期快取（有結果 3 日、查無 12 小時），並可用 store 存檔跨程序重用；每次最多補查少量呼號。
//
// lookup(callsigns, wait) → { 呼號: { o, oi, on, d, di, dn } }   o/d：出發／目的地 ICAO，oi/di：IATA，on/dn：城市

const UA = 'changi-live-viewer/1.0 (non-commercial hobby viewer)';
export function createRoutes(env = {}, fetchFn = (...a) => fetch(...a), store = null) {
  const cache = store?.load?.() || {};
  const POS = 3*86400000, NEG = 12*3600000, MAX = Number(env.ROUTES_MAX_PER_CALL || 12);
  let pending = null;
  const fresh = e => e && Date.now() - e.at < (e.none ? NEG : POS);

  async function fetchOne(cs) {
    const r = await fetchFn(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`, { headers: { Accept: 'application/json', 'User-Agent': UA } });
    if (r.status === 404) return { none: true, at: Date.now() };
    if (!r.ok) throw new Error('adsbdb HTTP ' + r.status);
    const fr = (await r.json())?.response?.flightroute;
    if (!fr || !fr.origin || !fr.destination) return { none: true, at: Date.now() };
    const o = fr.origin, d = fr.destination;
    return { o: o.icao_code, oi: o.iata_code, on: o.municipality || o.name, d: d.icao_code, di: d.iata_code, dn: d.municipality || d.name, at: Date.now() };
  }
  async function refresh(list) {
    const todo = list.filter(cs => !fresh(cache[cs])).slice(0, MAX);
    let changed = false;
    for (const cs of todo) {
      try { cache[cs] = await fetchOne(cs); changed = true; }
      catch { break; }                                            // 上游出錯就停，下次再試
    }
    if (changed) store?.save?.(cache);
  }
  function pick(list) {
    const out = {};
    for (const cs of list) { const e = cache[cs]; if (e && !e.none) { const { at, ...rest } = e; out[cs] = rest; } }
    return out;
  }
  /** 回傳已快取的航線；同時在背景補查缺少的（wait=true 時等補查完成） */
  function lookup(callsigns, wait = false) {
    const list = [...new Set(callsigns.map(c => (c || '').trim().toUpperCase()).filter(c => /^[A-Z]{3}\d/.test(c)))];
    if (!pending) pending = refresh(list).finally(() => { pending = null; });
    return wait ? pending.then(() => pick(list)) : pick(list);
  }
  return { lookup };
}
