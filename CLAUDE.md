# Souzu

後端 engine 定時檢查 tracker（sqlite、Jira Cloud、GitHub Issues、GitLab Issues 等 tracker plugin），命中規則就派 agent（claude / codex CLI）做事，結果寫回。啟動要的設定在 config 檔，tracker、流程規則、status 對照與 agent 存在 store、在看板上改，怎麼分看 `docs/config-and-rules.md`。目前設計文件描述整個產品，不分版本。功能依 `docs/plan.md` 的切片清單，一次一個從畫面做到 DB，做到哪看 plan.md，套件怎麼分看 `docs/architecture.md`。

## 開發之前

先讀文件，理解架構，再動手。從 `docs/README.md` 開始，那裡有閱讀順序與每份文件的狀態。

依任務挑要讀的：

| 任務 | 必讀 |
|---|---|
| 任何任務 | `docs/glossary.md`、`docs/architecture.md` |
| 改 domain、狀態轉移、規則比對 | `docs/state-machine.md`、`docs/data-model.md` |
| 改 storage adapter、DDL | `docs/data-model.md`、`docs/architecture.md`（Ports） |
| 改 config、規則、`doctor` | `docs/config-and-rules.md` |
| 改 MCP tool、verdict 驗證、prompt | `docs/agent-contract.md` |
| 改停止、lease、復原 | `docs/stop-and-recovery.md` |
| 改 workspace 或 git 相關 | `docs/workspace-and-git.md` |
| 改 auth、token、secret、server 綁定 | `docs/security-and-auth.md` |
| 要做取捨 | `docs/decisions.md`（先看有沒有已經定過） |
| 排工作順序 | `docs/plan.md` |

文件沒講到的行為，不要自己編。先指出文件缺什麼，問過之後再補進文件。
標「草稿」的文件欄位還沒確認，標「待驗證」的事實是憑印象寫的，兩者都要先跟作者確認或對現行文件查證，不能當成定案。

## 怎麼開發

- 文件描述整體設計，不分版本（D45）。實作順序只看 `plan.md` 的切片。
- 作者說「已經上線」之前不顧兼容，發 beta 不算上線（D147）：config 欄位、DB schema、API、MCP tool 改了就直接改，不寫轉換、不保留舊路徑，也不寫專門偵測舊寫法的錯誤訊息，舊寫法撞到一般驗證就會報錯。
- 一次做一個功能（切片），從畫面一路做到 DB，做完能在瀏覽器操作再做下一個，不先寫完整層（D41）。
- 每個切片的人操作，看板與使用者 MCP（`packages/server/src/mcp.ts`）都要有，兩邊呼叫同一個 use case（D57）。
- 看板上能做、能看到的東西，設定頁的新欄位也算，使用者 MCP 都要做得到、讀得到。看板助理就是透過使用者 MCP 在操作，MCP 少一塊，助理就少一塊。新欄位要寫進對應 tool 的 description，助理只能從那裡知道它存在；補一條測試，從 MCP 存進去、讀回來、給錯的值會被擋；再更新使用者文件的 MCP 參考頁（`packages/docs/reference/user-mcp-tools.md`，中英兩份）。
- 切片開始前先講清楚這個功能的場景（誰做什麼、畫面看到什麼、資料怎麼變），再往下實作。
- core 只長出該切片需要的型別與規則。DB 的表在用到的切片才寫成 migration。
- 本機跑：根目錄 `pnpm dev`，先整包 build，再同時起 server（`vp pack --watch`，改了自動重 build 重啟）與 web。要分開起：`pnpm build`，然後 `node packages/cli/dist/index.mjs start --config souzu.config.jsonc`（加 `--host` 讓同一個 wifi 的機器打 IP 進來（D157），也有 `doctor`、`pause [--kill]`、`resume`；不帶 `--config` 讀的是 `~/.souzu` 的那份，不是根目錄的（D112）；8787，資料在 config 的 `dataDir`，build 過的看板也在 8787 的 `/`）與在 `packages/web` 跑 `pnpm exec vp dev`（5173，要用 `localhost`）。
- Jira：`pnpm test` 與 `pnpm e2e` 不碰真的 Jira，Jira 的邏輯用假的 Jira 測（D145）。要驗 Jira 本身的行為才跑 `pnpm test:jira`（`jira-cloud` 的契約測試）與 `pnpm e2e:jira`（E2E 的 `jira` project），兩者都讀根目錄 `.env` 的 `JIRA_*`，打 KAN 測試 project。`pnpm e2e:jira` 的流程有幾站共用一個 Jira status（D104），`pnpm e2e:jira-direct` 每站各有自己的 status，只跑 board.spec；兩個都接 KAN，一次只能跑一個（D156）。五個核心情境（sqlite、Jira 兩種、GitHub、GitLab）的 E2E 用 `pnpm e2e:core` 依序全跑。跑之前先關掉接著 KAN 的 engine，兩個 engine 會搶同一張 item（D66）。這兩個也分開跑，同時打 KAN 時契約測試曾經等超過 10 秒還搜不到剛建的 item。`pnpm e2e:jira` 開跑前會刪光 KAN 上所有的 item（D83），手動放在 KAN 上的卡跑一次就沒了。
- GitHub：`pnpm test:github`（`github` 的 source 契約）與 `pnpm e2e:github`（E2E 的 `github` project）讀 `GITHUB_TOKEN` 與 `GITHUB_TEST_REPO`（`owner/name`，要有 issues 的寫入權限），打真的 repo。`pnpm test` 只跑假的 GitHub。`e2e:github` 開跑前會把那個 repo 所有 open issue 關掉，契約測試跑完也會關掉自己開的；測試 repo 是 `bingeli1379/test-souzu-sdd`，token 用 `gh auth token --user bingeli1379` 拿得到（D154）。
- GitLab：`pnpm test:gitlab` 與 `pnpm e2e:gitlab` 一樣，讀 `GITLAB_TOKEN`（api scope）、`GITLAB_TEST_PROJECT`（路徑）與選填的 `GITLAB_URL`（空著是 gitlab.com）。測試 project 是 `bingeli1379/test-souzu-sdd`（private），token 用 `glab config get token --host gitlab.com` 拿（D154；新版 glab 把 token 收進系統鑰匙圈，`glab auth status --show-token` 只印星號）。
- postgres：根目錄 `.env` 放 `POSTGRES_URL`，`postgres` 的契約測試與 `init` 的 postgres 測試讀到就跑，讀不到就 skip（CI 不跑，D130）。契約測試每條開自己的 schema、跑完 drop 掉；經過 plugin 載入的那條在 `POSTGRES_URL` 那顆資料庫的 `souzu` schema 建表、切暫停旗標（D141），所以指向一顆專門測試用的資料庫。本機用的是 `souzu-postgres` container（55432）。
- MySQL：根目錄 `.env` 放 `MYSQL_URL`（帳號要能建 database），`mysql` 的契約測試讀到就跑，讀不到就 skip（CI 不跑，D146）。每條開自己的 database、跑完 drop 掉。本機用的是 `souzu-mysql` container（53306）。
- SQL Server：根目錄 `.env` 放 `MSSQL_URL`，寫法是 `Server=host,port;Database=...;User Id=...;Password=...;Encrypt=false`，要加引號，不然 shell 讀 `.env` 會在分號斷掉。`mssql` 的契約測試讀到就跑，讀不到就 skip（CI 不跑，D146）。每條開自己的 schema、跑完 drop 掉。本機用的是 `souzu-mssql` container（51433，裡面建好 `souzu` database）。
- MongoDB：根目錄 `.env` 放 `MONGODB_URL`（要加引號，網址裡有 `&`），要是 replica set，單節點就行。`mongodb` 的契約測試讀到就跑，讀不到就 skip（CI 不跑，D146）。每條開自己的 database、跑完 drop 掉。本機用的是 `souzu-mongo` container（57017，`--replSet rs0`，連線帶 `directConnection=true`）。
- 測試分三層（D55），寫能擋住功能壞掉的，不為了覆蓋率寫：單元測 domain 與 use case，整合測 plugin 契約（`testkit`）與 server（`app.request`、plugin 載入），E2E 每個切片一條主路徑。`pnpm test` 跑前兩層，`pnpm e2e` 要先 `pnpm build`，會自己起 server 與 web（8788/5180，Jira 是 8789/5181）。
- `pnpm check` 包含 `.vue` template 的型別檢查（D53）。`pnpm install` 會裝 pre-commit hook，對 staged 檔案跑 `vp check --fix`。
- 發版（release）不開分支，直接在 `main` 上 commit `chore: release vX.Y.Z`。其他改動還是照平常先開分支。
- 發版前先看 `main` 最近一次的 `ci`（`gh run list --workflow ci.yml --branch main -L 1`），紅的先查原因，修好或作者說可以才發。作者推上去之後，`ci` 與 `release` 兩條都要看到結果，紅的主動告訴作者。`release` 那條不跑 E2E，它綠了不代表 `ci` 也綠（2026-12-25 到 12-29 的 `ci` 每次都紅，發了四版才發現）。
- E2E 的測試檔會同時跑，共用同一個 Main 版子。測試做完要把留在特殊 status 上的卡搬走，或用 `own-board.ts` 開自己的版子，不然別的檔案存 Workflow 會被擋。本機核心多，順序跟 GitHub 不同，本機過了不代表 CI 會過。
- 功能做完、自己驗過（`pnpm check`、`pnpm test`、碰到這次改動的 E2E，改到畫面的還有手機寬度，D238），「開發之後」的文件與 `souzu.config.jsonc` 也改好之後，不用等作者開口就起本機給他試：`pnpm dev` 讀的就是根目錄那份 config，格式沒跟上會起不來。起之前先確認 8787 與 5173 沒有程式在聽，有的話問作者，那可能是他自己在用的 engine，不要關掉它，也不要把它當成剛起的本機。沒人在聽就在背景跑根目錄的 `pnpm dev`，確認兩個 port 都回應了，把看板網址給作者，然後停下來等他，這時還不 commit。作者要改的就改，改完本機會自己熱更新，告訴他重新整理就好。
- 作者試完說沒問題，就關掉本機、確認 port 都放掉了，再跑一次 `pnpm check` 與 `pnpm test`；試用期間改過的地方，加跑碰到那些改動的 E2E。都過了，就用 commit skill commit 在目前的分支上。合回 `main` 與發版等作者自己說。

## 開發之後

有改動就回去更新文件，和程式碼放在同一個 change 裡。

| 改了什麼 | 更新哪份 |
|---|---|
| status、轉移、outcome、不變量 | `state-machine.md`，必要時連同 `config-and-rules.md` 的預設規則 |
| 實體、欄位、DDL | `data-model.md` |
| 元件、port、部署形態、技術棧 | `architecture.md` |
| config 欄位、預設值、驗證規則 | `config-and-rules.md` |
| MCP tool、verdict、Run 的輸入輸出 | `agent-contract.md` |
| 停止、lease、復原、迴圈控制 | `stop-and-recovery.md` |
| workspace、branch 慣例 | `workspace-and-git.md` |
| auth、token、secret | `security-and-auth.md` |
| 新增、推翻、修改一個決定 | `decisions.md`（寫下決定、理由、重新檢視的條件） |
| 新名詞 | `glossary.md` |
| 里程碑進度、待釐清或待驗證項目有了結果 | `plan.md` |
| 使用者看得到的行為、看板上的字、CLI、使用者 MCP tool、plugin 的公開 API | `packages/docs` 的使用者文件，中英兩份（見下方「使用者文件」） |

規則：

- 功能做完後，順手把根目錄的 `souzu.config.jsonc`（作者本機用、不進 git）改成符合最新的格式：拿掉不再讀的欄位、補上新的必填欄位。存在 store 裡的流程設定要作者登入才能改，給他能直接貼的指令。
- 程式碼與文件不一致時，不要默默讓它們分岔。如果是文件寫錯，改文件並在 `decisions.md` 留紀錄。如果是程式碼偏離了設計，先確認設計是否要改。
- 程式碼出現之後，config 的 JSON Schema 與 TS 型別是唯一來源。文件只描述意圖與理由，不複製欄位清單，衝突時回頭修文件。
- 狀態機的每一列轉移與六條不變量都要有對應的測試。改了其中一個，兩邊一起改。
- 驗證完「待驗證」的事實，把結果寫進文件，並從 `plan.md` 的清單移除。
- 設計文件的圖一律用 mermaid 寫在 markdown 裡。
- 狀態名用邏輯名（kebab-case），顯示名才是 Title Case。

### 使用者文件（`packages/docs`）

`docs/` 是寫給作者跟 agent 看的設計文件，`packages/docs` 是給使用者跟 plugin 作者看的網站（VitePress，英文在 `/`，繁中在 `/zh/`，D193）。使用者看得出差別的改動，兩邊都要更新。

要改的：

- 看板上的字：頁面、按鈕、欄位、卡片標記的名稱
- 使用者要做的步驟，或做完會看到的結果
- CLI 指令、flag、環境變數
- 使用者 MCP 的 tool
- plugin 作者會用到的 `@souzu/core` 公開 API 與 `@souzu/testkit`
- 新功能：放進對應的頁，沒有合適的頁就開新頁，並加進 `.vitepress/config.ts` 兩個語言的 sidebar

不用改的：內部重構、測試、使用者看不出差別的效能調整、錯誤訊息的小修字。config 欄位表在 build 時從 schema 產生，不用手改。

寫法：

- 中英兩份放在同一個 change 裡一起改，標題與內容要對得上。
- 只寫對過程式碼的行為。不放 D 編號、草稿或待驗證的標記、port 或 use case 這類內部名稱。
- 中文照 `packages/docs/zh/guide/what-is-souzu.md` 的口吻：台灣工程師平常會用的詞，一句講一件事，不用粗體開頭的條列，段落結尾不收口號句。
- 每頁標題下面第一段寫成這頁的摘要，它會變成搜尋結果裡的 description（D200）。開頭不適合當摘要時，在 frontmatter 寫 `description`。
- 圖用 code block 裡的 ASCII，網站沒有裝 mermaid。
- 內文出現 `{{ }}` 要包進 `::: v-pre`，不然 Vue 會拿去算。
- 畫面的截圖在 `packages/docs/public/images`，中英共用，由 `pnpm docs:screenshots` 用假資料產生（先 `pnpm build`，D240），不要手動截。改到截圖裡的畫面就重跑一次，自己看過再放進同一個 change；只重拍幾張就在後面接檔名，例如 `pnpm docs:screenshots board roadmap`。
- 改完跑 `pnpm docs:build`，壞掉的連結會讓它失敗。

## 慣例

- 設計文件的內文是繁體中文，識別字、status key、config key 是英文。使用者文件中英各一份。程式碼註解用英文。
- 所有用到現在時間的地方從 `Clock` 取，不直接呼叫 `Date.now()`。
- item 的 status 只有人、規則的 outcome、自動復原三種來源能改，engine 派出的 agent 沒有任何改 item status 的 tool。使用者透過使用者 MCP 操作的 AI 算是人（D57）。
- 不要把 Jira 或 sqlite 的細節漏進 domain 或 MCP tool 的名稱。
- 檔案依概念命名（`work-unit.ts`、`run.ts`），不放 `types.ts`、`utils.ts` 這類依技術分類的雜物間。依賴只往內，`domain` 不 import `application`。
- 相對路徑 import 不寫副檔名（D43）。
- 下拉選單一律跟按鈕右邊對齊（`:content="{ align: 'end' }"`），碰到畫面左邊時元件會自己往內挪。表單裡的 select 跟欄位一樣寬，不另外設。
- 啟動與每輪 poll 路上的每一支 tracker 請求，都會直接變成人在等的時間。同一份資料在同一段路上只讀一次，例如 jira-cloud 的 `layout()` 與 `activeSprints()`；彼此不相關的請求同時打。新增會在啟動時讀 tracker 的檢查或方法，接到已經共用的那份上，並把它加進 jira-cloud 測試「reads on the way to a start」的流程，重複的請求會在那裡變紅。這個坑踩過兩次（f5535f8、D143）。
- tracker、store、runner、auth、source 都是 plugin。內建的與第三方走同一條載入路徑，不准內建的偷用 `core` 沒公開的東西（D44）。

## 設計取向

核心理念：降低人的認知負擔，但不能因此加重開發者的負擔。兩邊要平衡。

- 人看到的 status、卡片、畫面要合理到不用思考，看名字就知道現在輪到誰、在做什麼。
- 為了這一點，背後的程式可以多做一點事，例如自動復原、自動接回、由 engine 代為轉移。
- 但不為了讓畫面好看，就讓程式繞來繞去、多出一堆特例，那是技術債。
- 取捨時兩邊都算：前台省一次思考，值不值得後台多一個狀態、一條規則、一項要維護的驗證。前台省得多、後台只多一點，就做。後台代價大、前台只省一點點，就不做。
- 兩邊的例子：改名 `ready-to-rework` 前台一眼分得出輪到誰、後台只改命名，做（D32）。新增 `reworking` 要多一個 Jira status 與驗證，前台換不到什麼，不做（D33）。

### 外部 tracker 與本機看板（D230）

- 接外部服務（Jira、GitHub、GitLab）時，對方原生就有的功能盡量雙向同步：souzu 讀得到，改了也寫回去，兩邊看到同一份。只能讀不能寫是還沒做完，不是設計，要在 `plan.md` 或 `decisions.md` 留一筆原因。
- 本機看板盡量有一樣的功能，做法是 core 在 tracker 沒有這個能力時補上（`withLocalAssignees`、`withLocalDueDates` 那種），畫面不用分辨是哪一種。
- 補起來很麻煩，或本機根本沒有這回事，就不做。不為了對齊硬做，畫面上不出現用不到的按鈕就好。

### 畫面元件統一（D230）

- 同一種操作用同一個元件，長相與行為都一樣。先找 `packages/web/src/components` 裡有沒有，再用 Nuxt UI 的，不用瀏覽器原生的 `<button>`、`<input type="date">`、`<select>`、`title` 提示。選日期一律 `DayPicker`。
- 同一種意思的按鈕，顏色、樣式、大小、icon 都一致。新的一頁先照著現有的頁排，不自創一套間距與標題。
- 要用原生元素時（例如整張卡片可點、圖表的一根長條），在旁邊寫一行原因。

### 手機也要能用（D238）

- 改到畫面就要連手機一起看，每次都要，不等作者提。至少看 360 與 768 兩個寬度，截圖自己看過；資料用長的標題、長的 epic 名、標籤全開，短的資料看不出擠。
- 手機上只有看板的欄與 Roadmap 可以左右捲（`.scrollbar-always`），其他東西放不下就換行或收短。標題不能被旁邊的標籤擠到看不見。
- 清單的每一列要一樣高，同一種資訊要在同一個位置。換行的地方寫死，不要讓內容長短決定；資料要混著看：有 epic 跟沒 epic、名字長跟名字短的放在同一份清單裡。
- `packages/web/e2e/phone.spec.ts` 會開每一頁與對話框檢查有沒有超出畫面。新的頁、新的對話框要加進去。它只抓得到超出，擠不擠、好不好按還是要看截圖。

### 共用（D215）

- 能共用就共用。不一樣的地方是「值」（網址、名稱、哪一種 target），就收成一份、當參數傳；同一個 bug 要修第二次，就是該共用的訊號。
- 不一樣的地方是「流程」，要靠開關、讓每個呼叫端塞自己的 callback、共用的程式碼裡長出 `if (是 A)` 才合得起來，就分開寫，那樣比較好讀。
- 搬動的成本不是不共用的理由：多開一個 package、改一串 import，交給 AI 做很便宜。跨 plugin 的共用放成公開的 package（像 `@souzu/testkit`），第三方寫 plugin 也能用，不違反 D44；不塞進 core，core 只放 domain 與 use case。
