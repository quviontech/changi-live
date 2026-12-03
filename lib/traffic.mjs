// 樟宜機場附近的即時空中／地面交通：OpenSky Network（含地面目標）+ adsb.fi（補充），合併成統一格式。
// 同一份程式碼供本地開發伺服器（tools/dev-server.mjs）與 Cloudflare Worker（worker/index.mjs）使用。
//
// 輸出：
// { now, sources: { opensky: {ok, age, auth, err}, adsbfi: {ok, age, err} },
//   ac: [{ hex, cs, type, reg, cat, lat, lon, alt, gnd, gs, trk, vr, age, src }] }
//   alt：公尺（地面為 null）；gs：m/s；trk：真航向（度）；vr：m/s；age：位置距今秒數

export const BBOX = { lamin: 0.95, lamax: 1.8, lomin: 103.5, lomax: 104.5 };   // ≈ 95 × 110 km，OpenSky 計 1 credit
const CENTER = { lat: 1.3592, lon: 103.9894 };
const FT = 0.3048, KT = 0.514444, FPM = 0.00508;
const TOKEN_URL = 'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';

const UA = { 'User-Agent': 'changi-live-viewer/1.0 (non-commercial hobby viewer)', Accept: 'application/json' };
export function createTraffic(env = {}, fetchFn = (...a) => fetch(...a)) {
  const auth = !!(env.OPENSKY_CLIENT_ID && env.OPENSKY_CLIENT_SECRET);
  // 匿名每日 400 credits → 約每 4 分鐘一次；註冊帳戶每日 4000 → 每 20 秒一次
  const OS_TTL = Number(env.OPENSKY_TTL_S || (auth ? 20 : 240))*1000;
  const FI_TTL = Number(env.ADSBFI_TTL_S || 8)*1000;
  const st = { os: { t: 0, at: 0, data: null, err: null, p: null }, fi: { t: 0, at: 0, data: null, err: null, p: null }, tok: { v: null, exp: 0 } };

  async function token() {
    if (st.tok.v && Date.now() < st.tok.exp - 60000) return st.tok.v;
    const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: env.OPENSKY_CLIENT_ID, client_secret: env.OPENSKY_CLIENT_SECRET });
    const r = await fetchFn(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    if (!r.ok) throw new Error('OpenSky token HTTP ' + r.status);
    const j = await r.json();
    st.tok = { v: j.access_token, exp: Date.now() + (j.expires_in || 1800)*1000 };
    return st.tok.v;
  }

  async function pullOpenSky() {
    const q = new URLSearchParams({ ...BBOX, extended: '1' });
    const headers = { ...UA };
    if (auth) headers.Authorization = 'Bearer ' + await token();
    const r = await fetchFn('https://opensky-network.org/api/states/all?' + q, { headers });
    if (r.status === 429) throw new Error('OpenSky 額度已用完（429），retry-after ' + (r.headers.get('x-rate-limit-retry-after-seconds') || '?') + 's');
    if (!r.ok) throw new Error('OpenSky HTTP ' + r.status);
    const j = await r.json(), t = j.time || Date.now()/1000;
    return (j.states || []).filter(s => s[5] != null && s[6] != null).map(s => ({
      hex: s[0], cs: (s[1] || '').trim(), type: null, reg: null, cat: s[17] ?? null,
      lat: s[6], lon: s[5], gnd: !!s[8], alt: s[8] ? null : (s[13] ?? s[7]),
      gs: s[9], trk: s[10], vr: s[11], age0: Math.max(0, t - (s[3] || s[4] || t)), src: 'os',
    }));
  }

  async function pullFi() {
    const r = await fetchFn(`https://opendata.adsb.fi/api/v3/lat/${CENTER.lat}/lon/${CENTER.lon}/dist/40`, { headers: UA });
    if (!r.ok) throw new Error('adsb.fi HTTP ' + r.status);
    const j = await r.json();
    return (j.ac || []).filter(a => a.lat != null && a.lon != null).map(a => {
      const gnd = a.alt_baro === 'ground';
      const altFt = gnd ? null : (typeof a.alt_geom === 'number' ? a.alt_geom : a.alt_baro);
      return {
        hex: (a.hex || '').replace('~', ''), cs: (a.flight || '').trim(), type: a.t || null, reg: a.r || null, cat: a.category || null,
        lat: a.lat, lon: a.lon, gnd, alt: typeof altFt === 'number' ? altFt*FT : null,
        gs: a.gs != null ? a.gs*KT : null, trk: a.track ?? a.true_heading ?? null,
        vr: a.baro_rate != null ? a.baro_rate*FPM : (a.geom_rate != null ? a.geom_rate*FPM : null), age0: a.seen_pos ?? a.seen ?? 0, src: 'fi',
      };
    });
  }

  function refresh(s, ttl, fn) {                       // 到期才向上游取數據；同時間只發一個請求
    if (Date.now() - s.t < ttl) return Promise.resolve();
    if (!s.p) s.p = fn().then(d => { s.data = d; s.at = Date.now(); s.err = null; }, e => { s.err = String(e.message || e); })
      .finally(() => { s.t = Date.now(); s.p = null; });
    return s.p;
  }

  async function get() {
    await Promise.all([refresh(st.os, OS_TTL, pullOpenSky), refresh(st.fi, FI_TTL, pullFi)]);
    const now = Date.now(), m = new Map();
    for (const [s, list] of [[st.os, st.os.data], [st.fi, st.fi.data]]) for (const a of list || []) {
      const e = { ...a, age: a.age0 + (now - s.at)/1000 }; delete e.age0;
      const o = m.get(e.hex);
      if (!o) { m.set(e.hex, e); continue; }
      const [newer, older] = e.age < o.age ? [e, o] : [o, e];               // 取較新的位置，其餘欄位互補
      for (const k of ['cs', 'type', 'reg', 'cat', 'trk', 'gs', 'vr']) if (newer[k] == null || newer[k] === '') newer[k] = older[k];
      m.set(e.hex, newer);
    }
    const ac = [...m.values()].filter(a => a.age < 120);
    const info = s => ({ ok: !!s.data && !s.err, age: s.at ? Math.round((now - s.at)/1000) : null, err: s.err });
    return { now, sources: { opensky: { ...info(st.os), auth }, adsbfi: info(st.fi) }, ac };
  }
  return { get };
}
