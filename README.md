# 樟宜機場即時營運（LIVE · 非官方）

由 [changi-mini-airport v1.0.0](https://github.com/quviontech/changi-mini-airport/tree/v1.0.0)（純模擬版）分支出來，
接上社群 ADS-B 數據，讓人大概感受樟宜機場此刻的運作：哪些飛機在進場、哪條跑道在用、地面有多少飛機在滑行。

> 非官方、只供娛樂。數據來自社群接收站，可能延遲或缺漏；不少停泊中的飛機會關閉應答機。
> 場景是微縮示意：空中航跡按真實位置對應，地面滑行貼合場景滑行道，停泊機位為估計。

## 架構

```
瀏覽器 index.html ──GET /api/traffic──▶ 代理（本地 dev-server 或 Cloudflare Worker）
                                          ├─ OpenSky Network  /api/states/all（含地面目標）
                                          └─ adsb.fi          /api/v3/lat/../lon/../dist/40
```

- `index.html`：單一檔案 3D 場景。右上「● LIVE / ◎ 模擬」切換；模擬模式就是 v1.0.0 的模擬器。
- `lib/traffic.mjs`：取數據、快取、合併兩個來源（本地與 Worker 共用）。
- `tools/dev-server.mjs`：本地開發伺服器（Node，無外部套件）。
- `worker/index.mjs` + `wrangler.toml`：公開版代理（Cloudflare Workers，免費方案即可）。

## 本地執行

```powershell
node tools/dev-server.mjs          # http://127.0.0.1:8124/ ，同一 Wi-Fi 的 iPad 用印出的區域網路網址
```

OpenSky 匿名每日只有 400 credits，代理會自動每 4 分鐘才向 OpenSky 取一次（adsb.fi 每 8 秒）。
註冊免費 OpenSky 帳戶並建立 API client 後，在專案根目錄建立 `.dev.vars`（已被 git 忽略）：

```
OPENSKY_CLIENT_ID=你的 client id
OPENSKY_CLIENT_SECRET=你的 client secret
```

有帳戶時每 20 秒更新一次（每日約 4,000 credits）。

## 公開部署

1. Worker：`npx wrangler deploy`，再用 `npx wrangler secret put OPENSKY_CLIENT_ID` / `OPENSKY_CLIENT_SECRET` 放入金鑰。
2. 把 Worker 網址填入 `index.html` 的 `WORKER_API`（或網址加 `?api=https://.../api/traffic`）。
3. 網頁放 GitHub Pages。

## 數據來源與條款

- [OpenSky Network](https://opensky-network.org)：研究／非商業用途。
- [adsb.fi](https://adsb.fi)：開放數據 API，個人非商業用途，請遵守速率限制。
- 跑道座標：[OurAirports](https://ourairports.com/data/)（公有領域）。
