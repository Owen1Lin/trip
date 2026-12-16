# 歐文＆溫妮私人空間設定

網站： https://owen1lin.github.io/trip/

受邀成員可使用 Supabase 電子郵件驗證碼或既有 Google OAuth 登入，同一份行程由 `shared_trip_snapshots` 儲存。公開前端不含成員名單或管理金鑰；登入成功仍須通過資料庫 RLS 才能讀寫。

## 1. 資料庫邀請與 RLS

在既有專案的 SQL Editor 執行 `supabase/invited-email-otp.sql`。此遷移保留原本兩位成員、既有行程與 Google 登入，放寬邀請信箱及成員標記格式，並將成員檢查擴充至 email OTP。不要重新執行含 placeholder 的 `supabase/private-space.sql`。

以管理員在 SQL Editor 加入受邀成員，使用唯一、永久的 actor 代碼；日後活動會保存這個代碼：

```sql
insert into public.private_trip_members (email, display_name, actor)
values ('friend@example.com', '朋友', 'member_friend');
```

`actor` 限 `member_` 後接 2–32 個小寫英數或底線。更換顯示姓名可更新 `display_name`；撤銷邀請請刪除該行。不要把真實信箱提交至公開 repository。成員只可讀自己的邀請紀錄；登入後的成員目錄 RPC 只提供姓名及標記，不提供其他成員信箱。未受邀的已驗證帳號無法讀取目錄、行程或背景匯入任務。

## 2. Supabase Auth 驗證碼郵件

在 **Authentication → Providers → Email** 啟用 Email，保留既有 Google Provider。網站以 `/auth/v1/otp` 寄送並以 `/auth/v1/verify`（`type=email`）驗證。首次登入可能使用 Confirmation 範本，其後使用 Magic Link 範本；兩者都必須顯示 `{{ .Token }}`，不要只提供點擊連結。範本主旨與內容可設為：

- Confirmation 主旨：`旅行手帳電子郵件驗證碼`；內容：`<p>你的旅行手帳驗證碼：</p><p>{{ .Token }}</p><p>若非本人操作，請忽略此信。</p>`
- Magic Link 主旨：`旅行手帳登入驗證碼`；內容：`<p>你的旅行手帳登入驗證碼：</p><p>{{ .Token }}</p><p>若非本人操作，請忽略此信。</p>`

驗證碼長度與有效時間依 Supabase Auth 設定。網站接受 6–8 位數字，60 秒後可重寄。Supabase 內建郵件寄送有額度與頻率限制；大量成員需配置自己的 SMTP。OAuth 回呼 URL、Site URL 與 Redirect URLs 維持 `https://owen1lin.github.io/trip/`，Google Cloud 的 Supabase callback URL 維持 `https://lezobidxashxirzijveb.supabase.co/auth/v1/callback`。

目前專案免費方案使用預設郵件服務，Supabase 管理 API 拒絕修改範本（`auth.email_templates` 需升級或自訂 SMTP）。在範本可設定且已驗證實際郵件送達前，數字驗證碼登入不能視為正式可用。
方案或 SMTP 設好後，使用已安全設定的 `SUPABASE_ACCESS_TOKEN` 執行 `NODE_USE_ENV_PROXY=1 node scripts/configure-email-otp.mjs`，再於 Supabase Auth 面板核對兩份範本及實際收信；指令不輸出權杖。實測通過後，把 `cloud-config.js` 的 `emailCodeEnabled` 改為 `true` 並重新部署網站。未完成前，正式網站會停用寄碼按鈕並顯示原因。

## 3. 驗證共享行程

1. 歐文以自己的 Gmail 按「使用 Google 帳號登入」。登入身份是藍色。
2. 在任一天按底部「新增」，先選分類，再輸入多筆名稱、日期及時間，核對逐筆預覽後新增；之後可展開補充備註，按「儲存」。上午／下午依開始時間判定，未填時間顯示待確認。
3. 溫妮在另一個瀏覽器或裝置登入，她的身份是粉色，登入時載入同一份行程。
4. 修改後儲存，歐文按「載入共同手帳」看到更新。活動會顯示建立者及更新者姓名。
5. 新增一位受邀成員，以其信箱收取數字驗證碼，登入後確認綠色姓名標記並載入同一份行程。
6. 以未受邀的已驗證信箱嘗試登入，必須停留在登入畫面且不能讀寫共享資料；Google 未受邀帳號亦同。

任何新增、修改、刪除、完成、移動、複製或匯入都會顯示固定「儲存」提醒；伺服器成功回應且沒有更新的本地修改才解除。初始載入及手動載入若遇到使用者在等待中修改，不覆蓋新內容。

同步是明確的儲存／載入操作，不是即時共同編輯。成員同時修改會檢查版本；落後版本不能覆蓋另一位更新，請先匯出備份、載入最新行程，再合併修改。

## 私人資料與記住登入

私人行程只在核實會員後載入。同一瀏覽器首次登入後，以含 Supabase 專案及手帳 scope 的 `localStorage` key 保存登入憑證；重開頁面時先顯示不含私人內容的載入框架，同一次恢復合併使用者與會員驗證，通過後直接進入行程頁，再載入共同行程。到期時更新憑證；私人內容仍需後端核實使用者與會員資格。這不會把其他帳號變成會員，也不會繞過 RLS。

舊版 `sessionStorage` 登入會遷移至新憑證位置。行程草稿與版本基準仍留在各分頁的 `sessionStorage`；記住登入不會將未儲存的行程改成跨裝置同步。登出會移除登入憑證、清除私人內容與表單，並鎖定其他開啟的分頁。未儲存的修改請先保存到雲端或匯出；舊版行程 localStorage 不會被讀取或移除。

恢復登入時若暫時斷網或服務忙碌，會保留可重試的登入憑證，先鎖定私人畫面，讓使用者重新連線；登入被撤銷或會員資格不符則清除登入。瀏覽器禁止長期儲存時退回分頁保存並顯示提示。跨分頁更新憑證使用 Web Locks 協調，在鎖內重讀新憑證；不支援時以最新儲存憑證做安全重試。主動登出、清除網站資料、無痕模式或伺服器撤銷登入均可能需要重新登入。

姓名色彩標記方便協作，不是不可竄改的活動稽核。資料庫記錄的最後寫入者 UUID 由後端觸發器產生。

## 公開連結擷取與模型

GitHub Pages 無法安全保管模型金鑰，也不能直接跨來源擷取這些網站。請在同一個 Supabase 專案部署 `supabase/functions/link-import/`：

```sh
supabase functions deploy link-import --use-api --project-ref lezobidxashxirzijveb
```

函式使用 Edge Function 內建 `SUPABASE_URL`、`SUPABASE_ANON_KEY`，將登入者 JWT 傳至 `is_private_trip_member()` RPC 驗證電子郵件 OTP 或 Google OAuth 與會員；不使用 service role 繞過 RLS。若專案的新 JWT 簽署方式與平台 legacy JWT gate 不相容，可使用 `--no-verify-jwt` 部署；函式內仍須以 RPC 驗證，不能移除會員檢查。

可於 Supabase Edge Function secrets 設定以下伺服器變數，勿填入 `cloud-config.js`、聊天或公開 GitHub：

| 模型 | HTTPS OpenAI-compatible chat/completions 完整端點 | API 金鑰 | 實際模型名稱 |
| --- | --- | --- | --- |
| Qwen | `QWEN_MODEL_URL` | `QWEN_MODEL_KEY` | `QWEN_MODEL_NAME` |
| Llama | `LLAMA_MODEL_URL` | `LLAMA_MODEL_KEY` | `LLAMA_MODEL_NAME` |

本環境使用 OpenRouter：兩個端點皆為 `https://openrouter.ai/api/v1/chat/completions`，模型名稱分別為 `qwen/qwen3-30b-a3b-instruct-2507` 與 `meta-llama/llama-3.3-70b-instruct`。兩個 `MODEL_KEY` 可沿用同一把 OpenRouter key，僅存於 Supabase Edge Function secrets；不要放到瀏覽器設定。模型服務需有可用額度。

OpenRouter 的兩個模型請求使用其支援的 JSON 回應格式；其他供應商不附帶這項參數。回應僅接受 JSON 或完整外層 JSON 程式碼框，再逐字核對來源；額外正文、推理文字、截斷或無法解析的內容都安全降級，不從任意文字中猜取 JSON。

端點由部署者指定，瀏覽器不能指定模型伺服器；TLS 驗證保留，模型請求不跟隨重新導向。可選 `LINK_IMPORT_ORIGINS` 設定逗號分隔的精確網站 origin；預設允許 GitHub Pages origin 與 localhost／127.0.0.1 的 3000 埠。若採用其他部署網域，需增列 origin。

舊版 v1 保留 Google Maps、Threads 與 Instagram 白名單流程；新版 v2 接受公開 HTTPS 文章與支援平台來源，逐次驗證 DNS、公開 IP、重新導向、TLS、大小與逾時。只整理實際取得的正文、字幕及 metadata，不登入來源、不讀私人貼文。來源可能因登入要求、反爬蟲或缺少資料而失敗，前端保留原文、圖片及草稿，提示改貼文字／字幕／截圖；不以頁面標題冒充影片摘要。完整能力與限制見 [IMPORT.md](IMPORT.md)。

Maps 短網址解析成功且地點頁只回傳通用 metadata 時，可使用最後的 `/maps/place/<名稱>/` 路徑文字預填名稱，保留公開來源網址並標示「待確認」。只採網址明示的名稱，不以座標推測地址，也不產生電話、評分或營業時間。沒有名稱的 Maps 通用頁面與社群登入頁仍拒收。

文字模型接收實際取得的正文、字幕、OCR 文字或使用者貼上的內容；輸出須符合原始證據才能採用。未設定模型或模型失敗時保留原始資料與草稿並提示，不能宣稱模型成功。發布日期、營業時間與旅行安排分開，旅行日期及起訖時間由使用者填寫確認。名稱若無法從來源核實也留空。

前端與函式部署是兩個步驟。GitHub main 推送不會部署 Edge Function 或設定模型金鑰。部署後需以授權會員驗證三個真實公開來源、模型連線、非會員拒絕與無法讀取時的手動流程；fixtures 與模擬瀏覽器測試不能取代這些檢查。

匯入提示「前端版本不一致」時，表示載入的登入腳本沒有匯入方法，請先確認 Pages 部署成功，再重新整理；不是來源已讀取失敗。HTML 的 CSS／JavaScript URL 帶有共同版本參數，修改前端資源時應同步更新此版本，避免瀏覽器混用快取。匯入 API 的 404 表示尚未部署函式，422 表示來源限制或沒有可讀取公開資料；401／403 會鎖定私人頁面，不繼續提供登入中的手動草稿。

雲端環境的 Node.js 唯讀連線檢查需使用既有 HTTPS 代理：`NODE_USE_ENV_PROXY=1 node tests/supabase.test.cjs`。不要關閉 TLS 驗證。此設定只影響雲端測試程序，不會替瀏覽器登入或部署函式。

## GitHub 驗收與部署

`main` 更新會執行瀏覽器操作與登入／同步模擬驗收；通過後發布登入保護的頁面。獨立的 `cloud-readiness` job 檢查真實 Google Provider 與匿名資料庫防護，未設定完成會顯示失敗。這項失敗不會阻擋先發布登入保護畫面，以免舊版公開操作介面繼續在線。

實際電子郵件送達、Google 授權、受邀成員存取及跨帳號共享，需要上面的帳號設定與真實登入驗證；模擬測試及匿名檢查不能取代這項驗證。匿名權限拒絕也不足以單獨證明全部會員 RLS 規則。

## 證據摘要 v2 與私有背景任務

沿用既有 Supabase 專案、Google OAuth、會員與行程 RLS，不重設帳號或既有資料。先以管理 API／SQL Editor 套用 `supabase/import-jobs.sql`，其新增 `trip_import_jobs`、限流收據及 worker 設定，未修改既有行程表。部署兩支函式：

```sh
NODE_USE_ENV_PROXY=1 node scripts/deploy-import.mjs
```

管理憑證由安全環境設定提供，不提交 `.env` 或值。`link-import` 保留 v1，v2 處理公開正文、字幕、OCR 文字及逐字來源摘要；`import-jobs` 核實會員並以本人 JWT 查 owner RLS。service role 只在驗證過 GitHub OIDC 的 worker 操作內使用，永不傳前端。函式平台 JWT gate 關閉是為同時接收 Google/Supabase 與 GitHub OIDC，兩種身份仍由程式嚴格驗證。

`import-worker.yml` 使用既有公開 repo 的標準 Ubuntu runner、每 15 分鐘排程與可信 main push／人工觸發，不新增付費主機或長期金鑰。部署後先確認 OIDC 與虛構語音／菜單的真工具診斷，再開啟 `trip_import_worker_config.enabled`。心跳超過 20 分鐘時拒絕建立新任務，顯示服務未就緒；GitHub 排程不保證即時啟動。worker 的建立、領取租約、進度、成功／失敗與刪除均須分別驗證。詳見 `worker/README.md`。

原圖不需建立公開 Storage bucket，僅存在核實會員可讀的本裝置暫存；伺服器任務保存來源文字，runner 的暫存影音在結束時刪除且不發布 artifact。沒有設定搜尋 API，故不宣稱已查過額外官網或評論。若將來加入付費搜尋／GPU／獨立 worker，必須先列出具體設定與成本；本次未開通這些服務。

模型仍使用既有文字端點及金鑰。Qwen／Llama 的圖片輸入不受支援；圖片先在本機 OCR。一次整理只呼叫選定模型，失敗不自動反覆重試產生成本。模型供應商、Supabase 既有方案額度與網路流量仍可能計費；開源引擎不代表所有運作成本為零。
