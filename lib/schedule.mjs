// 樟宜離港時刻表（選用）：AeroDataBox（RapidAPI），需環境變數 AERODATABOX_KEY。
// 免費額度很少，所以預設每 3 小時才取一次（一次涵蓋 -1h ~ +11h），並可用 store 存到檔案跨程序重用。
//
// 輸出：{ ok, err, fetchedAt, flights: [{ cs, num, airline, dest, destName, sched, est, term, gate, status, type, reg }] }
//   sched / est：預定／修訂離開機位時間（UTC 毫秒）

export function createSchedule(env = {}, fetchFn = (...a) => fetch(...a), store = null) {
  const key = env.AERODATABOX_KEY, host = env.AERODATABOX_HOST || 'aerodatabox.p.rapidapi.com';
  const TTL = Number(env.SCHEDULE_TTL_MIN || 180)*60000;
  let cache = store?.load?.() || null, pending = null;

  async function pull() {
    const now = Date.now(), loc = ms => new Date(ms + 8*3600000).toISOString().slice(0, 16);   // 樟宜當地時間（UTC+8）
    const url = `https://${host}/flights/airports/icao/WSSS/${loc(now - 3600000)}/${loc(now + 11*3600000)}` +
      '?direction=Departure&withLeg=false&withCancelled=false&withCodeshared=false&withCargo=true&withPrivate=false&withLocation=false';
    const r = await fetchFn(url, { headers: { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': host, Accept: 'application/json' } });
    if (!r.ok) throw new Error('AeroDataBox HTTP ' + r.status);
    const j = await r.json();
    const t = s => { if (!s) return null; const v = Date.parse(String(s).trim().replace(' ', 'T').replace(/Z?$/, 'Z')); return Number.isFinite(v) ? v : null; };
    const flights = (j.departures || []).map(f => ({
      cs: (f.callSign || '').replace(/\s/g, '').toUpperCase() || null, num: f.number || null, airline: f.airline?.name || null,
      dest: f.arrival?.airport?.iata || f.arrival?.airport?.icao || null, destName: f.arrival?.airport?.name || null,
      sched: t(f.departure?.scheduledTime?.utc), est: t(f.departure?.revisedTime?.utc) ?? t(f.departure?.runwayTime?.utc),
      term: f.departure?.terminal || null, gate: f.departure?.gate || null, status: f.status || null,
      type: f.aircraft?.model || null, reg: f.aircraft?.reg || null,
    })).filter(f => f.sched);
    return { ok: true, err: null, fetchedAt: now, flights };
  }

  async function get() {
    if (!key) return { ok: false, err: '未設定 AERODATABOX_KEY（改用估算起飛時間）', fetchedAt: null, flights: [] };
    if (cache && Date.now() - cache.fetchedAt < TTL) return cache;
    if (!pending) pending = pull().then(d => { cache = d; store?.save?.(d); return d; },
      e => ({ ...(cache || { flights: [], fetchedAt: null }), ok: !!cache, err: String(e.message || e) })).finally(() => { pending = null; });
    return pending;
  }
  return { get };
}

/** 簡單檔案快取（Node 用） */
export async function fileStore(file) {
  const fs = await import('node:fs'), path = await import('node:path');
  return {
    load() { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } },
    save(d) { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(d)); } catch { /* 忽略 */ } },
  };
}
