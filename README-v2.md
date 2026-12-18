# 目前版本（taiwan-v2-12，2026-12-18）

唯一一版，取代先前所有 zip（精簡版、長活動包、合併包都不要再部署）。
保留：行事曆、地圖＋篩選、活動卡＋想去地點、收件匣、手動新增、Google 地標上傳、舊九州編輯器、共同手帳、備份匯出/匯入、回憶區、Email OTP、Realtime 與長期間活動。
2026-12-18 依 Come 指示刪除匯入功能頁與底部「匯入」分頁；Google 地標上傳移到新增頁。連結匯入、圖片/文字匯入＋OCR 與匯入歷史不再提供入口，相關後端資料未刪除。同日行事曆改為只顯示一週（週一至週日），可用左右箭頭切換週次，節省手機頁面空間；沒有日期的地點改以「想去地點」呈現，可依地區篩選、導航、排入日期或標記已去過（supabase/visited-places.sql 已執行）。同日晚間所有活動／地點卡改為預設收合，只顯示標題與剩餘時間標籤，點標題才展開日期、時間、地點、摘要、備註與操作按鈕。
部署：推 GitHub 即可；長活動 SQL 已於 2026-12-17 執行並驗證。

## 長期間活動

- 展覽、快閃店、特賣這種辦一段時間的活動，只建**一張卡**：`event_date` 是開始日、`end_date` 是結束日，不會每天複製。
- 卡片顯示期間（例如「12/20 – 1/15」）和狀態標籤：還沒開始顯示「12/20 開始」，進行中顯示「進行中・剩 N 天」，剩 3 天內變醒目的「快結束・剩 N 天」。
- 行事曆在期間內每一天都標記小點；清單上方有「進行中／即將開始的長活動」專區，卡片只出現一次，結束後自動消失。
- 新增頁表單多了「結束日期（長活動才填）」；沒填就是一般單日活動。地圖圖釘在期間內任一天都顯示。

---

# 旅行手帳 v2：台灣活動＋回憶區

## 改了什麼

- **主要區塊（行程頁）**：九州五天固定行程退場，改成只顯示一週的週一至週日行事曆（可切換週次、今天高亮、有活動的日期顯示小點），點日期看當天活動扼要卡（時間、地點、分類、摘要、來源連結）。
- **地圖優先**：行事曆下方是 Leaflet＋OpenStreetMap 台灣地圖（免 API key），只顯示當天已排活動與想去地點中帶座標的地點，可依分類篩選；點圖釘跳到對應卡片，點卡片定位到圖釘。沒有座標的活動不會出現在地圖上。
- **想去地點**：還沒排日期的地點（status = `idea`）列在行程頁下方，顯示地區、地址、營業資訊與附近可順遊地點，可依地區篩選、導航、排入日期；去過後標記 status = `visited` 收進已去過區。
- **回憶區**：底部導覽最後一個分頁「回憶」（行程／新增／共同手帳／回憶），顯示 Supabase `trip_memories` 的回憶卡（九州五天已存入），下方保留九州行程原始紀錄。
- **新增頁**：收件匣置頂，另有「上傳 Google 地標檔」與手動新增台灣活動表單；不填日期自動進想去地點。Google 地標上傳支援 Google Takeout 的 CSV／JSON／KML，本機解析、只篩台灣範圍（緯度 21.5–25.5、經度 119–122.5），勾選預覽後加入想去地點。
- **即時更新**：訂閱 Supabase Realtime 的 `trip_activities` 與 `trip_memories` 變更，小M 或另一位寫入後頁面自動刷新。
- 登入（Google＋email 連結）、成員檢查、九州 snapshot 資料都沒動。快取版本號已更新為 `taiwan-v2-1`。
- 新增檔案：`v2.js`、`v2.css`、`supabase/taiwan-activities.sql`；修改：`index.html`、`cloud.js`（開放已登入的 API 呼叫給 v2）、`mobile-ui.js`（新增／回憶分頁導覽）。

## 部署前要做的一件事（SQL）

在 Supabase SQL Editor 執行 **`supabase/taiwan-activities.sql`** 一次。它會：

1. 建立 `trip_activities` 表（台灣活動，含座標、來源、status scheduled/idea）與成員 RLS。
2. 建立小M 用的 token RPC：`muse_get_activities`、`muse_upsert_activity`（沿用既有 `muse_token_ok()`）。
3. 把 `trip_activities` 與 `trip_memories` 加入 Realtime publication。

沒執行這段 SQL 前，行程頁會顯示載入失敗提示，回憶區也無法即時更新。

## 部署方式

1. 把這個資料夾的檔案覆蓋到 GitHub repo `Owen1Lin/trip`（保留 repo 既有設定），commit 後 push。
2. GitHub Pages 會自動更新；手機上重新整理即可，版本號已更新不會吃到舊快取。
3. 之後丟 Threads／IG 活動給小M，小M 用 `muse_upsert_activity` 寫入，網站即時出現。

## 已知限制

- 地圖圖釘需要活動有 lat/lng；從貼文抓的活動若小M 沒補座標，只會出現在清單。
- Google Takeout 的「已儲存地點」CSV 常常只有名稱與連結、沒有座標；網站會嘗試從連結解析座標，解析不到的地標會被略過。JSON（GeoJSON）與 KML 格式座標最完整。
- Realtime 需要先執行上面的 SQL；若網路中斷，重新整理頁面會重新載入最新資料。

## 貼給歐嗚收件匣（taiwan-v2-2 新增）

- **新增頁置頂**有唯一的「貼給歐嗚」收件匣：溫妮（或歐文）把 IG／Threads 連結或貼文文字貼進去，可附一張截圖（前端自動壓縮到寬 1200px 以內的 JPEG），送出後下方即時顯示最近項目與處理狀態（待處理／已整理／無法處理）。
- 歐嗚定時檢查收件匣，整理成活動寫回行事曆／想去地點，並更新每筆狀態與說明。處理步驟見 `INBOX-PROCESSING.md`。

### 部署前要再做的一件事（SQL）

在 Supabase SQL Editor 執行 **`supabase/inbox.sql`** 一次。它會：

1. 建立 `trip_inbox` 表（content、image_data、submitted_by、status pending/done/failed、result_note、時間戳）與成員 RLS。
2. 建立歐嗚用的 token RPC：`muse_get_inbox`（讀 pending）、`muse_update_inbox`（更新狀態，沿用既有 `muse_token_ok()`）。
3. 把 `trip_inbox` 加入 Realtime publication。

沒執行這段 SQL 前，收件匣區塊會顯示載入失敗提示，其他功能不受影響。執行後把更新的檔案推上 GitHub 即可（快取版本號 `taiwan-v2-12`）。
