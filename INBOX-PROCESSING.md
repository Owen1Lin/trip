# 收件匣定時整理步驟（給歐嗚的排程用）

用途：歐文／溫妮在網站「新增」頁置頂或「匯入」頁的「貼給歐嗚」收件匣貼 IG／Threads 連結、圖文文字或截圖，歐嗚定時檢查並整理成台灣活動寫回網站，兩人在手機上即時看到。

前置條件：Come 已在 Supabase 執行 `supabase/inbox.sql` 一次，且新版檔案已推上 GitHub。connector 說明見 `~/workspace/custom-connectors/custom.trip-supabase/CONNECTOR.md`（先讀它再操作）。

## 每次檢查的步驟

1. **讀 pending**
   ```text
   python3 ~/workspace/custom-connectors/custom.trip-supabase/bin/trip.py inbox
   ```
   回傳陣列（舊到新），每筆含 `id`、`content`、`image_data`（base64 data URL，可為 null）、`submitted_by`（owen/winnie）、`created_at`。
   - 若回傳 `[]`：沒有待處理項目，結束，不用通知 Come。
   - 若呼叫失敗（例如函式不存在）：代表 inbox.sql 可能還沒跑，不要重試迴圈，通知 Come 確認 SQL 是否已執行。

2. **逐筆解析**
   - `content` 有連結：判斷平台（instagram.com → Instagram；threads.net／threads.com → Threads；其他 → 其他），盡量讀取公開貼文內容抓地點、店名、活動時間、摘要。讀不到公開內容時，只用連結本身與文字推斷，不要編造店名或時間。
   - `content` 是純文字：直接從文字抓地點／時間／摘要。
   - `image_data` 非空：把 base64 解碼存成暫存圖片檔後用讀圖方式看截圖內容（店名、地址、活動日期等）。圖片只作整理依據，不要轉傳或公開。
   - 判斷日期：貼文有明確活動日期且在未來 → `status: "scheduled"` 並填 `event_date`（YYYY-MM-DD）與起訖時間（HH:MM，台灣時間）；沒有明確日期或只是想去的地點 → `status: "idea"` 進靈感池，不填日期。
   - 分類從 美食／景點／購物／交通／住宿／自訂 擇一；座標（lat/lng）查得到可靠值才填，查不到留空（只出現在清單、不上地圖）。

3. **寫入活動**
   ```text
   python3 ~/workspace/custom-connectors/custom.trip-supabase/bin/trip.py upsert-activity < activity.json
   ```
   JSON 欄位：`title`（必填，≤150 字）、`place`、`category`、`event_date`、`start_time`、`end_time`、`summary`（一句話）、`notes`、`source_platform`、`source_url`（原始連結）、`lat`、`lng`、`status`、`created_by: "member_muse"`。
   一筆收件匣若含多個地點／活動，可寫入多筆活動。
   寫入前先 `trip.py activities` 讀現有清單，避免重複加入同一地點同一天。

4. **更新收件匣狀態**
   ```text
   python3 ~/workspace/custom-connectors/custom.trip-supabase/bin/trip.py update-inbox < update.json
   ```
   - 成功：`{"id": "<id>", "status": "done", "result_note": "已加入靈感池：<地點>"}` 或「已排入 <日期>：<地點>」。result_note 會顯示在網站收件匣給溫妮看，寫人話、一句話。
   - 無法處理（連結失效、內容看不出地點、圖片模糊）：`{"id": "<id>", "status": "failed", "result_note": "<原因，請補文字說明>"}`。不要把看不懂的項目硬寫成活動。
   - 寫入活動失敗時不要標 done；保留 pending 下次再試，或標 failed 並說明。

5. **回報**
   - 有處理到項目時，在主對話簡短告訴 Come：處理了幾筆、加入了什麼（地點＋日期或靈感池）、有沒有失敗需要補資訊。
   - 全部 pending 為空或只有失敗已標記時，不用特別通知（除非失敗需要 Come／溫妮補資訊）。

## 注意

- 不要執行 trip-repo 原始 repo 的檔案；所有讀寫都走 trip.py connector。
- 不要把 image_data 或貼文內容貼到公開場合；result_note 只寫整理結果。
- 同一筆不要重複處理：以 status 為準，只處理 pending；update-inbox 成功後該筆不會再出現在 inbox 讀取結果。
- 建議排程頻率：每 30 分鐘一次（Come 與主 agent 決定後再建立 cron）。
