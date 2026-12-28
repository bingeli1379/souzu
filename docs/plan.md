# Plan

狀態：草稿。

## 範圍

這份 plan 描述整個產品，不分版本。實作的順序只看下面的切片清單。

- engine：Poller、規則比對、Run 管理（lease、取消、復原）、結果驗證與轉移。
- plugin：tracker、store、runner、auth、source 五個角色都可以由第三方套件擴充。內建的 sqlite、Jira Cloud、claude-cli、codex-cli 走同一條路（D44，見 plugins.md）。
- MCP facade（http）。
- REST API、auth（不登入、`auth-builtin`、`auth-http`）與 access（`admin`、`maintainer`、`member`）。
- 前端：kanban（讀取與拖拉移動）、item 詳情（task、comment、Run）、Run log、Stop 按鈕。
- CLI：`init`、`doctor`、`start [-d]`、`stop`、`status`、`pause`、`resume`。
- 預設規則與預設 prompt。
- engine 依賴圖排程 task、單張 task 的 kill（M2，見 glossary）。

## 刻意不做

- engine 內建任何 git、GitHub、GitLab 功能，包含自動開 MR（見 workspace-and-git.md）。GitHub Issues、GitLab Issues 的 source plugin 不算：它們只讀 issue、留言、開關 issue，不碰 repo 與 MR（D146、D154）。
- sqlite tracker 的看板不往完整的 tracker 長。它是不用 Jira 也能試用的入口，也是開發時的場地，做到能走完整條流程就停（D146）。D201 推翻了這條：本地的 tracker 有 sprint 與 backlog，再往下長一樣一項一項問。

## 還沒決定要不要做

沒有排進切片，做不做、何時做都還沒決定。

- 多 instance、高可用。一個 tracker project 只接一個 engine，要更多 agent 往 runner 擴（D66）。
- Jira Data Center 的 tracker。plugin 機制出來後，也可以由第三方提供。
- webhook 驅動端（待釐清 10）。
- 卡片就緒檢查：refine 時讓 agent 先看卡片夠不夠清楚，不夠就列問題送 `needs-answers`。先只調 split 的預設 prompt（不清楚就先問、不硬拆）；成效數據顯示 split 常常跑到一半才停下來問時，再用流程設定多開一站，應該不用寫程式（D146）。
- 成效數據：每張花多少 token、rework 幾次，用來回答哪種卡適合丟給 engine（D146）。一次過的比例在統計頁（D231）。

## 切片

文件描述整體設計，切片只決定做的順序。做法：一次做一個功能，從畫面一路做到 DB（web、REST、use case、port、sqlite），做完作者能在瀏覽器裡操作，再做下一個。core 只長出該切片需要的型別與規則，不預先寫整層。順序的原因與 M1 水平切層被丟掉的經過見 D41。

每個切片的 tracker 部分 sqlite 與 Jira Cloud 一起做，用同一組契約測試驗兩邊，兩邊都能在瀏覽器操作才算完成（D47）。

切片清單是草稿，做到再調。

| # | 切片 | 作者能看到的 |
|---|---|---|
| S0 | 骨架：web、server、sqlite、CI（已完成） | 瀏覽器開頁面，顯示 server 回報的 DB schema 版本 |
| S1 | 建立 item，在看板上看到。含最小的 config 載入、`.env`、plugin 載入（tracker 角色），內建的 `sqlite` 與 `jira-cloud` 都走這條路（已完成） | 新增 item，重新整理後還在，出現在 `refining` 欄；sqlite 與 Jira 測試 project 各做一次 |
| S2 | 人移動 item 的 status（已完成） | 拖拉或按鈕移動；兩邊同時改時顯示衝突 |
| S3 | item 詳情與 comment，含編輯 title 與 body、markdown、附件（已完成，D61；貼上、拖進圖片與留言頭像 D198；圖片拉大小 D199） | 點開 item 看內容、改內容、貼圖、留言 |
| S4 | 規則命中，假 runner 跑 split（已完成，D63） | `ready-to-split` 被認領、顯示 Run、結果轉移；lease 過期會復原 |
| S5 | task 與 `split-review` 放行（已完成，D65） | 看到拆出的 task，人放行或打回 |
| S6 | execute：task 狀態與 verdict 驗證（已完成，D69） | item 一路走到 `in-review`、`done` |
| S7a | task 詳情（內文與 comment，含 D67 的原因）、人改 task status（接手、交回、manual 做完）、在 `split-review` 編輯與刪除 task（已完成，D70） | 點開 task 看內容與原因；不用重拆就能修 task |
| S7b | blocked 自動接回、規則 C rework、`in-review` 打回 `ready-to-rework` 的按鈕（已完成，D71） | manual 做完後 item 自己回 `in-progress`；打回後重拆、再進 `split-review` |
| S7c | Stop（hard）、hold（soft）、人移走 item 視為接手、`RUN_CANCELLED`、soft 與 hard 的寬限升級（已完成，D72） | 按 Stop 後 Run 變 cancelled；貼 hold 後 engine 不碰它 |
| S7d | 全域 pause 與 `pause --kill`（已完成，D73；CLI 指令在 S12a，D98） | 暫停後不再起新的 Run |
| S7e | 作者試用 S7 後的回饋：預設規則不用 claim status、刪除 item、人可以改回 done 的 task、人的操作留紀錄、看板與詳情的使用性、沒有回饋的 rework 不開跑（已完成，D74、D75） | 卡片留在原欄掛 Running；按錯能改回；詳情秒開、跟著看板更新 |
| S8 | 真的 claude runner（plugin）、規則的 prompt 與 session、預設 prompt（MCP facade 與 run token 在 S4 就有了）（已完成，D76）。之後補了 prompt 三層與 agent 自帶 plugin、MCP（D77） | 在玩具 repo 上用真的 claude 跑一次 |
| W1 | status 自訂與角色、`handledBy`、站上給人的 `outcomes`，還在檔案裡設定（已完成，D78、D81，custom-workflow.md） | config 加一站，看板多一欄，眼睛和雷達標對 |
| W2 | 規則宣告 `outcomes`（`on` 併進來）、`review` mode（已完成，D84） | 加一站 AI review，agent 依結果把 item 送到不同地方 |
| W3 | store 變成 plugin 角色，sqlite 搬過去，`testkit` 加 store 契約（已完成，D88） | 行為不變，契約測試多一套 |
| S9a | `auth-builtin`、access 與帳號管理、setup token、session cookie 與 CSRF、登入防暴力、`Host` 檢查、`/mcp` 的個人 API token（已完成，D60、D89） | 用 log 裡的 setup token 建第一個 admin、建帳號、改 access、ttl 過期或改 ttl 被踢回登入頁、沒登入打 API 被拒；產生 token 貼進 Claude Code，撤銷後 401 |
| S9c | `auth-http`、開放非 loopback 綁定（`publicUrl`、`allowInsecure`）（已完成，D89、D90） | setup 連結建第一個 admin；admin 貼一串 username 加人，名單上的人用外部帳號登入，刪掉的進不來 |
| W4a | 流程設定（站、角色、task status 對照、規則與 prompt、hold label）進 store，設定頁用表單（只給 `admin` 與 `maintainer`）、熱重載；agent、poll、limits 留在檔案（已完成，D91） | 在網頁上加一站、改規則的 prompt，下一輪就生效；存檔不合法時看到錯在哪 |
| W4b | 流程設定的修改歷史、回到任一版（已完成，D91、D94） | 看得到誰在什麼時候改了什麼，能回到前一版 |
| S10 | `doctor`，含擋第二個 engine 的心跳（已完成，D66、D95） | 啟動前列出 config、plugin、Jira workflow 的問題；同一個 project 已經有別的 engine 在跑時拒絕啟動 |
| S11 | plugin 開發套件：`testkit` 對外發佈、範例 plugin、開發文件（已完成，D96；真的 `npm publish` 在 S14） | 照文件寫出一個第三方 tracker 並通過契約測試 |
| S12a | `souzu` CLI（`start`、`doctor`、`pause`、`resume`）、內建 plugin 跟著 CLI 裝、engine serve 看板、本機從 tarball 裝得起來（已完成，D98） | 只放一份 config 的資料夾裡 `souzu start`，瀏覽器開 8787 就是看板 |
| S12b | 互動式 `souzu init`：選 tracker、agent、要不要登入，Jira 的 issue type 與 link type 向 Jira 查好寫進 config 並附上名稱（D50）；status 對照照舊在設定頁（已完成，D99） | 空資料夾 `souzu init` 答完問題，直接 `souzu start` 跑得起來 |
| S12c | container image（本機 build，在 OrbStack 跑），claude-cli 加 `api-key` 與 `oauth-token` 認證（已完成，D100） | `docker run` 起來後用 token 真的派一次 claude |
| S12d | Codex runner 與 testkit 的 runner 契約（已完成，D101、D160） | 設定 Codex agent 後，真的 Codex 讀卡、拆 task、人放行後接回同一個 session 執行，item 到 In Review |
| S13 | engine 依賴圖排程 task、單張 task 的 kill（M2）：`dispatch` mode，跟 `execute` 並存（已完成，D102；Jira 2026-12-05 驗過） | 規則換成 `dispatch`，沒有互相等待的 task 一起跑，task 詳情按 Stop 只停那一張 |
| W5 | 幾站共用同一個 tracker status，item 在哪站記在 store（已完成，D104） | 設定頁把 `refining` 與 `split-done` 都設成 To Do，卡片在兩站之間移動時 Jira 不動、重新整理後還在原站；在 Jira 把卡拖走，看板跟著 Jira |
| W6a | 啟動設定縮到開機必要的第一半：`poll`、`limits` 進 store（實例設定，General 頁只給 admin）、config 檔選用、`dataDir` 預設 `~/.souzu`、環境變數、齒輪改成下拉選單（已完成，D105） | 空資料夾直接 `souzu start` 起得來；在 General 頁改 poll，不用重啟就生效 |
| W6b | tracker 進 store、Tracker 頁的表單由 plugin 描述、加密金鑰、secret 只寫不讀、`init` 不再問 tracker（已完成，D105、D106、D111；W7 把 agent 也搬走，`init` 只剩登入與 port） | 在設定頁接上 Jira，token 存完只看得到「已設定」 |
| W7 | Agents 頁：agent 進 store、權限三段、settings JSON、認證三選一、偵測 CLI 給安裝指令、預設 claude 與 codex（已完成，D107、D108、D110） | 不碰檔案，在 Agents 頁把 claude 切成 auto，派一次 Run |
| W8 | 被擋與核准：`--permission-prompt-tool` 接 souzu MCP、看板的 Approve 與「以後都允許」、不會問人的被擋數到 3 次就停、`permission_denials` 掛在 Run 上、契約多一條（已完成，D107；只有 claude，codex 白名單外照舊拒絕） | 白名單外的指令讓卡片亮「等你核准」，按 Approve 後 agent 接著跑 |
| W9 | 拿掉 mode：規則全部等於 `custom`、`dispatch` 變開關、預設 prompt 變範本（已完成，D109；rework 的行為變成 `needsFeedback` 開關） | 新增規則時從範本選 split，存完的規則沒有 mode 欄位，照樣跑完 |
| T1 | 作者自測的回饋：`init` 問家目錄、指令不看工作目錄（D112）；預設流程最前面多一站 To Do（D113）；預設流程帶 split、execute、rework，`init` 選 agent，全新的 engine 先暫停（D114）；表單欄位的 `showWhen`（D111 後續）；General 頁對齊、textarea 封頂可拉、卡片換欄時飛過去而且舊位置不留殘影、新 agent 從 plugin 的 `defaults` 開始、同一欄可以拖拉排序而換欄的卡排到最下面（D115）、Tracker 與權限的選項改用大家熟的名字、plugin 可以填資料夾路徑與 `~`、換 tracker 被擋時講清楚原因、lease 續約跟著 General 頁改的值（已完成） | 新卡落在 To Do；Agents 頁只看到選中的登入方式要填的那格 |
| T2 | 拿掉 `ready-to-rework`：打回與回答都是留言再移回去，agent 開跑前讀整張卡；dispatch 有新 note 時先起一個 Run 把它變成 task（已完成，D123） | 在 In Review 留言後按 → In Progress，agent 開一張新 task 做完，卡片回到 In Review |
| T3 | 作者跑真的 claude 後的看板回饋：Activity 一行一筆、留言用編輯器、刪自己的留言、看得出誰在講、工具列加標題層級與 link（已完成，D125）；Needs Answers 與 Blocked 都能回覆並繼續（已完成，D124）；改到一半點外面不會關掉設定類視窗（已完成） | 在 Blocked 的卡上留言按一下就送回去，留錯的留言刪得掉 |
| T4 | engine 丟到背景跑：`souzu start -d`、`stop`、`status`，pid 檔與 log 放在 data dir（已完成，D127） | `souzu start -d` 回到提示字元，看板照樣開得起來，`souzu stop` 之後 port 放掉 |
| P1 | postgres store：`@souzu/postgres` 提供 store 角色，自己帶 migration，通過 `testkit` 的 store 契約。`init` 多問 store 用 sqlite 還是 postgres，postgres 問連線，密碼寫進 `.env`。已經有 config 時重跑 `init` 改成三選一：取消（預設）、只改設定資料留著、清掉這台的本機資料（`secret.key` 與 `.env` 留著）。契約測試讀到 `POSTGRES_URL` 才跑（已完成，D130） | `init` 選 postgres 後 `souzu start`，帳號與設定都存在 postgres；`init` 改回 sqlite 再改回 postgres，原本的帳號與設定還在 |
| P2 | postgres tracker：同一個 package 提供 tracker 角色，連線沒填時用 store 那條，通過 tracker 契約；Tracker 頁的內建選項多一個 Postgres（已完成，D130） | Tracker 頁選 Postgres，新增的卡重新整理後還在，資料在 postgres 裡 |
| P3 | store 的表單：plugin 多一個 `forms.store`，postgres 用它描述連線；`init` 的 Store 改成通用的問答（sqlite、postgres、Another plugin 填套件名稱 → 照它的 `forms.store` 一格一格問 → 先連一次，連不上重問），secret 欄位的值寫進 `.env`；tracker 沒存過時預設用 store 的 plugin（它有 tracker 的話），Tracker 頁的選項不跟著 store 過濾（已完成，D131） | `init` 選 postgres，起來後 Tracker 頁預設就是 Postgres；寫一個帶 `forms.store` 的第三方 store，`init` 照它的欄位問完就跑得起來 |
| P4 | 在介面上換 store：齒輪底下多一頁 Store，表單是 plugin 的 `forms.store`；存檔先連一次，指標寫進 `dataDir`，比 config 的 `store` 優先，所有 CLI 指令都認它；換過去就是那個 store 自己的世界，空的就跟剛 `init` 完一樣，要建 admin 時先在畫面上給 setup 連結；存完 engine 自己重開（已完成，D131） | 在介面上把 store 從 SQLite 換成 Postgres，照畫面給的連結建 admin，看板起來是新的；換回 SQLite，原本的帳號與設定還在 |
| T5 | `init` 不再問 store：一開始一律是 sqlite，要換到 Store 頁換；config 的 `store` 照樣可以手寫（已完成，D132） | `init` 只問家目錄、登入、port、agent，起來後在 Store 頁換成 Postgres |
| T6 | 只接某個人的卡：Jira 的 Tracker 頁選 assignee，engine 只認領與接回他的 item，看板列他的與沒指派的、切「Everyone's」看全部；詳情頁與使用者 MCP 改指派；跑到一半被改指派視為人接手；心跳照 assignee 分開記（已完成，D133） | Tracker 頁選自己，兩張卡都進 In Progress 只有自己的開跑；詳情頁把它改成沒人，Run 收掉，把另一張指派給自己，它開跑 |
| T7 | 從 Jira 補站：Workflow 頁一鍵把沒對到任何一站的 Jira status 各補一站，照 Jira 看板欄位的順序；流程多一個角色 `unmapped`：沒對到的卡放哪一站，預設跟新卡一樣（已完成，D134） | Jira 有 4 個 status、souzu 只對到 3 個，沒對到的卡出現在 To Do；按一下補成 4 站，存檔後卡跑到新的那一欄 |
| T8 | 把站推到 Jira：team-managed 的 project 照 souzu 的站補上 status 與轉移，先預覽要人確認，看板欄位用內部 API 排成站的順序、排完重讀確認，排不好就列出順序請人自己拖；沒有站用到的 status 只列出來，Jira 的公開 API 刪不掉（已完成，D135） | souzu 多一站 AI Review，按一下 Jira 多一個 status，看板順序跟 souzu 一樣，卡片拖得過去 |
| T9 | 看板依人篩選：看板上方選要看誰的卡，可多選，含 Unassigned，預設全部，選擇存在瀏覽器；跟 engine 接誰的卡分開；使用者 MCP 的 `list_board` 一樣能篩（已完成，D144） | Tracker 頁設了 assignee，看板照樣列全部；只選 Unassigned 時只剩沒指派的；重新整理之後選擇還在 |
| PL1 | 官方 plugin 要用再裝：CLI 只帶 `sqlite`、`jira-cloud`、`claude-cli`、`codex-cli`、`auth-builtin`、`auth-http`，`postgres` 與之後的官方 plugin 移出 CLI 的依賴；所有 plugin 的 `@souzu/core` 改成 `peerDependencies`（D96 對第三方的同一條，class 才對得上 `instanceof`）；新指令 `souzu plugin add <套件>`，裝進這台 instance 的家目錄（跟其他指令找 config 的規則一樣：`--config` 的資料夾，沒帶就是 `SOUZU_DATA_DIR` 或 `~/.souzu`，D112），沒有 `package.json` 就建；Store、Tracker 頁列出沒裝的官方 plugin，選了給安裝指令，跟 Agents 頁偵測 CLI 一樣；plugins.md、architecture.md 的內建清單一起改（已完成，D146） | 乾淨安裝的 CLI 沒有 `pg`；`souzu plugin add @souzu/postgres` 之後 Store 頁換得到 Postgres；同一台機器兩個家目錄，裝在其中一個，另一個的 Store 頁顯示沒裝 |
| PL2 | GitHub Issues 來源（官方 plugin `@souzu/github`）：新的 plugin 角色 `source`，卡片放在 store 那個 plugin 的 tracker（沒有就 sqlite），core 包一層同步：open issue 拉進 `entry`、`get` 現場讀 issue 與留言當 `sections`、進 `done` 留摘要再關、issue 那邊關或重開跟著動；StorePort 多一組同步紀錄；testkit 多 source 契約（已完成，D154） | Tracker 頁選 GitHub、填 repo 與 token，指派給自己的 open issue 出現在 To Do；拖到 Ready to Split 開跑，agent 讀得到 issue 底下的留言；走到 Done 後 GitHub 上多一則摘要、issue 關掉；在 GitHub 上關掉另一張，卡片跑到 Done |
| PL3 | GitLab Issues 來源（官方 plugin `@souzu/gitlab`），同步那層與 PL2 共用（已完成，D154） | 同 PL2，對 GitLab project |
| PL4 | MySQL tracker 與 store（官方 plugin），跟 postgres 一樣兩個角色，通過 tracker 與 store 契約（已完成），讀到 `MYSQL_URL` 才跑契約測試（同 D130）（D146） | Store 頁換成 MySQL，帳號與設定存在 MySQL；Tracker 頁選 MySQL，新增的卡重新整理後還在 |
| PL5 | SQL Server tracker 與 store（官方 plugin），兩個角色（已完成），讀到 `MSSQL_URL` 才跑契約測試（D146） | Store 頁換成 SQL Server，帳號與設定存在 SQL Server；Tracker 頁選 SQL Server，新增的卡重新整理後還在 |
| PL6 | MongoDB tracker 與 store（官方 plugin），兩個角色（已完成），讀到 `MONGODB_URL` 才跑契約測試；lease 與 D104 的 compare-and-set 用單一文件的原子操作，跨文件的 transaction 要 replica set，連單機時 Store 頁存檔先連一次就要講清楚（D146） | Store 頁換成 MongoDB，帳號與設定存在 MongoDB；Tracker 頁選 MongoDB，新增的卡重新整理後還在；連到沒開 replica set 的 MongoDB 時看得到原因 |
| PL7 | issue 來源跟 Jira 一樣分「看」跟「做」：open issue 全部上看板，`assignee` 只決定 agent 接誰的，看板可以篩人；移到 Done 時跳框，人決定 issue 上留什麼，AI 的 summary 只是草稿（已完成，D158） | 兩張 issue 一張指派給自己、一張沒指派，都進 To Do，篩自己只剩一張；移到 Done 跳出 Close #N，換成自己的字送出，GitHub 上只有那則 |
| B1 | （已完成，D155）多版子：一台 engine 帶多個版子、header 切換、全部同時跑；tracker、流程、對照、看板文件跟著版子，帳號、Agents、Repositories、Store、poll、limits 整台共用；「從別的版子套用」先列差異再寫入；D66 改成一個 tracker project 一個版子（D155） | 一台 souzu 同時開 Jira 與 GitHub 兩個版子，切換時各看各的卡、兩邊都在跑；從 Jira 版子把規則套到 GitHub 版子，先看到差異再存 |
| S14 | 對外發佈：每個 AGPL 套件的 tarball 帶上 `LICENSE`、README 加授權段落（D138）、套件名稱查撞名（D23）、版本號與依賴範圍（D62、D96）、`npm publish`（core、testkit、內建與官方 plugin、CLI）、container image 推到 registry、給使用者看的 README（含訂閱帳號與 API key 的條款）（D97）。版本：所有套件從 `0.0.0` 一起改成 `1.0.0`，彼此的依賴與 peer 範圍跟著改；先發 beta（`1.0.0-beta.N`，npm 的 dist-tag `beta`，image 的 tag 也是 beta，`latest` 不動），作者用過、沒問題才發 `1.0.0` 到 `latest`（D147） | 在一台乾淨的機器上從 npm（`@beta`）與 registry 裝起來，照 README 跑得起來，`souzu plugin add` 裝得到同一版的官方 plugin；`npm i -g` 不帶 tag 時還裝不到 beta |
| S15 | 設定匯出檔（已完成，D167）：齒輪選單的 Export 與 Import（只給 `admin`），匯出也勾哪幾塊（D196），匯入勾哪幾塊、整塊蓋掉，版子的那幾塊可以選寫進哪個版子（D197），整包先驗過才寫；不帶 secret、SSH key、帳號、`boards.people`；匯入畫面列出要填的 secret，留空沿用這台的值，寫 `${VAR}` 的匯入時展開加密；列出用到的 plugin，沒裝的給 `souzu plugin add`；`souzu start --import` 與 `SOUZU_IMPORT` 只在全新時匯入；不進使用者 MCP（D57 的例外） | 在一台匯出，另一台全新的 instance 從齒輪選單 Import，畫面上填好 tracker 的 token，重開後看板跑在匯入的流程上；容器帶 `SOUZU_IMPORT` 起來就是同一套流程，在頁面上改過再重開不會被蓋回去；匯入的規則指到不存在的 agent 時整包被拒，什麼都沒寫 |
| R1–R5 | Roadmap 頁（草稿，D206）：切片與驗收見 roadmap.md 的「切片」，依序 R1 本地的 epic（已完成，D207）、R2 唯讀的頁面（已完成，D208）、R3 編輯（已完成，D209）、R4 Jira 同步（已完成，D211）、R5 匯出（已完成，D210） | 見 roadmap.md |
| AS1 | 看板的助理（已完成，D205）：右下角的按鈕與對話框，可以放大成全螢幕；齒輪選單的 Assistant 頁選 agent 與 prompt；`RunnerPort.chat()`，claude-cli 與 fake-runner 有，codex-cli 沒有；每回合一把只活到回合結束的 token，以說話的人的身分打使用者 MCP；沒有內建工具；不進使用者 MCP（D57 的例外） | 問「有幾張卡」，對話裡看得到它呼叫 `list_board`，答案對得上看板；放大成整個視窗再縮回；重新整理對話還在，New chat 清掉；`member` 叫它建 sprint 被拒；回合結束後那把 token 打 `/mcp` 是 401 |
| SP1 | sprint、backlog 與 History（已完成，D201、D202、D203）：本地的 tracker 與 Jira 一起做（D47），GitHub、GitLab 的版子後來也有了（D204）。本地的版子一律有 backlog，Tracker 頁選 sprint 長度；Jira 跟著看板（有 sprint 或開了 backlog 的 Kanban）。View 選單切 Board／Backlog／History；Backlog 頁排 sprint、拖卡排序、搜尋、建卡；sprint 在 souzu 建、開始（月曆選日期）、完成（跳框選沒做完的卡去哪）；History 頁看關掉的 sprint 或完成的卡、搜尋、封存與還原，Jira 同步封存。store 多 `sprint`、`sprint_item`、`archived_item`；使用者 MCP 同一組 use case（D57）；doctor 查 Jira 帳號的 Manage sprints 權限 | 新版子一開始就有 Backlog，卡在 Board 與 backlog 間搬；Tracker 頁切到一週，看板的卡留在 Sprint 1；建 Sprint 2（名字與日期預填）、排卡、完成 Sprint 1 帶過去；Start 時在月曆選晚三天開始、跑兩週；History 看得到完成的卡，封存後進 Archived、搜得到、還原回來；切回不跑 sprint 時 Backlog 頁立刻更新；Jira 的 SPT（scrum）與 SPK（kanban）上同一套操作都寫回 Jira |
| AS2 | （已完成，D212）助理與 agent 能上網、MCP 補齊：(1) 助理與 agent 背後都是 Claude，該能上網就讓它上網，至少打開 WebSearch、WebFetch（現在助理用 `--tools ""` 全關，D205），例如請助理查政府的行事曆再把假日設進 roadmap；(2) 先把前面做完的功能整個 review 一遍，再盤點使用者 MCP：畫面上人做得到的事，助理用講的也要做得到（roadmap 設定、假日這類 D206、D208 刻意沒開的也重看），但不開重複或用不到的 tool；(3) 原則：畫面是給習慣點按鈕的人用的，聊天要能做完全部的事（作者 2026-12-25） | 請助理「查 2027 年台灣的國定假日，設進 roadmap」，它查得到並寫進去；盤點後每個畫面操作都對得到一支 tool，沒有一支 tool 沒有人用 |
| AS3 | （已完成，D213）設定頁都開成使用者 MCP 的 tool；助理改設定、刪東西、上網後改東西，server 扣住、對話框跳卡等人確認；secret 不經過對話，由人到設定頁填（作者 2026-12-25） | 助理上網後要建東西，對話框跳卡，Decline 就沒做、Confirm 才做；`update_agents` 帶 API key 被拒，留空才存 |
| JB | （已完成，D214）Jira 看板沒開 backlog 時，souzu 幫忙把 Jira 的 backlog 打開（作者 2026-12-25）：沒開 backlog 的 Jira 看板，所有 item 都在看板上、也沒有 sprint（team-managed 要先開 backlog 才能開 sprint），Backlog 頁照 D203 不出現。admin 在 souzu 看到「打開 Jira 的 backlog」，跳框警告這會改整個 Jira project，確認後打 `PUT /rest/agile/1.0/board/{id}/features`（`{ boardId, feature: "jsw.agility.backlog", enabling: true }`），之後照 D203 的 Jira Kanban backlog 走，souzu 不自己記一份。沒有權限時講清楚，請 Jira 管理員開。sprint 不做：Jira 開 sprint 會把看板上所有卡丟進 backlog，souzu 自己跑的 sprint 一開就被洗掉。不選「souzu 自己記一份 backlog、Jira 開了再同步過去」：同步兩邊的邏輯換不到什麼，直接開 Jira 的更簡單。實測（KAN，team-managed，board 2，2026-12-25）：project admin 打得通、回 200，沒遇到 500；打開時 backlog 是空的，12 張卡全部留在看板上；卡要用 `POST /backlog/{boardId}/issue` 搬進 backlog；backlog 有卡時把功能關掉，再打開 backlog 是空的，卡回到看板；驗完已關回 DISABLED。還沒驗：沒有 project admin 的帳號打這支會回什麼；company-managed 看板（backlog 照欄位分，D203 沒接） | Jira 看板沒開 backlog 時 admin 按一下就開，回來 Backlog 頁出現、卡全在看板上、能收進 backlog；沒權限的帳號看到請管理員開的說明；`member` 看不到這顆按鈕 |
| LA | （已完成，D218）本地看板的指派：卡片與詳情選人，選項是看得到這個版子的 souzu 帳號，只標記誰負責、不影響 engine 接誰的卡；使用者 MCP 的 `list_people`、`assign_item`、`list_board` 一起有 | 登入後把本地看板的卡指派給另一個帳號，重新整理還在；停用、看不到版子的帳號指派不了；Jira 與 GitHub、GitLab 的版子照舊 |
| BI1 | （已完成，D219）status 的時間紀錄：item 進到每一站的時間存 store，詳情頁的 Time in status 與使用者 MCP 的 `get_item` 看得到；人在 Jira 移的也補得到 | 移幾次卡，詳情列出每一站待多久；在 Jira 拖卡，下一輪補上 |
| BI2 | （已完成，D220）看板篩選：搜尋標題與編號，選 epic、category、tag；使用者 MCP 的 `list_board` 一樣能篩 | 打字馬上只剩對得上的卡，欄位顯示「1 of 7」，清掉就回來 |
| BI3 | （已完成，D219）停留天數：流程設定每站的 Flag after，超過幾個工作天就在卡片上標蝸牛與天數，扣掉週末與 roadmap 的假日 | 停超過設定天數的卡有標記；沒設的站不標 |
| BI4 | （已完成，D221）Roadmap 的完成數：epic 與 category 旁邊顯示 1/3，關掉的 sprint 裡做完的也算 | 完成一張、關掉 sprint，數字不會變少 |
| BI5 | （已完成，D222）看板的 Undo：Cmd/Ctrl+Z 還原移動、排序、指派；一分鐘內移回去的不留留言與時間 | 拖錯按 Cmd+Z，卡片回原位，Activity 沒有多東西 |
| BI6 | （已完成，D223）改 item 進到每一站的時間 | 詳情頁把進站時間改早三天，停留時間跟著變 |
| BI7 | （已完成，D224）接 Jira 時照名字對 status，助理讀得到 tracker 的 status 清單 | 接上中文的 Jira，待辦事項、進行中的卡直接在對的欄位；助理不用問 id |
| BI8 | （已完成，D225、D226）issue type 用不同 workflow 也能用，有卡也能改 issue type | Bug 少一個 status 時其他卡照跑；看板有卡時多勾一種存得下去 |
| BI9 | （已完成，D227）`viewer`：只能看的權限等級 | 用 viewer 登入，看板上沒有東西可以改，AI client 也移不動卡 |
| BI10 | （已完成，D228）卡片的到期日，Jira 與本地都能改 | 過期的卡標紅；在 souzu 改日期，Jira 上跟著變 |
| BI11 | （已完成，D229）匯入 Jira 匯出的 CSV | 中文 Jira 的匯出檔搬進本地看板，卡號、描述、epic、到期日都在 |
| BI12 | （已完成，D231）統計頁：停最久的卡、每週完成數、每站停多久、規則一次過的比例 | 做完一張卡，這週的長條多一張，點下去看得到它 |
| BI13 | （已完成，D232）描述以外的文字欄位可以改；本機的看板可以開 Acceptance criteria | 在卡片上改 AC，Jira 上跟著變；本機開了之後卡片多一欄 |
| BI14 | （已完成，D230、D233）指派、標題、到期日寫回 GitHub 與 GitLab，Jira 的 epic 可以在 souzu 建，畫面元件統一 | 在卡片上換負責人，issue 上跟著換 |
| BI15 | （已完成，D234）沒有 sprint 在跑時看板顯示下一個，開始是今天到那週五；Backlog 與 History 的卡點得開 | 結束 sprint，看板換成下一個的卡；按 Start sprint，日期是今天到星期五 |
| BI16 | （已完成，D235）統計頁照 sprint 看：排了、後來加、做完、沒做完，每張帶過幾次 | 開始 sprint 後加一張卡、做完一張，結束後統計頁三個數字都對 |
| BI17 | （已完成，D236）估點：量尺可以選，Jira 用看板的估點欄位 | 在 Backlog 選 M，統計加 3 點；接 Jira 時 issue 上的 Story points 跟著變 |
| BI18 | （已完成，D237）Planning 頁；齒輪選單重新分組；驗收條件排在描述上面 | 在 Planning 改 sprint 長度，再存一次 Tracker，sprint 設定還在 |

S13 做完、進 S14 之前，作者自己把整個產品測過一輪並調整。調整照 S7e 的方式插成切片，全部定了才進 S14（D97）。所有對外發佈的事只放在 S14，前面的切片做到本機裝得起來為止。

S14 的 `1.0.0-beta.1` 已發佈，`1.0.0-beta.2` 也發了（D169）：17 個 `@souzu/*` 在 npm 的 `beta`，image 在 `ghcr.io/bingeli1379/souzu`，兩邊都從公開 registry 裝過、驗收過（D161、D166）。之後的版本照 [發版流程](release.md)。

## 測試策略

- 狀態機與 verdict 驗證是純函式，用表格驅動測試，直接對應 state-machine.md 與 agent-contract.md 的表格。
- TrackerPort 與 StorePort 寫成契約測試，tracker 的 sqlite 與 Jira、store 的 sqlite 各自通過同一套。Jira 用測試 project 或錄製的 fixture。
- RunnerPort 用假 runner（腳本化的 agent 行為）做端到端，不呼叫真的 LLM。
- 時間一律走 `Clock`，lease 與 session ttl 用假時鐘撥快。
- 真 LLM 的測試只做手動煙霧測試，不進 CI。
- 五個核心情境各有一套 E2E，`pnpm e2e:core` 依序全跑（D156）：sqlite store 加 sqlite tracker（`pnpm e2e`）、Jira 每站各有自己的 status（`pnpm e2e:jira-direct`）、Jira 幾站共用一個 status（`pnpm e2e:jira`）、GitHub issue 來源（`pnpm e2e:github`）、GitLab issue 來源（`pnpm e2e:gitlab`）。store 都是 sqlite。

## 風險

| 風險 | 影響 | 對策 |
|---|---|---|
| orchestrator 在 LLM 手上排程（M1） | 依賴順序與平行度不保證 | 驗證 verdict 時檢查 task 圖；M2 留好路 |
| Jira 的 workflow 不允許某些轉移 | 規則跑到一半失敗 | `doctor` 啟動前驗證 |
| headless 權限設定錯誤 | agent 卡住或權限過大 | 預設白名單加問人，被擋的掛在 Run 上（D107），雲端用容器 |
| ticket 內容夾帶指令 | agent 被誤導 | 見 security-and-auth.md |
| 訂閱帳號用在雲端服務的條款 | 帳號風險 | 雲端預設 API key，README 寫清楚 |
| 改到一半的 workspace | 續跑時狀態髒 | agent 要能接受，見 stop-and-recovery.md |
| Jira 附件的 media id 靠下載轉址網址取得，不是公開 API（D61） | Atlassian 改了格式，就不能在 body 插新圖 | 存檔時報錯、不寫入，資料不會壞；契約測試每次都走這條路，改了會先在本機發現 |

## 待釐清（設計）

1. （已定，D136）規則 schema 的最終欄位：`id`、`watch`、`claim`、`agent`、`dispatch`、`maxAttempts`、`outcomes`、`prompt`、`session`，跟 config-and-rules.md 一致，其他欄位存檔時拒絕。
2. （已定，D61）Jira 上 comment 的 author、kind：agent 與 engine 的 comment 帶 comment property 加一行看得見的標記，沒有 property 的是人寫的。
3. （已定，D38）`attempt` 的歸零規則：只有 `abandoned` 之後累計，`max_attempts` 也記成一筆 Run，人拉回來就從 1 重算。
4. item 層的成本上限怎麼算、放哪裡。等成效數據（還沒決定要不要做）有了再定，現在沒有數字可以依據（作者 2026-12-04）。
5. （已定，D57）sqlite 模式下，互動式 agent（refine 階段）怎麼寫回 tracker：engine 在 `/mcp` 提供綁使用者身分的 MCP，Claude Code 與 Codex 都能接。
6. （已定，D30、D76）splitter 遇到 item 底下已經有 task 時的冪等準則：engine 不判斷，預設 prompt 叫 agent 保留現有的 task、只補缺的。
7. （已定，D137）Run 記 agent 的 process group 與電腦名稱，engine 啟動時把上一個 engine 留下的結束掉。
8. （已定）UI 的細節範圍：kanban 直接改 status（S2）；task 在 `split-review` 能改 title、body 與刪除，blockedBy 不能改（D70）。
9. （已定，D138）license：主體 AGPLv3，`@souzu/core` 與 `@souzu/testkit` 用 Apache-2.0，外部貢獻要同意可重新授權。
10. webhook 驅動端。webhook 只是外部系統打 souzu 的一支 API，測試時自己送請求就能模擬，跟測假 Jira 一樣；限制在真的 Jira Cloud 打不到本機，要公開網址或 tunnel 才收得到。換到的是比 poll 快、對 Jira 的請求少，poll 照樣要留著補漏掉的事件（作者 2026-12-04）。
11. （已定，D212，D213 改）助理上網之後的寫入：由 server 扣住，對話框跳卡，人確認才寫，不靠 prompt。
11. （已定，D69）不變量 3：Run 結束（`cancelled` 除外）或被 `abandoned` 時，engine 把殘留的 `in-progress` task 送回 `to-do`，每張留一則原因。
12. （已定，D70，D74 改）engine 與 agent 不重開 `done` 的 task。人可以改回 `to-do` 或 `manual`，但只在 item 沒有存活的 Run 時。
13. （已做，D165，推翻 D136）config 的 JSON Schema：從 engine 驗證設定檔的同一份定義產生，跟 CLI 一起發，`souzu init` 寫的 `$schema` 指向同版的那份。
14. （已定，D135、D136、D159）config 與 Jira 的 workflow 不同步。補 status、加轉移、排看板從 Workflow 頁 push（D135）；刪 status 公開 API 做不到，請人在 Jira 刪。`doctor` 與啟動列出 tracker 沒有的 status、workflow 不允許的轉移、看板沒有欄位放的 status（D95），以及第一個看板的欄位順序跟站不同（D159）；push 修得好的那幾條在 Workflow 頁上帶 Push 按鈕。`init` 不碰 tracker（D105），沒有東西要提示。看板順序靠 Jira 的內部 API `PUT /rest/greenhopper/1.0/rapidviewconfig/columns`，沒有文件、隨時會變，排完重讀，排不好就列出順序請人自己拖。

15. （已定，D150）看板大量 item 的效能：Done 欄有一顆清空，清掉的卡記在 store 的 `board` 文件，看板不列，按 Show 全部回來。不限張數，也不做虛擬滾動：慢的是每次重讀把 Done 的卡從 tracker 撈回來，不是畫卡片；一欄真的有幾百張、拖拉跟著卡時再看。Jira 看板有 sprint 時，sprint 結束的卡本來就不會出現（D140）。

16. （已定，D146）MySQL、SQL Server、MongoDB 跟 postgres 一樣，tracker 與 store 兩個角色都提供，不接 Jira 時看板的資料也能放在那裡。
17. （已定，D154）GitHub、GitLab 不當 tracker，當 issue 來源：卡片放在本地，issue 只在拉進來與做完時進出。Projects 的 Status、sub-issue、issue dependencies 2026-12-05 查過都有 API，留給要讓團隊在 GitHub 上看站的那天。
18. （已定，D146）container 部署帶非內建的 plugin：使用者自己 `FROM` souzu 的 image，再 `souzu plugin add`。
19. （已定，D147）beta 不算「已經上線」：beta 期間 config、DB schema、API、MCP tool 照舊直接改，不寫轉換，beta 的使用者升版自己重來。
20. （已定，D155）多版子的 access：每個版子一份「誰看得到」，access 等級照舊整台一個。
21. （已定，D201）sprint 的權限：搬卡進出 sprint 給 `member`，建、改、開始、完成 sprint 給 `maintainer` 以上；sprint 週期存在版子的 `tracker` 文件，`admin` 在 Tracker 頁改。
22. （已定，D201、D202）本地的版子一律有 backlog；切換跑不跑 sprint 時看板上的卡留著。sprint 的日期在開始時選。關掉的 sprint 不列。
23. （已定，D201）TrackerPort 的 sprint 方法形狀：見 architecture.md 的 Ports。Jira 的 Backlog 頁是每個沒關的 sprint 搜一次、backlog 再搜一次，sprint 清單一分鐘讀一次。

## 待驗證（動手前對現行文件確認）

這些在設計時是憑印象寫的。


- `claude -p` 用 `--resume` 接回一段快滿的對話時，會不會自己壓縮（auto-compact）。`session: per-item` 的規則接了很多次之後要靠它；不會的話，要讓 runner 在 token 用量太高時改開新對話，或同一張卡接了 N 次就重開（作者 2026-11-22 提出）。

- Claude Code 的 Channels（MCP server 主動推事件進正在跑的 session）能不能給 `execute` 當比較快的 soft stop（D102）：它是 stdio、要 `--channels` 指名、還在 research preview，2.1.323 的 `--help` 裡沒有這個旗標，`claude -p` 底下收不收得到沒查。souzu 的 facade 是 stateless 的 http，現在推不了。就算推到了，停不停 subagent 還是 orchestrator 自己決定，仍然是 soft。
- 通知（D122）：Chrome 與 Safari 在背景分頁照樣發桌面通知、點了會帶回分頁並開卡；背景每 30 秒讀看板對 Jira 的 rate limit 有沒有影響。
- Claude 照契約自己讀 repo 的說明（D121）：真的 Run 在有 CLAUDE.md 與 local skill 的 repo 上，會不會先讀、會不會在對的時候讀 skill 全文、寫出來的有沒有照著做。Codex 已用測試 repo 驗證（D160）。
- Jira Cloud：API token 的 rate limit。transitions API 已在 S2 實際走過（D59）；ADF 轉換（marklassian 加自寫的反向）與 comment property 已在 S3 實際走過（D61）。
- Sortie 的 adapter 介面與 SQLite schema（決定 D20 的待辦）。
- mermaid 圖在實際預覽下是否渲染正常（目前沒有在本機渲染驗證過）。
- `--permission-prompt-tool` 走 http 時，server 的 `timeout` 一樣撐得過 30 分鐘（D107）：stdio 已在 2026-12-05 等過 34 分鐘，格式、拒絕與 1800 秒的斷線也驗過。
- auto 的 classifier 擋下的工具會不會寫進 `permission_denials`（D107）。2026-11-23 試了兩輪都沒輪到 classifier 出手：prompt 叫的它全放行，檔案叫的模型自己先拒絕。
- Repositories 的 SSH key 實際 push（D120）：設定與 `core.sshCommand` 有單元測試，沒有用貼上去的 key 對 GitHub push 過；`SSH_AUTH_SOCK` 對只放在 agent 的 key（1Password、硬體金鑰）也沒驗到；帳號（`owner/*`）與 plugin 用 Repositories 頁的 key 拉 private repo，也只有假的 ssh 指令的單元測試。
