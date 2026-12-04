# 樟宜機場即時營運（LIVE · 非官方）

由 [changi-mini-airport v1.0.0](https://github.com/quviontech/changi-mini-airport/tree/v1.0.0)（純模擬版）分支出來，
接上社群 ADS-B 數據，讓人大概感受樟宜機場此刻的運作：哪些飛機在進場、哪條跑道在用、地面有多少飛機在滑行。

> 非官方、只供娛樂。數據來自社群接收站，可能延遲或缺漏；不少停泊中的飛機會關閉應答機。
> 場景是微縮示意：空中航跡按真實位置對應，地面滑行貼合場景滑行道，停泊機位為估計。

## 架構

```
瀏覽器 index.html ──GET /api/traffic──▶ 本地 dev-server（公開版改為讀 GitHub Actions 錄影 data/traffic.json）
                                          ├─ OpenSky Network  /api/states/all（含地面目標）
                                          ├─ adsb.fi          /api/v3/lat/../lon/../dist/40
                                          └─ adsbdb           /v0/callsign/..（航班號 → 航線）
```

- `index.html`：單一檔案 3D 場景。右上「● LIVE / ◎ 模擬」切換；模擬模式就是 v1.0.0 的模擬器。
- `lib/traffic.mjs`：取數據、快取、合併兩個來源（本地與 Worker 共用）。
- `tools/dev-server.mjs`：本地開發伺服器（Node，無外部套件）。
- `lib/routes.mjs`：航班號 → 航線（adsbdb），用來判斷抵達／離場。
- `lib/schedule.mjs`：離港時刻表（選用，AeroDataBox）。
- `tools/snapshot.mjs` + `.github/workflows/live-snapshot.yml`：公開版的錄影與發佈。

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

## 公開部署（GitHub Pages + Actions 延遲重播）

免費 ADS-B 數據源會封鎖雲端伺服器（Cloudflare Workers 實測全部被拒），但 GitHub Actions 取得到。
所以公開網站用「錄影 → 延遲重播」：

- `.github/workflows/live-snapshot.yml` 排程每 10 分鐘執行 `tools/snapshot.mjs`：連續取樣約 9 分鐘（每 10 秒一格），
  把錄影 `data/traffic.json` 與網頁一起發佈到 GitHub Pages。
- 網頁讀到錄影就依時間重播；播完換新錄影，沒有新錄影就由預測接手（畫面會標明「重播 · 錄於 HH:MM」）。
- GitHub 排程不保證準時：實測常常 1–2 小時才執行一次，所以兩段錄影之間大多是預測動畫。
- 選用：在 repo 的 Settings → Secrets 加入 `OPENSKY_CLIENT_ID` / `OPENSKY_CLIENT_SECRET`，地面數據會更密。

## 動畫平滑

- 地面：飛機沿滑行道路網（GNET）移動，有加速與煞車；新定位只會改變路網上的目標，不會直線切過草地或瞬移。
- 空中：以目標速度前饋，再於約 1 秒內收斂誤差，不會落後於數據或突然跳動。
- 失去訊號：停泊機保留 20 分鐘、滑行機 4 分鐘；空中機按航跡推算約 200 秒（通常已飛出畫面）才移除。
- 不倒退：預測跑在真實數據前面時，飛機停下（空中則減速）等真實位置追上，不會向後移動。
- 分道與間距：離場用外側滑行道、抵達用內側；同一路線前方有飛機就減速排隊（約 6–8 單位間距）。
- 預測速度按真實比例：滑行約 1 單位／秒、後推 0.5、著陸觸地約 4.5 減至 1.2、起飛約 36 秒加速離地。
- 路線光帶：抵達航班只顯示往機位的路線；停泊後才顯示離場路線。滑行中短暫停下（90 秒內）不算停泊，抵達航班停泊 20 分鐘以上才算後推。

## 地圖

三條跑道按真實位置與比例：02L（西）、航廈群、02C、Changi East（T5 興建中、02R 平行滑行道、兩條橫越 02C 的連接道）、02R（東）。
空中航跡按真實經緯度對應；地面滑行貼合場景滑行道；停泊機位為估計。

## 抵達還是離場？

用航班號（呼號）向 [adsbdb](https://www.adsbdb.com) 查航線：目的地是 WSSS＝抵達，出發地是 WSSS＝離場，其他（例如實里達、巴淡）＝不經樟宜。
查到的航線會長期快取（本地 `.cache/routes.json`；公開版由 Actions 快取保留），列表與卡片會顯示「由 MNL」「往 JED」。

## 連接各狀態（抵達與離場預測）

真實數據只會零散地給出狀態（進場、跑道上、滑行、停泊），中間用預測動畫連起來：

- 抵達：由最後真實位置沿進場線飛到所屬跑道（時間按真實距離／地速）→ 著陸滑跑 → 脫離道（02L 用 R1／R2／盡頭，02C 用對應出口）→ 滑行到預留機位 → 停泊；
  停好後自動接上過站後的離場預測。
- 離場：見下節。
- 只在該機真實數據變舊（>25 秒）時播放；每次有新數據都由真實狀態重新接上。預測途中從數據消失的飛機會繼續顯示。

## 起飛預測（估計起飛時間 → 路線 → 起飛）

- 有時刻表時：預計離開機位時間（AeroDataBox）+ 約 8 分鐘滑行 = 估計起飛時間。
  在 `.dev.vars` 加 `AERODATABOX_KEY=...`（RapidAPI），或在 repo Secrets 加 `AERODATABOX_KEY`。免費額度少，所以每 3 小時才取一次。
- 沒有時刻表時估算：剛著陸的飛機約 75–105 分鐘後起飛；停泊中的飛機約 15–55 分鐘後；見到開始滑行則數分鐘內起飛。
- 依估計時間生成場景路線：後推 → 內／外滑行道 → 等待點 → 進入跑道 → 起飛（方向跟隨目前運行方向 02／20）。
- 只在該機的真實數據變舊（例如延遲重播的錄影空檔）時播放預測動畫，畫面、事件與卡片都標明「預測」；
  新的真實數據一到就以真實為準，與預測矛盾（例如仍在機位）會修正並改為稍後。

## 數據來源與條款

- [OpenSky Network](https://opensky-network.org)：研究／非商業用途。
- [adsb.fi](https://adsb.fi)：開放數據 API，個人非商業用途，請遵守速率限制。
- [AeroDataBox](https://aerodatabox.com)（選用）：離港時刻表。
- [adsbdb](https://www.adsbdb.com)：航班號 → 航線。
- 跑道座標：[OurAirports](https://ourairports.com/data/)（公有領域）。
