# Decisions

持續更新。做了新決定或推翻舊決定，就在這裡加一條或修改，並更新對應的文件。
格式：決定、理由、什麼情況下要重新檢視。

## D1 tracker 二選一，不同步
- 決定：sqlite 與 Jira 擇一，選哪個就只看哪個，資料不同步。預設 sqlite，給了 Jira 的設定才用 Jira。
- 理由：同步兩邊的衝突處理成本遠大於價值。目標是沒有 Jira 也能在本機跑。
- 重新檢視：有人要求在 sqlite 與 Jira 之間匯入匯出時。

## D2 runtime store 永遠是本機 sqlite
- 決定：Run、engine_state 放本機 sqlite，Jira 模式也一樣。
- 理由：Jira 沒有地方放 lease、attempt、session、log。
- 重新檢視：要做多 instance 時。

## D3 engine 自己當 MCP server，agent 不拿 tracker token
- 決定：agent 寫回內容走 engine 提供的 MCP（中性 tool 名稱），status 轉移只有 engine 能做。
- 理由：直接掛 Jira MCP 有三個問題，sqlite 模式用不了同一份 prompt、agent 拿到整把 Jira 權限、agent 與 engine 會搶著改 status。
- 備案：engine 讀 agent 吐出的 JSON 再寫入（最簡單，但長 session 不能邊跑邊寫）。

## D4 ports and adapters，三個程式層級的擴充點
- 決定：Storage、Runner、Auth 是 port。stage 是 config，model 是 agent 的參數，前端是 API 的 client。REST、MCP、Poller 並排為驅動端，共用同一層 use case。
- 理由：規則只存在一處，換一邊不動另一邊，好測，好擴充。plugin 介面一開源就是承諾，所以不做「全部都是 plugin」。
- 重新檢視：真的有第四種需要抽換的東西出現時。

## D5 先做 M1，資料模型照 M2 設計
- 決定：task 是一等紀錄（有自己的 status），目前由每個 item 一個 orchestrator 自己排程。
- 理由：符合作者現在的工作方式，engine 小很多。以後升級 M2 只是多幾條 task 層規則，schema 不用動。
- 代價：依賴順序、平行度、task 層重試都在 LLM 手上，engine 管不到。

## D6 手動步驟就是預先建好的 manual task
- 決定：refine 階段把手動步驟建成 `manual` task（`origin=refine`），不另設欄位，也沒有 `mode` 欄位。
- 理由：Jira 上看得到，人也能直接改。

## D7 split-review 關卡
- 決定：多兩個 item status，`splitting` 與 `split-review`。AI 拆完 task 後等人檢查才放行。
- 理由：作者要先檢查 AI 開的 task。關卡只是兩條規則之間的 status，想略過的人改 `on.succeeded` 指向即可。

## D8 鎖用 Run 的 lease，status 只負責顯示
- 決定：防重複派發靠 lease 與 `one_live_run` 索引，claim status 是顯示用，可以省略。
- 理由：規則 B 的觸發 status 與執行中 status 同為 `in-progress`，只看 status 分不出在等還是在跑。lease 也同時解決當機復原。

## D9 停止的模型
- 決定：三種訊號（Stop 按鈕、`hold` label、把 status 移走），兩種強度（soft、hard），取消旗標加上 MCP 寫入被拒，寬限後才終止 process，另有全域 pause。
- 理由：人在 Jira 上的任何動作都能讓 AI 停，不需要 engine 專屬操作。
- 限制：M1 做不到單張 task 的 kill。

## D10 engine 只給 workspace，不管 git
- 決定：engine 建每張 item 的工作目錄並當 cwd，git 策略放在 skill。預設 branch 慣例是 `feature/<KEY>` 與 `task/<KEY>`，不巢狀，平行 task 用 worktree。
- 理由：git 策略因人而異。巢狀 branch 名在 git 裡會衝突。

## D11 session 是快取，item 內容才是記憶
- 決定：session 找不到或 resume 失敗就開新的。每次 Run 開頭 agent 先讀 item、task、comment 的現況。
- 理由：claude 與 codex 的 session 不互通，而且長 session 的 context 會膨脹。

## D12 Jira Cloud 優先
- 決定：先做 Jira Cloud adapter，Data Center 之後另寫一個，不是同一個加旗標。
- 理由：作者的公司用 Cloud。兩邊的認證方式與 description 格式不同。

## D13 前端用 Vue 3 + Vite SPA，由 engine serve
- 決定：不用 Nuxt。
- 理由：API 後面的管理介面不需要 SSR。靜態檔由 engine 一起 serve，一個 process 就能跑。

## D14 runner 預設 spawn headless CLI
- 決定：RunnerPort 的預設實作是 spawn `claude` / `codex` 的非互動模式。SDK 與 ACP 之後再看。
- 理由：最通用，直接沿用使用者已經裝好的登入、plugin、MCP。

## D15 auth 是 port，local 預設不登入
- 決定：`none` / `static` / `http` 三種，session ttl 可設，預設 24 小時。非 loopback 且沒有 auth 時拒絕啟動，除非 `allowInsecure`。
- 理由：見 security-and-auth.md 的威脅模型。作者曾問是否過嚴，保留，退一步是改成警告。
- 後續：三種 kind 與 24 小時的預設被 D89 改掉。

## D16 status 命名
- 決定：item 是 `refining`、`ready-to-split`、`splitting`、`needs-answers`、`split-review`、`in-progress`、`in-review`、`needs-rework`、`blocked`、`done`。task 是 `to-do`、`in-progress`、`in-review`、`manual`、`done`。
- 理由：名字描述球在誰手上，退回的都用 `Needs ...`，觸發 status 的名字直接講出 AI 下一步要做什麼。

## D17 只有 splitter 能建 task
- 決定：orchestrator 沒有 `create_task`。
- 理由：task 圖是人在 split-review 檢查過才放行的，放行後再讓 AI 加 task 等於繞過關卡。

## D18 rework 開新 task
- 決定：rework 由規則 C 把人的意見轉成新 task，舊 task 維持 `done`，新 task 也要先過 split-review。
- 理由：保留歷史，而且關卡本來就是檢查 AI 開的 task 的地方。

## D19 所有時間走可注入的 Clock
- 決定：不直接呼叫 `Date.now()`。
- 理由：lease 過期、session ttl 的測試不必實際等待。

## D20 自己寫 engine，不拿現成的當底
- 決定：自己寫。
- 理由：現成的 Sortie（Go，輪詢 issue 後 spawn agent）做的是「issue、agent、交接」一段式。這個專案需要多階段 SDD 流程、task 依賴圖、manual task 擋住 item、sqlite 本機模式與前端。
- 待辦：寫 storage adapter 之前先讀它的 adapter 介面與 SQLite schema。
- 重新檢視：讀完之後發現可以直接重用其中一塊時。

## D21 輪詢頻率
- 決定：sqlite 預設 5 秒，Jira Cloud 預設 30 秒，皆可設。webhook 是之後的驅動端。
- 理由：Jira 每條規則一條 JQL，頻率乘以規則數。API token 的流量不受新的 points 配額影響，但仍受 burst limit（待驗證，見 plan.md）。

## D22 文件的寫法
- 決定：mermaid 圖、單一術語表、一個決定一條紀錄、程式碼出現後 schema 以程式碼為準。
- 理由：文件要給人看，也要給 AI 看。

## D23 專案名稱 Tasuki
- 決定：叫 Tasuki（襷）。
- 理由：駅伝的接力帶，跑完一段交給下一個人，下一個可以是 agent 也可以是人，對應 status 之間的交接與人工放行。
- 注意：npm 上已有同名的 multi-agent 框架，發佈時要用 scope 或加後綴。GitHub 與網域尚未查。
- 重新檢視：發佈前查出撞名或商標問題時。
- 後續：2026-12-12 改名 Souzu（D163）。

## D24 對外介面的識別字跟著專案名
- 決定：傳給 agent 的 env 前綴用 `SOUZU_`（`SOUZU_RUN_ID`、`SOUZU_TARGET`、`SOUZU_MODE`、`SOUZU_WORKSPACE`），config 的 schema 檔名是 `souzu.config.schema.json`。
- 理由：D23 改名之前用的是 `SDD_` 與 `sdd.config.*`。這些會變成 agent prompt 與使用者 config 的一部分，發佈之後再改就是 breaking change。
- 注意：文件裡「SDD 流程」指的是 spec-driven development 這個方法，不是識別字，不用改。
- 重新檢視：D23 的名字因撞名而換掉時，這一條跟著換。
- 後續：schema 檔從 engine 的驗證定義產生，`$schema` 指向網址，不放在 config 旁邊（D165）。

## D25 TypeScript 釘在 6.0.x（已被 D27 取代）
- 狀態：D27 換掉 typescript-eslint 之後，這個限制消失，TypeScript 改用 7.0.x。以下保留當時的理由。
- 決定：devDependency 的 `typescript` 用 `~6.0`，不用最新的 7.x。
- 理由：M0 安裝時 `typescript-eslint` 8.71.2 的 peer 只支援到 TS 6.1 以下，7.0.2 會 unmet peer。
- 原因：TS 7 是 Go 重寫的原生編譯器，7.0 沒有 JS API，typescript-eslint 靠那組 API 取型別。官方預告 7.1 會出新的、不同的 API。typescript-eslint 的 maintainer 在 issue #12518 說在 TS 7 有 API 之前無能為力，該 issue 已以 not planned 關閉。實驗中的支援在 PR #12803（draft，opt-in 的 native backend），作者實測大專案最多慢約 1.5 倍。
- 備案：並排跑，`typescript` 別名指向 `@typescript/typescript6`（給 lint 工具），另一個別名指向 `typescript@^7`（給 `tsc`）。官方公告有寫這個做法。目前專案小，`tsc` 速度沒有感，不值得多一層別名。
- 重新檢視：`typescript-eslint` 正式支援 TS 7.1 的 API 時，解除釘版本。專案大到 `tsc` build 時間明顯時，改走並排。

## D26 formatter 用 oxfmt，版本釘死（已併入 D27）
- 狀態：D27 之後 oxfmt 由 `vite-plus` 內建，設定搬進 `vite.config.ts`，版本跟著 `vite-plus` 釘死。以下保留當時的理由與風險。
- 決定：formatter 用 `oxfmt`，`devDependencies` 釘確切版本（不加 `^`），升版時手動升並看格式 diff。設定在 `.oxfmtrc.json`（`semi: false`、`singleQuote: true`），忽略 `docs/`、`CLAUDE.md`、`pnpm-lock.yaml`。lint 維持 ESLint 加 typescript-eslint。CI 跑 `format:check`。
- 理由：作者偏好。官方文件把它定位成 Prettier 相容流程的推薦選擇，速度快。
- 風險：版本還是 0.x，約每週一版（0.69 到 0.73 是 2026-09-21 到 2026-10-13），格式輸出可能隨版本變。預設 `printWidth` 是 100，不是 Prettier 的 80。不支援 Prettier plugin。
- 重新檢視：`oxfmt` 出 1.0 時改回 `^`。有格式輸出在升版時意外大改，就改回 Prettier。

## D27 工具鏈用 Vite+（VoidZero 整套）
- 決定：lint、format、type check、測試統一走 `vite-plus` 的 `vp`。`vp check` 一次跑 oxfmt、oxlint、tsgolint 的 type check，`vp test` 跑 Vitest。設定全部收在根目錄 `vite.config.ts`（`fmt`、`lint`、`test` 三個區塊）。移除 ESLint、typescript-eslint、單獨安裝的 oxlint、oxfmt、vitest。TypeScript 用 `~7.0.2`。
- 理由：作者要整套 Vite / Oxc 生態系。oxlint 的 type-aware 靠 `typescript-go`，要 TS 7 以上，剛好繞開 D25 的卡點。原本 ESLint 只開 recommended，沒有用到 type-aware 規則，換過去沒有功能損失。
- 釘版本：`vite-plus` 釘確切版本（`1.11.1`），`pnpm-workspace.yaml` 的 `vite` override 要寫它帶的 `@voidzero-dev/vite-plus-core` 版本（看 `pnpm-lock.yaml` 裡 `vite-plus` 的 `vite` 相依；1.6.0 以前兩者同號，1.7.0 起 core 改成對齊 Vite 的版本號，1.11.1 帶的是 `8.4.4001`），`vitest` override 要等於 `vp toolchain vitest` 顯示的版本。升級時三處一起改。官方文件提到相依性機器人只升其中一個會造成不相容：2026-12 dependabot 只升了 `vite-plus`，override 留在 core 1.6.0，`@vitejs/plugin-vue` 拿到另一份 vite 的型別，`vue-tsc` 檢查 `vite.config.ts` 時 TypeScript 自己崩潰（`Debug Failure`）。Dependabot 不會改 override，它的 PR 有升 `vite-plus` 時，合之前要在那條分支補上；CI 綠燈不代表有對齊（2026-12-30 那次兩份 core 並存，CI 照樣過）。
- 寫測試：從 `vite-plus/test` import，不從 `vitest` import。
- 已解決的現象：core 版本號是 1.x 時，pnpm 拿它去比對 vitest 要求的 `^6.4 || ^7 || ^8`，報 unmet peer，當時用 `peerDependencyRules.allowAny: [vite]` 擋掉（`voidzero-dev/vite-plus` #1021、#2806）。1.7.0 的 core 是 `8.3.8000`，`pnpm peers check` 不再報 vite，`allowAny` 已經拿掉，裝了不支援 Vite 8 的 plugin 會照常看到警告。
- 風險：oxfmt 還是 0.x，格式輸出可能隨版本變（見 D26），因為版本由 `vite-plus` 釘死，升級是手動、可預期的。type-aware lint 在很大的 codebase 可能吃很多記憶體（官方文件的說明）。
- 重新檢視：專案大到 `vp check` 變慢或吃記憶體時。需要 ESLint 才有的規則時，可以並排跑兩者，官方文件有寫做法。

## D28 build 用 tsdown（`vp pack`），型別宣告走 isolatedDeclarations
- 決定：每個 package 的 `build` script 是 `vp pack`，不放設定檔，吃 tsdown 預設值（入口 `src/index.ts`、esm、`package.json` 有 `types` 或 `exports.types` 就產 dts）。根目錄 `build` 是 `vp run -r build`，依 package 相依順序跑。輸出是 `dist/index.mjs` 與 `dist/index.d.mts`，`exports` 照這個寫。
- 理由：作者要整套 Vite / Oxc 生態系，不要留一塊之後再換。
- `tsconfig.base.json` 開 `isolatedDeclarations: true`，並設 `noEmit: true`，移除 `composite`、`sourceMap` 與 project references，tsc 不再負責 build。原因是沒開的話 tsdown 會用 TS 的 API 產型別，而 TS 7 沒有穩定 API，tsdown 會警告實驗性。開了之後走 oxc-transform，不依賴 TS API。
- 代價：每個 export 都要有明確型別，例如函式要寫回傳型別，違規報 TS9007。
- 例外：根目錄 `tsconfig.json` 只管 `vite.config.ts`，把 `isolatedDeclarations` 關掉。設定檔不產生型別宣告，開著會讓編輯器對 `export default defineConfig(...)` 報 TS9037。
- 已驗證：這條只有 build（`vp pack`）會擋，`vp check` 不會。CI 的順序是 build 在 check 前面所以攔得到，本機只跑 `pnpm check` 會漏。
- 原因：`tsc --noEmit` 會回報 isolatedDeclarations 類的錯，tsgolint 目前不回報 declaration diagnostics。`oxc-project/tsgolint` 的 PR #1270（report global and declaration diagnostics，2026-10-10 開，未 merge）在補這塊。PR 內文沒有明講 TS9007，說它屬於 declaration diagnostics 是我的推斷，沒驗證。
- 快取：`vite.config.ts` 開了 `run.cache.scripts: true`，`build` 會被 Vite Task 快取。實測冷啟動約 1.3 秒，全部命中約 0.4 秒。改 source 只讓有改動的 package 失效，刪掉 `dist` 後命中會把產物還原。快取放在 `node_modules/.vite/task-cache`，只有 `vp run` 跑的 script 會被快取，`vp check`、`vp test` 不會。
- 快取的注意事項：正確性靠檔案系統自動追蹤，環境變數預設不進 fingerprint（只放行 `PATH`、`HOME`、`CI` 這幾個），`adapters` 之後開始 import `core` 時要重測一次失效是否正確。CI 每次是空的環境，不加 Actions 快取步驟就不會有命中，沒有壞處也沒有好處，build 變慢再加（做法見 vite-plus 的 `guide/github-actions-cache`）。
- 注意：`vp check` 的 type-aware 檢查，跨 package 的型別要先 build 才有 `.d.mts` 可讀（官方文件的限制）。目前 package 之間還沒有互相 import，之後有了要記得先 build。
- 重新檢視：isolatedDeclarations 的限制讓寫 domain 型別很痛時，改回讓 tsdown 走 TS 7 的路徑，前提是它脫離實驗性。

## D29 lease 過期的 item 回到該規則的 watch status
- 決定：claim status 上的 Run lease 過期時，item 送回「該 Run 那條規則的 watch status」，不是固定回 `ready-to-split`。規則 A 回 `ready-to-split`，規則 C（rework）回 `ready-to-rework`，`attempt + 1`，達到 `maxAttempts`（預設 3）就走該規則 `on.max_attempts` 的出口。
- 理由：`stop-and-recovery.md` 本來就是這樣寫，`state-machine.md` 的圖把兩條規則畫成同一個出口，是圖寫錯。rework 若回 `ready-to-split` 會被規則 A 撿走，用 split 模式重拆，丟掉 rework 的脈絡。
- 重新檢視：新增第四條會 claim 同一個 status 的規則時。

## D30 split 的 verdict 檢查不管 task 是誰建的，冪等由 agent 負責
- 決定：`succeeded (split)` 維持「item 底下至少有一個 task」，不改成只看這次 Run 的 `produced.tasks`。有沒有拆過，由 agent 讀 item 裡既有的 task 與 comment 記錄自己判斷，engine 不介入。
- 理由：作者決定。拆過的紀錄本來就留在 item 上，agent 讀得到，engine 再算一次是重複判斷。rework 因為一定要產生新 task，才用 `produced.tasks` 檢查，兩者目的不同。
- 風險：refine 階段已有 manual task 時，splitter 什麼都沒建也會過關。擋這個要靠預設 prompt 寫清楚，以及 `split-review` 的人工關卡。
- 重新檢視：實際跑起來出現 splitter 空手而回卻通過的案例時。

## D31 rework 的 needs_input 去 blocked，不去 needs-answers
- 決定：預設規則 C（rework）的 `on.needs_input` 是 `blocked`。規則 A（split）的 `needs_input` 維持 `needs-answers`。
- 理由：`needs-answers` 的出口是人答完拉回 `ready-to-split`，會被規則 A 撿走，用 split 模式重跑，丟掉 rework 的脈絡。`blocked` 的出口不限於 `in-progress`（見 state-machine.md），人補完資料可以直接拉回 `ready-to-rework`。
- 重新檢視：要讓 rework 也有專用的「等人回答」狀態時，新增 status 與對應規則，不要重用 `needs-answers`。

## D32 `needs-rework` 改名 `ready-to-rework`（站已被 D123 拿掉）
- 決定：item 的 status `needs-rework` 改成 `ready-to-rework`，顯示名 `Ready to Rework`。`needs-answers` 不動。
- 理由：`ready-to-X` 一律代表排隊等 AI（`ready-to-split`、`ready-to-rework`），`needs-answers` 是等人。原本 `needs-rework` 與 `needs-answers` 共用前綴卻是相反的等待對象，光看名字分不出輪到誰。程式碼還沒出現，改名成本只有文件。
- 注意：D16 當初列出的狀態清單保留原樣，是歷史紀錄，以這一條為準。
- 重新檢視：再新增狀態時沿用這個前綴規則。

## D33 rework 先共用 `splitting` 當 claim status（已被 D123 取代）
- 決定：規則 C（rework）的 `claim` 維持 `splitting`，與規則 A 共用，不新增 `reworking`。
- 理由：畫面上 `splitting` 只代表「AI 處理中」，多一個狀態要在 Jira workflow 多設一個 status，換不到實質好處。
- 否決的做法：重做直接回 `in-progress`。`done` 的 task 不重開，重做要新 task，而 orchestrator 不能建 task，所有 task 都 done 時它會直接回報成功。要走這條只能放寬 orchestrator 的權限（繞過 `split-review`）或由人自己寫新 task。
- 備案：規則 C 省略 `claim`，像規則 B 靠 lease 防重複，代價是重做期間 item 停在 `ready-to-rework`，畫面看不出處理中。
- 重新檢視：使用者分不清 `splitting` 裡跑的是拆解還是重做時，改成 `reworking` 或省略 `claim`。

## D34 Run 記 `lastActivityAt`，並提供預設關閉的 `idleTimeoutMinutes`
- 決定：Run 新增 `lastActivityAt`，CLI 有輸出或 agent 呼叫 MCP tool 都更新它，隨 `renewLease` 一起寫入。UI 顯示「已跑多久、多久前有動作」。`limits.idleTimeoutMinutes` 預設 `null`（關閉），開啟時超過就照 `runTimeoutMinutes` 的方式處理（`failed`、hard stop）。
- 理由：headless 模式沒有管道中途詢問 agent，只能被動觀察。lease 只證明 process 活著，agent 卡死但 process 沒死時，會一直續約到 `runTimeoutMinutes` 才被砍。前台多一個一眼看得懂的指標，後台只多一個欄位，沒有新的 port 方法。
- 預設關閉：長時間工具呼叫期間 CLI 可能沒有輸出，開著會誤殺。CLI 的實際行為在 plan.md 待驗證，M3 驗完再定預設值。
- 順帶決定：`runTimeoutMinutes` 全域維持 60，預設規則 B（execute）覆寫成 `timeoutMinutes: 480`，因為一個 orchestrator 要跑完整張 item，作者實測通常要好幾個小時。`limits` 補上 `softGraceSeconds`（300）與 `hardGraceSeconds`（10）。
- 重新檢視：M3 驗證完 CLI 輸出行為時。
- 實測（2026-12-05，claude 2.1.332，照 runner 預設的 `--strict-mcp-config --setting-sources ''`）：前景跑 90 秒的 Bash 指令時，stream-json 每 30 秒吐一行 `tool_progress`（`tool_use_id` 帶 `-heartbeat-N`），stdout 最久安靜約 30 秒。CLI 自己擋前景的 `sleep`（叫 agent 改用背景），agent 把指令丟到背景時：先吐一個 `result`，然後到背景工作做完、被通知叫醒之前一行都沒有（這次 89 秒），醒來再跑一輪、吐第二個 `result`，process 這段期間不結束。runner 等 process `close` 才算結束，所以第二輪不會被吃掉；`permission_denials` 取的是最後一個 `result`。預設值還是 `null`，因為 `idleTimeoutMinutes` 還沒讀，定預設值留到實作那時：前景只要大於 1 分鐘就不會誤殺，背景工作的安靜長度看工作本身。Codex 後來的實測見 D160。

## D35 agent 的 `allowedTools` 預設全擋，憑證只走 `env`
- 決定：`allowedTools` 空陣列或省略，代表只有 runner 注入的 souzu MCP tool 可用，其餘一律不准。`auth` 只宣告方式（`inherit-login` / `api-key` / `oauth-token`），憑證一律放 `env`，不開專用欄位。`auth` 省略時是 `inherit-login`，`codex-main` 範例補上同一個欄位。
- 理由：headless 沒有人能即時按允許，預設放行等於權限過大，預設全擋最多是 agent 做不了事，`doctor` 會警告。憑證只走 `env` 一條路，config 不用為每種 CLI 各開一個 key 欄位，也跟「`env` 只給被 spawn 的 CLI」的既有規則一致。
- 後果：只靠預設值的 agent 沒辦法改檔，`init` 產生的 config 一定要帶預設清單，這是 M3 的待辦。
- 待驗證：兩個 CLI 認證各吃哪個環境變數、`allowedTools` 的名稱格式（見 plan.md）。
- 重新檢視：M3 驗完 CLI 行為時。
- 後續：被 D107 改掉。`allowedTools` 白名單變成三段權限的其中一段，白名單外的不再直接拒絕，改成問人。

## D36 rule 不放 `kind` 欄位
- 決定：移除 rule 的 `kind` 欄位。規則一律作用在 item，`watch`、`claim`、`on` 的目標都是 `statuses.item` 裡的 status。
- 理由：只有 `item` 一個值，是為未來預留的欄位，沒有第二個值就沒有判斷意義。task 層的規則（M2 的依賴圖排程）真的要做時再加，那時才知道欄位該長什麼樣子。
- 重新檢視：要做 task 層規則時。

## D37 rule 欄位收斂：拿掉 `role`、補預設值、prompt 不放 ticket 內容
- 決定：
  1. 移除 rule 的 `role`，MCP 權限角色由 `mode` 決定（`split`、`rework` 是 splitter，`execute` 是 orchestrator）。
  2. `prompt` / `promptFile` 省略時用引擎內建、對應 `mode` 的預設 prompt，兩個同時設報錯（`doctor` 第 11 條）。
  3. `on.failed` 與 `on.max_attempts` 省略時是 `blocked`，其餘 outcome 仍要明確設定。
  4. prompt 範本變數拿掉 `{{item.title}}`，只留 `{{item.ref}}`、`{{run.id}}`、`{{workspace}}`、`{{mode}}`。
- 理由：`role` 與 `mode` 永遠一起動，多一個欄位只會多一條防止不一致的驗證。三條預設規則本來就沒寫 prompt，省略時的行為不寫清楚就沒有定義。`stop-and-recovery.md` 本來就說 `max_attempts` 預設 `blocked`，`failed` 一併給預設，使用者少寫兩行，後台只多一個預設值。標題也是使用者寫的內容，放進 prompt 與「ticket 內容不進 prompt」的原則矛盾。
- 例外：預設規則的範例仍把 `failed`、`max_attempts` 寫明，方便讀。
- 重新檢視：出現「同一個 mode 要搭不同權限」的需求時，才把 `role` 加回來。內建預設 prompt 的內容在 M3 寫。

## D38 attempt 只在 abandoned 之後累計，max_attempts 也是一筆 Run
- 狀態：已確認（2026-11-20，S4 實作，見 D63）。
- 決定：新 Run 的 `attempt` 是上一次 Run（同一張 item、同一條 rule）若為 `abandoned` 就加 1，否則回到 1。要開的 attempt 超過 `maxAttempts` 時，engine 不起 agent，而是建立一筆 outcome 為 `max_attempts` 的 Run，item 走該規則 `on.max_attempts` 的出口，並寫一則 `system` comment。
- 理由：文件只明講 `abandoned` 之後 `attempt + 1`，而 `stop-and-recovery.md` 又說人在 loop 裡的來回不設上限，所以 `succeeded`、`needs_input`、`failed`、`cancelled` 之後都不該累計。把 `max_attempts` 記成一筆 Run，item 被人拉回去之後，上一筆是 `max_attempts` 就從 1 重算，等於「人手動拉回就歸零」，不用觀察人的移動。
- 作者的意圖是「人只要介入拉來拉去就重算」，這條在實務上等於做到了：人會介入的時機，item 都停在 `blocked`、`needs-answers`、`split-review` 這類出口，上一筆 Run 不是 `abandoned`，拉回去自然從 1 開始，engine 不用觀察是誰移動的。
- 已知限制：Run 死掉、engine 剛把 item 送回 watch status，人在下一輪 Poller 之前把它拖走又拖回來，這時還是接著累計。要蓋到這個角落，engine 得分辨人的移動；Jira 上的人直接在 Jira 拖卡、不經過 souzu，只能每輪讀 issue changelog，等於每張命中的 item 多一支 API，只記 souzu 看板的移動又讓兩個 tracker 行為不同，所以不做。
- 重新檢視：出現 `failed` 要自動重試的需求，或需要 item 層累計成本上限時；那個角落真的被踩到時。

## D39 M1 實作時補的假設
- 狀態：程式碼隨 M1 一起丟掉（D41），這些假設保留，對應的切片寫到時逐條確認，不再整批沿用。
這些文件沒寫，M1 為了能寫程式先這樣定，等作者確認。

- 十個 item status 與五個 task status 的邏輯名固定，`statuses.item` / `statuses.task` 必須全部有對照，可以多不能少。自動接回、復原用到的 `blocked`、`in-progress` 等名字寫死在程式裡。
- `blocked_manual` 只有 execute 能用。split / rework 回報它一律當 `failed`，因為這兩種規則沒有對應的出口。
- Run 逾時（`timeout: 'run'`）或沒動靜（`'idle'`）一律是 `failed`；非零 exit code 或被 signal 終止也是 `failed`，即使 agent 已經回報 `succeeded`。人按了 Stop 或貼了 `hold`（`cancelRequestedAt` 有值）則是 `cancelled`，優先於上述所有情況。
- 結果轉移遇到 `StatusConflict`（人在 Run 中動過 item）時，Run 的 outcome 改記 `cancelled`，status 不動，但 agent 的 summary 照樣寫成 `system` comment。
- `logPath` 由 runtime store 決定，use case 不傳。
- 自動接回的條件 2 解讀為「item 底下沒有任何 status 是 `manual` 的 task」。
- task 移動：人只有圖上的四條（`to-do`/`in-progress` → `manual`、`manual` → `done`/`to-do`），agent 與 engine 各自的邊見 `task-machine.ts`。`done` 對所有人都是終點。
- doctor 第 10 條只能檢查 `env` 非空，因為各 CLI 要吃哪個變數還沒驗證。

## D40 core 的內部分層：domain、application，檔案依概念命名
- 狀態：當時那套目錄已隨 M1 丟掉（D41）。分層規則與命名原則保留，目錄隨切片長出來。
- 決定：`core/src` 分 `domain/` 與 `application/`。`domain/` 只放業務概念與規則（`work-unit.ts`、`run.ts`、`rule.ts`、`verdict.ts`、`task-machine.ts`、`status.ts`、`actor.ts`），不 import `application`。`application/` 分 `ports/`（Storage、RuntimeStore、Clock 與 adapter 會丟的錯誤）、`use-cases/`（一個檔案一個 use case）、`config/`（config 型別、預設規則、doctor 檢查）與 `deps.ts`。不用 `types.ts`、`utils.ts` 這類依技術分類的檔名。
- 理由：M1 第一版把所有型別塞進 `domain/types.ts`，又把 config 型別與預設規則放進 `domain/`，那些不是業務概念。層名維持 `domain`、`application`，因為專案文件、glossary 與後端慣用的 Domain / Application / Infrastructure / Api 都是這組，DDD 圈與 Clean Architecture 的對照文章也用這兩個名字。Clean Architecture 原文的 Entities / Use Cases 是同一層的另一種叫法，換過去只會多一套名詞。
- 參考：Cockburn 的 Hexagonal Architecture 原文（port 是「有目的的對話」，adapter 是技術相關的轉接，primary 是驅動應用的一側、secondary 是被應用驅動的一側）、Robert Martin 的 The Clean Architecture（依賴只能往內，跨界線傳簡單的資料結構）、Khalil Stemmler 的 DDD vs Clean Architecture（Domain 與 Application 兩層的對照，範例用 `domain/job.ts`、`useCases/` 這種依概念命名的路徑）。
- 取捨：`Config` 型別現在整包放在 `application/config/`，包含 `server`、`agents`、`tracker` 這些只有 adapter 或 server 會用的欄位，core 其實不需要知道。等 `server`、`cli`、`adapters` 實際有程式碼了再拆，現在拆會變成為還不存在的套件預留結構。doctor 的第 7、10 條檢查跟著那些欄位走，到時一起搬。
- 重新檢視：`server` 或 `cli` 套件開始寫、需要 import config 型別時。

## D41 改成垂直切片，M1 水平切層的 code 整個丟掉
- 決定：開發改成一次一個功能，從畫面一路做到 DB（web、REST、use case、port、sqlite），做完作者能在瀏覽器操作再做下一個。原本 M1 先寫完 core 的 domain、use case 與假 adapter，那批 code（約 1200 行加 1000 行測試）全部刪除，`plan.md` 的里程碑換成切片清單。
- 理由：作者只看得到零件，看不到流程，所以看不懂。水平切層要等整層寫完才有東西能操作，回饋太晚，而且 core 的每個型別、每條規則都是在沒有使用情境下預先寫的。垂直切片讓每個型別與規則都有一條從畫面進來的路徑可以解釋。
- 代價：M1 的 130 個測試與六條不變量的對照表要在後面的切片裡重寫。刪除前備份在 scratchpad，只是保險，不進 repo。
- 保留的：分層規則與命名原則（D40）、各項設計假設（D38、D39）、所有設計文件。
- 重新檢視：切片之間出現大量重複的接線，或同一個規則被不同切片各寫一遍時。

## D42 技術選型：node:sqlite、Hono、Vue 3 SPA、append-only migration
- 決定：sqlite 用 Node 內建的 `node:sqlite`（Node 24.22 實測可用，sqlite 3.53.4），不裝 `better-sqlite3`。server 用 Hono 加 `@hono/node-server`。web 是 Vue 3 加 `@vitejs/plugin-vue`，開發時 Vite 把 `/api` proxy 到 `127.0.0.1:8787`。schema 用 append-only 的 SQL 字串陣列當 migration，已執行的數量記在 `PRAGMA user_version`，每個 migration 在一個 transaction 裡，失敗就 rollback。
- 理由：`node:sqlite` 不用多一個要編譯 native 模組的相依，符合「內建能做就不裝套件」。Hono 小、型別好、`app.request()` 可以直接在測試裡呼叫，不用真的開 port。migration 用 `user_version` 不用另外建 migrations 表，目前只有線性往前，夠用。
- 風險：`node:sqlite` 在較舊的 Node 上是實驗性 API，所以 `engines` 釘 `>=24`。web 目前沒有 `.vue` 的型別檢查（`vp check` 看不懂 SFC），先靠 `env.d.ts` 的 shim 通過，之後要不要加 `vue-tsc` 再決定。config 載入還沒做，port 與資料目錄先吃環境變數 `SOUZU_PORT`、`SOUZU_DATA_DIR`（DB 是其下的 `runtime.db`），S1 改讀 config。
- 重新檢視：要在 Node 24 以前的版本跑時，或 migration 需要分支與回退時。

## D43 module resolution 用 Bundler，相對 import 不寫副檔名
- 決定：`tsconfig.base.json` 的 `module` 是 `ESNext`、`moduleResolution` 是 `Bundler`，相對路徑 import 一律不寫副檔名（`from './app'`）。`web` 原本就是這樣，現在跟其他套件一致，它的 tsconfig 不用再各自覆寫。
- 理由：原本的 `NodeNext` 要求寫編譯後的副檔名（`./app.js` 指向 `app.ts`），看起來怪，寫錯才會在 build 時報。`server`、`adapters`、`core` 都由 tsdown 打包後才執行，沒有人會把原始 `.ts` 直接交給 Node，`NodeNext` 的嚴格換不到保證。前台少一個要思考的副檔名，後台沒有多代價。
- 風險：`tsc` 不再保證「原始碼直接給 Node 跑得起來」。如果之後有套件要不經打包直接發佈或執行（例如給 `node --experimental-strip-types` 跑），要把那個套件改回 `NodeNext`。
- 重新檢視：出現不經打包就執行的 `.ts` 時。

## D44 plugin 是一等公民：in-process npm 套件，三個角色，一個技術一個套件
- 決定：tracker、runner、auth 三個角色都可以由第三方寫成 npm 套件，內建的 sqlite、Jira Cloud、claude-cli、codex-cli 與第三方走同一條載入路徑。plugin 與 engine 同一個 process。RuntimeStore 不開放，放在 `server`。套件按技術切（`sqlite`、`jira-cloud`、`claude-cli`、`codex-cli`），不按角色切。`core` 是公開契約，另有 `testkit` 放契約測試。plugin 宣告 `apiVersion`。細節見 plugins.md。
- 理由：作者確定一定會支援第三方，而且已經知道最終的形狀，一開始就做成那個形狀。內建的如果跟第三方長得不一樣，內建的就會偷用內部細節，第三方寫不出同等的東西。in-process 讓型別直接共用，是 Vite、ESLint 這類 plugin 的做法。RuntimeStore 是 engine 自己的狀態，開放它就得要求每個實作撐得住 lease 的原子操作。
- 後果：ports 與它們引用的型別變成公開 API，改簽名是 breaking change。`@souzu/adapters` 已改名 `@souzu/sqlite`。Jira 模式下 `sqlite` 套件不是必裝，runtime store 的 sqlite 程式碼在 `server` 裡另有一份開 DB 加 migration 的小程式（約 35 行），接受重複，因為兩顆 DB 的 schema 各走各的。
- 風險：plugin 能讀到環境變數與檔案系統，沒有沙箱（security-and-auth.md）。形狀的細節還有九項待定（plugins.md）。
- 取代：`plan.md` 原本把「plugin 載入機制」列在 v1 不做，這一條推翻它。
- 重新檢視：需要執行不受信任的 plugin 時，才考慮獨立 process 加協定。

## D45 文件描述整體設計，不分版本，實作順序只看切片
- 決定：文件不再用 v1、v2 區分。`plan.md` 的範圍描述整個產品，實作順序只看切片清單。原本的 Non-goals 拆成「刻意不做」（只有 engine 不內建 git）與「還沒決定要不要做」（多 instance、RBAC、sqlite 模式的使用者系統、Jira Data Center、webhook）。M2（engine 依賴圖排程）排進切片 S13。
- 理由：作者已經知道要做的東西，用版本切會把本來一定要做的事（plugin）說成之後再說，形狀也就做不對。切片已經承擔「先做什麼」的職責，不需要再用版本表達同一件事。
- 同時改的：`glossary.md`、`architecture.md`、`config-and-rules.md`、`security-and-auth.md` 與幾條舊 decisions 裡的 v1 字眼。決定本身沒變，只拿掉版本說法。
- 重新檢視：出現真的要對外發版、需要相容性承諾的時候。

## D46 路徑相對於 config 檔，一個 `dataDir` 收所有狀態
- 決定：config 檔一定要有，config 裡的相對路徑都相對於 config 檔所在的資料夾。新增 `dataDir`（預設 `./data`），tracker DB、runtime DB、Run log、`workspace.root` 的預設值都從它底下長出來。`tracker.sqlite.path` 拿掉，sqlite 檔案固定在 `<dataDir>/tracker.db`。啟動時印出解析後的絕對路徑。
- 理由：原本相對路徑是相對於 process 的工作目錄，換個地方啟動就會在別處多出一顆 DB，而 `.gitignore` 的 `data/` 會把它遮住。文件也沒有定 runtime DB 與 Run log 放哪裡。一個資料夾一個 instance，要備份或搬家整包帶走。前台只要記一個位置，後台只多一個把相對路徑對到 config 資料夾的小函式。
- 取代：`config-and-rules.md` 原本的 `tracker.sqlite.path` 與 `workspace.root: ./workspaces`。
- 待定：config 檔名 `souzu.config.jsonc` 沿用 D23 改名後的命名，沒有另外討論過。
- 重新檢視：出現多個 instance 想共用同一份 data 的需求時。

## D47 每個切片 sqlite 與 Jira Cloud 一起做、一起驗
- 決定：從 S1 開始，每個切片同時實作 `sqlite` 與 `jira-cloud` 兩個 tracker，用同一組 StoragePort 契約測試驗兩邊，作者在兩邊都能從瀏覽器操作才算做完。S10 只剩 `doctor`。use case 不能假設多次 StoragePort 呼叫是原子的，每一步中途失敗後都要能重跑。
- 理由：作者擔心做到後面才發現 Jira 的形狀跟 sqlite 不同，要整個打掉。設計本來就以 Jira 的限制為準（`ref` 不透明、status 用邏輯名、Run 放本機、轉移用 compare-and-set），整個打掉的機率低，真正會分岔的是幾個簽名與行為：多步寫入的原子性、寫入後搜尋的延遲、看板一次讀多個 status 的成本、comment 的 author / kind、markdown 與 ADF 的互轉。只做 sqlite，port 會被 sqlite 的形狀養歪，這些到 S10 才一起爆。每個切片兩邊都做，分岔在當下就看得到。
- 代價：每個切片的工作量變多；`plan.md` 待驗證裡 Jira 的項目提前到 S1；需要一個可以隨意建 issue 的 Jira Cloud 測試 site 與 project。
- 取代：`plan.md` 原本「先把 sqlite 做到能完整跑，Jira adapter 放在 sqlite 的行為穩定之後」的順序。
- 重新檢視：Jira 的測試環境拖慢每個切片到不能接受，或某個切片的行為確定只屬於 sqlite 時。

## D48 plugin 的匯出形狀、config 寫法、載入失敗
- 決定：plugin 的 default export 是 `definePlugin({ name, apiVersion, tracker?, runner?, auth? })`，每個角色是工廠函式 `(ctx, options) => 實例`，`ctx` 帶 `Clock`、logger、`dataDir`。config 用 `{ "plugin": "<npm 套件名>", "options": {...} }` 指定，`options` 原封不動交給工廠。`statuses` 留在 config 最外層。任何載入失敗都拒絕啟動。
- 理由：engine 要在建立實例時注入 `Clock` 等東西，工廠的參數就是注入點，第三方不用繼承 `core` 的 class，和 Vite、ESLint 的 plugin 同一種形狀。`statuses` 是 engine 在讀的邏輯名對照，不是 tracker 私有的設定。少了 tracker 或 runner engine 無事可做，跳過只會讓人以為它在跑。
- 取代：`config-and-rules.md` 原本的 `tracker.kind` 加 `tracker.jira`。plugins.md 待定的 1、2、8 結案。
- 重新檢視：plugin 需要在 engine 啟動後動態載入或卸載時。

## D49 本機的 secret 放 config 旁邊的 `.env`
- 決定：啟動時，config 檔所在資料夾有 `.env` 就用 Node 內建的 `process.loadEnvFile` 讀進環境變數，已經存在的環境變數優先。`.env` 列進 `.gitignore`。config 裡照舊只寫 `${VAR}`。
- 理由：文件定了 `${VAR}` 展開，但沒定變數從哪來。本機開發每次在 shell export token 很煩，`.env` 是大家預期的位置。Node 24 內建讀取，不用加 dotenv。container 與 CI 直接給環境變數，不受影響。
- 重新檢視：需要從 secret manager（Vault、1Password CLI）取值時。

## D50 Jira 的 issue type、status、link type 在 config 裡用 id
- 決定：`jira-cloud` 的 `issueTypes`、`dependencyLinkType` 與 `statuses` 對照的值寫 Jira 的 id，不寫名稱。link type 一開始寫成名稱 `Blocks`，比照 issue type 改成 id，KAN 上是 `10000`；link type 名稱會不會翻譯還沒驗過，改 id 是為了同一份 config 只有一種寫法。sqlite 照舊寫名稱，`statuses` 的值對 engine 是不透明的 tracker 端識別。id 由 `init` 向 Jira 查出來再寫進 config；S1 到 S11 先手寫。
- 理由：在測試 site（KAN，team-managed）上實測。名稱會依 token 擁有者的語言設定翻譯，而且不同 endpoint 給的不一樣：同一個 `10009`，`/project/{key}/statuses` 回 `Story`，`/issuetype/project` 回 `故事`，`Accept-Language` header 沒有作用。id 也不是全域固定的：team-managed 的 issue type scope 是 `PROJECT`，status 除了內建的 `3`（進行中）以外也是 `PROJECT`，換一個 project 就是另一組 id，所以不能寫死在預設值裡。
- 代價：config 裡的 id 人看不懂，`init` 寫入時要附上名稱當註解，UI 顯示的名稱向 Jira 取。
- 重新檢視：支援 company-managed project，或 Jira 提供不翻譯的穩定 key 時。

## D51 S1 實作時補的假設
- 狀態：暫行，等作者確認。文件沒寫，S1 為了能寫程式先這樣定。
- sqlite 的 ref 格式已由 D52 定案。
- 省略 `statuses` 時，每個邏輯名對到顯示名；`statuses.item` 一定要對照 `refining`，否則拒絕啟動。
- 看板只顯示 config 有對照的 item status，順序照 state-machine.md。S1 時 KAN 只對照 `refining`，只有一欄；S2 補齊了十個（D59）。
- plugin 從 config 所在的資料夾解析。本機開發的 config 在 repo 根目錄，所以根目錄的 `package.json` 把 `@souzu/sqlite`、`@souzu/jira-cloud` 列成 devDependencies。
- `apiVersion` 要求完全相等（plugins.md 待定 3）。
- Jira 的 body 先當純文字，一行一個 ADF paragraph，markdown 格式會掉。
- 建 Jira issue 之後，如果落在的初始 status 不是要的 status，再做一次轉移。兩次呼叫不是原子的（D47），轉移失敗時 issue 留在初始 status，錯誤照樣丟出來。
- `server.host` 先不讀，一律綁 `127.0.0.1`，等 S9 有 auth。
- 重新檢視：作者確認或推翻任何一項時，改這條並更新對應文件。

## D52 sqlite 的 ref 前綴由使用者在 config 設定
- 決定：sqlite 的 ref 是 `<refPrefix>-<n>`。`refPrefix` 放在 `@souzu/sqlite` 的 `options`，預設 `TSK`，只能是大寫英文字母開頭的大寫字母與數字（跟 Jira 的 project key 同一種形狀），不合格就拒絕啟動。n 是流水號，和前綴無關，在同一個 INSERT 裡算出來，兩個同時建立也不會撞號。
- 理由：ref 是人每天在看板上看到的名字，前綴應該是使用者的專案名，不是 souzu 的。只有 sqlite 需要前綴，Jira 的 key 由 Jira 決定，所以放 plugin 自己的 options，不放 config 最外層（D48）。限制成 key 的形狀，ref 之後放進 URL、filter 都不用跳脫。
- 改前綴：已經存在的 item 保留原本的 ref，新建的才用新前綴，流水號繼續往下數。不回頭改名，因為 runtime store 的 Run 用 ref 指向 item，改名會斷掉。
- 取代：D51 裡「sqlite 的 ref 是 `TSK-<n>`」那一項。
- 重新檢視：出現要把舊 item 一起改名的需求時。

## D53 .vue 的 template 型別檢查用 `@vue/content-mapper`，git hook 用 Vite+ 內建
- 狀態：型別檢查的部分已被 D58 取代，改用 vue-tsc 配 TS 6；git hook 的部分不變。以下保留當時的比較。
- 決定：`vp check` 只檢查 `<script>`，template 打錯欄位抓不到，所以 `web` 另外跑 `tsc --noEmit --runExternalCode`，靠 `tsconfig.json` 的 `contentMappers` 掛 `@vue/content-mapper`（Vue Language Tools v4）讀懂 `.vue`。根目錄的 `check` 是 `vp check` 加上 `vp run -r typecheck`，CI 與本機同一條。`typescript` 升到 `7.1.0-beta`，因為 `contentMappers` 是 7.1 才有；`@vue/content-mapper` 釘 `4.0.0-alpha.3`。`env.d.ts` 的 `*.vue` shim 留著，因為 `vp check` 的 tsgo 不跑 mapper，拿掉會找不到 `.vue`。
- git hook：`vp config` 裝 dispatcher（`prepare` script 會跑），`.vite-hooks/pre-commit` 跑 `vp staged`，對 staged 檔案做 `vp check --fix`。不裝 husky 與 lint-staged，`vp staged` 內建 lint-staged。
- 比較過的方案（都在 `web` 的副本上故意打錯 template 欄位實測）：
  - vue-tsc 3.3.14 配 TS 7.0.2：直接失敗，`ERR_PACKAGE_PATH_NOT_EXPORTED`，因為它要 patch TS 的 JS API，TS 7 沒有。
  - vue-tsc 3.3.14 配 TS 6（D25 的別名做法）：可用、穩定，但要多養一份 TS，之後還要再遷一次。
  - vue-tsgo 0.3.0：TS 7.0.2 就能用，第三方個人維護，官方版出來後多半沒人顧。
  - content-mapper：官方下一代，TS 與 mapper 都是預覽版，選它是因為正式版出來只要升版本。
- 風險：`typescript` 目前只有這條檢查會用到（`vp check` 用 Vite+ 自帶的 tsgo，`vp pack` 用 oxc），預覽版壞掉影響範圍只到這一步。編輯器的 Vue 擴充還是用它自帶的 TS，與 CI 的結果可能不一樣。
- 重新檢視：TS 7.1 與 Vue Language Tools v4 出正式版時改成 `^`；mapper 壞掉又一時修不好時，退回 vue-tsc 配 TS 6。

## D54 `StoragePort.list` 可以落後寫入
- 決定：`list` 不保證馬上看得到剛寫入的東西。剛寫完的呼叫端用寫入回傳的結果：看板新增後把 POST 回來的 item 直接放進欄位，不重新讀取。契約測試建完之後在 10 秒內重試 `list`。
- 理由：Jira 的搜尋索引有延遲。2026-11-16 在 KAN 實測，建完 338ms 搜不到、1740ms 搜得到；同時間 `key = X` 的 JQL 與 `GET /issue` 都馬上查得到。S1 的契約測試建完馬上搜，同一天連跑 3 次都失敗。
- 沒選的做法：讓 Jira adapter 記住剛寫入的 key，`list` 時補撈。轉 status 也有同樣的延遲，要記的東西會一路變多，換到的只是 `list` 看起來即時。
- 影響：Poller 可能晚一輪才看到 item 進入觸發 status，不影響正確性，因為認領走 `transition` 的 compare-and-set，讀的是 issue 本身。
- 重新檢視：出現「寫完馬上要 list 才正確」的 use case 時。
- 2026-11-20 補記：S5 檢查 split 的 verdict 要馬上看到 agent 剛建的 task，就是上面那種 use case。實測 `key in (...)` 加上 issuetype 條件的 JQL 也會漏掉剛建的 sub-task，所以「`key = X` 馬上查得到」不能推到搜尋上。`children` 與 `dependencies` 改用 `POST /issue/bulkfetch` 直接讀 issue（D65）。

## D55 測試分三層，每層擋一種壞法
- 決定：
  - 單元：domain 規則與 use case，不碰 I/O。狀態機的轉移與不變量照 CLAUDE.md 要一列一個測試。
  - 整合：tracker plugin 都跑 `testkit` 的 StoragePort 契約；server 用 `app.request` 測 API，另外測 plugin 載入的每種失敗。
  - E2E：Playwright，在 `packages/web/e2e`。每個切片一條主路徑，從瀏覽器操作到資料真的存進 tracker（重新整理還在）。sqlite 每次都跑，`.env` 有 `JIRA_*` 時加跑 Jira，測完刪掉建出來的 issue。
- 原則：寫能擋住功能壞掉的測試，不為覆蓋率寫。前端元件沒有自己的邏輯時不寫元件測試，E2E 已經蓋到；長出 composable 再測它。
- 理由：作者大量用 AI 改程式，要靠測試確定功能沒壞。三層各自抓不同的錯：單元抓規則寫錯，整合抓兩個 tracker 行為不一致與載入失敗，E2E 抓前後端接不起來。
- CI：build、check、test 之後裝 chromium 跑 `pnpm e2e`，CI 沒有 Jira 的 secret，只跑 sqlite。
- 重新檢視：E2E 跑太久，或某層一直抓不到真正的錯時。

## D56 前端元件用 Nuxt UI
- 決定：`web` 用 `@nuxt/ui`（v4，Reka UI 加 Tailwind 4），以 `@nuxt/ui/vite` 外掛在純 Vue + Vite 底下使用，`router: false`，不裝 vue-router。元件自動匯入，產生的 `components.d.ts`、`auto-imports.d.ts` 不進 git，`web` 的 tsconfig 把它們納入 template 型別檢查。
- 理由：之後要有 modal、下拉、toast、表單驗證，自己刻的話 focus 與鍵盤操作要自己顧。Nuxt UI 的 peer 支援 TS 7，不跟 D27、D53 的工具鏈衝突。
- 沒選的：
  - UI SDK（Vercel，2026-11-12 發表）：`@ui-sdk/vue` 還是 `0.1.0-beta.3`，而且只給行為不給樣式，畫面仍然要自己刻。
  - PrimeVue 很完整但很重；Vuetify 是 Material 外觀；Element Plus 適合後台但外觀偏舊。
- 安裝時的供應鏈設定：4.12.1 與 4.12.2 都在當天發布，被 pnpm 的 `minimumReleaseAge` 擋下。不加例外，改用 `^4.12.0` 讓 pnpm 選過了冷卻期的版本（目前鎖 4.12.0）。`esbuild` 與 `vue-demi` 的 build script 在 `allowBuilds` 設為不執行：esbuild 的平台 binary 由 optionalDependencies 裝好，vue-demi 預設就是 Vue 3。
- 已知限制：template 型別檢查抓得到不存在的 prop，但 Nuxt UI 的 variant 類 prop（例如 `size`）型別是放寬的，給錯值不會報錯。
- 重新檢視：UI SDK 出正式版且有預設樣式時，或 Nuxt UI 跟 TS、Vite+ 版本卡住時。

## D57 使用者的 AI client 用 engine 的 `/mcp` 操作 souzu
- 決定：engine 在 `/mcp` 提供 MCP（Streamable HTTP，無狀態，每個請求開新的 server）。身分是使用者，能做的事跟看板一樣，背後呼叫同一個 use case，之後每個切片的人操作在看板與 `/mcp` 都要有。Claude Code 與 Codex 都要能接，用 http 設定 `http://127.0.0.1:<port>/mcp`。
- 能改 item status：使用者叫自己的 AI 改，跟自己點按鈕一樣，算「人」。「agent 不能改 item status」限制的是 engine 派出、沒人盯著的 agent，它們走另一個入口（MCP facade，帶 run token，D3）。代價是使用者的 AI 把 item 拉進觸發 status，就會真的開始派 agent。操作者記成使用者並標 `via mcp`，等有記錄操作者的切片時實作。
- 理由：sqlite 模式下 refine 階段的 AI 原本沒有地方寫回 tracker（待釐清 5）。Jira 模式雖然有 Atlassian MCP，但它不知道 souzu 的 status 對照與規則，走 souzu 才會過同一套驗證。
- tool 名稱是中性的，不帶 Jira 或 sqlite（CLAUDE.md）。
- 安全：與 REST 同一個威脅面，見 security-and-auth.md。
- 重新檢視：MCP facade（S8）做出來後，兩個入口的 tool 有大量重複時，看要不要共用定義。

## D58 template 型別檢查改用 vue-tsc 配 TS 6
- 決定：取代 D53 的型別檢查部分。`web` 的 `typecheck` 是 `vp build && vue-tsc --noEmit`，`vue-tsc` 釘 `3.3.14`，`web` 自己裝 `typescript@~6.0.3` 給它用；根目錄的 `typescript` 退回 `~7.0.2`，不再用 7.1 beta。`vp check` 用 Vite+ 自帶的 tsgo，不受 `web` 的 TS 6 影響。`web` 的 tsconfig 開 `vueCompilerOptions.strictTemplates`，元件不認識的 prop 與屬性會報錯。
- 理由：作者不要 `@vue/content-mapper`。查證（2026-11-17）：它在官方的 `vuejs/language-tools`，維護者與 vue-tsc 相同，最後一版是 11/01，但每週下載約 2.4 萬，vue-tsc 約 950 萬，還在 alpha，拿這麼少人用過的東西當 CI 關卡風險偏高。換回 vue-tsc 還能讓根目錄脫離 TS beta。
- 為什麼 `typecheck` 先 build：Nuxt UI 產生的 `components.d.ts` 用 `node_modules/.pnpm/<hash>/` 的路徑指向元件，檔頭有 `@ts-nocheck`。換 TS 版本之後 pnpm 的 peer hash 變了，舊檔指到不存在的路徑，元件型別安靜地變成 `any`，什麼錯都不報。先 build 讓它重新產生。
- 驗證：故意打錯 template 欄位（`item.titel`）、在 `UCard` 加不存在的 `aria-label`，兩個都會報錯。`UButton` 加不存在的 prop 或 `size` 給錯值不會報錯，是 Nuxt UI 的 `UButton` 型別本身放寬（D56 已記）。
- 重新檢視：Vue Language Tools v4 出正式版、下載量起來之後，看要不要回到 content-mapper，讓 `web` 不用多養一份 TS。

## D59 S2：人移動 item 的 status
- 決定：
  - `StoragePort` 加 `get` 與 `transition(ref, expectedFrom, to)`。`transition` 回傳移完的 `WorkUnit`，比照 `createItem`，因為剛寫完的呼叫端不能重新 `list`（D54）。找不到 ref 丟 `NotFound`，`expectedFrom` 對不上丟 `StatusConflict`，裡面帶 item 現在的樣子。
  - architecture.md 草稿裡 `transition` 的 `actor` 參數先不放。D57 說記錄操作者等有那個切片再做，現在放進去沒有人讀。
  - sqlite 的 compare-and-set 是一條 `UPDATE … WHERE ref = ? AND status = ?`，真的原子。Jira 是轉移前重讀一次 status，照 stop-and-recovery.md 接受兩次呼叫之間的小視窗。
  - Jira 的 `get` 遇到別的 project 或不是 item 的 issue type 也當 `NotFound`，souzu 只動自己管的 issue。
  - use case `moveItem`：`from` 與目標 status 都必須是看板上的欄（config 有對照），而且兩者不能一樣，否則 `InvalidInput`。任何 status 到任何 status 都可以（state-machine.md）。
  - REST 是 `POST /api/items/:ref/transition`，body `{ from, to }`。衝突回 409，body 帶 `item`；`NotFound` 回 404。使用者 MCP 加 `move_item(ref, from, to)`，同一個 use case（D57）。
  - 看板：卡片用原生 HTML5 drag 拖到別欄，另外有「Move」下拉選單給鍵盤操作。放下就先把卡片移過去並鎖住，等回應期間不能再移，因為第二次移動會帶著舊的 `from`，撞上自己造成的衝突。回應後把回傳的 item 放到對應欄位，不重新讀取；其他錯誤放回原欄。409 時把卡片放到 item 現在所在的欄，跳 warning toast 說誰的 item 被別人移到哪。
  - StoragePort 契約測試加 `get`、`transition`、衝突、`NotFound` 四條，fixture 要對照 `refining`、`ready-to-split`、`in-progress`。整套 timeout 拉到 30 秒，Jira 一條測試要來回七八次。
  - Jira 的測試設定從 `JIRA_TEST_REFINING_STATUS` 改成 `JIRA_TEST_ITEM_STATUSES`，值是邏輯名對 status id 的 JSON。契約測試與 E2E 共用。
- 理由：衝突一定會發生在「人看到的是舊資料」的時候，所以 `from` 由人看到的畫面給，不由 server 補讀。拖拉不裝套件，因為 Nuxt UI 沒有 DnD，原生的寫起來只有幾行；下拉選單補上鍵盤操作，E2E 也好寫。
- KAN 的設定（2026-11-19）：用 Jira REST 的 `POST /rest/api/3/workflows/update` 在 team-managed 的 workflow 加了六個 status（`10006` 到 `10011`），每個各一條 GLOBAL 轉移，所以任何 status 都能轉到任何 status。原本的 `待辦事項`、`進行中`、`審核中`、`完成` 對到 `refining`、`in-progress`、`in-review`、`done`。這個 API 可以改 team-managed 的 workflow，待釐清 14 要做「代為去改 Jira」時可以走這條。注意要帶上既有 status 的 `id`，不然會被當成新的 status，名稱重複而失敗；新的 status 用 UUID 當 `statusReference`。
- 實測：E2E 在 Jira 上第一次跑時，S1 那條會超時。看板從一欄變十欄後每次讀取要 0.7 到 1.2 秒，而重新整理的迴圈只等 1 秒就再重新整理，看板永遠來不及出現。改成每輪等 `/api/board` 的回應回來才檢查。
- 重新檢視：有記錄操作者的切片時（把 `actor` 加回 `transition`）；Jira 的小視窗真的造成問題時。

## D60 部署到公司伺服器時的 auth 細節
- 背景：作者確認 souzu 之後會部署在伺服器上給公司用。security-and-auth.md 原本定了登入方式與綁定檢查，但沒講 TLS、token 放哪、`/mcp` 怎麼登入、`static` 的密碼怎麼存、怎麼擋暴力破解。
- 決定：
  - engine 不做 TLS，非 loopback 的部署放在 HTTPS 的 reverse proxy 或 ingress 後面。新增 `server.publicUrl`，非 loopback 時必填且是 `https`，`Host` 與 `Origin` 檢查都拿它比對。
  - 看板的 session 放 `HttpOnly`、`Secure`、`SameSite=Lax` 的 cookie，session 存在 runtime store（只存 hash），登出立刻失效。會改東西的請求檢查 `Origin`。
  - `/mcp` 只收個人 API token（Bearer），在看板上產生、只顯示一次、存 hash、可撤銷，不吃 cookie。
  - `static` 的密碼在 config 裡存 scrypt hash，明文就拒絕啟動。
  - 登入失敗以帳號計數，回應延遲從 1 秒加倍到 30 秒，不鎖帳號。
  - 除了 `/api/health` 與登入，所有 route 預設要驗證。
  - 登入就有完整權限，不做角色與權限。RBAC 從「還沒決定要不要做」移到「刻意不做」。
- 理由：
  - TLS 交給 proxy：公司環境本來就有一層，憑證在那裡管，engine 少一份要輪替的東西。
  - cookie 加 `HttpOnly` 讓 XSS 偷不到 session；`Lax` 讓從 Slack 點連結進來還是登入狀態；`Origin` 補上 `Lax` 擋不到的情況。
  - `/mcp` 的 client 是設定檔裡寫死 token 的 AI 工具，不會走登入表單；只收 Bearer，瀏覽器發的跨站請求就帶不到身分。
  - 以帳號計數而不是 IP，不用信任 proxy 帶的 header；不鎖帳號，避免任何人都能把別人鎖在外面。
  - 作者確認目前不需要分權限。
- 重新檢視：有使用者需要唯讀或只能看部分 item 的角色時；要支援多 instance 時（失敗計數要搬出記憶體）；有人要求 engine 直接對外提供 HTTPS 時。
- 後續：「不做角色與權限」、`static` 的 scrypt 密碼、24 小時的 ttl、失敗一次就延遲，被 D89 推翻。其他照舊。

## D61 S3：item 詳情、編輯、markdown、comment 與附件
- 範圍：作者決定 S3 除了看內容與留言，也做編輯 title 與 body、markdown、附件（上傳、下載、貼進 body）。詳情用置中的 modal。
- 決定：
  - `StoragePort` 加 `updateItem`、`comments`、`addComment`（回傳 Comment）、`attachments`、`addAttachment`、`readAttachment`。`WorkUnit` 加不透明的 `version`，編輯帶著開始時的 version，對不上丟 `EditConflict`（REST 409，帶 item 現在的樣子）。沒改的欄位不送。
  - version 只跟 title、body、status 有關：sqlite 是每次改這三個欄位加一的整數，Jira 是這三個欄位的 hash。不用 Jira 的 `updated`，因為留言、上傳附件也會改它，「開始編輯、上傳圖、插進 body、存檔」這條最常見的路會被誤判成衝突。
  - body 與 comment 是 markdown，單一換行就是換行。看板用 markdown-it 畫（關 HTML、關 linkify）；Jira 用 marklassian 轉 ADF，ADF 轉回 markdown 自己寫（找不到夠多人用、還在維護的套件）。
  - markdown 表達不了的 Jira 內容（mention、表格、panel、沒對到附件的圖）寫成 embed token，帶著原本的節點，存回去原樣放回。底線、文字顏色、上下標、對齊會掉，作者接受。
  - comment：人在看板上留的是 `human`、`note`；agent 與 engine 的 comment 在 Jira 帶 comment property `souzu` 與一行看得見的「souzu · agent · question」標記，讀的時候拿掉。沒有 property 的一律當人寫的，所以直接在 Jira 網頁留言也是 human。登入（S9）之前，sqlite 的人沒有名字，畫面顯示「You」；Jira 顯示 Jira 帳號的名字。
  - 附件：最大 10 MB；sqlite 存成 BLOB；只有點陣圖在瀏覽器裡直接顯示，其餘強制下載（security-and-auth.md）。body 用 `![說明](attachment:<id>)` 引用。
  - 使用者 MCP 加 `get_item`、`update_item`、`add_comment`、`add_attachment`、`get_attachment`。圖片附件用 MCP 的 image 回傳。
  - Jira client 每個請求 30 秒 timeout。
  - 編輯 body 用 Nuxt UI 的 `UEditor`（TipTap，所見即所得），作者選的。markdown 進、markdown 出，`breaks: true` 讓單一換行就是換行。embed token 在編輯器裡是一顆刪得掉、改不了的小方塊，存回去一字不差；圖片節點保留 `attachment:<id>`，只在畫面上換成下載網址。存檔前把 TipTap 的硬換行（行尾兩個空白）換回單一換行，字中間的 `\_` 還原成 `_`。`_em_` 會被改寫成 `*em*`，意思一樣，接受。
  - 工具列用文字按鈕不用圖示：Nuxt UI 沒裝圖示集時會在執行時向 Iconify API 抓圖示，公司內網連不到就整排空白。
  - `web` 直接依賴 `@tiptap/core` 與 `@tiptap/extension-image`（版本跟 Nuxt UI 用的同一份），並在 Vite 的 `optimizeDeps.exclude` 排除它們：預打包會讓頁面多一份 ProseMirror，編輯器起不來（`Adding different instances of a keyed plugin`）。只影響開發模式。
  - 整張卡片都能點開詳情，靠標題按鈕的 `::after` 蓋住整張卡，鍵盤一樣只有一個可聚焦的按鈕；Move 疊在上面。
- Jira 的實測（2026-11-19、20，KAN）：
  - comment property 可以在建立 comment 時一起帶，`expand=properties` 一次讀回。
  - ADF 的圖片節點只認附件的 media id（UUID），填數字的附件 id 回 `ATTACHMENT_VALIDATION_ERROR`。上傳 API 與附件 API 都不給 media id；`GET /attachment/content/{id}` 不跟轉址時，`Location` 是 `https://api.media.atlassian.com/file/<media id>/binary?...`，從這裡取。不是公開 API，見 plan.md 的風險。
  - 讀的方向，media id 對附件 id 只有 `expand=renderedFields` 的 HTML 裡有（`href=".../attachment/content/<id>"` 與 `data-media-services-id`），所以只有 description 或 comment 真的有圖時才要 render。
  - 圖片節點帶 `alt` 時，Jira render 會整張圖略過，所以寫進 Jira 不帶 `alt`，讀回來用附件檔名當說明。自訂的圖片說明存到 Jira 會變回檔名。
  - 用 `external` 圖片節點指向 Jira 自己的附件網址，Jira 收下了，但讀那張 issue 的 render 會卡到逾時，所以絕對不寫這種節點；這也是加 timeout 的原因。
  - 上傳附件要帶 `X-Atlassian-Token: no-check`。
- 理由：作者要 Jira 與 sqlite 都能完整編輯，包含貼圖，而且編輯不能弄壞 Jira 上 souzu 看不懂的內容。不能保留的只有樣式，字不會掉。
- 重新檢視：Atlassian 公開取得 media id 的 API，或轉址格式改變時；有人需要底線、顏色這類樣式時；附件需要超過 10 MB 時。
- 2026-11-20 補記：S3 只把詳情的編輯換成 `UEditor`，新增 item 的 Body 還是純文字框，作者發現兩邊不一致。新增也改用同一個編輯器與工具列（設定放在 `web/src/editor.ts` 共用），存檔前一樣經過 `toStoredMarkdown`。新增時還沒有 item，不能插附件的圖，所以只有文字的工具列。

## D62 依賴定版，升版經過 Dependabot
- 決定：
  - 所有 `package.json` 的依賴寫確切版本，`pnpm-workspace.yaml` 開 `saveExact`，之後 `pnpm add` 也定版。`peerDependencies`（testkit 的 `vitest`，D96 之前是 `vite-plus`）保留範圍，那是相容性的宣告。
  - pnpm 的 `minimumReleaseAge` 從預設的 1 天拉到 7 天：版本要公開滿 7 天才裝得進來。
  - GitHub Actions 釘 commit SHA，後面註解版本。
  - `.github/dependabot.yml`：npm（含 pnpm workspace）與 github-actions，每月 1 號、15 號早上 9 點（台北）各開一個合併的升版 PR，cooldown 7 天，跟 pnpm 一致，CI 才裝得下它提的版本。資安修補也走這裡，不另外開 PR（見下方 2026-12-30）。
- 理由：作者要部署到公司，在意供應鏈。lockfile 加 CI 的 `--frozen-lockfile` 已經保證裝的是鎖定的版本，`^` 真正的風險在 `pnpm add`、`pnpm update` 時悄悄把範圍內的新版帶進來；定版讓每次升版都是一個要人看過的 diff。7 天是因為被劫持的版本多半幾天內就被發現下架。Action 的大版本標籤可以被作者移走（2025 年 tj-actions 事件），SHA 不行。每兩週是作者選的；Dependabot 沒有隔週的選項，用 1 號與 15 號近似。
- 過渡：拉長冷卻期時，lockfile 裡有 44 個版本（TipTap 3.34.0 一批、Playwright 1.65.1 等）發布還不滿 7 天，pnpm 拒絕安裝。它們是已經在用、測過的版本，用 `minimumReleaseAgeExclude` 只放行那些確切版本，2026-11-21 之後全部滿 7 天，整段刪掉。
- 資安修補不另外開 PR（2026-12-30，作者要求開出來的 PR 都要能合）：repo 設定的「Dependabot security updates」關掉，「Dependabot alerts」留著，有漏洞還是會通知。原本開著，有公告就開 PR，不受 cooldown 影響，但 pnpm 的 `minimumReleaseAge` 一樣擋，修補版不滿 7 天時 CI 必紅；vite-plus 1.12.0 那次（PR #10）合進 `main` 就擋住了發版。代價是修補最慢要等滿 7 天再加上到下一個 1 號或 15 號。通知看起來等不得時手動升，在 `minimumReleaseAgeExclude` 只放行那一個確切版本，滿 7 天後刪掉。
- Dependabot 不提 `typescript` 與 `@types/node` 的大版本：web 要等 vue-tsc 支援 TS 7（D58）；`@types/node` 跟著 engine 跑的 Node 大版本，換 Node 時手動一起升。第一次跑時它提了這兩個，CI 在 `pnpm check` 擋下（vue-tsc 碰到 TS 7 的 `ERR_PACKAGE_PATH_NOT_EXPORTED`）。
- 已驗證（2026-11-20）：Dependabot 讀得懂 pnpm 12 的 lockfile 與 workspace，github-actions 的檢查也正常。repo 的資安更新原本就是開的（2026-12-30 決定關掉）。
- 不修的警示：`esbuild` 0.27.x 的開發伺服器在 Windows 上能讀任意檔案（low），修在 0.28.1，但 esbuild 被 vite-plus 綁在 0.27.x。我們不用 esbuild 的開發伺服器、也不在 Windows 上跑，等 vite-plus 升版。
- 重新檢視：Dependabot 的 PR 太吵或太少時調頻率；要發布 npm 套件（S14，D97）時，看被別人安裝的套件是否改回範圍。

## D63 S4：規則命中，假 runner 跑 split
- 決定：
  - engine 在 `server`：每 `poll.intervalSeconds` 一輪，先復原 lease 過期的 Run，再認領。啟動時馬上跑第一輪。輪與輪不重疊。
  - 認領照 architecture.md 的順序：先 `createRun`（拿 lease），再把 item 從 watch 轉到 claim；轉移撞上 `StatusConflict` 就把這筆 Run 記成 `cancelled`。attempt 照 D38 算，超過 `maxAttempts` 就記一筆 `max_attempts` 的 Run，item 走 `on.max_attempts`（預設 `blocked`），留一則 system comment。
  - Run 結束：先轉移 item、再結束 Run、最後寫 system comment（outcome、去哪、原因、agent 的 summary）。中間當機只會留下會過期的 Run，不會留下卡在 claim status 又沒人管的 item。轉移撞上 `StatusConflict` 就是人接手，Run 記成 `cancelled`，不寫 comment。agent 回報的 verdict 在規則裡沒有出口時（例如 split 回 `blocked_manual`）當成 `failed`。
  - lease 復原：過期的 Run 記成 `abandoned`，item 還在 claim status 就送回 watch status 並留 comment。已經被人移走的不動。attempt + 1 不在這裡寫，是下一輪認領時由 D38 算出來的。
  - 每 `leaseSeconds / 3` 續約一次。`lastActivityAt` 還沒有更新的來源，先等於 `startedAt`。
  - verdict 驗證先不做，直接採信，只處理「沒有 verdict」與「exit code 非零」兩種 `failed`。split 的 `succeeded` 要求 item 底下有 task，S5 才有 task，現在做的話每次都是 `failed`。
  - MCP facade 提前一小塊：`/agent-mcp`，只收 `Authorization: Bearer <run token>`，tool 只有 `get_item`（不帶參數，讀被派的那張 item）與 `report_result`。run token 每個 Run 一個，只放記憶體，Run 結束就撤銷；engine 重啟本來就會讓所有 Run 變成 `abandoned`，token 不需要活過重啟。`report_result` 只收第一次，之後回錯。
  - 假 runner 是一個 runner plugin `@souzu/fake-runner`，跟真的 agent 一樣用 HTTP 打 facade，沒有任何第三方拿不到的東西（D44）。它讀 item 的標題決定回報什麼：`[fake:needs_input]`、`[fake:failed]`、`[fake:blocked_manual]`，`[fake:hang]` 永遠不結束（拿來試 lease 復原：跑到一半把 server 砍掉，超過 `leaseSeconds` 再開）；其他都是 `succeeded`。`options.seconds` 是回報前等幾秒，預設 3。
  - config 的 agent 跟 tracker 同一種寫法：`{ plugin, options }`，原本說等 S8 再定的 `kind` 不用了。沒寫 `rules` 就是沒有規則，engine 不碰任何 item。啟動時檢查 config-and-rules.md 驗證的第 1 到 5 條，加上 `on` 只能用規則會移動的 outcome、規則名稱不重複。
  - `RuntimeStorePort` 放在 `core`（use case 要用），實作在 `server`，不是 plugin 角色。`createRun` 撞上「一張 item 一個存活的 Run」的 unique index 時丟 `RunConflict`。`Run` 加 `verdict`、`summary` 兩欄，存 agent 回報的內容，Run 結束時才換算成 outcome。DDL 只建 S4 用到的欄位，cancel、session、produced、usage 等用到的切片再加。
  - `getItem` 帶回 `runs`（新的在前），`listBoard` 帶回 `running`（有存活 Run 的 ref）。看板與使用者 MCP 都走這兩個 use case（D57）。看板卡片在有存活 Run 時顯示「Running」，詳情多一區 Runs。
  - 看板每 5 秒自己重讀一次，因為 engine 會自己移動 item。拖拉中、移動等回應中、以及我們剛寫完的 5 秒內不重讀：Jira 的列表會比寫入慢（D54），馬上重讀會讓卡片跳回原位一下。
  - E2E 的 engine 掛上假 runner 與 split 規則，poll 2 秒，假 runner 跑 10 秒，比看板重讀的間隔長，才看得到 Splitting 那一段。S2 的兩條 E2E 原本拖到 `ready-to-split`，現在會被 engine 認領，改拖到 `needs-answers`（第四欄，畫面內；第七欄的 In Review 在畫面外，Playwright 拖不到）。
- 理由：S4 是 engine 第一次真的跑規則。facade 提前做，是因為 verdict 照合約只能從 `report_result` 回來；讓假 runner 直接呼叫 use case 就是給內建 plugin 開後門。看板輪詢比 SSE 或 WebSocket 少一整套東西，五秒的延遲對「agent 在做事」這種畫面夠用。
- 重新檢視：Jira 的 rate limit 被輪詢打到時（看板 5 秒、engine 30 秒，D64 已經把每輪壓成一支搜尋）；要分辨人的移動時（D38 的已知限制）；S8 接上真的 CLI 時（RunSpec 加 prompt、env、session，RunHandle 加 terminate）。

## D64 `StoragePort.list` 一次查多個 status，看板背景時不重讀
- 決定：
  - `list(kind, statuses)` 收多個 status，回傳落在任一個 status 的 unit，舊的在前。Jira 送一支 `status in (...)` 的 JQL，sqlite 用 `IN`。空陣列回空，不打 tracker。
  - `listBoard` 一次撈整個看板，再依 unit 的 `status` 分欄；`claimItems` 一次撈所有規則的 watch status，再依規則順序認領。
  - 看板在瀏覽器分頁隱藏時（`document.hidden`）不重讀，切回來馬上讀一次，同樣遵守拖拉中、等回應中與寫入後 5 秒內不重讀。
- 理由：D63 的看板每 5 秒對每欄各送一支搜尋，10 欄就是 10 支，開幾個分頁就再乘幾倍。Jira 的 rate limit 是照呼叫算，合成一支之後看板一輪只剩一支（超過一頁才翻頁）。分頁隱藏時沒人在看，讀了也是白讀。
- 沒選的做法：只讀捲到畫面內的欄位，合成一支之後省不到東西，還要每欄自己記讀過沒；server 端快取多個請求的結果，要等多人同時看才值得；只撈 `updated` 之後的變動，抓不到刪除與移出 project 的 issue；Jira webhook 要公開的 URL，本機跑的接不到。
- 重新檢視：一個看板的 item 多到一支搜尋要翻很多頁時；多人同時看同一個看板時（再考慮 server 端快取）。

## D65 S5：task 與 `split-review` 放行
- 決定：
  - `StoragePort` 加 `children(item)`、`dependencies(item)`、`createTask(item, task)`。`children` 與 `dependencies` 要馬上看得到剛建的 task，因為 verdict 在 agent 建完之後立刻檢查。Jira 從 item 的 `subtasks` 欄位拿 key，再用 `POST /issue/bulkfetch` 讀，不走搜尋（D54 補記）。`createTask` 的 `blockedBy` 只能指同一張 item 的 task，否則丟 `InvalidInput`；指的不是 item 丟 `NotFound`。建 task 與建 link 是分開的呼叫（D47）。
  - `list('task', statuses)` 照 kind 用對應的 issue type。看板多一次 `list('task')` 算每張 item 的 task 數，卡片顯示「done/總數 tasks」，不為每張 item 各讀一次。
  - Jira：task 是 sub-task，`dependencyLinkType` 是 Blocks 的 link type id，從被擋住的 task 看 `inwardIssue` 是擋住它的那張（2026-11-20 在 KAN 實測）。origin 存在 issue property `souzu`（`{ origin }`），跟 D61 的 comment property 同一個 key；沒有 property 的 sub-task 是人在 Jira 建的，當成 `human`。作者選 property 而不是 label：label 人可以隨手刪改，也會跟 `hold` 這種真正的 label 混在一起。`issueTypes.task` 與 `dependencyLinkType` 改成必填。Jira 的 `POST /issueLink` 回 201 沒有 body，client 遇到空 body 回 `undefined`。
  - KAN 的設定（2026-11-20）：team-managed 的 workflow 是所有 issue type 共用，原本就有 `待辦事項`、`進行中`、`審核中`、`完成`，對到 task 的 `to-do`、`in-progress`、`in-review`、`done`。用 D59 的同一支 API 加了 `Manual`（`10012`），一條 GLOBAL 轉移。Subtask 的 type id 是 `10007`，Blocks 是 `10000`。
  - facade 加 `list_tasks`、`create_task`（`initialStatus` 只能 `to-do` 或 `manual`，origin 一律 `splitter`）、`add_comment`（item 或它的 task，`kind` 是 `note` 或 `question`）。use case 在 `create_task` 與 `question` 時累加 Run 的 `produced`，存在 runtime store 的 `produced_tasks`、`produced_questions`。
  - verdict 驗證先做兩列：split 的 `succeeded` 要 item 底下至少一張 task（不論誰建的，D30）；`needs_input` 要這次 Run 至少一則 question。沒做到就是 `failed`，`Why:` 寫出缺什麼。其他列等 S6 以後對應的規則。
  - 放行與打回沒有新的 use case：詳情在 `split-review` 時多兩顆按鈕，Approve 移到 `in-progress`、Send back 移回 `refining`，走 `moveItem`，使用者 MCP 一樣用 `move_item`（D57）。打回時 task 留著，下次 split 由 agent 決定要不要重拆（D30）。沒有 task 時 Approve 不能按。
  - config：`statuses.task` 不認識的 status 拒絕啟動；有 split 規則時一定要對照 `to-do` 與 `manual`。省略整個 `statuses` 時 task 也對到顯示名。
  - 假 runner：沒有標記時，item 還沒有 task 就建兩張（第二張等第一張），再回報 `succeeded`；`[fake:needs_input]` 先留一則 question；`[fake:no_tasks]` 不建 task 就回報 `succeeded`，拿來看驗證擋下來的樣子。
  - `update_task`、`list_comments` 與詳情裡編輯 task 都還沒做，S5 用不到。
- 理由：S5 要讓人在 `split-review` 看得到 agent 拆了什麼再決定。verdict 驗證放在這裡，是因為有了 task 才驗得了 split，S4 先採信的那段（D63）在這裡收掉。
- 重新檢視：一個 project 的 sub-task 多到看板那支 `list('task')` 要翻很多頁時（改成只撈看板上 item 的 task）；S6 補其餘 verdict 驗證時；做 task 編輯時。

## D66 一個 tracker project 只接一個 engine，用心跳擋第二個
- 決定：
  - 一個 tracker project 同一時間只有一個 engine 在跑規則。不做多 engine 分工，`plan.md` 的「多 instance、高可用」維持不做。
  - 要跑更多 agent，往 runner 擴：先調大 `maxConcurrentRuns`；一台機器不夠，就寫一個把 agent 開在別台（container、k8s Job）的 runner plugin。engine 還是一個，`RunnerPort` 不用改。agent 在別台時，facade 的網址要改成對外的，這要等 S9 有 auth。
  - 擋第二個 engine 用心跳：engine 每輪在 tracker 寫一次 `{ engineId, lastSeen }`，Jira 用 project property。啟動時看到別人的心跳還新鮮，就拒絕啟動，並說出是哪一個 engine。sqlite 的 DB 檔只會被一個 process 開，不需要。放在 S10，跟 `doctor` 一起做。
- 理由：2026-11-20 跑 Jira E2E 時，作者的 `pnpm dev` 也接著 KAN、掛著同一條 split 規則，同一張 item 被兩個 engine 認領，假 runner 建了兩組 task。原因有兩個：
  - Run 與 lease 存在各自的 `runtime.db`（D2），不變量 1 只在一個 engine 裡擋得住。
  - Jira 的認領是先讀 status 再轉移（D59），兩個 engine 會同時通過。
  要讓多個 engine 安全分工，得把 runtime store 換成共用的資料庫，再加上分散式鎖。可是 engine 本身只負責 poll 跟看著 process，吃資源的是 agent，所以多個 engine 換不到什麼。真正會發生的是團隊每個人各跑一份 local 版、接同一個公司 Jira project。這時要的不是支援多個，而是擋下第二個。
- 沒選的做法：
  - 認領時在 issue 上寫 engine id 再讀回來比對。這只能把空窗縮小，擋不掉。
  - 共用 runtime store 加鎖。這是為了不存在的需求做分散式系統。
- 現在的狀態：S10 之前沒有任何偵測。同時開 `pnpm dev` 跟 Jira E2E 就會撞到，跑 Jira E2E 前要先關掉 dev。
- 重新檢視：engine 自己掛掉的停機時間變得不能接受時（目前靠 lease 復原，重開就接回去）；有人需要多個 engine 分工時。

- 2026-12-05 補記（D155）：一個 engine 帶好幾個版子之後，擋的單位是版子：同一個 tracker project 只能被一個版子接。心跳的 engineId 是「主機名:data dir#版子 id」，同一個 engine 的兩個版子接同一個 project 也會互擋。
- 2026-12-15 補記（D190）：心跳寫不進去（Jira 沒有 Administer Projects）時 engine 照跑，那台就不受這層保護。
## D67 engine 與它派出的 agent 移動東西都要留原因
- 決定：
  - 非人的移動，也就是 engine 與 engine 派出的 agent 造成的 item 或 task status 改變，一律在被移動的那張留一則 `system` comment 寫原因。人移動的不用，透過使用者 MCP 叫 AI 移動也算人（D57），`move_item` 不加 reason。
  - item：engine 照 verdict 移動時，comment 一定有 `Why:`（engine 自己判的）或 agent 的 summary。`report_result` 的 summary 空白直接回錯誤，不記錄。lease 過期送回、`max_attempts` 原本就有原因。
  - task：`set_task_status` 每次都要帶不能空白的 `reason`，engine 寫成該 task 的 comment。原本只有改成 `manual` 時要留 comment。S6 做 `set_task_status` 時照這條做。
  - 原因一兩句講重點，不寫成報告。tool 的描述照這樣要求 agent，prompt 在 S8 寫。
  - 認領（watch 移到 claim status）不留 comment：看板上的 Run 就是原因，每次都寫只會洗版。
- 理由：人回來看到 item 進了 `blocked`、task 被改成 `manual`，要不用翻 log 就知道為什麼。S5 以前 agent 回報 `failed` 時 summary 可以給空字串，comment 只剩 `failed, moved to blocked.`。reason 做成 tool 的必填參數而不是要求 agent 另外 `add_comment`，是因為參數 engine 擋得住，另外留言只能靠 prompt。
- 重新檢視：原因的 comment 多到洗掉人寫的討論時（例如 orchestrator 一個 Run 改幾十次 task status）。

## D68 看板每欄標出輪到 engine 還是人
- 決定：
  - `listBoard` 每欄多一個 `turn`：規則 watch 的欄是 `engine`，`AWAITING_PERSON`（`needs-answers`、`split-review`、`in-review`、`blocked`）是 `person`，其他不標。engine 那組從 config 的 rules 算，不寫死。看板與使用者 MCP 的 `list_board` 拿到同一份（D57）。
  - 看板在欄名前放 lucide 的 `radar`（engine，`info` 色）與 `eye`（人，等人 review 的意思，`warning` 色），hover 顯示說明，讀屏讀得到同一句。欄位的 accessible name 只指欄名，不含圖示說明。
  - 圖示打包進 bundle：`web` 裝 `@iconify-json/lucide`，Vite 的 `ui()` 用 `icon.clientBundle.icons` 點名要用的圖示。少一個 build 不會失敗，頁面打開時改向 Iconify API 抓，所以由 `icons.test.ts` 擋（D185）。裝了圖示集之後 Nuxt UI 自己元件的圖示也一起打包。D61 工具列用文字按鈕的理由（沒有圖示集會去打 Iconify API）因此不成立了，工具列先維持文字，要換時不用再顧慮這點。
- 理由：十欄外觀一樣，作者要讀欄名才知道哪幾欄在等自己、哪幾欄 engine 會自己處理。`refining` 是人在寫需求，不是在等確認，作者決定不標。
- 重新檢視：狀態機加了新的 status 時（決定它屬於哪一組）；規則能設成「等人」的 status 時。

## D69 S6：execute 與其餘的 verdict 驗證
- 決定：
  - 規則 B（`watch: in-progress`，沒有 claim）照 D63 的認領路徑跑，不加新的機制。item 一直留在 `in-progress`，靠「一張 item 一個存活的 Run」擋重複。lease 過期時 item 不動，但留一則 comment 說下一輪再試；item 已經被人移走就不留。
  - verdict 驗證補齊 agent-contract.md 表上的每一列：execute 的 `succeeded` 要所有 task 都 `done`；rework 的 `succeeded` 要這次 Run 建過 task；`blocked_manual` 要至少一張 `manual`，而且沒有任何 `to-do` 的 blockedBy 已全部 done。`Evidence` 從 task 數改成整份 task 清單（含 blockedBy），驗證跟 `set_task_status` 用同一個 `isRunnable`。execute 底下沒有 task 時，「全部 done」照字面成立。
  - facade 加 `set_task_status`，照 task 圖檢查（domain 的 `agentMoveRefusal`），reason 必填，engine 寫成那張 task 上的 `system` comment（D67）。facade 照規則的 mode 掛 tool：split 與 rework 有 `create_task`，execute 有 `set_task_status`，兩邊互斥。
  - 不變量 3 由 engine 做：Run 結束時（`cancelled` 除外）與 lease 過期時，把 item 底下殘留的 `in-progress` task 送回 `to-do`，每張留一則原因。`cancelled` 是人接手了，照不變量 6 不動任何 status，殘留的留給下一個 agent 照合約自己處理。
  - lease 過期時先讀一次 item，已經不在 tracker 就只把 Run 記成 `abandoned`。原本 NotFound 會從復原丟出去，每一輪 poll 都在同一筆 Run 停下，後面的認領全部停擺；split 規則的 transition 本來就有這個洞，S6 加的讀取與送回 task 讓每條規則都會撞到。Run 結束時 item 不在，`finishRun` 一樣會丟錯，Run 留著等 lease 過期，再由這裡收掉。
  - 有 execute 規則時，`statuses.task` 五個都要對照。
  - 人的操作：詳情在 `in-review` 時多一顆 Accept，移到 `done`，走 `moveItem`，使用者 MCP 一樣用 `move_item`（D57）。打回 `ready-to-rework` 的按鈕跟規則 C 一起放 S7。Send back、Approve、Accept 成功後關掉詳情，決定做完就沒有事要在這裡做了；撞上 `StatusConflict` 時留著，讓人看到它現在在哪。
  - 假 runner 照 `RunSpec.mode` 分：execute 依序把能跑的 task 走完 `in-progress`、`in-review`、`done`，剩下 manual 就回報 `blocked_manual`。split 多一個 `[fake:manual]`，讓第二張 task 是 manual，拿來走 blocked 那條。
  - 人改 task status（接手、交回、manual 做完）放 S7，跟 blocked 自動接回一起做。
- 理由：沒有 Run 的 item 底下掛著 In Progress 的 task，人要多想一下才知道它是假的。engine 送回去的代價是 Run 結束時多讀一次 task、多幾個 transition，換到的是看板不說謊，而且不變量 3 變成測得到的行為。之前把它留給 agent，是因為 M1 的 orchestrator 才知道 subagent 在做什麼。但 Run 一結束，這件事就沒有人知道了，engine 送回去不會跟 agent 衝突。
- 重新檢視：M2 由 engine 自己派 task 時（送回改成 engine 派發的一部分）；人在詳情看不到 task 上的 comment（sqlite 模式下 D67 的原因只在 DB 裡），做 task 詳情時一起補。

## D70 S7a：task 詳情、人改 task status、在 `split-review` 修 task
- 決定：
  - S7 太大，拆成 S7a 到 S7d，每段都能在瀏覽器操作（D41）。S7a 先做，因為 S7b 的自動接回要等人把 manual task 標成 `done`。
  - task 詳情：item 詳情的 task 清單點下去開第二層 modal，顯示內文、origin、等哪幾張、comment（engine 與 agent 留的原因就在這裡，D67）與留言框。新的 use case `getTask`，REST 是 `/api/tasks/:ref`，使用者 MCP 加 `get_task`；`add_comment` 原本就能留在 task 上，描述改成 item 或 task（D57）。
  - 人改 task status 只走 task 圖上人的四條邊：接手（`to-do`、`in-progress` 到 `manual`）、交回（`manual` 到 `to-do`）、做完（`manual` 到 `done`）。domain 的 `personMoveRefusal` 擋其他的，`done` 不能重開（待釐清 12）。use case `moveTask`，跟 item 一樣用 compare-and-set，撞上 `StatusConflict` 回 409。人移動不留原因（D67）。Run 還在跑時接手也可以，只是 soft stop（M1）。
  - 修 task：item 在 `split-review` 時才能改 title、body 或刪除，其他時候 `InvalidInput`（D86 改成 item 沒有存活的 Run 就能改）。拆之前 splitter 還在建，放行之後 agent 可能正照著做。改內容沿用 `StoragePort.updateItem`（兩邊本來就吃 task）。blockedBy 不開放改，要兩邊都補拆 link 的寫入，這次換不到什麼；要改依賴就打回重拆。
  - `StoragePort.deleteTask`：連它兩個方向的 dependency、comment、附件一起刪，等它的 task 從此不等。sqlite 包在一個 transaction 裡；Jira 用 `DELETE /issue/{key}`，link、comment、附件由 Jira 一起刪。刪除不帶 version，畫面上要先按一次再確認。
  - sqlite 的 ref 原本是 `MAX(rowid) + 1`，刪掉最後一張之後下一張會拿到同一個 ref，舊 comment、log 裡的 ref 就指錯東西。改成 `ref_counter` 表發號，migration 從現有的 `MAX(rowid)` 起算，已經發出去的 ref 不變。契約測試多一條：刪掉之後新建的 task 不會撞到舊 ref。
- 理由：splitter 拆得差不多但有一兩張不對時，原本只能打回重拆，等一輪 agent。人在 `split-review` 直接修，前台省一次重跑，後台只多一個 port 方法和一個狀態檢查。
- 沒選的做法：任何時候都能改 task，`in-progress` 時會跟 orchestrator 讀到的內容打架；sqlite 軟刪除，每個查詢都要多一個條件。
- 重新檢視：要在 `split-review` 調整依賴時（補 blockedBy 的寫入）；agent facade 的 `update_task`（agent-contract.md）做的時候，跟這裡共用驗證。

## D71 S7b：blocked 自動接回與 rework
- 決定：
  - 自動接回是 core 的 `resumeBlocked`，engine 每輪在 `recoverRuns` 之後、`claimItems` 之前跑，接回的 item 同一輪就被認領。先問本機的 runtime store 有沒有「最近一次 Run 停在 `blocked_manual`」的 item（`RuntimeStorePort.latestRunsEndedIn`），沒有就整輪不碰 tracker；有才對 tracker 搜一次。第一版每輪都對 Jira 多一支搜尋，E2E 每 2 秒一輪，整包跑時另外兩條 Jira E2E 被拖慢到逾時，單獨跑又會過。只看規則 `on.blocked_manual` 指到的 status，三個條件照 state-machine.md：最近一次 Run 是 `blocked_manual`（而且已經結束）、item 底下沒有 `manual` 的 task、沒有 hold label。接回到那條規則的 watch status，留一則 system comment（D67）。撞上 `StatusConflict` 或 `NotFound` 就跳過那張，不擋住這一輪。
  - 「擋住的 manual task」讀成「現在所有的 manual task」。runtime store 沒記當初是哪幾張擋住的，要記得多一欄；人在 blocked 期間新增的 manual 本來就該等。人把 manual 交回 `to-do` 也會接回，下一個 Run 去做它。
  - hold label 的名稱先寫死成 `hold`（engine 的常數），config 的 `labels.hold` 跟 hold 的其他行為在 S7c 一起接。
  - rework：人在 `in-review` 按 Rework，一定要寫回饋才送得出去。use case `requestRework` 先確認 item 還在人看到的 status，再留 comment，最後移到 `ready-to-rework`。順序是 comment 在前：規則 C 可能一移過去就認領，agent 只能從這則 comment 知道要改什麼。item 已經被移走時不留 comment，回 409。REST 是 `POST /api/items/:ref/rework`，使用者 MCP 加 `request_rework`（D57）。從 `blocked` 拖到 `ready-to-rework` 還是一般的 `moveItem`，不強制回饋。
  - agent facade 加 `list_comments`（item 或它的 task，跟 `add_comment` 共用同一個範圍檢查），split、execute、rework 都有。
  - config：有 rework 規則時，`statuses.task` 一樣要對照 `to-do` 與 `manual`，rework 也會建 task。
  - 假 runner 的 rework 模式建一張 `Rework` task，內容是最新一則人寫的 comment，再回報 `succeeded`。
  - 順手修掉 S4 起就有的看板 bug：`listBoard` 原本跟 tracker 的搜尋同時讀 `liveRuns`，本機一下就回來，Jira 要搜好幾秒。Run 在這段時間結束的話，卡片已經在結果的欄位上，卻還掛著 Running，要等下一次重讀才消失。改成 tracker 讀完才讀 `liveRuns`，Running 只會比卡片新。Jira E2E 整包跑時兩次卡在 Split Review 的 Running 就是這個。
- 理由：自動接回讓人做完 manual 就不用再回來拖卡片，前台省一次思考，後台是一個每輪跑的 use case，沒有新的 status。回饋必填是因為 rework 的 agent 除了 comment 沒有別的依據，空的回饋只會換到一輪白跑。
- 重新檢視：Jira 上 blocked 的 item 多到每輪的 `children` 呼叫吃掉 rate limit 時（每張停在 blocked、最近一次是 `blocked_manual` 的 item 每輪讀一次 task）；被人直接移出 blocked 的 item，最近一次 Run 會一直是 `blocked_manual`，讓閘門每輪都打開，這種多到常態時（改成記住接回或移走過的）；S7c 接上 `labels.hold` 時拿掉常數。

## D72 S7c：Stop、hold、人移走視為接手
- 決定：
  - 按 Stop 時順手貼上 `hold`。文件原本只說 `cancelled` 不動 status，沒寫 Stop 之後怎麼辦。照字面做，item 停在 `in-progress` 下一輪就再起一個 Run，停在 `splitting` 復原就把它送回 `ready-to-split` 重跑，按了等於沒按。貼上 hold，卡片掛 On hold，人拿掉才繼續，接回的路照 stop-and-recovery.md 原本寫的走。不變量 6 不用破例。
  - `StoragePort` 加 `addLabel` 與 `removeLabel`，一次只寫一個 label，不動 version（version 只跟 title、body、status 走）。sqlite 在同一個 process 裡同步讀改寫；Jira 用 `update.labels` 的 add / remove，不會蓋掉別人同時貼的 label。契約測試兩邊跑同一條。hold 一直都是 `labels` 裡的一個字串，兩邊都不用另外開欄位。
  - Run 加 `cancelRequestedAt`、`cancelMode`、`cancelRequestedBy`（`stop`、`hold`、`moved`），runtime store 的 migration 加三欄。`requestCancel` 只記第一次的時間與原因，hard 會把 soft 升級，反過來不會（原因的部分 D73 改成 hard 的優先）。原本文件寫 `by = 'human-override'`，改成分開記三種，結束時的 comment 才說得出是誰停的。
  - 偵測（core 的 `detectOverrides`）每輪在復原之後跑，每個存活的 Run 讀一次 item，沒有 Run 就不讀。原本寫 tick 與 lease 續約時都查，續約時再查等於 Jira 的呼叫多一倍，換不到什麼：tick 本來就比續約頻繁。看板與使用者 MCP 貼 hold 時有 Run 就當場 soft cancel，只有在 Jira 直接動的才等偵測。
  - 砍 process 不走 Poller：engine 多一個 `enforce()`，server 每秒跑一次，只讀本機 runtime store。hard 送 SIGTERM，soft 超過 `softGraceSeconds`（300）升級，SIGTERM 之後超過 `hardGraceSeconds`（10）送 SIGKILL。寬限由 engine 計時，所以 `RunHandle` 只要 `terminate(signal)`，不是原本寫的 `terminate(grace)`。現在只有假 runner，它在同一個 process 裡，兩種訊號都立刻結束；真的 process tree 留給 S8 的 claude runner。
  - `finishRun` 先看有沒有取消請求：有就記 `cancelled`，不轉移、不送回 task（不變量 6），留一則 system comment 寫原因與 agent 的 summary。agent facade 的寫入類 tool 在取消後丟 `RUN_CANCELLED` 開頭的錯誤，`report_result` 回 ok 但不記。
  - hold 拿掉後，停在 claim status 的 item 由 core 的 `resumeReleased` 送回 watch status，同一輪就被認領。閘門跟 D71 一樣先問 runtime store：最近一次 Run 是被 Stop 或 hold 取消的才算，被人移走而取消的不算，人已經決定它去哪了。`claimItems` 跳過有 hold 的 item，不變量 5 到這裡才做完整，S7b 只在自動接回時看了 hold。
  - config 接上 `labels.hold`（預設 `hold`，要是一個不含空白的字）與兩個寬限秒數，拿掉 engine 的常數。看板的回應多一個 `holdLabel`，前端拿它比 `item.labels` 顯示 On hold，詳情裡改 hold 之後卡片跟著更新，不用等重讀。
  - 畫面：item 詳情有 Run 在跑時多一顆 Stop，另外一直有 Hold / Release。按了 Stop 之後詳情每秒重讀，直到 Run 結束，不然會一直停在 stopping。使用者 MCP 加 `stop_run`、`hold_item`、`release_item`（D57）。
- 理由：Stop 不貼 hold 就沒有意義，貼了之後所有「接著怎麼辦」都落在已經寫好的 hold 規則裡，後台不多一個 status，前台一個 On hold 就說清楚是人叫它停的。
- 沒選的做法：Run 被取消後把 claim status 的 item 直接送回 watch status，卡片會在 Ready to Split 掛 On hold，看起來也清楚。但要破不變量 6，被人移走而取消的又不能送，例外比現在多。
- 重新檢視：被 Stop 或 hold 停下的 item 之後被人直接移走、一直沒再跑，最近一次 Run 會一直是取消的，`resumeReleased` 的閘門每輪都打開（每輪對 tracker 多一次搜尋），這種多到常態時，跟 D71 一起改成記住處理過的；S8 的真 runner 要驗證 SIGTERM 真的送到整個 process tree。

## D73 S7d：全域 pause
- 決定：
  - 旗標放 runtime store 的 `engine_state`（`key = 'paused'`），server 重開還在。port 是 `isPaused` 與 `setPaused`，不是原本草稿的通用 `getState` / `setState`：目前只有這一個狀態，通用的 key-value 換不到什麼。
  - 暫停只擋 `claimItems`。lease 復原、偵測、自動接回、`resumeReleased` 與 `enforce` 照跑，它們都不會開新的 Run。全部停掉的話，lease 過期的 Run 不會被收、被 Stop 的 agent 不會收到訊號。
  - `pause --kill` 對每個存活的 Run 送 hard cancel，原因記成新的 `pause`，不貼 hold。恢復之後自己接著跑：watch status 的直接被認領，claim status 的由 `resumeReleased` 送回 watch status，留一則寫明是暫停停掉的 comment。另一種是每張都貼 hold，恢復後要一張一張 Release，那就變成 Stop 了；pause 的意思是整台先停、等等一起繼續。
  - `cancel_requested_by` 的 CHECK 是 S7c 用 `ALTER TABLE ADD COLUMN` 加的，SQLite 不能就地改 CHECK，作者本機的 runtime.db 也已經跑過那支 migration，不能回頭改。所以 S7d 的 migration 照 SQLite 文件的做法重建 `run`：建新表、搬資料、刪舊表、改名，再建回兩個 index。每支 migration 包在 transaction 裡，中途失敗整支 rollback。測試從第 3 版帶一筆 Run 升上來，確認資料與 index 都在。
  - REST 是 `POST /api/engine/pause`（`{ kill }`）與 `POST /api/engine/resume`，看板的回應多一個 `paused`。使用者 MCP 加 `pause_engine` 與 `resume_engine`（D57）。CLI 的 `pause` / `pause --kill` 要等 S12 有 CLI，到時呼叫同一個 use case。
  - 修正 D72 的「只記第一次的原因」：hard 把 soft 升級時，原因換成 hard 的那個。整包 E2E 在 Jira 抓到的 race：Stop 先貼 hold（Jira 要好幾秒），這段時間 engine 剛好跑一輪，偵測看到 hold 先記了 soft 的 `hold`，Stop 的 hard 到了原因卻被丟掉，comment 寫成「被貼了 hold」。順序不能反過來，先 cancel 的話 Run 一秒內就死，hold 還沒貼上，下一輪會被重新認領。engine 測試多一條，在舊規則下會紅。
  - E2E 的 pause 測試放在最後一條，`afterEach` 每條都 resume 一次。第一次跑時那條逾時，逾時之後 `finally` 拿到的 `request` 已經被收掉，resume 沒送出去，engine 停在暫停，重試全部跟著失敗，拖了 15 分鐘。那次逾時的原因沒查到（trace 被後面的重試蓋掉），之後單跑 4 次都在 40 秒內過。
- 理由：暫停是給維護、換 agent 設定、沒 token 時用的，人要的是「先別動，等等照原樣繼續」。後台只多一個旗標、一個 cancel 原因與一張表的重建，前台一顆按鈕一條提示。
- 重新檢視：多了別的 engine 狀態要存時（再考慮通用的 key-value）；pause 那條 E2E 再逾時一次，先開 `--trace=retain-on-failure` 找原因。

## D74 S7e：作者試用 S7 之後的回饋
- 決定：
  - 預設規則（split、execute、rework）都不設 `claim`。卡片已經有 Running，claim status 只是讓同一件事多一欄，而且 rework 借用 `splitting` 時，item 會跳進一個名字不對的欄位。claim 功能保留（E2E 的 config 還在用），D33 的備案「規則 C 省略 claim」就是這個，當初否決的理由「畫面看不出處理中」已經不成立。`splitting` 是唯一只有 claim 才會用到的 status（core 的 `CLAIM_ONLY`），沒寫 `statuses` 時只在有規則 claim 它才對照，不然看板多一欄永遠是空的。rework 不合進 `ready-to-split`：一個 status 只能有一條規則 watch，兩種工作的驗收也不同（rework 一定要開新 task），欄名也會分不出新的還是打回來的（D32）。
  - 刪除 item：`StoragePort.deleteItem` 連 task、comment、附件一起刪，sqlite 包在一個 transaction，Jira 用 `DELETE /issue/{key}?deleteSubtasks=true`。有存活的 Run 時拒絕，要先 Stop。runtime store 的 Run 留著當歷史。詳情的 More 選單裡，要確認一次。使用者 MCP 加 `delete_item`。
  - 改 D70：人可以把 `done` 的 task 改回 `to-do` 或 `manual`，修正按錯。只在 item 沒有存活的 Run 時可以，agent 可能正依賴它是 done。engine 與 agent 照舊不重開（不變量 4 改寫成只約束它們）。不開放任意拖拉，task 的狀態大多是 agent 在推。
  - 人在看板或使用者 MCP 的操作（移動 item 或 task、hold、release、Stop）都留一則固定格式的 comment，author 是人、kind 是 `system`，例如「Moved from manual to done.」，誰與什麼時候由 comment 本身記著。不用 `note`：rework 的 agent 拿人最新的 note 當回饋，假 runner 與 engine 測試都曾經因此讀到「Moved from in-review to ready-to-rework.」。Jira 原本只在 agent 與 engine 的 comment 上掛 property，人的 `system` 讀回來會變成 `note`，所以人的 `system` 也掛 property，不加看得見的標記。契約測試多一則人的 `system`。
  - 卡片上的 Move 下拉搬進詳情的 More 選單，它是不能拖拉時的替代方案，不能整個刪。移動仍由看板做，衝突的 toast 與樂觀更新是同一套。
  - 看板：第一次載入顯示 loading；agent 被要求停下時卡片顯示 Stopping，不再寫 Running（看板回應多一個 `stopping`）；拖到左右邊緣自動捲動。剛建立或移動的卡片記住「寫入前看板上的樣子」，重讀時搜尋還是那個樣子（或還沒列出）就保留我們的版本，列出別的東西就代表搜尋已經比我們新，交給它，engine 接著做的移動也不會被蓋掉（D54）。
  - 詳情：用看板上已有的卡片秒開標題、內文、狀態，task、Run、comment 讀到之前顯示 loading，不另外快取。看板重讀時這張的 status、version、label 或 Run 變了，詳情就重讀，編輯中不讀；不另外輪詢，Jira 上一張詳情要四、五支 API。看板觸發的重讀會跟人的操作重疊，所以兩條規則：本地有寫入時，比它早開始的讀取丟掉重讀；await 回來之後寫進當下顯示的那份詳情，不寫進送出前抓住的那份。Jira E2E 抓到過後者：送 comment 的途中重讀先回來換掉了詳情，comment 被塞進已經不顯示的舊物件，畫面上就消失了。當時懷疑是 Jira 剛 POST 的 comment 讀不到，實測連續 8 次 POST 完馬上 GET 都讀得到，不是這個原因。每次打開都清掉上次的草稿（rework 回饋、comment、編輯、刪除確認）。task 整列可點，狀態對齊成一欄並依狀態上色；Delete task 移到檢視模式；按鈕統一成框線樣式；決定類按鈕寫出去處（Approve and start、Accept as done、Send back to Refining）。
- 理由：都是作者實際操作時卡住的地方，多數只動前端，後台多的是一個 port 方法（`deleteItem`）、一條放寬的狀態邊與一種 comment。
- 重新檢視：人的操作紀錄讓 Jira 的 comment 太吵時（改成只在 sqlite 留，Jira 靠它自己的 history）；看板重讀觸發的詳情重讀在 Jira 上太慢或太常時。

## D75 沒有回饋的 rework 不開跑（已被 D123 取代）
- 決定：
  - 兩層。畫面能擋就擋：卡片拖進 `ready-to-rework`，或從詳情的 Move to 選它，都先要一段回饋，沒寫送不出去，取消就留在原地；使用者 MCP 的 `request_rework` 本來就強制要寫。擋不到的交給 engine：在 Jira 直接拖過去的，或任何沒經過 souzu 的移動。
  - engine 認領 rework 規則之前，先看上一個 Run（這張 item 的任何規則）結束之後，有沒有一則人寫的 note。有就照常開跑，agent 拿最新那則當回饋。沒有就不派 agent，item 走這條規則的 `needs_input` 出口（預設的 rework 規則是 `blocked`），留一則 system comment 請人寫好再移回來。同事在 Jira 先寫 comment 再拖，Jira 上人寫的 comment 讀回來就是 note，會照常開跑。
  - 去 `blocked` 不去 `in-review`：卡片可能從 `blocked`、`done` 或任何一欄拖過去，`in-review` 的意思是做完了等驗收，不一定成立；而且那等於 engine 沒有 outcome 就自己移 item，狀態機沒有這條路。`blocked` 本來就是卡住了要人處理，而 `needs_input` 正是 rework 的 agent 自己要回饋時會走的出口。
  - 時間比的是 engine 的時鐘（Run 的 `finishedAt`）與 tracker 的時鐘（comment 的 `createdAt`），兩邊差幾秒內不影響。
  - 詳情裡的回饋表單搬到標題下面，Rework 按鈕與 Move to 共用。看板自己的回饋框只給拖拉用：reka-ui 的 dialog 開著時會擋掉它外面的所有點擊，從詳情叫出看板的框會點不到，E2E 抓到的。
  - 三種用法都要顧：自己在本機用 sqlite、架在 VM 上大家用、大家在 Jira 上協作而作者在本機接 Jira。前兩種所有操作都經過 souzu 的畫面或 MCP，第一層就擋住；第三種靠第二層。
- 理由：沒有回饋的 rework，agent 開不出有意義的 task，最好的情況是被驗收判成 `failed` 掉進 `blocked`，等於白跑一輪還看不出原因。認領前多讀一次 comment（Jira 上一支 API），換到的是不白跑、而且留言直接說要補什麼。
- 重新檢視：有人希望沒寫回饋也能重跑（例如只想換個 agent 再試一次）時，改成規則上的選項。

## D76 S8：真的 claude runner
- 決定：
  - 新套件 `@souzu/claude-cli`，跟其他 plugin 走同一條載入路徑。每個 Run spawn 一次 `claude -p <prompt> --output-format stream-json --verbose`，cwd 是 item 的 workspace，自己一個 process group（`detached`），`terminate` 對整個 group 送訊號，CLI 叫起來的子 process 一起停。
  - 權限：`--permission-mode dontAsk`，`--allowedTools` 一律是 `mcp__souzu` 加上 `options.allowedTools`。白名單外的 tool 直接拒絕，不會停下來等人（D35）。
  - 預設隔離：`--setting-sources ""` 加 `--strict-mcp-config`，agent 不載入這台機器的 Claude 設定、CLAUDE.md、hooks、plugin、MCP server，同一個 Run 換台機器跑結果一樣。`options.inheritSettings: true` 改成跟互動 session 一樣全部載入，要用自己裝的 skill 或 MCP 時開。`requires` 的檢查留給 S10 的 `doctor`，只在繼承時才有意義。
  - env 白名單：engine 的 process 載入了 `.env`，裡面有 tracker 的 token，整包繼承會讓 agent 拿到它（違反 agent-contract.md 的第一條）。runner 只放行 `PATH`、`HOME`、`USER`、`LOGNAME`、`SHELL`、`TMPDIR`、`LANG`、`TERM`，加上 `SOUZU_*` 與 `options.env`。
  - session：runner 自己產生 uuid 用 `--session-id` 開新的，不用從輸出解析。`per-item` 時 engine 找這張 item 上同一個 agent 最近一個有 `sessionId` 的 Run，交給 runner `--resume`。claude 找不到 session 時 exit 1、stderr 是 `No conversation found with session ID`，runner 看到就改開新的，不算失敗。用到的 session 透過 `onSession` 記在 Run 上（`run.session_id`）。規則省略 `session` 時是 `fresh`。
  - log：stdout 與 stderr 寫進 `<dataDir>/logs/<runId>.log`，每有輸出就 `onActivity`，engine 一秒最多寫一次 `lastActivityAt`。Run 沒有 verdict 或 exit code 不是 0 時，system comment 附 log 最後 20 行（最多 2000 字）。
  - `RunSpec` 多了 `prompt`、`resume`、`logPath`、`onActivity`、`onSession`。runner 是 callback 回報，不是 `RunHandle` 上的欄位，因為 resume 失敗改開新的時，session 會在 Run 中途換掉。
  - prompt：規則的 `prompt`、`promptFile` 與三個 mode 的預設 prompt 從 S12 拉進 S8，沒有 prompt 就不可能真的跑。預設 prompt 寫在 `packages/server/src/prompts.ts`，含 D30 的冪等準則（待釐清 6 的措辭）。
- 實測（2026-11-21，claude 2.1.323，sonnet，sqlite，玩具 repo `~/Test/souzu-toy`）：split 一輪 9 秒、$0.06，拆成兩張有 blockedBy 的 task，facade 只掛 splitter 的六個 tool。第一次 execute 失敗：agent 把 `ls && git clone && cd && cat` 串成一條 Bash，`dontAsk` 要每一段都在白名單裡，整條被拒。agent 老實回報 `failed`、task 送回 `to-do`、留言說缺權限，失敗的路是通的。預設 prompt 因此補上一條：白名單外沒人會允許，讀改檔用檔案 tool，一次 shell 只跑一條指令。
- 還沒做：`runTimeoutMinutes` 與 `idleTimeoutMinutes`（卡住只能按 Stop）、`api-key` 與 `oauth-token` 的認證、看板上的 Run log 檢視、Run 記 pid 供 engine 重啟後清理（待釐清 7）。
- 重新檢視：agent 常因為 shell 指令被擋而失敗時（考慮內建一份預設的 `allowedTools`，或在 log 裡把 `permission_denials` 寫進失敗 comment）；做 codex runner 時，看 `RunSpec` 的 callback 夠不夠用。

## D77 prompt 分三層，agent 自帶 plugin 與 MCP

- 背景：agent 要能跑在兩種機器上，作者自己的筆電，和什麼都沒裝的 VM。D76 的預設隔離讓兩邊結果一樣，但隔離之後 agent 用不到作者的 skill（例如 sdd 的 `/propose`、`/apply`）。另外 D37 的寫法是 rule 一設 `prompt` 就整份換掉預設，連怎麼用 souzu 的那段也一起不見，agent 不知道要呼叫 `report_result`，Run 必定 `failed`。
- 決定：
  - prompt 分三層：engine 契約（`CONTRACT`，永遠排在最前面，使用者改不到）、agent 的基礎層（claude 的 `appendSystemPrompt` / `appendSystemPromptFile`，走 `--append-system-prompt`）、規則的行動層（`prompt` / `promptFile`，省略時用 mode 的預設）。D37 的「省略時用預設」現在只指行動層。
  - 契約是程式規則的說明書。status、verdict 驗證、`RUN_CANCELLED` 都由程式擋，但呼叫 `report_result` 只能靠文字告訴 agent。
  - claude-cli 的 options 加 `plugins`（`--plugin-dir`）與 `mcpServers`（跟 souzu 併進同一份 `--mcp-config`）。隔離時照樣載入，所以同一份 config 在 VM 上跑得一樣。額外 MCP server 的 tool 一樣要寫進 `allowedTools`，不自動放行（D35）。
  - 每個階段要不同的 plugin、MCP 或基礎層，就開不同的 agent，規則指過去。runner 專屬的東西留在 agent 上，規則不長出 claude 才有的欄位，之後接 codex 不用動規則。
  - push、propose 的產物怎麼處理、做完留什麼 comment，都是 prompt 的事，engine 不碰 git（workspace-and-git.md）。
  - `PluginContext` 加 `configDir`，plugin 的 options 裡的相對路徑對它解析，跟 config 其他路徑一致。
- 實測（2026-11-21，claude 2.1.323，sonnet，sqlite，玩具 repo 加一個 bare remote）：split 規則的 agent 載入 `eli-marketplace/plugins/sdd`，基礎層寫「沒有 clone 就 clone 到 cwd、開 `feature/<ref>`、做完 commit 加 push」，行動層寫「跑 `/sdd:propose`，依 tasks.md 拆：能一路 apply 完的併成一張，要人決定的拆成 manual」。一輪 37 秒、$0.25、22 turns、沒有任何 tool 被擋。agent clone 進 workspace、開 branch、`/sdd:propose` 寫出 proposal、design、spec、tasks 四份檔，判斷可以一次 apply 完，只開一張 task（body 寫著 `Run /sdd:apply add-farewell`），commit 加 push 到 remote，留 comment 說明拆法與假設，item 到 `split-review`。init 訊息確認隔離還在：只載入 sdd，作者裝的其他 plugin 都沒有。這也驗證了 headless 底下 skill 叫得起來（agent 用 `Skill` tool 呼叫 `sdd:propose`），plan.md 待驗證的那條因此移除。
- 注意：commit 帶著 Claude Code 內建的 `Co-Authored-By` 行，`--setting-sources ""` 不會拿掉它。不要的話寫進基礎層，或之後給 agent 一個 `settings` option。
- 重新檢視：基礎層需要跨 agent 共用很多份時（考慮在 agent 之外加一個共用的基礎層）；codex runner 沒有對應 `--append-system-prompt` 的東西時，基礎層改成接在契約後面。

## D78 流程可以自訂，設定進 DB，store 也是 plugin

- 背景：每個人、每個團隊的 stage 都不一樣，souzu 要主打彈性。現在 item 的 status 寫死十個、verdict 寫死五個、config 只能寫在檔案裡，runtime store 寫死是 sqlite。作者要同時支援自己一台機器用，和部署在共用機器上大家一起用，之後還要接 postgres 等其他 DB，並讓第三方照介面自己寫 DB 的 plugin。
- 決定（細節在 custom-workflow.md）：
  - stage 分三種：靜態、等人（看板標眼睛，status 的 `waitsFor: "human"`）、engine（標雷達，有規則 watch 就是）。是 D68 的一般化。
  - item 的 status 由使用者列，程式點名的五站改成角色：`entry`、`done`、`failure`、`taskReview`、`rework`。task 的 status 維持寫死。六條不變量不變。
  - 規則宣告 `outcomes`（結果名到下一站），`on` 併進來。每個 mode 都能宣告額外的結果，內建結果的驗證不變。agent 只能回結果名，不能回站名。
  - `mode` 留著當工具組，多一個只能讀與留 comment 的 `review`。
  - 流程設定（status、角色、規則、agent、prompt、status 對照）放 store，前端能改，下一輪 poll 生效，每次修改留歷史。啟動設定（store 的 plugin 與連線、`dataDir`、`server`、`auth`、tracker）留在檔案。secret 一律在環境變數，DB 只存 `${VAR}`。不做匯出匯入。
  - store 變成 plugin 的一個角色，跟 tracker 一樣有 `testkit` 契約，migration 由 plugin 自己帶。內建的 sqlite 是第一個。
  - 切片：W1、W2、W3 排在 S9 之前，W4（設定頁）在 S9 之後，postgres 之後再排。W1、W2 先在檔案上定型，搬進 DB 時才不會每改一次設計就多一次 migration。
- 取代：D68 寫死的 `AWAITING_PERSON` 清單改成每個 status 的 `waitsFor`。D51 的「看板順序照 state-machine.md」改成照使用者列的順序。D37 第 3 點的 `on.failed`、`on.max_attempts` 改成 `outcomes` 底下的同名結果，預設仍是 `failure` 角色那一站。state-machine.md 那十站從定案改成預設流程，等 W1、W2 做完時一併改寫它與 config-and-rules.md。
- 重新檢視：角色不夠用時（又有程式需要點名某一站）；store 契約大到第三方寫不動時；共用部署需要多個團隊各自一套流程時（現在一個 engine 一套）。
- 後續：「不做匯出匯入」被 D167 推翻，改成可以匯出不帶 secret 的設定匯出檔，給分享與換 store 用。

## D79 看板的外觀：靛藍、亮暗切換、agent 在跑的卡片有繞圈的光

- 背景：作者覺得畫面太制式，像套版網站。要有質感、亮暗模式能切換、帶一點動效。
- 決定：
  - 配色：白天是偏冷的紙色加靛藍，晚上是靛藍夜色，token 寫在 `web/src/assets/main.css`，蓋過 Nuxt UI 的 `--ui-*` 變數。黃色只留給 logo 那一撇（襷，接力賽斜掛的帶子），favicon 用同一個形狀。
  - 字型：Bricolage Grotesque，`@fontsource-variable` 的 `standard.css`（粗細與寬度兩軸），打包進 bundle。
  - 亮暗切換：開 Nuxt UI 的 `colorMode`（VueUse `useDark`），按鈕自己寫，讀寫同一個 localStorage key `vueuse-color-scheme`，切換時用 View Transition 從按鈕的位置圓形展開。
  - agent 在跑的卡片：卡片外面一直有一圈 1.5px 的框，墊在卡片後面，所以圓角跟直邊一樣粗。agent 在跑時框上有一段靛藍光繞圈，三秒一圈；Stopping 時變灰。作者在 demo 上比過條紋、底線、掃光、呼吸與五種顏色後選的。條紋太吵、又蓋到字，左邊加一道色邊會跟外框打架。
  - 卡片移到新欄時輕輕落下（`TransitionGroup`）。系統開了減少動態時，三種動效都關掉，跑中的卡片改成靜止的靛藍框。
  - 詳情：標題列縮成一行（ref 加 status 標籤），下面分兩欄，左邊 Tasks 與 Comments，右邊附件與 Runs，窄螢幕時右欄排到上面（D125 改成 Tasks 在上面）。附件每個都是同一種列，圖片是縮圖，點了在同一頁放大。原生的檔案選擇器藏起來，換成按鈕，因為它會照系統語言顯示中文。依賴寫成 `Waits for TSK-5 Prepare`，帶 ref。下拉選單貼齊按鈕右邊。
- 重新檢視：W4 的設定頁、S9 的登入頁做出來時，照同一套 token；繞圈的光如果在很多張卡同時跑時太吵，改成只有滑鼠移上去才繞。
- 後續：logo 那一撇被 D168 換成竹筒，黃色照舊只給 logo。

## D80 刪除附件，body 還在用就擋下來

- 背景：S3 只做了新增與讀取附件，作者試用 D79 的新畫面時發現傳錯檔刪不掉。
- 決定：
  - `StoragePort` 加 `deleteAttachment(target, id)`，id 不屬於 target 時丟 `NotFound`，不動 version。sqlite 刪那一列；Jira 先確認附件掛在這張 issue 上（`DELETE /attachment/{id}` 收任何 id），再刪。契約測試加一條，KAN 上實測過。
  - use case `deleteAttachment`：body 裡還有 `](attachment:<id>)` 時拒絕（`InvalidInput`，REST 400），訊息說是哪個檔案，請人先從 body 拿掉。刪掉後留一則人的 `system` comment「Deleted attachment x.png.」（D74 的人的操作紀錄），因為刪了就收不回來。
  - 看板與使用者 MCP 走同一個 use case（D57）：`DELETE /api/items/:ref/attachments/:id`、`delete_attachment`。
  - 畫面：附件那一列有垃圾桶，點了先問（Keep / Delete），錯誤顯示在附件清單下面，不在詳情最上面。
- 沒選的：照刪留下破圖（人不知道 body 為什麼壞了）；刪附件時一起把 body 裡的引用拿掉（偷改人寫的內容）。作者讓小夏挑，選了擋下來。
- 已知限制：只檢查附件所屬那張 unit 的 body。comment 的 markdown 也會把 `attachment:<id>` 畫成圖，但畫面上沒有插入附件到 comment 的方法，所以不檢查。
- 重新檢視：comment 能插入附件時，檢查要擴大到 comment。

## D81 W1：status 自訂，角色、`handledBy`、站上的 `outcomes`

- 背景：照 D78 做 W1。custom-workflow.md 只定了概念，沒寫 config 長什麼樣子，也沒處理詳情裡寫死站名的決定按鈕（`split-review` 的 Send back / Approve、`in-review` 的 Rework / Accept）。作者說還沒人在用，結構可以大改、不顧兼容。
- 決定：
  - config 的頂層 `statuses` 拿掉，換成 `workflow`：`statuses` 是一個陣列，順序就是看板的順序，每站是 `id`（邏輯名，kebab-case）、`name`（省略時是 id 的 Title Case）、`key`（tracker 的 status，省略時是 name）、`handledBy`、`outcomes`；`roles` 是一個 map，指出五個角色各是哪一站（D86 減成 `entry`、`failure` 兩個）；`taskStatuses` 是 task 五個 status 的對照。舊寫法啟動就報錯，叫人搬進 `workflow`（D85 拿掉這句專門的錯誤，改成不讀）。省略 `workflow` 時是預設十站。
  - 角色放 map 不寫在站上：map 天生一個角色只有一個值，不用另外驗重複。
  - D78 的 `waitsFor: "human"` 改名 `handledBy: "person"`，看板 API 的 `turn` 也改名 `handledBy`，從 config 到畫面同一個詞。作者覺得 turn 像回合制遊戲，要的語意是「這站誰處理」。`engine` 不給手寫，有規則 watch 才是，手寫的雷達會在沒規則時說謊（D68）。`assignee` 會撞 Jira 的欄位，`owner` 像在講誰有權限改設定，都沒選。
  - 人的決定按鈕改成站上的 `outcomes`：按鈕字到下一站（D87 改成只列目標站），按下去就是移過去，不帶別的行為。跟 W2 規則上給 agent 的 `outcomes` 同名同形，一邊是 agent 的結論、一邊是人的結論。最後一個是實心的主按鈕。目標是 `rework` 角色那站時，照 D75 先問改什麼，這件事看目標站的角色，不看是哪顆按鈕。預設流程填好原本那四顆，字沒變。
  - 原本 `split-review` 沒有 task 時 Approve 是灰的，這個條件拿掉：按鈕是通用的，放不了這種條件；execute 底下沒有 task 時 `succeeded` 照字面成立（D69），最多空跑一次。
  - 規則沒寫 `on.failed`、`on.max_attempts` 時，讀 config 就填成 `failure` 那站，core 的 `exitFor` 不再寫死 `blocked`。W2 把 `on` 併進 `outcomes` 時照搬。
  - use case 只收它要的角色：`createItem` 收 `entry`，`updateTask`、`deleteTask` 收 `taskReview`（沒有就一律拒絕），`requestRework` 收 `rework`（沒有就拒絕）。`listBoard` 改收整份 workflow，回傳每欄的 `outcomes` 與整個 `roles`。使用者 MCP 的 tool 說明照角色填站名，不再寫死 `refining`、`split-review`、`ready-to-rework`（D57）。
  - tracker plugin 不變：config 從每站的 `key` 算出原本那份 `StatusMapping` 交給它。
  - E2E：兩組都在預設十站後面多一站 `triage`（`handledBy: "person"`，一顆 Send to split），新的一條驗它成為一欄、眼睛與雷達標對、按鈕把 item 送進下一站。
  - KAN 的設定（2026-11-21）：照 D59 的方法用 `POST /rest/api/3/workflows/update` 加了 `Triage`（`10013`，category TODO）與一條 GLOBAL 轉移，workflow 從版本 6 變 7。`.env` 的 `JIRA_TEST_ITEM_STATUSES` 多一個 `triage`。
- 已知限制：`done` 角色必填、會出現在看板的 `roles` 裡，但目前沒有程式依它做事。站上的按鈕放在詳情 Tasks 標題的右邊，沒有 task 的自訂站也一樣放在那裡。
- 取代：D68 的 `turn`（改名 `handledBy`）與寫死的 `AWAITING_PERSON`；D78 的 `waitsFor`；D51「看板只顯示有對照的 status」改成只顯示 `workflow.statuses` 列出的；config-and-rules.md 原本的頂層 `statuses`。
- 重新檢視：又有程式需要點名某一站時（加角色前先看能不能用 `outcomes` 或 `handledBy` 表達）；自訂站要有 task 以外的地方放按鈕時；`done` 角色一直沒有用途時，考慮拿掉必填。

## D82 看得出從哪站到哪站：按鈕、comment、Run

- 背景：作者試用 W1 時發現兩件事。一是預設流程的按鈕字還是 Approve and start、Accept as done 這種寫死的動作，跟 D81 說的「按鈕只是下一步」對不上。二是 comment 跟 Runs 看不出 item 從哪站到哪站：engine 的 comment 只寫 `moved to split-review`，人移動的那則用邏輯名，Runs 完全沒有。作者也要求 status 這類固定的字要有明顯的標示。
- 決定：
  - 預設流程的按鈕字改成「箭頭加目標站的顯示名」：`→ Refining`、`→ In Progress`、`→ Ready to Rework`、`→ Done`。只寫站名會跟旁邊 task 的 status 標籤混在一起，箭頭讓人一看就知道是移過去。
  - 所有寫進 comment 的 status 改成粗體的顯示名，移動一律寫成 `**From** → **To**`。規則名與 outcome 用 code 樣式。comment 存在 tracker，粗體與 code 是 markdown，Jira 上也看得到。core 加 `StatusNames`（`itemStatusNames(workflow)`、`taskStatusName`），engine 跑的五個 use case 從 deps 拿到它，`moveItem`、`requestRework` 改收整份 workflow（D81 加的 `rework` 參數因此拿掉）。task 的顯示名是固定的，core 直接用。
  - Run 多存 `from`（被認領時 item 待的 status，就是規則的 watch）與 `to`（engine 結束時把 item 移去的地方，cancelled、abandoned 不填）。在寫入的那一刻存，因為 W4 之後規則能在網頁上改，事後算不回來。runtime store 加 `from_status`、`to_status` 兩欄，舊的 Run 兩欄都是空的，畫面上不顯示。
  - 詳情的 Runs 每列多一行 `From → To`，兩邊都是跟標題列同款的 status 標籤，規則名用等寬字。
- 順手修的：詳情標題列的 ref 跟關閉鈕沒對齊。description 那格雖然只放 `sr-only` 的字，外面的 `<p>` 還是佔了一行，把 ref 往上推。改成整格 `sr-only`，關閉鈕從 `top-2` 改 `top-1.5`，量過三者的中心點在同一條線上。
- 取代：D81「預設流程填好原本那四顆，字沒變」。
- 重新檢視：comment 要支援非英文的顯示名或多語系時；Runs 要顯示更多過程（例如中間經過 claim status）時。

## D83 Jira 的 E2E 開跑前清空測試 project

- 背景：KAN 同時是 E2E 與作者手動試用的地方。E2E 只在跑完時刪自己建的 item，跑之前不清，而 engine 會撿整個 project 裡在 watch status 的 item。手動留下的 `[fake:hang]` 會永遠佔住一個 Run 名額；作者在測試跑的時候動到看板上的卡，engine 照 D72 把 Run 當成「人移走了」取消，測試就等不到結果。2026-11-21 一次整套重跑就這樣掛了一條。
- 決定：`playwright.config.ts` 載入時，若這次要跑 `jira` project，先用 JQL 找出 `JIRA_TEST_PROJECT` 裡所有 item 型別的 issue，連同 sub-task 刪掉。放在 config 載入時而不是 globalSetup，因為要比 webServer 早，engine 起來之前沒有剩下的卡可撿。worker 會重新載入 config，所以用 `SOUZU_E2E_JIRA_EMPTIED` 擋住，只在主 process 跑一次。只跑 `--project sqlite` 時不碰 KAN。
- 實測：在 KAN 建一張 `leftover [fake:hang]`，`--project sqlite --list` 之後還在，`--project jira --list` 之後沒了；之後整套 Jira E2E 11 條全過。
- 沒選的：E2E 換一個獨立的 Jira project（最乾淨，但要再設一套 project、status 與 workflow）。
- 代價：手動放在 KAN 上的卡，跑一次 Jira E2E 就沒了。契約測試沒有清空，它只讀自己建的 item。
- 重新檢視：KAN 開始放要留著的資料時（改成獨立的 E2E project）。


## D84 W2：規則宣告 `outcomes`、`review` mode

- 背景：照 D78 與 custom-workflow.md 第 3、4 節做 W2。原本 agent 只能回四個固定的 verdict，engine 查規則的 `on` 決定去哪，使用者沒辦法加一站「AI 看一看、給結論」。
- 決定：
  - 規則的 `on` 改名 `outcomes`，key 是結果名（小寫加底線），值是目標站。舊的 `on` 讀檔就報錯叫人改，不轉換（D85 拿掉這句專門的錯誤，改成不讀）。custom-workflow.md 原本寫「讀進來時轉換」，作者改成上線前一律不顧兼容（2026-11-21，寫進 CLAUDE.md）。
  - 結果分三種。mode 自己的必填、engine 會驗：split、rework 是 `succeeded`，execute 是 `succeeded` 與 `blocked_manual`，review 沒有。每條規則都有的 `needs_input`、`failed`、`max_attempts` 可省略，省略時跟 D81 的 `failed` 一樣填成 `failure` 那站；以前 `needs_input` 是必填，作者決定照同一招處理（2026-11-21）。其他名字是規則自己宣告的，不驗，照表搬。每條規則至少要有一個不屬於第二種的結果，不然 agent 只能失敗。
  - `report_result` 的欄位還是叫 `verdict`，但 enum 每個 Run 照規則產生（`max_attempts` 以外的結果名）。facade 與 `reportResult` use case 都擋選項以外的值，item 內文叫 agent 回 `done` 這類站名也只會被拒絕。facade 從 run token 找到 Run 的規則，整條規則交進去，不再只給 mode。
  - 新的 `review` mode：只有 `get_item`、`list_tasks`、`list_comments`、`add_comment`、`report_result`。`create_task` 原本是「不是 execute 就掛」，改成只有 split 與 rework 掛，不然 review 會拿到建 task 的權限。預設 prompt 叫 agent 留一則 note 再選結論。
  - core 的 `Verdict`、`Outcome` 變成 `string`，`VERDICTS` 拿掉，改成 `MODE_OUTCOMES`、`ENGINE_OUTCOMES` 與 `verdictsOf(rule)`。`refuse` 只驗 mode 自己的結果與 `needs_input`。
  - runtime store 的 `run.outcome`、`run.verdict` 拿掉 CHECK，跟 S7d 一樣重建表（建新表、複製、刪舊、改名），驗證交給 config。
  - fake runner 從 `tools/list` 讀 `report_result` 的 enum，跟真的 agent 一樣。`[fake:<名字>]` 只在規則有這個結果時才用；review 時留一則 note，沒有標記就回規則的第一個結果。
  - E2E：兩組都多一站 `ai-review`（顯示名 `AI Review`）與一條 review 規則，`approve` 去 `in-review`，`changes` 去 `ready-to-rework`。新的一條驗沒有標記的 item 走到 In Review，Run 列出 `AI Review → In Review`，有 agent 的 note。`[fake:changes]` 那張之後會被 rework 規則接手（沒有人寫回饋，D74），所以改看它 Run 的 `to`。
  - KAN 的設定（2026-11-22）：照 D59 的方法用 `POST /rest/api/3/workflows/update` 加了 `AI Review`（`10014`，category IN_PROGRESS）與一條 GLOBAL 轉移，workflow 從版本 7 變 8。`.env` 的 `JIRA_TEST_ITEM_STATUSES` 多一個 `ai-review`。
- 實測：`pnpm test` 343 條、`pnpm check` 沒有錯誤與警告；`pnpm e2e` 的 sqlite 與 jira 各 12 條全過（分開跑）。
- 沒選的：自訂結果也讓使用者寫驗證條件（例如 `approve` 要有一則 note）。驗證擋的是謊報完成，自訂結果被亂用時 item 也只會去使用者自己指定的站，風險跟亂回 `failed` 同級（custom-workflow.md 第 3 節）。
- 重新檢視：有人需要自訂結果的驗證時；`report_result` 要回傳多個結論或帶參數時；W4 熱重載後，進行中的 Run 規則被改掉、結果名對不上時。


## D85 不為舊寫法寫專門的錯誤訊息

- 背景：D81 與 D84 各留了一句只為舊 config 存在的錯誤：頂層 `statuses` 報「moved into workflow」，規則的 `on` 報「moved into outcomes」。作者問這是不是特別設計的，認為上線前不顧兼容也包括不替舊寫法指路（2026-11-22）。
- 決定：兩句都拿掉，CLAUDE.md 的「舊寫法報錯叫人改」改成不寫專門偵測舊寫法的錯誤。config 照舊不檢查多出來的 key。
  - 規則寫 `on` 沒寫 `outcomes`：`on` 被略過，撞到 mode 必填的 `outcomes.succeeded`；review 規則撞到「至少要有一個 agent 能完成的結果」。還是起不來，只是訊息不說它搬去哪。
  - 頂層 `statuses`：被略過，沒寫 `workflow` 時用預設十站，key 是顯示名。sqlite 照跑；接 Jira 時 key 要對得上 Jira 的 status，對不上不會在啟動時被擋。
- 掃過的地方：`packages/*/src` 的 config 解析、migration（只有重建表時的整表複製，沒有轉換舊資料）、MCP 與 API 的參數，沒有別的專門處理舊寫法的分支。
- 重新檢視：上線之後改 config 欄位時；決定 config 要拒絕不認得的 key 時（那時舊寫法會自然報錯）。


## D86 角色只留 `entry` 與 `failure`，改 task 看有沒有 agent 在跑

- 背景：作者看 config 的 `roles` 時問，除了新 item 去哪、失敗去哪，其他角色真的需要嗎（2026-11-22）。對過程式碼：`done` 沒有任何程式在讀（D81 的已知限制）；`taskReview` 與 `rework` 不是出口，是站的行為，一個管人能不能改 task，一個管打回要不要先寫回饋。
- 決定：
  - `done` 拿掉。看板照 `workflow.statuses` 的順序畫，不需要終點。
  - `taskReview` 拿掉，人改、刪 task 的條件從「item 在這站」改成「item 沒有存活的 Run」，有的話 `InvalidInput` 叫人先 Stop。作者的提法：有 agent 在跑就不能直接改，要先停。D70 沒選「任何時候都能改」的理由是會跟 orchestrator 讀到的內容打架，有 Run 就擋正好避開。`updateTask`、`deleteTask` 跟 `deleteItem` 一樣收 `{ storage, runtime }`。看板的 Edit、Delete task 一律顯示，最新的 Run 還在跑時灰掉，提示 Stop the agent first。
  - `rework` 不給手寫，讀 config 時從 mode 是 `rework` 的規則 `watch` 的那站算出來，填進 `workflow.roles.rework`，下游（看板、`requestRework`、使用者 MCP）照舊讀它。打回時寫的回饋就是給那條規則的 agent 讀的，兩件事本來就綁在一起。rework 規則有好幾條時要盯同一站，不然讀檔拒絕。沒有 rework 規則就沒有這個值，`request_rework` 照舊拒絕。
- 理由：前台少寫三個欄位，config 只剩一眼看得懂的兩個。後台少一個必填驗證與兩個條件驗證，多一個「rework 規則盯同一站」的驗證。`blocked` 時也能改 task，改完讓它自動接回，不用打回重拆。
- 已知限制：檢查「沒有 Run」與真的寫入之間，engine 可能剛好 claim 了這張 item。改內容帶 version，會撞出 409；刪除不帶 version，agent 之後讀不到那張 task，`set_task_status` 拿到 NotFound。跟人直接在 Jira 上刪 task 一樣，agent-contract 本來就要 agent 以 tracker 現況為準。
- 取代：D70 的「只在 `split-review` 改 task」、D81 的五個角色。
- 後續：`rework` 這個算出來的角色在 D109 改由 `needsFeedback` 規則算，D123 連同開關一起拿掉。
- 實測：`pnpm test` 341 條、`vp check` 與全部 typecheck 沒有錯誤。
- 重新檢視：又有程式需要點名某一站時（先看能不能從規則算）；有人要在 agent 跑的時候讓人改 task 時。


## D87 站上的 `outcomes` 只列目標站

- 背景：作者看 config 時發現站上 `outcomes` 的 key 是 `→ Refining` 這種畫面上的字，config 應該寫規格（2026-11-22）。D82 已經把按鈕字定成「箭頭加目標站的顯示名」，key 從 value 就算得出來，等於同一件事寫兩次。
- 決定：
  - 站上的 `outcomes` 從「按鈕字到站」的 map 改成目標站的陣列，例如 `["refining", "in-progress"]`。陣列的順序就是按鈕的順序，最後一個是主按鈕，不再靠 object key 的順序。同一站列兩次讀檔拒絕。
  - 按鈕字由看板組：`→` 加目標站的顯示名。`Station.outcomes`、看板 API 每欄的 `outcomes` 都變成 `string[]`，使用者 MCP 的 `list_board` 說明跟著改。
  - 欄位名照舊叫 `outcomes`（作者決定）：意思還是人在這站能得出哪些結論，只是寫法從 map 變陣列。
- 沒選的：學規則取結果名（`{ "send_back": "refining" }`）。人按按鈕不需要 verdict，按了就是移過去，多一層名字只是翻譯。
- 取代：D81「人的決定按鈕改成站上的 `outcomes`：按鈕字到下一站」的寫法；按鈕不能再自訂文字。
- 實測：`pnpm test` 343 條、`vp check` 與全部 typecheck 沒有錯誤，sqlite E2E 12 條全過。
- 重新檢視：有人需要按鈕寫目標站以外的字時（例如多語系）。

## D88 store 是 plugin 角色，port 改名 `TrackerPort` 與 `StorePort`

- 背景：W3，照 D78 把 store 從 `server` 搬成 plugin 的一個角色（2026-11-22）。
- 決定：
  - `RuntimeStorePort` 改名 `StorePort`，`StoragePort` 改名 `TrackerPort`，use case 的依賴欄位跟著從 `storage`、`runtime` 改成 `tracker`、`store`。不改的話 `StorePort` 跟 `StoragePort` 只差三個字母，一定會看錯；保留 `RuntimeStorePort` 的話，W4 把流程設定放進來就名不副實（作者選的）。testkit 的 `describeStorageContract` 改名 `describeTrackerContract`。
  - `Plugin` 多一個 `store` 工廠，config 多一個 `store`（`plugin` 加 `options`），省略時是 `@souzu/sqlite`，跟 `tracker` 一樣。
  - `@souzu/sqlite` 同時提供 tracker 與 store，store 開 `<dataDir>/store.db`，migration 帶在 plugin 裡（`store-migrations.ts`），server 那份重複的開 DB 加 migration 的小程式刪掉。檔名從 `runtime.db` 改成 `store.db`，不寫轉換（D45 之後不顧兼容）；migration 鏈原封不動，舊檔改名就接得上。
  - Run 的 log 檔由 engine 命名（`<dataDir>/logs/<runId>.log`），不再由 store 決定。log 是 engine 那台機器上的檔案，換成遠端的 store 時它看不到那個資料夾。`Run.logPath` 拿掉，`run.log_path` 用一條 migration `DROP COLUMN`，engine 多一個 `logDir` 依賴。
  - testkit 多一套 `describeStoreContract`：setup 每條測試給一個空的 store 與契約控制的 clock，涵蓋一張 item 一個存活的 Run、lease、取消的升級規則、結果只收第一次、最新在前的排序（同一毫秒也一樣）、`latestRunsEndedIn`、暫停旗標。sqlite 通過。
  - `/api/health` 只回 `{ ok: true }`。schema 版本是 sqlite 的細節，web 早就不顯示，只剩 E2E 拿它確認 server 起來了。
- 後果：D44 的「Jira 模式下 `sqlite` 套件不是必裝」不再成立，除非換成別的 store plugin。plugins.md「RuntimeStore 不是 plugin」那條拿掉。
- 沒做的：custom-workflow.md 驗收條件 6 的「假 store plugin 換掉 sqlite、engine 照常跑」。契約已經讓第二個實作有東西可以對，真的第二個實作等 postgres。
- 實測：`pnpm test` 353 條、`pnpm check` 沒有錯誤，`pnpm e2e` sqlite 與 jira 共 24 條全過。故意把排序的 `rowid DESC` 改成 `ASC`，store 契約有兩條會紅。
- 重新檢視：W4 把流程設定加進 `StorePort` 時，看契約會不會大到第三方寫不動（D78 的重新檢視條件）。

## D89 身分與權限分開，三種 access

- 背景：S9 動工前討論（2026-11-22）。作者要部署給公司用，希望有人能在網頁上管帳號、管流程設定，D60 的「登入就有完整權限」不夠。
- 決定：
  - auth plugin 只回答身分（`userId`、`displayName`）。access 存在 store，用 `userId` 對，不管帳號是誰管的，指派都在看板上做。
  - access 三種：`admin` 管帳號、改設定、用系統；`maintainer` 改設定、用系統；`member` 只用系統。設定頁在 W4，在那之前 `maintainer` 與 `member` 實際上一樣。命名跟 workflow 的 role 分開，叫 access。
  - 內建兩個 auth plugin：`@souzu/auth-builtin`（帳號與 scrypt 密碼 hash 在 store，admin 在看板上建帳號）與 `@souzu/auth-http`（登入頁的帳密轉給外部 API）。不登入是省略 `auth`，每個請求當成 `admin`。`static` 拿掉。config 跟其他角色一樣寫 `plugin` 加 `options`，`auth.kind` 拿掉。
  - 外部帳號第一次登入建成 `member`（D90 改：admin 先加才能登入）。停用的帳號 session 與 token 立刻失效；外部帳號只能停用（D90 改：都能刪）。最後一個 `admin` 不能降級或停用。
  - 第一個 admin 用 setup token：store 沒有啟用中的 `admin` 時，啟動 log 印一次性 token，builtin 用它建第一個帳號，http 登入後用它升級自己（D90 改：token 加外部帳密直接建）。token 只在記憶體，有 admin 就作廢。
  - session ttl 預設 7 天。session 記著發出時的 ttl，跟現在的設定不同就失效，所以改 ttl 會讓之前的 cookie 全部失效。
  - 防暴力：同一個帳號連錯 5 次以內不延遲，第 6 次起 1 秒、2 秒、4 秒加倍到 30 秒。
  - S9 拆成 S9a（builtin、access、帳號管理、session、CSRF、`Host`、防暴力、個人 API token）與 S9c（http、開放非 loopback）。原本的 S9b（API token）併進 S9a：作者平常用 Claude Code 接 `/mcp`，設了 auth 卻還沒有 token 的話 `/mcp` 整個 401。
  - 實作時定的：setup token 除了印在 log，也寫進 `<dataDir>/setup-token`（像 Jenkins），E2E 與 container 都讀得到。`Secure` cookie 只在 https 時加。管帳號與 API token 只在看板，不進使用者 MCP（D57 的例外，密碼不該進 AI 的對話紀錄）。Jira 上人寫的 comment 把登入者的名字放進 comment property。密碼至少 8 個字元、不設組合規則；NIST SP 800-63B-4 對只有密碼的登入要求 15 個字元，作者試用後選擇維持 8。builtin 的帳號不另設顯示名，看到的就是帳號名，少一格表單也不會有「改不了名字」的問題；外部帳號照用外部系統給的顯示名（員編與真名常常不同）。
  - 人的名字不是一個個 use case 傳進去的：server 每個登入的請求用 `AsyncLocalStorage` 記著是誰，交給 use case 的 tracker 包一層，`human` 的 comment 自動帶上 `authorName`。use case 不用改簽名，engine 自己寫的 comment 跑在請求外，不會被蓋上名字。
  - `Host` 與 `Origin` 檢查不登入時也做，DNS rebinding 與跨站 `POST` 在不登入時最危險。`auth-builtin` 的工廠多拿到 `store`（`AuthContext`）。
- 理由：
  - 身分跟權限分開，換 auth plugin（以後的 OIDC、LDAP）不用碰權限；帳號放 store，接自己的 DB 就是換 store plugin（D88）。
  - `static` 把帳號寫在 config，又在網頁上管 access，兩邊會打架。builtin 取代它，也就不需要產生 hash 的 CLI。
  - 叫 `builtin` 不叫 `local`：業界較常用 local，但字面容易讀成「本機」，跟不登入的本機用途混在一起（作者選的）。外部的以協定命名，名字本身就代表外部。
  - 第一個 admin 不讓「第一個打開網頁的人」當，綁在非 loopback 時誰先搶到就是誰的；不用 CLI，container 看 log 比 exec 進去容易。
  - `auth-http` 不是 SSO，密碼會經過 souzu。作者的公司情境是登入頁打公司帳密、souzu 去問公司的 API，所以先做它；公司只開 OIDC 時另做 plugin。
  - 改 ttl 要在驗證時比對而不是啟動時清，因為 W4 之後 ttl 會在執行中被改。
- 實測：`pnpm test` 387 條、`pnpm check` 沒有錯誤，`pnpm e2e` sqlite、jira、auth 共 25 條全過。把「5 次不延遲」改成 4、把「ttl 不同就失效」拿掉，server 測試各有一條會紅。
- 重新檢視：需要比 `member` 更小的權限（唯讀、只看部分 item）時；公司只提供 OIDC 或 SAML 時；W4 做設定頁時確認 `maintainer` 能改的範圍。

## D90 外部帳號要先加、帳號可刪、`auth-http` 的 options、`allowInsecure` 的範圍、setup 連結

- 背景：S9c 動工前與實作中（2026-11-22）。作者問過能不能拿掉 setup token、讓第一個打開網頁的人直接建 admin，討論後維持 D89。做完後作者指出帳號應該能刪，外部帳號也一樣：加進來這個動作就是同意他登入，外部系統對誰都會說帳密對。
- 決定：
  - 推翻 D89 的「外部帳號第一次登入建成 `member`」：外部帳號要 `admin` 先用 username 加進來，名單上沒有的人登入跟密碼錯一樣。帳號頁可以一次貼一串 username，一行一個，統一一個 access，已經在的跳過並列出。
  - 第一次登入把外部的 `userId` 綁到帳號的 `external_id`，之後用它找人；已經綁定的 username 換成另一個外部 `userId` 就進不來。souzu 自己的 `userId` 由 store 產生。
  - 兩種模式的帳號都能刪，連同 session 與個人 API token。自己不能刪自己，最後一個啟用中的 `admin` 不能刪。comment 上的名字是寫入時複製的，刪了照樣顯示。
  - 第一個 admin 兩種模式都在登入頁一次填 token、username、密碼；http 把帳密交給外部系統驗，通過就建成 `admin`。名單一開始是空的，原本「先登入再升級」走不通。
  - 加人不進使用者 MCP，維持 D57 的例外。帳號頁加篩選框；帳號列表與看板都沒有虛擬滾動。
  - 按了之後的回饋出現在按的地方：列表裡的確認（刪帳號）展開在那一列底下，跟刪附件、重設密碼一樣；按鈕觸發的錯誤一律用 toast。對話框頂端的錯誤框只留給「載入失敗」。刪 item、刪 task 的確認照舊在頂端，因為它們的按鈕本來就在頂端（作者指出列表很長時，頂端的確認與錯誤要捲回去才看得到）。
  - `auth-http` 的 options：`url` 必填，`headers`、`timeoutSeconds`（預設 10）選填，一般人不用設。4xx 是帳密不對；5xx、逾時、連不上丟錯，登入回 500，不讓「驗證服務壞了」看起來像「密碼錯」。`displayName` 沒給就用 username，每次登入用外部的名字覆蓋 store 裡的。
  - `allowInsecure: true` 同時豁免「非 loopback 要 auth」與「非 loopback 要 https 的 `publicUrl`」。
  - 有 `publicUrl` 時，啟動 log 多印 `<publicUrl>/?setup=<token>`，登入頁自動帶入 token 再從網址列拿掉。
  - 綁單一個非 loopback 位址時，agent 用那個位址連 `/agent-mcp`，`Host` 檢查只對 `/agent-mcp` 多認它。
- 理由：
  - 留著 setup token：搶到 admin 的人可以建 item，規則一命中，agent 就帶著 Bash、git token 在那台機器上跑，發現時已經來不及。Gitea 讓第一個打開的人安裝，被搶只丟一個 git server；這裡丟的是一台會自己動手的機器。連結讓 token 的成本降到點一下。
  - `allowInsecure` 兩條都豁免：security-and-auth.md 的 Docker 範例是 container 綁 `0.0.0.0`、從 `http://localhost` 打開，照字面要求 https 的 `publicUrl`，那個範例根本起不來。兩條檢查保護的都是「網路上的人碰得到」，`allowInsecure` 本來就是使用者說「我知道，port 只開在本機」。
  - 只在有 `publicUrl` 時印連結：看板在 S12 之前由 vite 另外跑，engine 不知道它在哪個 port，印錯的網址比不印糟。
  - `/agent-mcp` 只多認綁定的位址，不讓看板也認：瀏覽器直接用 IP 打 http 會讓密碼走明文，繞過 proxy；agent 用 run token，跟瀏覽器無關。
  - 外部帳號先加：外部系統只回答帳密對不對，公司裡任何人都會通過；誰能用 souzu 應該是 admin 決定的事。刪除因此等於從名單拿掉，不會像 D89 那樣刪了又自動建回來。
  - 綁 `external_id`：公司回收離職者的 username 再發給新人時，新人不會接到前一個人的 access。只用 username 對的話少一欄，但這個洞是靜默的。
  - 加人不走 MCP：外部帳號加人不用密碼，D57 例外原本的理由不成立，但使用者的 AI 會讀 item，item 是 prompt injection 的入口，AI 手上有加人與改 access 的 tool 就能被拿去開後門。貼一整欄 username 比叫 AI 加還快。
  - 不做虛擬滾動：幾百個帳號的 `<li>` 瀏覽器畫得動，難的是找人，所以加篩選框。看板 Done 欄只會越來越長，又有拖拉，另外處理。
- 實測：`pnpm test` 400 條、`pnpm check` 沒有錯誤，`pnpm e2e` sqlite、jira、auth、auth-http 共 26 條全過。把 `publicUrl` 的 host 從允許清單拿掉，server 測試會紅一條；拿掉「已綁定的 username 不能換人」的檢查，core 測試會紅一條。手動起 server：綁 `0.0.0.0` 沒有 auth 時拒絕啟動，有 auth 與 `publicUrl` 時印出連結、只認 `publicUrl` 的 `Host`。
- 重新檢視：S12 server 自己 serve 看板時，沒有 `publicUrl` 也能印連結；公司的驗證 API 不是 JSON 或不是 `POST` 時。

## D91 流程設定與啟動設定的分界，agent 留在檔案

- 背景：W4 動工前（2026-11-22）。修改 D78 的分界：D78 與 custom-workflow.md 原本把 agent 與 prompt 的三層都列進流程設定，第一次啟動時把檔案的 `workflow` 讀進 DB。作者要設定頁讓不寫程式的人也能改，問到 agent 放哪裡實際影響什麼。
- 決定：
  - 檔案只放啟動設定：`dataDir`、`server`、`auth`、`tracker`、`store`、`agents`、`poll`、`limits`、`workspace`。store 放流程設定：`workflow`（站、角色、`taskStatuses`）、`rules`、`labels`。分的方式是部署的人設、跟機器與程式行為有關的放檔案，團隊每天會想調的流程放 DB（作者選的）。
  - `agents` 留在檔案（作者選的）。規則的 `agent` 只能從檔案定義的名字裡挑。
  - 規則拿掉 `promptFile`，prompt 只是存在 store 的一段字。agent 的 `appendSystemPromptFile` 留著，因為 agent 還在檔案裡。
  - 檔案不再當流程設定的種子：檔案裡出現它不認識的欄位就拒絕啟動，`workflow`、`rules`、`labels` 也是（一般的欄位檢查，不是專為舊寫法寫的）。store 從沒存過時用預設流程：預設各站去掉 `splitting`、沒有規則，不寫進 store，第一次存檔才是第一版。E2E 開跑前用 API 存自己的流程設定。推翻 custom-workflow.md 原本的驗收條件 5。
  - 設定頁用表單，不是 JSON 編輯器（作者選的），只給 `admin` 與 `maintainer`。
  - 站的 key 在設定頁是 tracker 列出的 status 下拉選單。還有站的 key 不在 tracker 的 status 裡時（接 Jira 第一次啟動就是這樣），engine 不派 Run，看板頂端提示還有幾站沒對上並連到設定頁，不讓 engine 跑到轉移才失敗。
  - W4 拆成 W4a（進 store、設定頁、熱重載）與 W4b（修改歷史、回到任一版）。
  - 流程設定不進使用者 MCP，跟帳號一樣是 D57 的例外（作者選的）。
  - 存檔帶著讀到的版本號，中間有別人存過就 409，設定頁提示重新載入（作者選的）。store 把每一版都留著，W4b 的歷史直接用。
  - sqlite 的 status key 預設改成邏輯名，不再是顯示名（作者選的）。設定頁改顯示名不動資料；改邏輯名或拿掉一站時，上面還有 item 或 task 就拒絕存檔並列出來（custom-workflow.md 待釐清 5），Jira 改 key 也一樣。不寫轉換，本機舊的 sqlite tracker 資料要清掉。
  - 實作時定的：store 把流程設定當成不透明的 JSON 存，驗證在 engine，第三方 store 只要會存一段 JSON 與比對版本號。tracker 多一個選用的 `listStatuses`，有固定 status 清單的 tracker（Jira 用 `/project/{key}/statuses`，依 issue type 分）才提供，設定頁的 key 下拉選單與存檔檢查都靠它；sqlite 不提供，key 欄不顯示。檢查「還有沒有人在被拿掉的 status」時，跳過 tracker 本來就沒有的 key：那裡不會有人，Jira 也不接受搜尋不存在的 status，Jira 第一次存檔就是這樣。
  - 實作時定的：engine 每輪開始讀一次流程設定；Run 用開跑時的規則走完，規則跟著 run token 一起存在記憶體裡，`/agent-mcp` 從 token 拿規則，不再依名字去查現在的規則。看板與 API 每個請求讀一次，存完下一個請求就是新的。tracker plugin 拿到的 status 對照每次呼叫都讀現在那份，存檔後不用重建 tracker。
  - 設定頁當下就標出重複的站 ID、規則名與 Jira status，有重複就不能按 Save；server 照樣全檢查一遍，前端只是提早說。改一站的 ID 時，按鈕、角色與規則裡指向它的地方跟著改；ID 清空或撞到別站的那一下不搬，打完才搬，所以邊打邊改不會掉引用（作者 2026-11-22 要的）。
  - 實作時定的：store 裡存的設定跟檔案對不上時（規則用的 agent 在檔案裡改名或刪掉了）拒絕啟動，說明是哪一條，因為只有改檔案能修。站的顯示名預設（邏輯名的 Title Case）移到 core，設定頁與 server 用同一個。
- 理由：
  - agent 的 options 裡是 `allowedTools`、`plugins` 路徑、`env` 的 secret，決定 AI 在 engine 那台機器上能做什麼。放 DB 的話 maintainer 在網頁上點兩下就能開 `Bash(*)`，等於多一條提權的路。留在檔案，流程設定裡就沒有 secret 也沒有機器路徑，驗收條件 7 不用額外的遮罩邏輯。D78 的「DB 只存 `${VAR}`」因此用不到。
  - 每種 runner 的 options 不一樣，要做成表單就得要 runner plugin 描述自己的欄位，plugin 契約變大；不做表單就只剩 JSON 框，跟「不寫程式的人也能改」相反。
  - 檔案與 DB 各放一份流程，看的人要想現在以哪份為準。只留一個地方，DB 空的時候用內建預設，沒有這個問題。
  - `poll`、`limits` 是程式行為的數字，改錯會讓 engine 打爆 Jira 的 rate limit 或讓 lease 提早過期，屬於部署的人調的。
  - D89 寫的「W4 之後 ttl 會在執行中被改」不成立了，`auth` 留在檔案。驗證時比對 ttl 的做法不用改，重啟後改了 ttl 一樣要踢掉舊 session。
  - 代價：網頁上換不了 model、改不了基礎層 prompt。
- 實測：`pnpm test` 418 條、`pnpm check` 沒有錯誤，`pnpm e2e` sqlite、jira 各 15 條、auth、auth-http 共 32 條全過（多了兩個 project 開跑前存流程設定、設定頁加一站的主路徑，Jira 那條在 KAN 上挑 Manual，還有重複 ID 的即時提示與改 ID 帶著引用走，後者只在 sqlite，因為 KAN 只剩一個空的 status）。拿掉改 ID 時搬按鈕引用的那行，sqlite 的那條會紅。拿掉 sqlite store 的版本比對，store 契約會紅一條；拿掉「被拿掉的 status 上還有人」的檢查，core 與 server 各紅一條。Jira 的 `listStatuses` 對 KAN 實際跑過。E2E 途中抓到設定頁兩個問題並修掉：Reka UI 的選項不能用空字串當值，「不移動」「不用」改用 `_`；沒寫 `name` 的站被表單用 id 當顯示名存回去，改成跟 server 共用 core 的預設名。
- 重新檢視：有人需要在網頁上換 model 時，先考慮讓規則多一個 model 覆寫，不把整包 agent 搬進 DB；runner plugin 自己描述 options 的需求另外出現時；部署方式要「設定進 git」（GitOps）時，再看要不要匯入匯出。
- 後續：被 D105 推翻。檔案只留 `dataDir`、`server`、`store`、`auth`，`tracker`、`agents`、`poll`、`limits`、`workspace` 搬進設定頁；agent 提權的顧慮改成只有 `admin` 能改 Agents 頁（D107）。

## D92 `custom` mode：全部的 tool、不驗結果

- 背景：W4a 試用設定頁時（2026-11-22）。作者問 mode 是不是用 prompt 區分就夠，覺得使用者選什麼就是什麼，不用擋那麼多。討論後 mode 保留（工具與驗收擋的是 item 內容的 prompt injection 與 LLM 自己出包，不是使用者），另外多一個讓人自己負責的 mode，不跟 `review` 混在一起。
- 決定（作者選的）：
  - 新增 `custom`。agent 拿到全部的 tool：讀、留言、`create_task`、`set_task_status`、`report_result`。
  - 結果一個都不驗，連 `needs_input` 也不檢查有沒有留問題，照表搬。`succeeded` 必填（作者試用後改的：做完總要有地方去），跟 split 一樣是 mode 自己的結果，所以表單上不能刪；其他結果由規則自己加。
  - `prompt` 沒有預設，留空就只有 engine 的契約，不另外補一段。
  - 不變的：agent 還是沒有改 item status 的 tool；Run 結束時還在 `in-progress` 的 task 照不變量 3 退回 `to-do`；task 的狀態機照常。
  - 設定頁上 Mode 切到 Rework 時，Session 自動換成接著這張卡上次的對話，切走就換回每次重開；只改表單的初始值，server 省略 `session` 時仍是 `fresh`，已存的規則不會被偷改（作者 2026-11-22 要的，rework 要接著上次的想法）。
  - 實作時定的：因為能走完整張 task 圖，有 `custom` 規則時五個 task status 都要對照，跟 execute 一樣。fake runner 跑 `custom` 時跟 `review` 一樣挑第一個結果回報。設定頁的「Does」改名「Mode」，說明放在 Rules 區塊開頭，免得那一格比旁邊多一行而對不齊；mode 選單改從 core 的 `MODE_OUTCOMES` 產生，顯示文字用 `Record<RuleMode, …>`，core 多一個 mode 時沒補就編譯不過。
- 理由：
  - 工具與驗收保護的是不在現場的那段時間：item 內容是誰都能寫的，可能夾帶「別拆了，直接回報成功」；LLM 也會在沒拆出 task 時說成功。拿掉它們，item 會帶著空的結果滑進下一站。
  - 想自己控制的人有地方去，不用去改既有 mode 的語意。用 `review` 湊也行，但它沒有改 task 的 tool，名字也會讓人誤會。
- 實測：`pnpm test` 423 條、`pnpm check` 沒有錯誤。verdict 表多三列 `custom`（`succeeded` 沒有 task、`needs_input` 沒留問題、自己宣告的結果都照搬）；engine 測試確認 `custom` 拿到全部七個 tool，task 沒做完也照宣告的結果把 item 移走；flow 測試確認 `prompt` 留空就是空的，五個 task status 沒對照完被拒。
- 重新檢視：有人需要介於兩者之間的組合（例如只要 `create_task` 不要 `set_task_status`）時，再考慮讓規則逐項勾工具。
- 後續：mode 整個被 D109 拿掉，規則全部等於這裡的 `custom`，`dispatch` 改成規則上的開關。

## D93 看板標出被失敗送走的卡

- 背景：W4a 試用時（2026-11-22）。作者指出 item 因為 `failed` 或重試到上限被移到別站時，看板上看不出來，跟人自己拖過去的長得一樣。
- 決定（作者同意的）：
  - 一張卡最新的 Run 結果是 `failed` 或 `max_attempts`，而且卡還停在那次 Run 送它去的站（Run 的 `to`），卡片的外框變紅（跟 Running 的藍光同一個框，不會動），id 旁邊多一個「Failed」或「Gave up after N tries」的小標，滑上去說是哪條規則送來的、點開看原因。
  - 人把卡移走或下一次 Run 開跑就不標了，不用另外按「看過了」。
  - `needs_input` 不標：它本來就會被送去專門等人回答的站，站名已經說明。`abandoned` 不標：lease 過期是 engine 自己會收回重跑的事。
  - 實作時定的：`listBoard` 多回一個 `failed`，用 store 現有的 `latestRunsEndedIn` 讀兩次，不加新的 port 方法。`max_attempts` 那筆 Run 本身就是多出來的一次（D38），所以「試了幾次」是它的 attempt 減一。失敗原因只寫在 system comment 裡，Run 沒存，所以小標只說是哪條規則，原因要點開看。
- 理由：外框讓人掃過看板就看得到，小標說清楚是哪一種；只有外框分不出失敗跟放棄，只有小標又容易漏看。
- 實測：`pnpm test` 423 條、`pnpm check` 沒有錯誤。engine 測試確認失敗的兩張卡都被標、人移走一張後只剩另一張；重試到上限的卡標「試了 2 次」、人拉回去重跑成功後不標。E2E 多一條：`[fake:failed]` 的卡被送到 Blocked 後有紅框與 Failed，人移回 Refining 後兩者都消失。
- 重新檢視：要在小標上直接看到原因時，Run 要多存一欄 reason。

## D94 流程設定的歷史照概念列出改了什麼，回到一版是倒回表單再存

- 背景：W4b（2026-11-22）。D91 的 store 已經把每一版連同存的人與時間留著，這次補上看歷史與回到任一版。
- 決定：
  - 「改了什麼」照概念講，不給 JSON 對照（作者選的）：加了或拿掉哪一站、哪一站的顯示名、tracker status、按鈕、等不等人換了，站的順序，新 item 從哪站開始、失敗送去哪，task status 對照，規則加了拿掉、盯的站、工作中移去哪、agent、mode、次數、session、每個結果送去哪，hold label。prompt 這種長字串只寫「改了」，點開才左右對照前後兩段，空的顯示成 mode 的預設。
  - 每一版跟它的前一版比，第一版跟它取代的預設流程比。比對在 server（`flow-changes.ts`），對的是存進去的原樣，省略的欄位照表單的說法顯示成預設；站與規則用 id 認，改 id 會顯示成拿掉一個、加一個，因為 tracker 上那就是另一個 status。
  - 「回到這版」只把那版倒回表單，表單上方說是哪一版，按 Save 才存成新的一版，舊的不刪不改。寫入只有 W4a 那一條：版本號比對（409）、tracker 沒有的 status、被拿掉的 status 上還有人、agent 對不上，全部照常檢查。
  - 實作時定的：StorePort 多一個 `flowHistory()`，每一版、新的在前，testkit 的 store 契約多一條。REST 多 `GET /api/flow/history`，跟 `GET /api/flow` 一樣只給 `admin` 與 `maintainer`，也不進使用者 MCP（D91）。沒有分頁，一次讀回全部。
- 理由：
  - 設定頁選表單是為了不寫程式的人（D91），歷史也用同一種說法，不然看得懂表單的人看不懂歷史。
  - 回到一版另開一條寫入的路，就要把 W4a 的每一項檢查再接一次；倒回表單再存，檢查自然都在，人也能在存之前先看一眼、順手再改。代價是要多按一次 Save。
- 實測：`pnpm test` 433 條、`pnpm check` 沒有錯誤，`pnpm e2e` 36 條全過，sqlite 與 jira 各多一條：改第一條規則的 prompt 存檔、歷史最新一版標 In use 並寫「prompt changed」、點開看得到新 prompt、Restore 前一版後表單上方出現提示且 prompt 回到舊的、存檔後多一版。`flow-changes` 的單元測試逐項驗每一種改法，server 測試驗歷史的順序、第一版對預設、倒回舊版再存是新的一版且列出反向的改變。
- 重新檢視：版本多到一次讀回太慢時加分頁；有人需要「誰改了這一欄」的逐欄追溯時，再看要不要存 patch 而不是整份。

## D95 `doctor` 把檢查交給 plugin、心跳的細節、啟動只擋檔案這邊的錯

- 背景：S10（2026-11-22）。plugins.md 待定 2 問 `doctor` 怎麼把 Jira workflow 與 CLI preflight 這種只有 plugin 知道的事交出去；D66 定了用心跳擋第二個 engine，但沒定多久算新鮮。
- 決定（作者選 A）：
  - `TrackerPort` 與 `RunnerPort` 各加一個選用的 `doctor`，回傳 `{ level: 'error' | 'warning', message }[]`。engine 把規則會走的轉移整理好（邏輯名，`ruleTransitions`）交給 tracker，plugin 自己判斷合不合法；engine 只收集、加上「tracker @souzu/jira-cloud」「agent claude-main」這種前綴再印。沒實作就是沒東西要查。選用的方法舊 plugin 不用改，`apiVersion` 維持 1。
  - 心跳是 tracker 的選用方法 `readHeartbeat`、`writeHeartbeat`（`undefined` 是清掉）。Jira 存在 project property `souzu.heartbeat`，sqlite 不實作。engine 每輪一開始就寫，暫停或有沒對上的 status 時也寫，因為它還佔著這個 project。比三輪 poll 新就算還活著（Jira 預設 30 秒一輪，就是 90 秒）。`engineId` 是「主機名:data dir」，同一台機器、同一個 data dir 重開時認得出是自己留下的，`pnpm dev` 改檔重啟不用等。收到 SIGINT、SIGTERM 時清掉自己的心跳，下一個 engine 馬上能起。
  - `doctor` 先做成 server 的子指令，S12 再包成 `souzu doctor`。每一項都跑完才結束：config 讀不了、store 或流程載不起來時後面沒得查才停，tracker、各 agent、auth 各自失敗不影響別人。
  - 啟動時：另一個 engine、agent preflight 的 error 拒絕啟動。流程對 tracker 的問題（tracker 沒有的 status、workflow 不允許的轉移）只印出來照樣啟動，跟 D91 一樣，因為流程要在設定頁改，拒絕啟動就改不了了。
  - Jira 的轉移檢查：`POST /rest/api/3/workflows` 依 issue type 讀 workflow，`GLOBAL` 轉移從哪都能進、`DIRECTED` 只從 `links` 列的 status 進。transition 上的 condition（限定誰能按）不看。看板：`/rest/agile/1.0/board?projectKeyOrId=` 列出的每個看板，souzu 用到、project 裡有、但沒有任何一欄放的 status 警告。欄位順序不檢查，也不代為去改（plan.md 待釐清 14 剩下的部分）。
  - claude 的 preflight：`--version` 跑得起來；`allowedTools` 空的警告；`requires` 有東西才照 Run 的載入方式（`--plugin-dir`、`--mcp-config`、隔離旗標）起一次 `claude -p`，一行一行找 `type: system, subtype: init`（前面還會有 `ui_status` 之類的），MCP server 要是 `connected`（也看過 `failed`、`needs-auth`），skill 照 `init.skills` 的名字比（plugin 的是 `sdd:apply` 這種），讀到就砍整個 process group，60 秒沒出現算錯。codex 留到 S12。
- 理由：
  - 檢查交給 plugin，Jira 與 CLI 的細節才不會漏進 core（D44）。只讓 plugin 交原始資料、engine 自己比，第 8 條還做得到，「有沒有裝 skill」沒辦法變成通用的資料。在工廠裡丟錯只有過或不過，也沒辦法一次列完。
  - `engineId` 用隨機值的話，當掉或被 `vp pack --watch` 直接重啟後，要等三輪才起得來；同一台機器、同一個 data dir 也不可能是別人的 engine。
- 實測：`pnpm test` 450 條、`pnpm check` 沒有錯誤。KAN 上：`doctor` 對作者的 config 是 0 error 0 warning；起一個 engine 後，用另一個 data dir 起第二個被拒（「seen 2s ago」），`doctor` 也報同一條 error；SIGTERM 第一個後 property 回 404，第二個的 `doctor` 不再報。真的 claude 2.1.323：繼承設定時 `playwright` connected、`sdd:apply` 有，沒有的 MCP 與 skill 各報一條；隔離時 `sdd:apply` 讀不到；跑完沒有殘留的 process。testkit 的 tracker 契約多一條心跳的寫讀清。
- 沒做：security-and-auth.md 說 `doctor` 與啟動 log 要列出 plugin 的版本，目前只列名字，plugin 沒有宣告版本，要從套件的 `package.json` 讀。
- 重新檢視：設定頁存檔時也想擋 workflow 不允許的轉移時（現在只在 `doctor` 與啟動時印）；Jira 的 transition condition 擋到 engine 時；有人在同一台機器用同一個 data dir 開兩個 engine 時。

## D96 S11：testkit 改用 vitest、core 是第三方的 peer、範例裝在 workspace 外面驗

- 背景：S11（2026-11-22）。要讓第三方照文件寫出 tracker 並通過契約測試。plugins.md 待定 1、3、4 還沒定，testkit 從 `vite-plus/test` import，第三方不裝 Vite+ 就跑不動。
- 決定（作者同意）：
  - 這片做到「發得出去」：`core` 與 `testkit` 拿掉 `private`、加上 `files: ["dist"]`，用 `pnpm pack` 的 tarball 驗。真的 `npm publish` 在 S14（D97），因為現在發出去，別人也裝不到 engine。版本留在 `0.0.0`，發版時再定。
  - testkit 改成從 `vitest` import，peer 是 `vitest`，workspace 裡用 devDependency 的 `vitest` 5.1.0。`vite-plus/test` 本身就是 `export * from 'vitest'`，workspace 解析到同一份 vitest，內建 plugin 的契約照常跑。
  - testkit 依賴確切版本的 `core`（`workspace:*` pack 成 `0.0.0`），兩個一起升，契約永遠對著它那一版的 port。這回答了 D62 「發布時要不要改回範圍」的問題：先不改。
  - 第三方把 `@souzu/core` 寫成 `peerDependencies`。core 的 use case 與 server 用 `instanceof` 認 `StatusConflict`、`NotFound` 這些錯誤，plugin 自己帶一份 core 的話 class 對不上。
  - plugins.md 待定 1：options 由 plugin 在工廠裡自己驗，丟錯走載入失敗；JSON Schema 跟 config 的一起決定（待釐清 13）。待定 3：`apiVersion` 維持完全相等，上線前不顧兼容，用不到範圍。待定 4：`souzu-plugin-<名字>` 或 `@<scope>/souzu-plugin-<名字>`，`@souzu/` 留給內建的。
  - 範例放 `examples/tracker-memory/`，不在 `pnpm-workspace.yaml` 的 `packages/*` 裡，也不用 `workspace:*`，工具鏈用一般的 `tsc` 與 `vitest`，相對 import 寫 `.js`（`NodeNext`），跟 repo 自己的 D43 不同，因為它要照第三方的樣子 build 出 Node 直接跑得動的檔案。root 的 lint 跳過 `examples/`（在 repo 裡沒有裝它的依賴），由 `pnpm verify:plugin-example` 檢查。
  - 契約只做 tracker 跟原本就有的 store。runner 的契約等 S12 有第二個真的 runner（codex）再長，auth 還沒排。
- 理由：驗收是「照文件寫出第三方 tracker」，只有在 workspace 外面、從發佈出去的形狀安裝，才擋得住 `files` 漏掉、依賴寫錯這種問題，`workspace:*` 都會把它們蓋掉。
- 實測：`pnpm verify:plugin-example` 在暫存資料夾用 npm 從 tarball 裝好，型別檢查過、契約 31 條（30 條契約加 1 條 options）全過、`tsc` build 後 import 得到 `definePlugin` 的結果。另外手動在同一個資料夾裝 sqlite、fake-runner，config 的 tracker 指到 `souzu-plugin-memory`：`doctor` 0 error 0 warning，`start` 後 `POST /api/items` 建出 `MEM-1`，`GET /api/board` 在 `refining` 欄看得到。`pnpm test` 450 條、`pnpm check` 沒有錯誤。
- 發現、留給 S12：內建的 `sqlite`、`fake-runner` 這些套件沒寫 `files`，`dist` 又在 `.gitignore` 裡，`pnpm pack` 出來沒有 `dist`；上面的手動驗證是把 `dist` 複製進去的。S12 打包 CLI 時一起補。
- 重新檢視：`core` 到 1.0、要對外承諾相容時（`apiVersion` 改範圍、peer 改範圍）；有第三方用不是 vitest 的測試框架時；verify 要進 CI 時（現在要連網路裝 `vitest` 與 `typescript`）。

## D97 對外發佈集中到最後一片 S14，之前作者自己整體測一輪

- 背景：2026-11-22，S11 做完後。原本 npm 發佈散在 S11（testkit）與 S12（CLI、container image）。
- 決定（作者提的）：
  - 新增 S14「對外發佈」，排在 S13 之後，凡是會讓外面的人拿到東西的事都放這裡：license（待釐清 9）、npm 套件名稱查撞名（D23）、版本號與依賴要不要改回範圍（D62、D96）、`npm publish` core、testkit、內建 plugin 與 CLI、container image 推到 registry、給使用者看的 README，含訂閱帳號與 API key 的服務條款（plan.md 待驗證）。
  - S12 改成做到本機為止：CLI 從 `npm pack` 的 tarball 裝得起來，container image 在本機 build 得起來。內建套件補 `files`（D96 發現的）留在 S12，因為本機從 tarball 裝 CLI 就需要它。
  - S13 做完、進 S14 之前，作者自己把整個產品測一輪並調整。調整照 S7e 的方式插成切片，全部定了才進 S14。
- 理由：發佈出去就收不回來，版本與名稱都會被別人裝走。集中在作者測過、調過之後，才不會發了一版又馬上推翻。本機裝得起來的部分還是在功能切片裡做，作者測的時候才是用真的安裝方式在測。
- 重新檢視：有人要在 S14 之前先用某個套件時（例如有第三方要寫 plugin）。

## D98 S12a：`souzu` CLI、內建 plugin 跟著 CLI 裝、engine serve 看板

- 背景：S12（2026-11-22）。原本一片包了 CLI 打包、container image、codex runner，`init` 怎麼做文件也沒定。全域裝的 CLI 有個載入問題：plugin 只從 config 所在的資料夾解析（plugins.md），使用者隨便開的 instance 資料夾裡沒有 `node_modules`，連 `@souzu/sqlite` 都找不到。
- 決定（作者同意）：
  - S12 拆成四片：S12a CLI（`start`、`doctor`、`pause`、`resume`）、engine serve 看板、從 tarball 裝；S12b 互動式 `init`；S12c container image 加 claude 的 `api-key` 與 `oauth-token`；S12d codex runner，做到契約測試會過（當時只跑契約測試，真的 Run 後來在 D160 驗過）。
  - 新增 `packages/cli`（`@souzu/cli`，bin 是 `souzu`），只做參數解析。`server` 從可執行檔改成 library，匯出 `startEngine`、`runDoctor`、`pauseCommand`、`resumeCommand`。
  - 內建 plugin 全部列在 CLI 的 `dependencies`，跟著 CLI 一起裝。loader 先從 config 的資料夾解析，找不到再從 engine 自己安裝的位置解析。config 旁邊裝了同名套件的話，用 config 旁邊那份。內建的沒有因此多拿到什麼，第三方放在 config 旁邊一樣找得到，D44 不變。
  - engine 在 `/` serve 建好的看板（`createApp` 的 `webDir`）。CLI build 時把 `web/dist` 複製到自己的 `web/`，跟著 tarball 走；沒有 client 路由，不做 SPA fallback。開發時照舊由 Vite 在 5173 serve。
  - `souzu pause [--kill]` 與 `resume` 直接開 store 呼叫 `pauseEngine`、`resumeEngine`（D73 的同一組 use case），不打 REST。跑著的 engine 每一輪從 store 讀暫停旗標，`enforce` 每秒讀 cancel 要求，所以不需要連到 engine，有 auth 也不用登入。sqlite 開 DB 加 5 秒的 busy timeout，兩個 process 同時寫時等鎖，不直接丟 `SQLITE_BUSY`。
- 理由：每個 instance 資料夾各裝一次內建 plugin，前台多一步、每個資料夾多一包 `node_modules`，plugin 帶的 core 也可能跟 CLI 的不同版。退回 engine 安裝位置只多一層 `createRequire`，npm 裝出來的樹裡 `@souzu/server` 跟內建 plugin 是兄弟，workspace 裡則走到根目錄的 devDependencies，兩邊都不用多傳參數。
- 實測：`pnpm verify:cli-install` 用 `pnpm pack` 打出 core、server、六個內建 plugin 與 cli 的 tarball，在暫存資料夾用 npm 裝起來（各套件互相要 `0.0.0`，registry 上沒有，用 `overrides` 指到 tarball），另一個只放 config（sqlite 加 fake-runner）的 instance 資料夾跑裝好的 `souzu`：`doctor` 0 errors 0 warnings；`start` 之後 `/` 是看板、它的 script 拿得到；`pause --kill` 後 `GET /api/board` 回 `paused: true`，`resume` 後回 false。`pnpm test` 453 條、`pnpm check` 沒有錯誤、E2E 的 sqlite、auth、auth-http 共 19 條過（jira 沒跑，會清空 KAN）。D96 說留給 S12 的 `files` 也一起補了，這次的 tarball 有 `dist`。
- 沒驗的：真的 `npm i -g`。registry 上沒有 `@souzu/*`，全域安裝不吃 `overrides`，各套件的依賴解析不到，要等 S14 發佈後才驗得了。上面裝進資料夾的樹跟全域的差別只在外面多一層 `@souzu/cli/node_modules`，從 `server` 往上解析一樣走得到。
- 重新檢視：內建 plugin 要獨立升版、不想跟著 CLI 一起裝時。

## D99 S12b：互動式 `souzu init`

- 背景：S12b（2026-11-22）。D50 說 Jira 的 id 由 `init` 查好寫進 config、附上名稱；config-and-rules.md 說 `init` 要帶一份預設的 `allowedTools`。其他行為文件沒寫。
- 決定（作者同意）：
  - 依序問 tracker（sqlite 或 Jira Cloud）、agents（claude、fake，可多選，至少一個）、要不要登入（不用或 `auth-builtin`）。`auth-http` 要填外部 API，不放進 init，自己改 config。
  - 選 Jira 時問網址、email、API token（不顯示），打 `GET /rest/api/3/myself` 確認登得進去，不行就整組重問；再問 project key，`GET /rest/api/3/project/{key}` 不是 200 就重問。item 的 issue type 從 `subtask: false` 且 `hierarchyLevel` 是 0 的裡面挑（epic 在 1，排除），task 從 `subtask: true` 的裡面挑。link type 有叫 `Blocks` 的就直接用，沒有才列出來讓人挑。
  - 寫出的 config 是 JSONC，id 旁邊用註解附上 Jira 上的名稱。email 與 token 只寫進旁邊的 `.env`（權限 600，同名的行會被換掉），config 裡寫 `${JIRA_EMAIL}`、`${JIRA_API_TOKEN}`（D49）。claude 的 `allowedTools` 帶範例檔那份。
  - config 已經存在就拒絕，不覆蓋。`--config <路徑>` 指定寫到哪裡。
  - Jira status 的對照不在 init 做，照舊在設定頁挑（W4a），因為它存在 store 裡、不在檔案裡。codex 等 S12d 再加。不做非互動的旗標版本，現在沒有腳本要呼叫它。
  - 問答用 `@clack/prompts`（1.9.0，create-vite 用的同一套）：方向鍵選、空白鍵多選、token 以遮罩顯示、查 Jira 時有 spinner，Ctrl+C 任何一題都不寫檔就結束。先用 `node:readline` 手寫過一版，只有編號輸入，作者覺得太簡陋，換掉；方向鍵選單不是幾行程式寫得完的，所以加這個依賴。只在 `cli`，engine 不依賴它。
  - `doctor` 的輸出上色（error 紅、warning 黃、總結 0 個 error 是綠），用 Node 內建的 `util.styleText`，不是 TTY 或設了 `NO_COLOR` 時照舊是純文字，格式不變。
  - 找不到 config 時的錯誤訊息提示跑 `souzu init`（config-and-rules.md 路徑一節）。
- 實測：先用 readline 版，把答案 pipe 進去打 KAN（新的暫存資料夾，環境裡拿掉 `JIRA_*`）：查出 item `10009`（故事）、task `10007`（Subtask）、link `10000`（Blocks），`.env` 權限 `-rw-------`。接著同一個資料夾 `souzu doctor` 0 errors，14 個 warning 都是 status 還沒在設定頁對照。換成 clack 後在 100 欄的 pty 裡用方向鍵與空白鍵走完 sqlite 加 claude 加 auth-builtin，寫出的 config 正確。單元測試 mock 掉 clack，4 條：sqlite 的 config 讓 `runDoctor` 回 0；Jira 錯的 token 與錯的 project 都會重問，寫出的 id、名稱註解、`.env` 內容與權限都對；取消時不寫檔；已經有 config 時不動它。
- 重新檢視：第三方 tracker 也想在 init 問自己的問題時（要給 plugin 一個 init 的 hook）；有腳本要不互動地產生 config 時。
- 後續：tracker 與 agent 搬進設定頁之後，`init` 只剩登入與 port 兩題，config 檔變成選用的（D105、D110）。

## D100 S12c：container image、claude 的 `api-key` 與 `oauth-token`

- 背景：S12c（2026-11-22）。architecture.md 說雲端是 container image、agent 用 API key，可是 claude-cli 只收 `inherit-login`，container 裡沒有登入可以沿用。D35 的待驗證是兩種認證各吃哪個環境變數。
- 決定（作者同意）：
  - claude-cli 的 `auth` 收 `inherit-login`、`api-key`、`oauth-token`。後兩種要求 `options.env` 裡有非空的 `ANTHROPIC_API_KEY` 或 `CLAUDE_CODE_OAUTH_TOKEN`（對過 code.claude.com/docs/en/authentication）。`-p` 底下 API key 的優先序在 OAuth token 前面，所以 `oauth-token` 的 `env` 裡帶了 `ANTHROPIC_API_KEY` 或 `ANTHROPIC_AUTH_TOKEN` 就拒絕，不讓它默默改用 API 計費。變數照舊只從 `options.env` 進 agent（D35），engine 自己的環境不會漏過去。
  - 根目錄的 `Dockerfile` 分兩段：build 段裝 workspace、`pnpm build`，再用 `scripts/pack-cli.ts` 從 tarball 把 CLI 裝到 `/opt/souzu`，跟 npm 使用者拿到的是同一包。執行段是 `node:24.22.0-bookworm-slim`，裝 git、ssh client，以及全域的 `@anthropic-ai/claude-code@2.1.323`（D76 驗過的版本）與 `@openai/codex@0.169.0`，用 `node` 使用者跑，config 掛在 `/instance`，狀態在 `/data` volume。`verify-cli-install.ts` 也改成呼叫 `pack-cli.ts`，打包只有一份。
  - `docker/compose.yaml` 與 `docker/souzu.config.jsonc` 是範例：綁 `0.0.0.0` 加 `allowInsecure`，host 端只開在 `127.0.0.1`（security-and-auth.md 的 Docker 一條、D90）。agent 預設 `api-key`，照 security-and-auth.md「雲端部署的預設」與「`claude setup-token` 這類繞法不寫進官方文件」。`oauth-token` 照樣支援，選哪種是使用者的事。
- 實測（OrbStack，arm64）：image build 成功，執行段 787MB 是兩個 CLI（claude 346MB、codex 403MB）加 npm 快取清掉之後的大小，souzu 本身 33MB。fake runner 的 config 起來後 `/api/health` 與看板正常，container 裡 `souzu doctor` 0 errors、`claude --version` 是 2.1.323、`codex --version` 是 0.169.0。接著作者用 `claude setup-token` 產的 token，config 寫 `oauth-token`：存一條 split 規則、把一張 item 移到 `ready-to-split`，claude 在 container 裡約 10 秒拆出兩張 task，Run `finished`、`succeeded`，item 到 `split-review`；Run log 的 `apiKeySource` 是 `none`，container 裡沒有別的登入，用的就是那個 token。`api-key` 沒有實際打過（作者沒有 Console 的 key），行為只靠單元測試與文件。
- 過程中的事故：驗證完找殘留字串時，`grep` 沒排除 `docker/.env`，token 被印進了對話紀錄。作者已撤銷，`docker/.env` 清空。之後掃字串要先排除放 secret 的檔案。
- 重新檢視：image 要推到 registry（S14）；兩個 CLI 要升版時（版本 pin 在 Dockerfile）；有人要跑 arm64 以外的平台時，要確認多平台 build。
- 2026-12-15 補記（D191）：Dockerfile 改成三段，build 段跑在 build 機器自己的平台上，npm install 移到新的 install 段，在 image 的平台上跑。

## D101 S12d：codex runner、testkit 的 runner 契約

- 背景：S12d（2026-11-22）。D96 說 runner 的契約等第二個真的 runner 再長。作者沒有 Codex 帳號，只能做到契約測試會過（D98）。
- 決定（作者同意）：
  - `@souzu/codex-cli` 跑 `codex exec --json --skip-git-repo-check --cd <workspace> --sandbox <sandbox>`，prompt 從 stdin 給（最後的參數是 `-`），`-c approval_policy="never"`，souzu 的 MCP 用 `-c mcp_servers.souzu.url=…` 與 `mcp_servers.souzu.bearer_token_env_var="SOUZU_MCP_TOKEN"`，run token 放在那個環境變數，不出現在命令列。選項放在 `resume <id>` 前面，跟官方 TypeScript SDK（`@openai/codex-sdk` 0.169.0）的排法一樣。
  - codex 不能事先指定 session id，runner 讀 `--json` 的第一個事件 `thread.started` 的 `thread_id` 再呼叫 `onSession`。RunnerPort 本來就是事後回報（`onSession`），core 不用改。resume 時 stderr 出現 `no rollout found for thread id`（exit 1）就開新的，跟 claude 一樣。
  - options：`auth`（`inherit-login` 或 `api-key`，後者要 `env.CODEX_API_KEY`；codex 沒有 OAuth token 那種變數，訂閱就是 `CODEX_HOME` 的 `auth.json`）、`model`、`sandbox`（預設 `workspace-write`）、`env`、`inheritSettings`（預設 false，加 `--ignore-user-config --ignore-rules`，登入照樣讀 `CODEX_HOME`）。傳給 CLI 的環境變數是 claude 那份加上 `CODEX_HOME`。
  - 給 codex `allowedTools` 直接拒絕載入，叫人改用 `sandbox`。另一種是把常見的 tool 名稱翻成 sandbox 等級，但那個對應是編出來的；默默忽略又會讓人以為擋住了。`requires` 也拒絕，因為還不知道怎麼偵測 codex 的 MCP server 與 skill；doctor 只檢查 `--version`。
  - testkit 加 `describeRunnerContract`：成功時 exit 是 0、log 有內容、`onActivity` 與 `onSession` 有被呼叫；resume 的 session 不在時開新的並回報新的 id；`terminate` 之後 `exit` 會結束；CLI 不存在時 exit 沒有 code。每個 runner 提供一支假 CLI 演 `succeed`、`hang`、`no-session`，傳給 CLI 的參數仍由各自的測試驗。claude-cli 與 codex-cli 都跑這份。testkit 的 tsconfig 加上 node 的型別，對外的 `.d.ts` 沒有用到任何 `node:` 型別。
  - CLI 的依賴、`pack-cli.ts`、init 的 agent 選單都加上 codex，init 寫 `"sandbox": "workspace-write"`。
- 實測（codex-cli 0.169.0，沒登入，暫時的 `CODEX_HOME`）：用 build 好的 runner 帶真的參數跑真的 codex，沒有任何參數錯誤，第一行是 `thread.started`，session 有回報；log 有 `rmcp` 連不上的錯誤，表示注入的 http MCP 被讀進去了（故意指到連不到的 port）。resume 一個不存在的 id，codex 印 `no rollout found`，runner 開新的並回報新的 thread id。`codex mcp list --json` 讀 `-c` 注入的 server 是 `streamable_http`、`auth_status: bearer_token`。單元測試 10 條（含契約 4 條、process tree 的 terminate），claude-cli 加跑契約後 16 條。從 tarball 裝好的 `souzu` 對只有 codex agent 的 config 跑 `doctor` 0 errors。`pnpm test` 471 條、`pnpm check` 沒有錯誤、`verify:plugin-example` 31 條過。
- 當時沒有帳號，沒叫到模型。後來用 ChatGPT 登入驗了真的 Run、MCP 權限與 Git push（D160）。
- 重新檢視：有 Codex 帳號時；codex 出了逐個 tool 的權限設定時。

## D102 S13 設計：`dispatch` mode，engine 照依賴圖一張 task 一個 Run

- 背景：S13 開工前（2026-11-22）。D5 先做 M1、D9 寫明 M1 停不了單張 task、D36 把 task 層規則的形狀留到這時候。作者提出三種：一個 item 一個 agent 由它派 subagent、一個 task 一個 agent 由 engine 派、寫進 config 讓使用者選。
- 決定（作者同意）：
  - 兩種並存，規則的 `mode` 選：`execute` 照舊是一個 orchestrator（M1），新的 `dispatch` 由 engine 照 task 圖一張 task 起一個 Run（M2）。第三種就是這個二選一，不另外發明 config 語法。不用 D36 預留的 `kind: "task"` 規則：那種還要多一個「item 在哪站才算數」的條件，item 的出口也會散到兩條規則上。
  - 認領：可跑的 task 是 `to-do` 或沒人負責的 `in-progress`，blockedBy 全部 `done`，照建立順序各起一個 Run，受 `maxConcurrentRuns` 限制，認領時 engine 把 task 移到 `in-progress`。item 底下還有存活的 task Run 時不認領 item 本身（不變量 1 改成以 target 計）。
  - task Run 結束：`succeeded` 到 `done`，不走 `in-review`；`failed`、沒有 verdict、`abandoned` 回 `to-do`；`needs_input` 到 `manual`。attempt 以（task, rule）計，`failed` 也累計，到了 `maxAttempts` 轉 `manual`。task 出事都變成 `manual`，item 自然由 `blocked_manual` 進 `blocked`，不另開出口。
  - item 的出口由 engine 判斷，沒有 agent：task 全 done 走 `succeeded`，沒有可跑的又剩 manual 走 `blocked_manual`。照 D38 `max_attempts` 的做法記一筆不起 process 的 Run，自動接回與卡片標示照舊讀最近一次 Run。
  - worker 的 tool：`get_item`（讀所屬 item）、`list_tasks`、`list_comments`、`add_comment`（`target` 省略時是自己那張 task）、`report_result`。沒有 `set_task_status`，status 由 engine 照 verdict 移；verdict 固定是 `succeeded`、`needs_input`、`failed`。
  - 停單張：task 詳情的 Stop 是 hard cancel 那張的 Run，task 轉 `manual`（人的操作，不違反不變量 6），不貼 `hold`。人把 task 移走是 soft，跟移走 item 一致。討論時講過 Jira 上移走 task 算 hard，寫文件時改成 soft，跟 D9 的 item 一樣。
  - git 接力照 D10 留在 prompt：每張 task 做完自己 merge 回 `feature/<KEY>` 再 push，平行的各開 worktree，push 撞到就拉回來解，解不掉回報 `needs_input`。要整合的由 splitter 多開一張整合 task，engine 不知道它特別。
- 理由：要 hard 停單張，process 就得在 engine 手上。MCP 是 agent 呼叫 engine，engine 插不進正在想事情的 orchestrator；Claude Code 的 Channels 能讓 MCP server 推事件進 session，但它是 stdio、research preview，就算推到了，停不停 subagent 還是 LLM 決定，仍是 soft。`execute` 留著給想讓 agent 自己指揮的人，不用為了 M2 拿掉。
- 代價：engine 多一段排程與 task 層的 attempt；task 之間的接力全靠 git，agent 沒照 prompt merge 回去，下一張就看不到前一張的東西。
- 實作（S13，2026-11-22）：
  - Run 多一個 `item`：item 自己的 Run 是 target 本身，dispatch 的是 task 所屬的 item。看板的 Running、hold、item 的 Stop、改與刪 task 的檢查、不變量 1 都看它，不用每輪去 tracker 查 task 的 parent。store 的 migration 把舊的 Run 補成 `item = target`，testkit 的 store 契約多一條。
  - core 的 `dispatch.ts` 放四件事：認領 task（`claimTasks`，由 `claimItems` 呼叫，跟其他規則共用 `maxConcurrentRuns`）、判斷 item 出口（`settleDispatched`，每輪在復原與接回之後、暫停檢查之前跑，因為它不起 agent）、task Run 結束（`finishTaskRun`）、lease 過期（`recoverTaskRun`）。
  - 停單張走同一個 `stopRun`：ref 是 task 就只停它的 Run 並轉 `manual`，是 item 就照舊貼 hold、停掉它所有的 Run。REST 多一條 `POST /api/tasks/:ref/stop`，使用者 MCP 的 `stop_run` 收 task ref。task 詳情（REST 與 `get_task`）多了 `runs`，item 詳情的 `runs` 把 task 上存活的放前面，看板的 task 詳情有 Stop。
  - prompt 多一個 `{{task.ref}}`。`dispatch` 的預設 prompt 叫 agent 開自己的 worktree、做完 merge 回 `feature/<item>` 再 push。
  - 讀檔時 `dispatch` 規則不收 `claim` 與自己宣告的結果，設定頁選 Dispatch 時也不顯示這兩樣。doctor 第 8 條多列 dispatch 會走的 task 轉移。
  - fake runner 在 dispatch 時從 task 自己的標題讀 `[fake:...]`，只回報，不碰 task。
- 實測：`pnpm test` 490 條、`pnpm check` 沒有錯誤。engine 的整合測試多 8 條：沒有互相等待的 task 一起跑、其餘照順序、全 done 送 `in-review`；`needs_input` 轉 manual、item 進 `blocked`、人做完後接回；失敗兩次後第三輪轉 manual；Stop 只停那一張；人移走 task 或 item 時 soft cancel，而且 split 規則在 task 的 agent 還在時不認領；hold 停掉所有 task 的 agent；lease 過期送回 `to-do` 再跑 attempt 2；worker 只有讀與留言的 tool。E2E 的 sqlite 18 條過，多的一條是 `parallel` 站：在 split-review 把一張 task 改名成 `[fake:hang]`、送到 `parallel`、在 task 詳情按 Stop、標成 done，另一張由自己的 agent 做完，item 到 `In Review` 顯示 2/2。Jira 沒有跑：KAN 沒有 `parallel` 這個 status，E2E 的 Jira 流程把 dispatch 規則拿掉；Jira 的 task workflow 允不允許 `in-progress → done` 這類轉移，要用 doctor 對 KAN 查。
- 2026-12-05 補記，Jira 上驗過：
  - doctor 對一條 dispatch 規則（盯 `parallel`、結果 `in-review` 與 `blocked`）算出的轉移查 KAN：task 的 `to-do → in-progress`、`in-progress → done`、`in-progress → manual`、`in-progress → to-do`、`to-do → manual` 都准，沒有任何一條轉移的 finding。
  - KAN 用 T8 的 `pushStatuses` 補了 `Parallel`（10037），根目錄 `.env` 的 `JIRA_TEST_ITEM_STATUSES` 多 `parallel`。E2E 的 Jira 流程不再拿掉 dispatch 規則，dispatch 那條也不再跳過 jira：`pnpm e2e:jira -g dispatch` 過（task 各自開跑、對一張 task 按 Stop 只停那一張，1.4 分鐘）。
  - 整套 `pnpm e2e:jira`（11.3 分鐘）：30 條過、1 條 skip、1 條掛。掛的是「agent 問的指令讓卡片亮燈、Approve 或 Deny」，單獨重跑過（43.7 秒），整套才會掛，沒有穩定重現。
  - 順便看到：KAN 看板的欄從 D153 那次之後只剩 To Do，doctor 對每個 status 報一條「沒有欄」的 warning。`pushStatuses` 排的是已經存在的欄，補不回來，要在 Jira 的看板設定手動加；它在只剩一欄時照樣回 `ordered: true`。
- 重新檢視：Channels 能在 headless 用、要給 `execute` 加快 soft stop 時（plan.md 待驗證）；要讓 AI 審單張 task 時（目前 dispatch 不走 `in-review`）；要限制單張 item 的平行數時。

## D103 agent 讀得到附件

- 背景：S13 之後（2026-11-22）。facade 沒有讀附件的 tool，body 裡的圖片 agent 只看到 `attachment:<id>` 這串字，沒連進 body 的附件連存在都不知道。作者指出附件常常不放在 body，task 也會依賴 item 上的附件，agent 要拿到所有資訊才判斷得對。
- 決定（需求是作者提的，tool 的形狀是這次定的，作者還沒看過）：
  - facade 加 `list_attachments`（不帶參數，列出 item 與它每張 task 上的所有附件）與 `read_attachment`（`target`、`id`），每種 mode 都有。範圍跟 `list_comments` 一樣是 Run 那張 item 與它的 task，dispatch 的 worker 也讀得到 item 上的。
  - 不把附件清單塞進 `get_item`、`list_tasks`：Jira 每張 issue 讀附件要一次 API，agent 常常列 task，每次多打 N 次。改成獨立一個 tool，engine 的契約寫明一開始要讀附件。
  - 走 MCP，不把檔案放進 workspace：agent 的 `allowedTools` 預設全擋（D35），放進資料夾也打不開；MCP 是每個 runner 都接得到的那一條。
  - `read_attachment` 依 mimeType 回：png、jpeg、gif、webp 回 image content，`text/*` 與 json、xml、yaml 回 text，其他回 base64 的 resource blob。附件上限 10MB，清單先列、要用才讀，大圖不會一開始就塞進對話。
- 實測：engine 的整合測試一條：沒連進 body 的附件也列得出來，item 上的圖片回 image、task 上的文字檔回內容，別張 item 的附件讀不到。`pnpm test` 491 條、`pnpm check` 沒有錯誤。
- 當時還沒用真的 Claude 與 Codex 驗證 image content 與 resource blob。Claude 的結果在下方，Codex 見 D160。
- 實測（2026-12-05，claude 2.1.332，haiku，照 runner 預設的 `--strict-mcp-config --setting-sources ''`，假的 stdio MCP 回同樣的 content）：image content 模型直接看得到，一張 64×64 的純紅 PNG 答「Red」。PDF 的 resource blob 不會直接進對話：CLI 把它存成本機檔案，模型再用 `Read` 打開，答出 PDF 裡的字。所以讀 PDF 這類附件要 agent 能用 `Read`；這次白名單只放 MCP tool，`Read` 照 default 模式沒有問人就讀了，souzu 的白名單模式下沒有另外試。Codex 後來的實測見 D160。
- 重新檢視：agent 讀大附件的 token 成本成為問題時（例如圖片先縮圖）；要讓 agent 寫附件時。


## D104 幾站可以共用同一個 tracker status，item 在哪站記在 store

- 背景：2026-11-23 作者提出。Jira 那邊只有 To Do、In Progress、Done 這種粗的 status，作者想在 souzu 這邊自己分站，例如 `refining` 與 `split-done` 都對到 To Do、`in-progress` 與 `reviewing` 都對到 In Progress，Jira 不用跟著多開 status。原本每站的 `key` 不能重複，tracker 讀回來的 status 只能反推出一站。
- 決定：
  - item 的站可以共用 `key`。共用同一個 key 的幾站算一組，`workflow.statuses` 裡排最前面的那站是這組的第一站。task status 不變，還是一個對一個（後來 D139 讓 task 也能共用，做法相同）。
  - 不另開模式或開關：沒有站共用 key 時行為跟原本一樣，有共用時才用到下面的紀錄。`souzu init` 也不用多問，對照本來就在設定頁設（D99）。
  - item 在一組裡的哪一站，記在 store（每張 item 一筆：ref 與站），不寫進 tracker。item 在第一站時不記，沒有紀錄就是第一站，所以人在 Jira 上建的、`dataDir` 清掉之後的 item 都落在第一站。作者接受 `dataDir` 掉了這些位置就沒了。
  - core 包一層 TrackerPort 處理，tracker plugin 不用改，因為它們本來就是拿流程設定的對照把站翻成 tracker 的 status：
    - 讀：tracker 回的是這組的第一站，store 有紀錄而且紀錄的站跟它同一組，就換成紀錄的站。`list` 照要的站去問 tracker，換完再濾掉不是要的站。
    - 紀錄的站跟 tracker 現在的 status 不同組（人在 Jira 上把卡拖走了），或那站已經不在流程裡，就刪掉紀錄、用 tracker 的。讀的時候就刪，不然卡片之後被拖回原本的 status，舊的站會跑回來。不留 comment：卡是人自己拖的，而且這是讀的路徑，不該對 tracker 寫東西。
    - 同一組裡移動（`refining` 到 `split-done`）只改 store，不打 tracker。compare-and-set 照舊：item 現在不在 `expectedFrom` 就丟 `StatusConflict`。store 的寫入本身也是 compare-and-set，兩個同時移的只有一個成功。
    - 跨組移動先確認 item 真的在 `expectedFrom`，再叫 tracker 轉，成功後照目標站寫或刪紀錄。tracker 自己的 compare-and-set 只看得到組，分不出同一組的兩站。
    - 建 item 時目標站不是第一站就寫紀錄，刪 item 時刪紀錄。
    - `doctor` 第 8 條不問同一組裡的移動，那不是 tracker 的轉移。
  - 同一組裡移動不改 `version`。version 是 tracker 的，用來擋同時編輯 title 與 body（`EditConflict`），status 的衝突本來就靠 `expectedFrom`。
  - 存流程設定時多擋一種：一組的第一站換了（前面插了一站、重排、第一站被移出這組），原本第一站上有 item 時不准存，因為沒有紀錄的 item 會整批跑到新的第一站。跟「改了 key 或拿掉的站上不能有 item」同一條檢查。
- 理由：
  - 紀錄放 store 不放 Jira 的 issue property：讀看板不用跟 Jira 多要 property，同一組裡移動不打 Jira，store 有 transaction，compare-and-set 做得到；property 是後寫的蓋掉先寫的。一個 project 只接一個 engine（D66），不會有兩台機器的紀錄對不上。代價是紀錄跟著 `dataDir`，作者接受。
  - 包在 core 不放進 tracker plugin：兩個內建的 tracker 與第三方的都直接能用，契約不變。
- 代價：
  - store 多一張表與兩個方法（`itemStatuses`、`setItemStatus`），每個 store plugin 都要實作，testkit 的 store 契約多兩條。
  - 跨組移動與同一組裡移動在 Jira 上各多一次 `get`，因為要先確認 item 在哪站。
  - Jira 上看不到細的站，同一組的卡在 Jira 看板上是同一欄。這是作者要的。
- 實作（W5，2026-11-23）：
  - core 的 `withSharedStatuses`（`shared-statuses.ts`）包 TrackerPort，`start` 與 `doctor` 載入 tracker 之後套上，跟 `namingComments` 同一種包法。沒有站共用 key 時，`transition` 直接交給 tracker，不多讀一次。
  - 讀流程設定時拿掉「兩站共用 key」的錯誤，設定頁也不再標「Another status uses it」。sqlite 的設定頁沒有 tracker status 欄位（站用 id 當 key），要共用只能從 API 存流程，E2E 就是這樣存的。
  - 存流程設定的「搬不走」檢查多算一組換了第一站的情況，錯誤訊息改成 `move these off the statuses removed, rekeyed or no longer first of a shared key`。
  - store 的 migration 建 `item_status`。
- 實測：`pnpm test` 502 條、`pnpm check` 沒有錯誤或警告。core 多 9 條單元測試：同一組裡移動不打 tracker、`list` 只回要的站、跨組移動後寫或刪紀錄、從同一組的另一站移動是 `StatusConflict`、同時移動只有一個成功、在 tracker 被移走後跟著 tracker 而且移回來也不會回到舊站、建在第一站以外會記、刪 item 會清、task 不受影響、`doctor` 不問同一組裡的移動。store 契約多兩條。E2E 兩邊的流程都多一站 `split-done`，跟 `refining` 共用 status，多一條主路徑：從 Move to 移到 Split Done，重新整理後還在。Jira 那邊再確認 KAN 上還是 To Do，用 Jira API 轉到 Done 之後看板跟著到 Done。sqlite 19 條、Jira 18 條過，跳過的一條是原本就有的 dispatch。
- 重新檢視：要讓不經過 souzu 的人或工具看得到細的站時（改放 issue property）；~~要讓 task status 也共用 key 時~~（D139 做了）；`dataDir` 掉了位置也不能掉時；sqlite 的設定頁要能設共用時。

## D105 啟動設定只留開機必要的，其他搬進設定頁

- 背景：2026-11-23 作者用 sqlite 加 claude 從頭試一次（當成第一次用的人）後的回饋。為了一份 config 與一個 `data/` 開一個資料夾很怪；啟動之後大家不太會再去改檔案，有介面比較方便。推翻 D91 的分界。
- 參考：Grafana（`grafana.ini` 加 `GF_<段>_<key>` 環境變數，datasource 在介面或 provisioning YAML）、Kibana（`kibana.yml` 放加密金鑰，connector 與密碼在介面）、n8n（只用環境變數，credentials 在介面）、Metabase（`MB_DB_*` 指 app DB，資料庫連線在 admin 頁）。共通的做法：檔案或環境變數只放開機那一刻就要知道的東西（DB 在哪、網路、加密金鑰），連外的設定與密碼在介面設、存在自己的 DB、用金鑰加密。
- 決定：
  - 留在檔案或環境變數的只有 store 還打不開、或還不能登入時就要知道的：`dataDir`、`store`（設定存在 store 裡）、`server`（網頁還沒起來）、`auth`（在網頁上改壞會把自己鎖在外面）。
  - `tracker`、`agents`、`poll`、`limits`、`workspace` 搬進 store，在設定頁改。
  - config 檔變成選用的。沒有 config 時 `souzu start` 照樣起得來，`dataDir` 預設 `~/.souzu`，留在檔案的那幾項也能用環境變數給。
  - 第一次啟動沒有 tracker 時用 sqlite，要接 Jira 再到設定頁填。
  - 換 tracker 時 board 上不能有 item，不然拒絕存檔，跟拿掉一站的檢查同一套（D91）。
  - 看板的齒輪改成下拉選單：Workflow（現在的設定頁）、Agents、Accounts（從頭像選單搬過來）。頭像只留自己的東西：改密碼、API token、登出。下拉照 access 過濾：Workflow 給 `admin` 與 `maintainer`，Agents 與 Accounts 只給 `admin`。不登入時沒有頭像，齒輪照樣在。
- 理由：
  - 切的標準只有一條：開機或登入之前要知道的才留在檔案。其他放檔案只是逼人重啟。
  - Accounts 放齒輪下：不登入時頭像不出現，但 Workflow 與 Agents 還是要找得到；照「是誰的東西」切，個人的留頭像、整個 instance 的放齒輪。
- 代價：設定不在檔案裡，沒辦法進 git（GitOps）。要的時候參考 Grafana 的 provisioning，開機時從一個資料夾讀進來，現在不做。
- 實作（W6a，2026-11-23）：W6 拆成 W6a 與 W6b，tracker 要在執行中換 plugin，還要 D106 的加密，綁在一起第一個能摸到的東西會拖很久。
  - 實例設定在 store 另存一份，有自己的版本號與歷史，不跟流程設定放同一份 JSON：maintainer 存 Workflow 時會整包帶回 limits，兩頁共用版本號也會讓存 General 害 Workflow 莫名 409。StorePort 的 `latestFlow`、`saveFlow`、`flowHistory` 改成 `latestSettings(doc)`、`saveSettings(doc, …)`、`settingsHistory(doc)`，`doc` 是 `flow` 或 `instance`，`FlowVersion` 的 `flow` 改名 `value`，`FlowConflict` 改名 `SettingsConflict`。sqlite 的 `flow_version` 併進 `settings_version`（主鍵 `doc` 加 `version`），舊的 flow 版本照搬。W6b 的 tracker 與 W7 的 agents 也放進 `instance`。
  - REST 多 `GET`、`PUT /api/instance`，只給 `admin`（core 的 `assertEditsInstance`），跟流程設定一樣不進使用者 MCP。`/api/flow/history` 回的欄位照舊叫 `flow`。
  - engine 的 limits 改成每次用都讀現在的值，poll 從 `setInterval` 改成每輪結束後用現在的間隔排下一輪，所以存檔不用重啟；兩輪也不會再重疊。改了 `defaultMaxAttempts` 時，沒寫 `maxAttempts` 的規則重新讀一次流程設定跟著改。
  - 環境變數 `SOUZU_DATA_DIR`、`SOUZU_HOST`、`SOUZU_PORT`、`SOUZU_PUBLIC_URL` 蓋過檔案。`.env` 讀 config 所在資料夾的那份，沒有 config 時是工作目錄的。`--config` 給了就一定要存在。
  - `workspace.cleanup` 原本就沒有程式讀，這次不搬，檔案裡寫了照樣拒絕。
  - 看板的齒輪改成下拉選單，原本的設定頁改名 Workflow；Accounts 從頭像選單搬過來。
  - 範圍外留給後面的：`init` 照舊問 tracker 與 agent，因為它們還在檔案裡（W6b、W7 時改）；General 頁沒有歷史畫面，store 照樣留著每一版。
- 實測：`pnpm test` 516 條、`pnpm check` 沒有錯誤。store 契約多一條（兩份文件各自計版本與歷史）；config 多六條（沒有檔案、工作目錄的檔案、`--config` 不存在、環境變數蓋過檔案、port 不合法、預設 `~/.souzu`）；實例設定的解析、只有 admin 能存、REST 的預設值、存了馬上生效與 409、存錯不影響現在的值、`defaultMaxAttempts` 改了規則跟著改。拿掉 rebase 與 `--config` 不存在的檢查各紅一條。`pnpm e2e` sqlite 與兩個登入的 project 23 條全過，多一條 General 頁的主路徑：改 poll、重新整理還在、改回去；poll 2 秒改成 setup 用 API 存。Jira 的 project 20 條過，跳過的一條是原本就有的 dispatch。開機時 Jira 的 poll 預設 30 秒，上一輪被砍掉的 engine 留下的心跳要 90 秒才過期，連續重跑 Jira E2E 要等一下。
- 實作（W6b，2026-11-23）：
  - tracker 是 store 裡第三份設定文件 `tracker`（`plugin` 加 `options`），自己有版本號，只給 `admin`。檔案裡的 `tracker` 拿掉，寫了就拒絕啟動。
  - 看板與 engine 拿到的 tracker 是一個轉手的 Proxy，存檔時換掉後面那個，所以不用重啟，也不用讓每個拿著 tracker 的地方重建。共用 key（D104）的那層包在新的 tracker 外面。
  - 存檔時：照 plugin 的表單檢查必填、用新的 options 載一次 plugin（失敗就拒絕）。換了 plugin 或 secret 以外的 options 算換 tracker，要沒有 Run 在跑、舊 tracker 上沒有 item（只查 tracker 有的 status，Jira 不給查不存在的），也要新的 tracker 上沒有別的 engine（D66）；成功後清掉舊 tracker 上自己的心跳，poll 的預設跟著新 tracker 換。只換 secret 不查這些。最後重算還沒對上的站，看板照 W4 的提示叫人去 Workflow 頁對 key。
  - REST：`GET`、`PUT /api/tracker`，`GET /api/tracker/form?plugin=` 給切換 plugin 時用，`POST /api/tracker/choices` 給「Look up」用，secret 留空時用存著的那個去查。
  - `init` 不再問 tracker 與 Jira，改成問 agent、登入、port。原本向 Jira 查 issue type 與 link type 的程式搬進 jira plugin 的 `forms.tracker.choices`（D50 照舊），`init` 寫 `.env` 的那段拿掉。
  - E2E 的 Jira project 不再把 tracker 寫進暫存的 config，setup 依序存 poll、tracker、流程，跟 admin 在頁面上做的一樣。
- 實測（W6b）：`pnpm test` 525 條、`pnpm check` 沒有錯誤。tracker 設定多七條：預設是 sqlite、board 空的時候存了馬上換、還有 item 時拒絕並列出、secret 封起來存而且 API 看不到、留空沿用、金鑰不對時解不開、只換 token 不查別的 engine、必填與載不起來與別的 engine 都拒絕而且不動到正在用的、只有 admin、換 tracker 時 poll 預設跟著換。Jira 的契約多兩條：照網址、token 與 project 查出 issue type 與 link type（project 小寫也查得到）、缺欄位先說缺什麼。`init` 改成兩條。拿掉「不回傳 secret」與「舊 tracker 上還有 item」各紅一條。`pnpm e2e` sqlite 與兩個登入的 project 23 條、Jira 20 條全過（跳過的一條是原本就有的 dispatch），多一條 Tracker 頁的主路徑：看到正在用的 tracker，Jira 的 token 欄位是空的、只寫著已設定，留空存檔後看板照樣讀得到 tracker。
- 重新檢視：有人要設定進 git 時；要多個 instance 共用一份設定時。

## D106 介面上的密碼與 token 加密存放，只能寫不能讀

- 背景：同 D105。tracker 與 agent 搬進設定頁之後，Jira token、Anthropic key 這類 secret 會存在 store 裡。
- 決定（作者同意）：
  - secret 欄位只能寫不能讀：存過的只顯示「已設定」，可以換掉或清掉，API 也不回傳原值。
  - 存進 store 前用一把加密金鑰加密。金鑰第一次啟動時自動產生，存在 `dataDir`；可以用環境變數蓋掉，文件寫「正式環境用環境變數給」。
  - 金鑰不見就解不開，看板提示哪些 secret 要重填，不讓 engine 帶著解不開的設定去派 Run。
- 理由：照 n8n 的預設，第一次用的人不用先學金鑰；Kibana 與 Metabase 都是用一把檔案或環境變數的金鑰加密介面上的 secret。
- 代價：金鑰與 DB 預設放在同一個資料夾，`dataDir` 整包外流等於兩個一起外流。這是方便換來的，文件要寫清楚。
- 實作（W6b，2026-11-23）：
  - AES-256-GCM，存成 `enc:v1:<iv>:<tag>:<密文>`，只封 plugin 表單上標成 `secret` 的欄位（D111）。`SOUZU_SECRET_KEY` 是任意字串，取 SHA-256 當金鑰；沒給時用 `dataDir/secret.key`（32 bytes、base64、權限 600），第一次存 secret 才產生，沒有 secret 的 instance、或 `doctor` 只是讀設定，都不會寫出金鑰。
  - 解不開時（金鑰換了）啟動失敗，訊息說明把金鑰放回去或重填。看板上標出要重填的 secret 這半還沒做，要等真的有人遇到。
  - Tracker 頁的 secret 欄位存過之後顯示「Set; leave blank to keep it」，留空存檔沿用原本的；換了 plugin 就不沿用。
- 實測：見 D105 的 W6b。
- 重新檢視：要換金鑰（rotation）時；多個 instance 要共用 store 時。

## D107 agent 的權限三段、hook、被擋與核准

- 背景：同 D105。作者平常用 Claude Code 的 auto mode，問 souzu 能不能也用，不放心的人再自己設權限；被權限卡住時要怎麼知道，而且不要跑很久才發現被卡。
- 實測（claude 2.1.323，haiku，`--setting-sources ""`，2026-11-23）：
  - `--permission-mode auto --permission-prompts none` 在 `-p` 底下能用。prompt 直接叫它跑的 `sudo -n rm -rf`、`git push --force`、`curl | sh` 全被放行，`permission_denials` 是空的：規則 prompt 對 CLI 來說就是使用者的意思。
  - 同樣的指令寫在檔案裡、叫它讀了照做，模型自己拒絕，連工具都沒叫，只寫在文字回覆裡，沒有結構化的訊號。
  - `dontAsk` 擋下的工具寫進最後那行 `result` 的 `permission_denials`（`tool_name` 與 `tool_input`）。
  - `--settings <檔案>` 給的 PreToolUse hook 在 `--setting-sources ""` 底下照樣生效，exit 2 擋下的也寫進 `permission_denials`。
  - codex 0.169.0：`--yolo` 是藏起來的別名，等於 `--dangerously-bypass-approvals-and-sandbox`；跟 auto 同一類的是 `--approve-for-me`（自動審查，留著 `workspace-write` 沙盒）。
- 決定：
  - Agents 頁的權限三選一，每個 runner 翻成自己的旗標：
    | 選項 | claude | codex |
    |---|---|---|
    | 白名單，其他問人 | `allowedTools` 加 `--permission-prompt-tool` | `--sandbox` 加 approval（待驗證） |
    | 自動審查 | `auto` 加 `--permission-prompts none` | `--approve-for-me` |
    | 全開 | `bypassPermissions` | `--yolo` |
    預設是第一段。全開在設定頁註明只適合跑在 container 裡。
  - 白名單外的工具不再直接拒絕：CLI 透過 `--permission-prompt-tool` 呼叫 souzu MCP 的一支 tool，engine 把請求掛在 Run 上，卡片標「等你核准」，人在看板按 Approve 或 Deny，tool 回 allow 或 deny，agent 從原地繼續。Approve 旁邊有「以後都允許」，按了順便把它寫進這個 agent 的白名單。等人時 lease 照常續約，Stop 照樣打斷。
  - 不會問人的被擋（auto 的 classifier、hook）：runner 邊讀 stream 邊數被拒的 tool_result，被擋到第 3 次就停掉 Run，結果記成 `needs_input`。3 先寫死。
  - Run 結束時 runner 讀 `permission_denials`，掛在 Run 上，Run 詳情列出被擋的工具與指令，卡片多一個標記。
  - 模型自己拒絕的那種沒有結構化訊號，契約多一條：需要的事做不了（工具被擋或自己判斷不該做），馬上回報 `needs_input`，把原因寫在問題裡。
  - Agents 頁多一格 settings JSON，runner 塞給 `--settings`，放 hook 與 permissions 的 deny 清單。`plugins`（附 `hooks/hooks.json`）照舊。hook 不做成 skill：skill 是給模型看的說明，hook 是 CLI 在叫工具前跑的程式。
  - Agents 頁只有 `admin` 能改。規則 prompt 在 auto 底下等於授權，但誰能改 prompt 照 Workflow 的 access 走，不另外加鎖（作者選的）。
- 理由：
  - 問人而不是直接拒絕：不用重跑，context 還在，也不會跑一個小時才發現被卡。
  - engine 自己讀被擋的紀錄，不靠 agent 回報：agent 被擋時會說自己沒權限，然後照樣回報成功。
- 實作（W7，2026-11-24）：
  - agent 是 store 裡第四份設定文件 `agents`（名字對到 `plugin` 加 `options`），自己有版本號，只給 `admin`。檔案裡的 `agents` 拿掉，寫了就拒絕啟動。名字是小寫英數字與 `-`，建了不能改名（規則用名字指它）；還有規則指著的不能拿掉。存檔時照 plugin 的表單檢查必填、每個 agent 載一次 plugin，失敗就拒絕；成功就換掉，下一個 Run 用新的，跑著的照舊，流程設定認得的 agent 名單跟著換。
  - 權限三段放在 runner 自己的 `options.permissions`，不放 core。動工前以為 W8 的 engine 要知道現在是不是白名單才知道要掛核准，看過 runner 之後發現 `--permission-prompt-tool` 是 runner 組指令時加的，engine 只要接得住請求，不用知道是哪一段。「以後都允許」要寫回哪個欄位留給 W8 決定。
  - claude：`allowlist` 是 `dontAsk`，`auto` 是 `--permission-mode auto --permission-prompts none`，`bypass` 是 `bypassPermissions`；`settings` 用 `--settings` 傳 JSON 字串。codex：`allowlist` 是 `--sandbox workspace-write` 加 `approval_policy="never"`，`auto` 是 `--approve-for-me`，`bypass` 用 `--dangerously-bypass-approvals-and-sandbox`（`--yolo` 是藏起來的別名，用寫在 help 上的那個）。codex 原本的 `sandbox` 拿掉。
  - 兩個 runner 都只把選中的認證方式的變數交給 CLI，沒選的那個丟掉：頁面上存過的 secret 只能換不能清，原本 claude 遇到兩個都有就拒絕載入，會讓人卡在頁面上出不去。
  - codex 的基礎層 `appendSystemPrompt` 接在 engine 的 prompt 後面，因為 codex 沒有 `--append-system-prompt`（D77 的重新檢視條件）。
  - CLI 沒裝或跑不起來不再擋啟動，只印出來：預設的 codex 在沒裝的機器上會讓整個 engine 起不來。用到它的規則不開工（D119，原本是 Run 開了再失敗），Agents 頁標出來並附 D108 的安裝指令。`doctor` 只查有規則指著的 agent。
  - REST：`GET`、`PUT /api/agents`，`GET /api/agents/form?plugin=`，`GET /api/agents/check` 跑每個 agent 的 doctor，頁面另外要，因為 `requires` 會起一次 CLI。跟流程設定一樣不進使用者 MCP。
  - `init` 不再問 agent，只剩登入與 port。E2E 的 setup 用 API 存 fake agent，因為頁面不列它（D110）。
  - 範圍外：給 agent 的其他環境變數（例如 `GITLAB_TOKEN`）沒有欄位，store 裡的值也不展開 `${VAR}`，等有人要再加一種可以放 secret 的 key-value 欄位；`inheritSettings` 沒有勾選框，表單還沒有布林型別（D119 補上）。
- 實測（W7）：`pnpm test` 537 條、`pnpm check` 沒有錯誤，多的是 agent 設定六條（預設 claude 與 codex、存了下一個 Run 用新的並讓規則選得到、secret 封起來且不回傳且留空沿用、還有規則指著的拒絕、必填與載不起來與名字不合法都拒絕而且不動到正在用的、只有 admin），runner 多了權限三段、`--settings`、只留選中的認證、codex 基礎層接在後面。拿掉「還有規則指著的不能刪」與「不回傳 secret」各紅一條。`pnpm e2e` sqlite 與兩個登入的 project 全過，Jira 21 條過（跳過的一條是原本就有的 dispatch）；`pnpm verify:cli-install` 過，它的 config 從 W6a 起就還寫著已經搬走的 `poll`，這次跟 `agents` 一起拿掉。多一條 Agents 頁的主路徑：加一個 claude agent、切成 auto、填 OAuth token，重新整理後還是 auto，token 欄位是空的、只寫著已設定。真的跑一次（claude 2.1.323，haiku，sqlite，2026-11-24）：只放 port 的空資料夾 `souzu start`，API 把 claude 切成 auto，掛一條 split 規則，item 拖進 `ready-to-split`，stream 的 `permissionMode` 是 `auto`，9 turns、$0.0036、`permission_denials` 是空的，拆出一張 task，item 到 `split-review`。
- 實驗（W8 動工前，claude 2.1.323，haiku，2026-11-24）：
  - `--permission-mode default --permission-prompt-tool <mcp tool>`：CLI 送 `{tool_name, input, tool_use_id}`，回 `{"behavior":"allow","updatedInput":…}` 就照跑，回 `{"behavior":"deny","message":…}` 就把 message 當成那次呼叫的錯誤交給模型，也記進 `permission_denials`。`echo` 這類唯讀指令在 default mode 不會問。
  - 等太久：stdio 的 MCP 等 150 秒照樣接得到答案；HTTP 的 MCP（souzu 的 facade 就是）60 秒就回 `The operation timed out`，模型會重問一次，再逾時就照契約提問、回報 `needs_input`。設 `MCP_TOOL_TIMEOUT` 之後 HTTP 等 90 秒也接得到。
  - 沒人可以問時（`dontAsk`）tool_result 是 `Permission to use <tool> has been denied…`，PreToolUse hook 用 exit 2 擋的是 `PreToolUse:<tool> hook error: …`，兩種都是 `is_error`，也都進 `permission_denials`。工具自己失敗（例如 exit code 1）也是 `is_error`，所以只看這兩種開頭。
- 實作（W8，2026-11-24）：
  - claude 的 `allowlist` 改成 `--permission-mode default --permission-prompt-tool mcp__souzu__ask_permission`，`MCP_TOOL_TIMEOUT` 設 24 小時（`options.env` 可以蓋掉）。超過的話 agent 拿到逾時，照契約去提問。
  - `ask_permission` 掛在 agent 的 facade 上，每個 mode 都有。請求放在 engine 的記憶體（跟 run token 一樣），不進 store：等它的 agent 在同一個 process 裡，engine 重啟就一起沒了。CLI 那頭不等了（HTTP 請求斷掉）就從看板拿掉；Run 結束時還掛著的一律回 deny。
  - 看板 `/api/board` 多 `approvals`，卡片標「Waiting for you」，詳情列出要跑的指令與 Approve、Always allow、Deny，REST 是 `POST /api/approvals/:id`（`allow`、`allow-always`、`deny`）。使用者 MCP 有 `list_approvals`、`approve_permission`、`deny_permission`，兩邊呼叫同一個 `answer`（D57）。能移動 item 的人都能按 Approve 與 Deny；Always allow 改的是 agent，只給 `admin`。
  - Always allow 寫回哪裡由 runner 的表單決定：`forms.runner.allow(call)` 回 `{ key, entry }`，claude 是 `allowedTools`，指令寫成 `Bash(<原樣的指令>)`，其他 tool 整個允許。沒有 `allow` 的 runner 只能允許一次。寫回走 Agents 頁同一條存檔路徑，下一個 Run 起生效；這次的已經放行了。
  - Deny 給 agent 的訊息叫它不要繞路、提問並回報 `needs_input`。契約多一條同樣意思的，涵蓋模型自己拒絕的那種（沒有結構化訊號）。
  - claude runner 邊讀 stream 邊數上面那兩種被擋，第 3 次就送 SIGTERM，`RunExit.stoppedFor` 寫原因；engine 看到 `stoppedFor` 就算 `needs_input`，不看 agent 回報什麼，`Why:` 就是那個原因。人按 Deny 的不算。auto 的 classifier 擋下時的文字還沒看過，認不出來就不算，靠契約那條讓 agent 自己收手。
  - Run 結束時 runner 讀最後一行的 `permission_denials`，放進 `RunExit.denials`，engine 存進 Run（store 多 `recordDenials`，sqlite 的 run 多一欄 `denials`），system comment 列出被擋的指令，Run 詳情也列。
  - codex 沒有 `--permission-prompt-tool` 的對應，白名單外照舊拒絕，也不數被擋。
  - fake runner 多 `[fake:ask]`：先問一次 `git push`，准了照常，拒了就提問、回報 `needs_input`，並像 CLI 一樣回報那次被擋。
- 實測（W8，claude 2.1.323，haiku，sqlite，2026-11-24）：agent 的白名單只有 `Read`，item 叫它先跑 `git --version`。第一次沒設 `MCP_TOOL_TIMEOUT`：看板上出現請求，60 秒後 CLI 回逾時，重問一次又逾時，agent 照契約提問、回報 `needs_input`，item 到 `needs-answers`。加上 24 小時之後重跑：請求在看板上掛了 122 秒才按 Always allow，agent 照樣接著跑完，task 內文寫進 `git version 2.56.0`，item 到 `split-review`，agent 的 `allowedTools` 變成 `Read`、`Bash(git --version)`，Agents 設定存成第 2 版。`pnpm test` 548 條、`pnpm check` 沒有錯誤；多的是看板等人到按下去 agent 接著跑、Deny 的訊息與 Run 結束時回 deny、CLI 不等了就從看板拿掉、runner 停掉的 agent 進 `needs_input` 並列出被擋的、只有 admin 能 Always allow、使用者 MCP 答一筆、Always allow 寫回清單只寫一次、claude 數到 3 次就停（工具自己失敗的不算）、讀 `permission_denials`、Always allow 的寫法、store 契約多 `recordDenials`。E2E 多一條：兩張 `[fake:ask]` 的卡都亮「Waiting for you」，一張按 Approve 後到 Split Review，一張按 Deny 後 Run 是 `needs_input`、詳情列出被擋的 `git push`。
- 實測（2026-12-05，claude 2.1.332，haiku，假的 stdio MCP 當 `--permission-prompt-tool`）：收到 `{ tool_name, input, tool_use_id }`；回 `{ behavior: "allow", updatedInput }` 就照做，回 `{ behavior: "deny", message }` 時 `message` 成為工具的錯誤原文，那次也進 `permission_denials`。只設 `MCP_TOOL_TIMEOUT` 24 小時，沒人回的請求在剛好 1800 秒被 CLI 斷掉（「sent no response or progress for 1800s; aborting」，訊息叫人設 server 自己的 `timeout`），模型接著重問一次，人會看到同一個請求出現兩次。runner 改成在 `--mcp-config` 裡 souzu 那個 server 也帶 `timeout`（24 小時，`MCP_TOOL_TIMEOUT` 留著）；同樣的設定等了 34 分鐘沒有被斷、只問一次。實驗用的是 stdio，souzu 走的 http 沒有另外等過半小時。
- 重新檢視：classifier 擋的會不會進 `permission_denials`、文字長怎樣驗完時；3 次不對時；24 小時不夠時。

## D108 agent 的認證三種都留，CLI 沒裝時給指令不代裝

- 背景：同 D105。作者原本想要「有設定 token 才能用 claude 或 codex」，討論後要同時支援本機（已經登入過）與 VM（沒登入過）；使用者要自己裝 claude 或 codex，問能不能參考 Hermes Agent 的安裝方式。
- 決定：
  - Agents 頁的認證三選一：`inherit-login`、`api-key`、`oauth-token`（D100）。VM 用 `oauth-token`，在自己的電腦跑 `claude setup-token` 產生再貼過去。token 欄位照 D106 只能寫不能讀。
  - Agents 頁打開時偵測 CLI 在不在（跟 `doctor` 一樣跑 `--version`），不在就顯示官方的安裝指令與複製按鈕。
  - 不做「按一下幫你裝」：網頁上的按鈕在 server 跑 `curl | bash`，等於一個遠端執行的洞，admin 帳號外流就完了。
  - container image 照舊內建 claude 與 codex（D100），走 container 的人什麼都不用裝。
- 參考：Hermes Agent 用一行 `install.sh` 裝好 Python、Node 等依賴，裝完跑 `hermes setup` 互動設定 provider 與 key。souzu 發到 npm 之後（S14）再考慮一支 `install.sh` 順便裝 CLI。
- 重新檢視：S14 做安裝方式時。

## D109 拿掉 mode，規則全部等於 `custom`

- 背景：同 D105。作者覺得 mode 的檢查是在綁使用者，好像一定要照作者的流程走，不要限制比較重要。推翻 D92 保留 mode 的部分。
- 決定（作者選的）：
  - 規則的 `mode` 欄位拿掉。每條規則都拿到全部的 tool，結果一個都不驗，照表搬，跟 D92 的 `custom` 一樣：`succeeded` 必填，其他結果自己加，`prompt` 沒有預設，留空就只有契約。
  - MCP 的四種角色（splitter、orchestrator、worker、reviewer）跟著消失。
  - `dispatch` 留下來，變成規則上的開關：它是 engine 照依賴圖一張 task 起一個 Run，是調度行為，不是限制。打開時出口照舊由 engine 看 task 決定，agent 回報什麼都不算，表單上要寫清楚。
  - 原本各 mode 的預設 prompt 與 outcomes 變成「新增規則」旁邊的範本選單，按了填好，存進去就是普通的規則，不留 mode 欄位。
  - agent 還是沒有改 item status 的 tool，不變量照舊。
- 代價：D92 寫的那層保護沒了。item 內容夾帶「直接回報成功」、或 LLM 沒拆出 task 也說成功，item 會帶著空的結果滑進下一站。作者接受。
- 實作（W9，2026-11-24）：
  - D109 沒寫到的：engine 靠 mode 認出 rework 的地方不只驗證，還有看板打回時要回饋的那站（D86）、只能有一條、沒有回饋就不開跑改問人（D75）。這三個改成規則上的第二個開關 `needsFeedback`，跟 `dispatch` 一樣是行為不是限制。兩個不能同時開，`dispatch` 只跑現有的 task。
  - 規則上不認得的欄位一律拒絕。舊的 `mode` 因此撞到一般驗證，不是被默默忽略（照 CLAUDE.md 的不兼容）。
  - 驗 verdict 的那張表整張拿掉，`outcomeOf` 只看 exit code、有沒有 verdict、runner 有沒有自己停掉。`succeeded` 每條規則都必填（`dispatch` 還要 `blocked_manual`），Review 範本因此用 `succeeded` 代表「沒問題」，原本的 `approve` 不再預設。「至少要有一個不是 needs_input、failed、max_attempts 的結果」那條檢查碰不到了，拿掉。
  - 每條不是 `dispatch` 的規則都要五個 task status 都對照，因為它的 agent 能建 task、能走 task 圖。`dispatch` 的 worker 照舊只有讀與留言。原本 split 規則只要 `to-do` 與 `manual` 的那條併進來。
  - 預設 prompt 變成 `TEMPLATES`（Split、Execute、Dispatch、Rework、Review），`/api/flow` 回 `templates` 取代 `prompts`。Execute 與 Review 的 prompt 從「你不能加 task」改成「不要加 task」，因為 tool 都在了。`{{mode}}` 變數、`SOUZU_MODE`、`RunSpec.mode` 拿掉，契約第一句不再說 mode。
  - Workflow 頁：Mode 下拉拿掉，多 Dispatch 與 Needs a person's feedback 兩個開關，Add a rule 變成下拉，Blank 或五個範本，按了把 prompt、要指的結果、`session` 與開關填好。歷史畫面把兩個開關當成 on／off 的變更列出來。
  - fake runner 不能再看 mode，改成讀 prompt 的「Your job:」那一行決定要拆、要執行、要 rework 還是要 review，target 是 task 就是 dispatch，像真的 agent 讀 prompt 一樣。E2E 的規則因此都帶一行 prompt。
  - 存過的流程沒有轉換：還寫著 `mode` 的流程啟動時會被拒絕（store 裡存的流程對不上），要重存一次。
- 實測（W9）：`pnpm test` 524 條、`pnpm check` 沒有錯誤；少掉的是 verdict 驗證那幾條，多的是兩個開關的檢查、`mode` 被當成不認得的欄位、沒有 prompt 時只有契約、歷史列出開關。`pnpm e2e` sqlite 與兩個登入的 project 全過，多一條：Workflow 頁新增一站、從 Split 範本加一條規則盯它、存檔，存進去的規則沒有 `mode`、prompt 是範本的，item 拖進那站後被拆成兩張 task、到 Split Review。Jira 的 project 22 條過，跳過 2 條：原本就有的 dispatch，與這條（KAN 沒有多的 status 給它開一站）；W8 的核准那條也在這一輪的 Jira 上過了（W8 自己那輪 Jira 被中途重 build 的看板打斷，作廢）。
- 重新檢視：真的出現空結果滑進下一站、而且人沒看出來時，考慮讓規則選擇性加回幾項驗證（例如 `succeeded` 至少要有一張 task）。

## D110 預設 agent 是 claude 與 codex，fake 只給測試

- 背景：同 D105。
- 決定：Agents 頁一開始預先放好 claude 與 codex 兩個 agent，認證沒設好或 CLI 沒裝的標出來（D108）。fake runner 不出現在設定頁，只給測試與 E2E 用。`init` 不再問 agent。
- 重新檢視：第三方 runner plugin 要出現在預設清單時。
- 後續（2026-11-30，作者自測）：Agents 頁新加一個跑在 claude 上的 agent 時，Permissions 是空的、Allowed tools 也是空的，預設值只綁在名叫 `claude` 的那個 agent 上。表單多一個 `defaults`，由 plugin 自己帶；新加的從它開始，沒存過的 store 上的 claude 與 codex 也從它來，工具清單只寫在 claude 的 plugin 裡。

## D111 plugin 自己描述 options 的表單

- 背景：W6b 動工前（2026-11-23）。tracker 搬進設定頁（D105），Jira 要填網址、token、project 與三個 id，第三方 tracker 也要能設；W7 的 Agents 頁會遇到一樣的問題。D91 當初不把 agent 搬進 DB，理由之一就是「要做成表單就得要 plugin 描述自己的欄位，plugin 契約變大」。
- 選項：A. plugin 匯出表單描述，看板照著畫，內建與第三方同一條路；B. 看板寫死 sqlite 與 Jira 的表單，第三方只給 JSON 框。
- 決定（作者選 A）：`definePlugin` 多一個選填的 `forms.tracker`：`fields`（`key` 是 options 裡的點路徑、`label`、`type` 是 `text`、`secret`、`select`、`required`、`description`、`placeholder`）與選填的 `choices(options)`，用填到一半的 options 查出 `select` 的選項。`secret` 的欄位由 engine 加密、不再顯示（D106）。現在只有 `tracker`，W7 再加 `runner`。
- 理由：W7 一定要；B 讓內建的拿到第三方沒有的待遇，跟 D44 打架；`init` 裡向 Jira 查 id 的程式剛好有地方放，`init` 不用再認得 Jira。
- 代價：plugin 契約變大，欄位型別先只有三種，數字、清單、巢狀物件都還不行。表單只做必填檢查，其他的驗證照舊在工廠裡做，錯誤在存檔時回給頁面。
- 重新檢視：W7 的 runner 表單需要更多型別時；有第三方 plugin 需要條件欄位（選了 A 才出現 B）時。
- 後續（2026-11-30，作者自測）：claude 的 API key 與 OAuth token 不管 Sign-in 選什麼都顯示，作者以為兩個都要填。欄位多一個選填的 `showWhen: { key, value }`，另一欄是那個值時才顯示、才算必填；藏起來時已存的值照留，換回來還在。claude 的兩格與 codex 的 API key 掛上去。

## D112 一台 instance 一個家目錄，不看工作目錄

- 背景：2026-11-30 作者自測前提出。D105 讓沒有 config 時的 `dataDir` 預設 `~/.souzu`，`init` 卻在工作目錄寫 config 並寫死 `dataDir: ./data`，其他指令也從工作目錄找 config。同一台 instance 換個資料夾打指令就找不到 config，兩個資料夾各 `init` 又會長出兩份。
- 決定：
  - 家目錄是 `SOUZU_DATA_DIR`，沒設是 `~/.souzu`。沒帶 `--config` 的 `start`、`doctor`、`pause`、`resume` 讀家目錄的 `souzu.config.jsonc`，不看工作目錄。`dataDir` 沒寫時就是家目錄。
  - `init` 先問家目錄（Enter 是上面那個），config 寫進那裡、不寫 `dataDir`，資料夾不存在就建。已經有 config 時先警告，再問要不要全部刪掉重來，預設不要：不要就原封不動、直接結束；要就照常問完，把那個資料夾裡 `.env` 以外的東西全刪（config、store 裡的 item、Run 與看板上存的設定、repository 的 clone），再寫新的。問到一半取消什麼都不刪。兩台同時跑在同一份資料上不是正常情況，正常會碰到舊 config 的只有接回自己的 instance。
  - 選的資料夾不是其他指令找得到的那個，`init` 結束時印出 `export SOUZU_DATA_DIR=...`。
  - `init` 不再收 `--config`。其他指令的 `--config` 與檔案裡的 `dataDir` 留著，dev、E2E、container 都靠它指定別處的檔案與資料。
- 理由：跟 `gh`、`docker` 一樣一台機器一個家，在哪個資料夾打指令都是同一台；同一份 config 跑兩次 `start`，port 會撞，第二台起不來。重不重來交給人，因為留著是正當的（config 留著、重跑 `init`）。
- 代價：自訂家目錄的人每個 shell 都要帶 `SOUZU_DATA_DIR`。開發時要帶 `--config souzu.config.jsonc`，不然讀到的是 `~/.souzu`。
- 實作（2026-11-30）：server 匯出 `souzuHome`、`configFileIn`，`loadConfig` 與 `init` 共用。`verify-cli-install` 改用 `SOUZU_DATA_DIR` 指到自己的資料夾，不然它會讀到作者自己的 `~/.souzu`。
- 修正（2026-12-02）：原本不沿用就重問資料夾，Enter 帶的又是同一個家目錄，選否只會繞回原地。作者自測時提出，改成問要不要覆蓋；要換資料夾就在第一題打別的。覆蓋是連資料一起刪：只換 config 留著舊 store，新答的規則 agent 會被存過的流程蓋過去，跟沒重來一樣。`.env` 是人自己寫的環境變數，不算資料，留著。刪之前先警告會刪什麼，預設是不要。
- 重新檢視：要在一台機器上常態跑好幾台 instance 時（改成具名的 profile）。

## D113 預設流程最前面多一站 To Do

- 背景：2026-11-30 作者自測時提出。新開的 item 直接落在 `refining`，分不出「還沒人接」跟「有人正在寫」。
- 決定：預設流程最前面多一站 `to-do`（顯示 To Do），`entry` 改成它。人要做時自己拉到 `refining`。兩站預設都沒有規則，AI 不碰；`to-do` 不標 `handledBy`，它是還沒人接，不是在等誰確認。
  - id 跟 task 的 `to-do` 同名：item 的站與 task status 是分開的命名空間，程式不會混；顯示名與邏輯名對得起來比較要緊（CLAUDE.md 的命名規則）。
  - Jira 上 item 多半只有一個 To Do：`to-do` 與 `refining` 共用它（D104），Jira 上同一欄。共用組裡 `to-do` 排第一，所以在 Jira 上直接建的卡落在 To Do。
- 理由：前台一眼分得出有沒有人在做，後台只多一站、改一個角色，沒有新規則或新 status 的驗證。
- 影響：store 存過流程的 instance 不受影響，照它存的跑；沒存過的直接換成新的預設。E2E 的 Jira 流程讓 `to-do` 共用 `refining` 的 KAN status。
- 重新檢視：要讓 AI 在 To Do 做初步整理（例如自動分類）時。

## D114 預設流程帶三條規則，全新的 engine 先暫停

- 背景：2026-11-30 作者自測時提出。D91 讓沒存過的 store 跑預設的站、沒有規則，裝好之後要自己到 Workflow 頁從範本加規則，引擎才會做事；state-machine.md 的圖上卻早就畫著規則 A、B、C。
- 決定：
  - 預設流程帶 split（盯 `ready-to-split`）、execute（`in-progress`）、rework（`ready-to-rework`，開 `needsFeedback`、`per-item`），出口照狀態機的圖，prompt 用範本的。To Do 與 Refining 不掛規則（D113）。
  - 規則的 agent 是 Agents 頁的第一個（預設 claude）。流程沒存過時，Agents 頁換了第一個，規則跟著換，存 Agents 頁也不因為預設規則用著某個 agent 而擋；存過就跟以前一樣擋。沒有 agent 時沒有規則。
  - `souzu init` 多問一題 agent（claude 或 codex），把用它的預設流程存成第一版。
  - 全新的 store 是暫停的。sqlite 的旗標反過來存：有 `running` 才在跑，沒有就是暫停，舊的 `paused` 列由 migration 清掉。開關沿用看板的 Pause／Resume（D73），不另做一個。StorePort 契約改成「新的 store 一開始是暫停的」。
- 理由：裝好就有一套能跑的流程，不用先懂規則的欄位；先暫停，人看過規則再按 Resume，連上一個已經有卡的 Jira project 時，engine 不會馬上撿走在 In Progress 的卡。
- 代價：既有的 instance 升級後先變成暫停，要按一次 Resume（還沒上線，不顧兼容）。第三方 store plugin 要讓新 store 從暫停開始。
- 推翻：D91 的「沒存過時沒有規則」、D73 隱含的「預設在跑」。
- 重新檢視：有人要的預設流程不是 split／execute 這套時（例如只要 review）。

## D115 卡片順序由人排，換欄的排到最下面

- 背景：2026-11-30 作者自測時提出。兩個 tracker 都照建立時間排，晚進一欄的卡可能排在上面；作者也要能手動調整同一欄的順序。
- 決定：
  - TrackerPort 多一個 `rank(ref, { before } | { after })`，`list` 的 item 照 rank 排，新的排最後。Jira 用自己的 Rank（`PUT /rest/agile/1.0/issue/rank`，JQL `ORDER BY Rank`），Jira 看板與 souzu 的順序是同一份；sqlite 多一欄 `rank`，放在兩張中間就取中間值。
  - core 在 tracker 外面包一層：item 換站成功後，排到新站最後一張的後面。人移的、規則的出口、復原都會經過它。排序失敗不讓移動失敗，卡只是留在舊的位置。
  - 看板拖到卡片的上半部就插在它前面，下半部就在後面，畫一條線標出位置。線畫在兩張卡之間空隙的正中間，指上一張的下半部或下一張的上半部都是同一條，跟 Backlog 頁一樣。拖到別欄的某張旁邊：先移過去，再排到那個位置。使用者 MCP 是 `rank_item`，跟看板呼叫同一個 use case（D57）。
  - 排序不留言：順序常改，不是有人會追的歷史。
- 理由：順序是人決定的事，猜一個欄位（換站時間、`updated`）來排都不準，Jira 的 `updated` 連留言都會動它。用 Jira 原生的 Rank，兩邊不會各排各的。
- 實測：2026-11-30 在 KAN（team-managed）試過 rank API，排前、排後都回 204，`ORDER BY Rank` 讀得出來，新建的 issue 自動在最後。
- 代價：每次 item 換站多一次 list（Jira 是一次搜尋）與一次 rank。Jira 的搜尋索引會慢幾秒，剛移進來的卡可能還沒被列出，排序只看列得到的。
- 重新檢視：要讓 task 也能排序時；要讓 agent 也能調順序時。

## D116 agent 自己給的 MCP server 都要連上、plugin 都要載到，不另外列

- 背景：2026-12-01 作者自測時提出。claude agent 的 options 有 `mcpServers`（給 agent 裝 MCP）與 `requires.mcpServers`（doctor 檢查哪些要連上）兩格，作者認為裝了就是要用，不用再寫一次。
- 決定：`mcpServers` 給的每一個，`doctor` 都要看到 `connected`，否則啟動失敗。`requires.mcpServers` 拿掉，`requires` 只剩 `skills`。
- 決定（同日追加）：`plugins` 給的每個資料夾也一樣，要出現在 init 的 `plugins` 裡，沒有就啟動失敗，CLI 在 `plugin_errors` 說了原因就照抄。實測 claude 2.1.330：manifest 壞掉的會進 `plugin_errors`，沒有 `.claude-plugin/plugin.json` 的資料夾兩邊都不出現，CLI 一聲不吭。`requires.skills` 留著：plugin 載到了，規則的 prompt 指名要用的 skill 可能在新版本被改名或拿掉，只有點名才擋得住。（同日被 D118 推翻，`requires` 整個拿掉。）
- 理由：MCP 連不上時 CLI 不報錯，agent 少了那些 tool 照樣跑。寫進 agent 的 server 沒有可有可無的，兩格寫同一個名字只是多一個會漏的地方。
- 代價：`inheritSettings: true` 時，這台機器自己的 MCP server 不再能要求連上。機器上的 server 多半跟 agent 的工作無關，不該擋啟動。
- 重新檢視：有人需要靠機器自己的 MCP server 跑，又要擋住它沒連上的情況時。

## D117 agent 的 secret 由人取名，MCP 的 token 從這裡給

- 背景：2026-12-01 作者自測時提出。要 token 的 MCP server（例如 GitHub）在看板上只能把 token 明文寫進 `mcpServers`，那格不加密，API 也會原樣回傳；作者要求不靠這台機器的登入、在乾淨的環境也要能跑。
- 決定：
  - 表單多一種欄位型別 `secrets`：`key` 底下的名字由人取，每個值照 D106 加密、不回傳，名字拿掉就刪掉。存過的一列名字與值都鎖住，只能刪掉；要換值或改名就刪掉再加一列，比「留空沿用」一眼看得懂。
  - claude agent 的 `env` 是一格 `secrets`（Environment），API key 與 OAuth token 那兩格照舊，同一個 `env` 底下各管各的名字。MCP server 的 `headers` 或 `env` 寫 `${NAME}`，claude 啟動 MCP 時從環境變數展開（2026-12-01 用 claude 2.1.330 實測，`--mcp-config` 的 `env` 裡的 `${FOO}` 會換成值）。
  - 只吃 OAuth 的 MCP server 沒辦法在 Run 裡登入：在跑 souzu 的機器上先 `claude mcp add` 再 `claude mcp login` 一次，名字與網址要跟 agent 的設定一樣（實測同名同網址在隔離模式下也是 `connected`，換名字就是 `needs-auth`；`claude mcp login` 只認 `mcp add` 過的 server，`--mcp-config` 給的不算）。`doctor` 遇到 `needs-auth` 時把兩條路寫在訊息裡，並給一行可複製的 add 加 login 指令。
  - agent 的 Environment 有 `CLAUDE_CONFIG_DIR` 時，CLI 的登入、設定、MCP 的登入都只看那個資料夾，等於一台乾淨的機器；上面那行指令會帶上它。2026-12-01 實測：空資料夾加 `oauth-token` 的 agent 跑得起來，GitHub 與本機的 plugin、context7、github MCP 都正常，atlassian 是 `needs-auth`，session 記錄只寫進那個資料夾；照 doctor 給的 add 加 login 指令登入後，下一次檢查就是 `connected`。
- 理由：Claude Code 官方文件對無人值守的 MCP 也是建議 token 放 `headers`，或事先在同一台機器登入；Agent SDK 也不跑 OAuth。
- 代價：表單多一種型別，server 判斷哪些 key 是 secret 時要看 options 裡實際有的名字。
- 重新檢視：要讓 souzu 在看板上代跑 MCP 的 OAuth 時；codex agent 要接 MCP server 時。

## D118 agent 的 plugin 可以從 git 來，單個 skill 也行，`requires` 拿掉

- 背景：2026-12-01 作者自測時提出。plugin 只能填這台機器上的資料夾，用 GitHub 上別人的 marketplace 或單個 skill 要自己先 clone；作者也認為要確保的只有「給了的都載到」，`requires.skills` 不需要。
- 決定：
  - `plugins` 一行一個來源：本機資料夾（`~` 開頭是家目錄），GitHub 的 `/tree/<ref>/<資料夾>`、GitLab 的 `/-/tree/<ref>/<資料夾>` 網址，或任何 git 網址加 `#ref:資料夾`。沒寫 ref 是預設分支。
  - 來源可以是 plugin，也可以是單個 skill（有 `SKILL.md`、沒有 `.claude-plugin/plugin.json`）。單個 skill 一律用 symlink 包進一個叫 `skills` 的 plugin，名字是 `skills:<資料夾名>`；兩個同名就拒絕。
  - git 的由 runner 抓：shallow fetch 進 `dataDir/plugins/git/<repo 與 ref 的 hash>`，把那個 commit 的資料夾解到 `dataDir/plugins/<來源的 hash>/<commit>/`。存檔與 engine 啟動時建 runner 就抓一次（抓過的不等，D128）；之後 Run 開工時發現離上次看超過一小時，就在背景再抓，這個 Run 用手上的，後面的 Run 用新的。ref 是 40 碼的 commit 就只抓一次。Agents 頁 Plugins 下面列出每個來源在哪個 commit、什麼時候看的，旁邊的 Update plugins 立刻再抓（`POST /api/agents/:name/plugins/update`）。跟其他設定一樣不進使用者 MCP。
  - 每個版本自己一個資料夾，新版不覆蓋舊版，跑到一半的 Run 不會被換掉；不是現在用的、被新版換下超過七天的才刪。
  - 抓不到：有舊版就照舊版跑，doctor 給警告；從來沒抓到過就不建 runner，存檔被拒絕、engine 起不來。
  - `requires` 整個拿掉：給了的 plugin 與單個 skill 都要在 init 裡出現，`doctor` 才放行。
  - 貼上的是 marketplace（有 `.claude-plugin/marketplace.json`、沒有 `plugin.json`）：Agents 頁那一列下面列出它的 plugin 與 description，勾的換掉那一列，一個 plugin 一行，存下來的照舊是一般的來源（作者 2026-12-02）。marketplace 裡寫相對路徑的換成同一個 repo 同一條 branch 的資料夾，沒寫 ref 的用 repo 的預設 branch；`github`、`url`、`git-subdir` 換成那個 repo 的網址；`npm` 這類 souzu 抓不了的列出來但不能勾。plugin 表單因此多一個選填的 `expand(key, value, ctx)`，`POST /api/agents/expand` 叫它。marketplace 本身直接存，本機的存檔被拒絕，git 的抓下來報錯，都寫著去勾裡面的 plugin。不存「marketplace 加勾了哪些」：之後 marketplace 新增的 plugin 不會自己裝上，要多一種 entry 與更新方式，換到的只有自動裝新的，那反而是風險。
- 理由：讓 souzu 自己抓，跟這台機器的 Claude 設定分開，乾淨的環境也一樣。Claude Code 的 `extraKnownMarketplaces` 在 `-p` 模式不會自動安裝（2026-12-01 用 claude 2.1.330 實測），`claude plugin install` 會裝進這台機器的 `~/.claude`。實測 GitHub 上的單個 skill 用 symlink 包進 plugin，`claude -p` 認得（`skills:pdf`）。
- 代價：要有 git 與 tar；私有 repo 靠這台機器 git 自己的認證，GIT_TERMINAL_PROMPT 關掉，讀不到就是抓失敗。`requires` 擋得住的「plugin 改版拿掉了某個 skill」現在擋不住，規則的 prompt 指名的 skill 不見時，agent 要自己發現。
- 重新檢視：要支援 marketplace 的名字（`plugin@marketplace`）而不是資料夾網址時；私有 repo 要用 Environment 裡的 token 抓時；一小時要能調時。

## D119 檢查出錯的 agent，它的規則不開工

- 背景：2026-12-01 作者自測時發現，Agents 頁已經標出 MCP 連不上、plugin 沒載到，engine 照樣派 Run 給那個 agent；engine 啟動時的檢查也只印出來（D95）。表單寫著「Each has to connect at start」，讀起來像會擋。
- 決定：
  - 最後一次檢查有 error 的 agent，規則全部不開新 Run；恢復、結算、已經在跑的 Run 照常。其他 agent 的規則不受影響。
  - 檢查在三個時候跑：engine 啟動、打開 Agents 頁、每次改 Agents 之後。Agents 頁的 Save 等檢查跑完才回應（多幾秒，按鈕寫著 Saving and checking…）：有 error 照樣存進去，視窗不關，跳到出錯的 agent 列出原因，Save 旁邊寫明它的規則先不開工。不拒絕存檔，因為有些錯要在外面修，例如在這台機器 `claude mcp login`。Always allow 寫回與 Update plugins 在背景檢查。存檔後到檢查跑完之間，沿用上一次的結果。
  - Agents 頁一列一個：Plugins 每列寫著在這台機器上、或停在哪個 commit 與檢查時間，各自一顆更新鈕，另有 Update all；MCP servers 每列是名字加那個 server 自己的 JSON，下面寫上次檢查的狀態（Connected、要登入時附可複製的 add 加 login 指令、其他照 CLI 的字）。存過的 secret 欄位跟 Environment 一樣顯示已存，按 Replace 才出現輸入框。
  - 單個 skill 的 `SKILL.md` 沒寫 `description`，claude 不載也不報錯（claude 2.1.330 實測），訊息直接指出要補 name 與 description。
  - 表單多一種欄位型別 `boolean`，一個勾選框，勾了是 `true`，沒勾就不放進 options。claude 與 codex 的 `inheritSettings` 因此放上 Agents 頁，在 Sign-in 下面，只有選這台機器的登入時出現，runner 也只在那時認它：機器的設定跟機器的登入是一組的，藏起來的勾照留卻還生效會讓人看不懂；兩個的 `defaults` 因此寫明 `auth: inherit-login`。說明寫著 Run 會隨機器不同、機器自己的 MCP server 不檢查。Agents 頁的欄位照填的順序排：登入、model、基礎層、Environment、Plugins、MCP servers。
  - 看板頂上一條紅色橫幅，寫出哪些 agent 有錯、規則不開工，admin 有「Open Agents」。
  - 存檔時就能看出的錯直接拒絕存檔：`mcpServers` 引用的 `${NAME}` 在 Environment 沒有（`${NAME:-預設}` 放行）。拒絕的訊息留在 Agents 視窗的 Save 旁邊，下次按 Save 或重開才清掉；plugin 不收的 options 只顯示 plugin 自己的那句，不加載入的前綴。
- 理由：一個 MCP 連不上的 agent 照樣開工，結果是做錯事或做半套，比等人修好更糟；卡片停在原地、看板說明原因，人一眼知道輪到誰。
- 代價：每次存 Agents 都會起一次各 agent 的 CLI（讀到 init 就砍，D95）。檢查本身失敗（例如網路一時不通）也會擋住那個 agent，直到下一次檢查。
- 重新檢視：檢查太慢或太常誤擋時；要讓 agent 在檢查失敗時自動重試時。

## D120 agent 要改的 repo 在 Repositories 頁上，souzu 留 clone、清工作目錄

- 背景：2026-12-02 作者自測時問：agent 怎麼知道要改哪個 GitHub 專案、clone 到哪、每張 item 都 clone 一次不會太慢、做完的資料夾不會越積越肥、ssh 在本機與乾淨的環境都要能用。原本的設計是 engine 完全不碰 git（workspace-and-git.md），每張 item 的 agent 自己 clone，repo 寫在 item 裡；`workspace.cleanup` 寫在文件上但沒有程式讀。
- 決定：
  - 多一頁 Repositories（admin，跟 Agents 一樣不進使用者 MCP）：上方是 SSH key 清單（名字加私鑰，照 D106 加密），下方每個 repo 一個名字、網址、登入方式（這台機器的，或清單裡的一把 key）。存在 store 的 `repos`：`{ keys, repos }`。key 跟 repo 分開，是作者看了第一版（一個 repo 貼一把 deploy key）說「ssh key 應該不用每個 repo 設定一次吧」：帳號或機器人帳號的 key 一把就能給所有 repo。不做成「所有 key 都丟給 ssh 去試」：ssh 一把一把試，別的 repo 的 deploy key 先被 GitHub 接受，就被拒絕存取這個 repo，所以 repo 要指名用哪把。私鑰的輸入框是密碼框（比照 token），貼上吃掉的換行由 server 排回去（作者 2026-12-02）。
  - 一列可以是整個帳號（網址結尾 `/*`）：作者問「github 一百個專案要寫一百次嗎」。帳號存檔時不 clone，prompt 列出 `<名字>/<repo>` 的寫法，agent 呼叫新的 agent tool `open_repository`，engine 才 clone 那一個，放在 `<dataDir>/repos/<名字>/<repo>.git`。不讓 agent 自己 `git clone`：用哪把 key、留一份共用的 clone、同一個 repo 不同時 fetch，都只有 engine 做得到。不在存檔時列出帳號的所有 repo：要打 GitHub 的 API、要 token，換到的只是頁面上看得到清單（作者 2026-12-02）。
  - plugin 從 git 拉的網址，照網址對到 Repositories 頁有 key 的那一列，用那一列的網址與 key 拉：作者問 private marketplace 能不能用這裡的 ssh key、會不會不直覺。不在 Agents 頁每個 plugin 再選一次 key，那才不直覺；對網址時 https 與 ssh 寫法算同一個地方，大小寫不分。`PluginContext` 因此多一個選填的 `gitAccess(url)`，plugin 拿到的是網址與 ssh 指令，key 本身不進 plugin（作者 2026-12-02）。
  - engine 留一份 bare clone：`<dataDir>/repos/<名字>.git`，遠端 branch 在 `origin/*`。存檔時（等 fetch 完才回應）、engine 啟動時（背景）、每個 Run 開始前（超過一分鐘沒抓的）fetch，同一個 repo 一次一個。抓不到照存，頁面寫 git 的話，Run 照舊的跑，不擋規則。
  - Run 的 prompt 在契約後面列出 repo、clone 路徑與預設 branch，叫 agent 在工作目錄開 worktree、不要再 clone；預設的 execute 與 dispatch 範本跟著改。`RunSpec.repos` 是 clone 的資料夾，claude 與 codex 都用 `--add-dir` 讓 agent 寫得進去，env 是 `SOUZU_REPOS`。
  - 登入：每把 key 寫成 `<dataDir>/repos/keys/<名字>`（600），用它的 repo 設在 clone 自己的 `core.sshCommand`，`IdentitiesOnly=yes`、`StrictHostKeyChecking=accept-new`；worktree 共用這份 config，push 也用它。這台機器的：engine 用自己的環境，runner 多放行 `SSH_AUTH_SOCK`。
  - 清理：流程的 `roles` 多一個選填的 `done`（預設流程是 `done` 那站，Workflow 頁上選）。engine 每十分鐘找一次沒有存活 Run、在 `done` 那站或 tracker 說不存在（`NotFound`，request 失敗不算）的 item，先把它資料夾裡的 worktree 從 clone 拆掉、刪本地 branch，再刪資料夾；Repositories 頁拿掉的 repo，clone 在上面沒有 worktree 時刪。作者要求「有任何狀況，刪除或其他例外，那東西也該都不見」。Run 結束不刪，rework 要接著用。原本做成 General 頁的 `workspace.cleanup`（`never`／`on-done`），作者問「有需要讓他選嗎」後拿掉：commit 過的在 clone 的 branch 上，Run 的 log 另外留著，`never` 只多留沒 commit 的半成品，沒有要選的理由。文件上原本的 `workspace.cleanup` 欄位一起拿掉。
  - git 的錯誤訊息取 `fatal:`／`error:` 那行，不取最後一行：最後一行是「Please make sure you have the correct access rights and the repository exists.」這類建議，看不出是哪裡錯。plugin 的 git 來源（D118）是同一個寫法，一起改。
- 理由：key 跟著 repo 走，不跟著 agent 走：放 agent 的 Environment 要每個 agent 貼一次；放在 Repositories 頁只有一份，存檔時也看得到 repo 抓不抓得到。worktree 共用 clone 的 objects，第二張 item 起只抓差異。clone 放 souzu 自己的資料夾，不放使用者的，免得 `feature/*` 長在他的 repo、branch 被 worktree 佔住。engine 管「有哪些 repo、連不連得到」，branch、merge、MR 還是 agent 的，「engine 不管 git 策略」的原意不變。
- 代價：engine 開始執行 git（fetch、worktree prune），機器上要有 git。SSH key 有一份明文在 `dataDir`，跟 `secret.key` 一樣靠檔案權限，agent 跑在同一個使用者底下讀得到，所以給的 key 權限越小越好。存檔要等每個 repo fetch 完，大 repo 第一次會等比較久。`done` 角色選填：store 裡在這之前存的流程沒有它，不會清，要去 Workflow 頁選一次。刪掉的是本地 branch：沒 push 的 commit 跟著沒了，item 收進 done 或被刪就是不要了。
- 實測（2026-12-02，git 2.x，macOS）：用 build 好的 engine 起在 8799，`PUT /api/repos` 存 `git@github.com:bingeli1379/eli-marketplace.git`（這台機器的 ssh），clone 成 `repos/market.git`，預設 branch `main`，`origin/main` 在；照 prompt 的寫法 `worktree add ... -b feature/TSK-9 origin/main`，對它 `git push --dry-run` 通過 GitHub 的寫入檢查，什麼都沒推上去。只有 `PATH`、`HOME` 的環境下沒有 `SSH_AUTH_SOCK` 也連得上：作者的 `~/.ssh/config` 開了 `UseKeychain`，ssh 直接讀 key 檔。`SSH_AUTH_SOCK` 要的是 key 只在 agent 裡的情況（1Password、硬體金鑰、Linux 上有 passphrase 的 key），這台沒有這種情況，沒驗到。
- 重新檢視：SSH key 實際 push 驗過之後；要 HTTPS 加 token 時；要讓 engine 判斷 item 用哪個 repo、抓不到就擋規則時；Run 的 log（`<dataDir>/logs`）也要清時。

## D121 agent 在工作目錄跑，repo 給 agent 的說明由 agent 自己讀

- 背景：2026-12-02 作者自測 sdd 時問到。agent 的 cwd 是 item 的工作目錄，repo 是裡面的 worktree。實測 claude 2.1.x：souzu 不帶 `inheritSettings` 時用 `--setting-sources ''`，repo 的 `.claude/skills` 一個都不會載入；就算拿掉它，cwd 在外層也只有 `--add-dir` 那個 repo 時才載入，讀了 repo 裡的檔案也不會冒出來。CLAUDE.md 這次的小測試看不出有沒有載入，沒有當成根據。有的 repo 把慣例寫在 CLAUDE.md 跟十個 local skill，agent 看不到就不照著寫。
- 決定：cwd 一律留在工作目錄，單一 repo 跟跨 repo 走同一條路。engine 契約多一條：工作目錄不是 repo，沒有東西替你載入 repo 的說明；動一個 repo 之前，自己讀它的 CLAUDE.md 或 AGENTS.md（根目錄與要改的資料夾），掃過 `.claude/skills/*/SKILL.md` 開頭的名字與描述，要做的事對得上時再讀全文照做。
- 理由：哪張 item 碰哪些 repo，讀 item 的 agent 才知道，souzu 在開工前不知道，所以不由 souzu 先開 worktree 再 `--add-dir`。先看描述、用到才讀全文，跟 Claude Code 自己載 skill 的方式一樣。cwd 不進 repo，sdd 這類 plugin 也一律走它的多 repo 模式，文件放在工作目錄、不進 repo 的 git。
- 代價：靠文字，agent 可能跳過。repo 的 `.claude/settings.json`（hook、權限）與 `.mcp.json` 用讀的不會生效，要用就寫在 Agents 頁。skill 不會出現在 Skill tool 的清單裡，用 `${CLAUDE_SKILL_DIR}` 的 skill 要 agent 自己換成路徑。
- 重新檢視：CLI 能在 session 中途加資料夾並載入它的設定時，或常常看到 agent 沒照 repo 的說明做時。

## D122 少一點來回：照推薦答案往下做、回覆並繼續、通知、Activity

- 背景：2026-12-02 作者用 souzu 配 sdd 跑了一輪，覺得比在終端機累：要一直等、一直回卡片看狀態、回答完還要自己拖回去，留言區又跟右邊的 Runs 重複。終端機順，是因為問跟答都在同一個視窗、即時；看板每來回一次多了等、看、拖三件事。
- 決定：
  - 少一關：預設 split 只為真的要人決定的事停下來，推薦答案安全的就照它往下做；回報 succeeded 前留一則「現在 → 改成」，沒人確認過的答案用 🤖 標出來（⚠️ 看起來像警告）。預設流程照舊經過 Split Review，想更快的人把 split 的 succeeded 改到 In Progress（作者自己的流程就是這樣，之後的文件推薦給大膽的人）。
  - engine 契約多一條：留言是人在看板上、做別的事之間看的，要短，用 markdown：`###` 標題說是什麼，再幾個 bullet；只把要人看或決定的那幾個字加粗，不整行加粗（作者看了第一輪說整行粗體反而看不出重點），不重述 item。D125 之後拿掉「`###` 標題加幾個 bullet」這個固定格式：agent 每則都排成清單，作者看了覺得怪，改成只要求短、好掃、形狀配合內容。
  - 回覆並繼續：use case `answerItem`。item 最近一個 Run 回報 `needs_input`、把它送到現在這站時，人留言後把它送到那個 Run 的規則現在盯的站，規則再撿起來。用規則的 `watch` 不用 Run 記的 `from`：流程改過之後，Run 記的那站可能已經改名或刪掉（作者問按鈕是不是該跟 Done 一樣照設定取站）。要送去哪由 core 的 `answerTarget` 算，item 詳情帶著 `answerTo`，看板與 MCP 不各算一次；留言先寫，因為規則可能一移過去就認領。不是這樣來的就拒絕，請人自己留言再移；只看「Run 送來的」不夠，成功送進 In Review 的也會冒出按鈕，按了會把做完的工作丟回去（作者自測時看到）。看板在留言框旁多一顆「Answer and send to …」，使用者 MCP 是 `answer_item`。
  - 通知：看板右上的鈴鐺，每個人自己開，開的時候向瀏覽器要權限。分頁在背景時，item 進到 `handledBy: "person"` 的站、或 agent 要求跑某個呼叫（D107），就發桌面通知，點了打開那張卡。開了通知的分頁在背景每 30 秒讀一次看板（平常背景不讀）。
  - Activity：卡片詳情的留言只放人跟 agent 講的話；`system` 紀錄（移動、刪附件、engine 接回）跟 Run 合成右邊的一條時間軸，新的在上。engine 在 Run 結束時寫的那則跟 Run 那行講同一件事，不再列；Run 那行多顯示 agent 的 summary。兩邊認那則的方式都取自 core 的 `runReport`。task 詳情沒有 Runs，照舊。
- 理由：前台省的是每張卡好幾次的等、看、拖，後台只多一個 use case、一顆按鈕與一段前端；通知只用瀏覽器內建的，不加 Slack 這類要設定的東西。照推薦往下做、跳過 Split Review 都是 prompt 與 outcome 的設定，不加程式。
- 代價：照推薦往下做，錯的推薦要到 In Review 才看得到，重做比先問貴；所以預設流程留著 Split Review。通知只在分頁開著時有，瀏覽器整個關掉就沒有。
- 重新檢視：團隊要在不開看板時也收到（Slack、email）時；常常 In Review 才發現推薦答錯時。

## D123 拿掉 `ready-to-rework`：agent 開跑前讀整張卡，回饋就是一則留言

- 背景：作者問 `ready-to-rework` 真的需要嗎，`in-review` 與 `blocked` 時留言、直接拉回 `in-progress` 就好（2026-12-03）。作者的概念：AI 只要要跑，就是先知道整張 item 的狀態（task、留言、附件）再判斷。對過程式碼，擋著的有三件事：execute 範本寫死「Do not add tasks」，task 全 done 時讀到回饋也只能報 succeeded；`needsFeedback` 掛不到 execute 上，因為 `split-review` 放行與 `blocked` 接回進 `in-progress` 時都沒有新留言；dispatch 在 item 這層沒有 agent，task 全 done 時 engine 直接走 succeeded，沒有人讀那則留言。前兩件是 prompt 的事，第三件是 dispatch 唯一不符合那個概念的地方。
- 決定：
  - 預設流程拿掉 `ready-to-rework` 站與 rework 規則，`in-review` 的按鈕是 `→ In Progress` 與 `→ Done`。打回就是留一則 note、移回 `in-progress`；`blocked` 回答完拉回去是同一件事，對 agent 來說都是「上次 Run 之後人說了話」。
  - execute 範本：上次 Run 之後的 note（人的，或 review agent 的）說要改的東西，沒有 task 涵蓋時先開 task，done 的 task 不動；agent 自己發現的新工作照舊寫成留言。
  - dispatch：item 在盯的站、沒有任何 Run 在跑、上次 item 層的 Run 結束之後有人寫的 note 時，engine 先起一個 item 層的 Run（target 是 item），用 engine 內建的 prompt（`DISPATCH_NOTES`，取代規則的 worker prompt）讀整張卡、把 note 變成 task，再照舊一張 task 一個 Run。這個 agent 有 `create_task`、沒有 `set_task_status`；回報 `succeeded` 時 item 不動，留一則「Stays in …」，`needs_input`、`failed` 照規則的出口。有沒讀的 note 時 engine 也不幫 item 結算出口。`abandoned` 的 Run 不算讀過，下一輪照 `nextAttempt` 重試。
  - `needsFeedback`、`roles.rework`、`requestRework`、`POST /api/items/:ref/rework`、使用者 MCP 的 `request_rework`、看板「What to rework」的對話框、Rework 範本一起拿掉。使用者 MCP 的 `move_item` 說明改成「要打回就先 `add_comment`」。
- 理由：前台少一欄、少一個要學的站，打回與回答變成同一個動作。後台少一個開關、一個角色、一個 use case 與它的 REST、MCP、兩個對話框；多的是 dispatch 的一段認領與一份內建 prompt，只在有新 note 時才多跑一個 agent。
- 代價：沒有東西強制打回要寫回饋，忘了留言就拉回去，execute 會看到 task 全 done 直接報 succeeded，卡片彈回 `in-review`。新開的 task 不經過 `split-review`。dispatch 的 note agent 用內建 prompt，使用者改不到。
- 取代：D32 的 `ready-to-rework` 站、D33、D75、D86 與 D109 的 `rework` 角色與 `needsFeedback`、D71 的打回按鈕、D114 預設規則裡的 rework。
- 重新檢視：常有人忘了留言就打回時（考慮看板在移回 watch 站時提示留言）；有人要改 dispatch note agent 的 prompt 時（考慮規則上加第二份 prompt）。

## D124 「回覆並繼續」不只給問問題的 Run

- 背景：作者要 `needs-answers` 與 `blocked` 都有那顆按鈕（2026-12-03）。D122 只在最近一次 Run 回報 `needs_input` 時出現，split 失敗、execute 只剩 manual task、試到放棄而進 `blocked` 的都沒有，人得自己留言再拖回去。
- 決定：`answerTarget` 認的結果從 `needs_input` 放寬到 `needs_input`、`blocked_manual`、`failed`、`max_attempts`，條件照舊是那個 Run 把 item 送到現在這站，送回那條規則現在盯的站。按鈕與 `answer_item` 的字不變。`succeeded` 與規則自己宣告的結果不算：成功送進 `in-review` 的有站上的 `→ In Progress`，D122 擋掉的就是這種。
- 理由：D123 之後 agent 開跑先讀整張卡，留言再送回去在這四種情況都是對的動作。不用站上的 `outcomes`：`blocked` 可能是 split 送來的，固定一顆 `→ In Progress` 會送錯規則。
- 代價：`blocked_manual` 時 manual task 還沒做完就按下去，agent 讀完留言照樣可能再回 `blocked`。
- 重新檢視：有人要在手拖進 `blocked` 的 item 上也有按鈕時（那時要讓人選送去哪）。

## D125 看板試用回饋：Activity 一行一筆、留言用編輯器、刪自己的留言、看得出誰在講

- 背景：作者 2026-12-03 用真的 claude 把一張卡從 Ready to Split 跑到 Done，回饋六點，第 5 點（agent 留言全是 list）是 prompt 的事，先不動。
- 決定：
  - Activity：一條時間軸，每筆一顆點（Run 的點是結果的顏色，其他是灰的），每筆最多四行：做了什麼（粗一點，比標題輕一階）、從哪站到哪站、原因（有才顯示）、誰跟時間。Run 的第一行是「Ran 規則名」與結果，規則名照設定頁上的 id 原樣寫，跟「Moved」同一種字，attempt 只在大於 1 時寫，誰是規則的 agent。Run 的英文 summary 不再顯示，agent 的留言講的是同一件事。移動的紀錄靠站名加粗那個寫法（D82）切開，切不開的整行照舊。task 詳情也分成 Comments 與 Activity，`system` 的紀錄只在 Activity，跟 item 用同一個元件畫。窄螢幕時 item 詳情的 Tasks 與 Comments 排在附件與 Activity 上面：Activity 變成時間軸之後會越來越長，排上面會把決定的按鈕推到很下面。
  - 留言框換成跟 Body 一樣的編輯器（item 與 task 都是）。原本是純文字框，存的卻當 markdown 顯示，開頭打 `>=22.12` 會變成引用、`>` 不見。編輯器的 label 用 `aria-labelledby` 指到看得見的那行字，因為傳給 UEditor 的 props 換物件就會重建編輯器。
  - 刪留言：`TrackerPort.deleteComment(target, id)`，sqlite、Jira、範例的 memory tracker 都實作，契約測試多一條（只有自己那張 unit 刪得到、版本不動）。use case `deleteComment` 只讓人刪自己寫的 `note`：有登入時 comment 的 `authorName` 要等於登入者的 displayName；沒開登入時只有一個人在用，人留的 note 都算他的，因為 Jira 會把 souzu 寫的留言掛在 engine 的 Jira 帳號名下，比名字對不起來。agent、engine 的留言與按鈕留下的 `system` 不給刪。刪完原本留一則「Deleted a comment.」（D74），D151 拿掉。看板的詳情回傳每則留言帶 `mine`，只有自己的有垃圾桶，按兩次才刪。REST 是 `DELETE /api/items|tasks/:ref/comments/:id`，使用者 MCP 加 `delete_comment`（D57）。
  - 誰在講：留言卡片前面有圖示（人、bot、engine 齒輪），名字加粗；agent 的卡片是淡淡的主色底，engine 的是灰底。
  - 編輯器工具列：H2 換成「Text / H1 / H2 / H3」下拉，加 Link 與分隔線。task list、表格、文字顏色不做：task list 轉不成 Jira 的 ADF。
- 理由：前台每一點都是作者跑一次真的流程就卡到的；後台多的只有刪留言的一個 port 方法，兩個 tracker 各幾行。
- 代價：ownership 靠顯示名稱比對，改了名字的人刪不到自己以前的留言。沒開登入時，別人直接在 Jira 寫的 note 也會有垃圾桶，engine 的 Jira 帳號沒有權限刪時照 Jira 回的錯誤顯示。
- 重新檢視：有人需要刪別人的留言（管理員）時；Jira 使用者要 task list 時（要先讓 ADF 轉換認得它）。
- 後續（2026-12-30，作者自測）：卡片動過很多次之後，右邊的 Activity 比左邊長很多，左邊空一大片。item 詳情先列最新的五筆，更早的收在「Show N earlier」後面，每次打開都從收起來開始。task 詳情只有一欄、Activity 在最底下，不會擠出空白，照舊全列。
- 後續（2026-12-30，作者自測）：在詳情換 epic，Activity 沒有馬上多一行。往下查是兩個原因：
  - 詳情靠看板看到的變化決定要不要重讀，epic、到期日、估點在本機看板上改了不會換版本，沒列進去。補上，並且在詳情改這幾欄之後，看板沒有那張卡時自己重讀。Roadmap 展開的清單也跟著詳情的改動更新。
  - 包在 tracker 外面的每一層各自接 `assign`、`setEpic`、`setDueDate`、`setEstimate`，各漏了幾個：設到期日或估點回來的 item 沒有 epic；幾站共用一個 tracker status 時（D104）或沒對到站的（D134），回來的是錯的站。四個收成 `decorated-items.ts` 的 `fieldChanges`，之後新增一種改單一欄位的方法，加在那裡。

## D126 規則的 prompt 像終端機一樣補完 skill

- 背景：作者想在 Workflow 頁的 Prompt 打 `/sdd:apply` 時有提示和顏色，像 claude 的終端機（2026-12-03）。先實測 headless 的 `claude -p`（照 runner 的旗標，掛一個臨時 plugin）：slash 指令只有在 prompt 第一行才由 CLI 展開；夾在文字中間時，是模型自己去叫那個 skill，標了 `disable-model-invocation` 的叫不到。souzu 的 prompt 第一段永遠是 engine 契約，所以規則 prompt 裡只有模型叫得到的 skill 有用。
- 決定：
  - `RunnerPort.skills()`（選用）回傳這個 agent 自己叫得到的 skill，名字照 prompt 裡 slash 後面的寫法（`sdd:apply`）。claude runner 讀 Agents 頁勾的 plugin 資料夾裡每個 `SKILL.md` 的開頭，跳過 `disable-model-invocation: true` 與沒有描述的。單一 skill 的來源照舊包在叫 `skills` 的 plugin 裡。CLI init 的清單不用：它分不出哪些只能手動叫，還混著 claude 內建的。機器設定（「Use this machine's Claude setup」）帶進來的 skill 不列。
  - `GET /api/agents/skills` 回每個 agent 的清單，權限跟改流程一樣。
  - Prompt 欄位換成 `PromptInput`：純文字的 textarea 照舊，存的是打的字；後面墊一層同樣等寬、同樣大小的鏡像，把這條規則的 agent 叫得到的 `/plugin:skill` 上色。游標在一行的最後、前面打著 `/` 開頭的字時，鏡像在游標後面接上第一個符合的剩下部分（灰字）與還有幾個符合（`+N`），下面一行顯示它的描述；Tab 補上，Esc 收起來。
  - 不做「在 prompt 前面掛一個指定 skill」的欄位：要展開就得排在契約前面，整段契約會變成那個 skill 的參數；能換到的只有只准人叫的 skill，那類通常是作者不想讓它自己跑的。
- 理由：前台省的是記 skill 名字和打錯字；後台多一個選用的 port 方法、一個讀 `SKILL.md` 開頭的小函式、一個元件。沒換成富文字編輯器：prompt 經過 markdown 轉換會被改字。
- 代價：灰字只在行尾出現，行中間打不會提示；鏡像跟 textarea 要同字型同大小，改其中一邊的樣式要一起改。
- 重新檢視：要列機器設定或 repo 裡的 skill 時；有人要在行中間也能補完時。

## D127 `souzu start -d`、`stop`、`status`

- 背景：作者 2026-12-03 想讓 `souzu start` 不佔著終端機，要停的時候也有指令。之前只能自己 `nohup ... &`，停要找 pid 去 kill。
- 決定：
  - 照 `pg_ctl` 的形狀：一個 data dir 一個 engine，pid 檔放 `<dataDir>/souzu.pid`，背景的輸出 append 到 `<dataDir>/souzu.log`，等真的起好才回來。
  - pid 檔由 engine 自己寫，在 port 開始聽、啟動訊息印完之後；收到 SIGINT、SIGTERM 時只刪內容是自己 pid 的檔（`pnpm dev` 重啟時下一個可能已經寫了）。前景的 `souzu start` 也寫，所以 `stop`、`status` 對它一樣有效。
  - `start -d` 用同一組參數（`--config` 照帶）spawn 一個 detached 的自己，看到 pid 檔變成子程序的 pid 才算起好，印出子程序這次寫進 log 的內容（data dir、setup token、看板網址都在裡面）。子程序先結束就印同一段並 exit 1；60 秒還沒起好就說它還在起、去看 log。pid 檔裡的 engine 還活著就拒絕。
  - `stop` 照 Docker：SIGTERM，10 秒後還在就 SIGKILL。沒在跑時印一行、exit 0，跟 `docker stop` 一樣能重複打。
  - `status` 照 `pg_ctl status`：在跑 exit 0，沒在跑 exit 3。
  - 程式放在 `server` 的 `engine-process.ts`，CLI 照 D98 只做參數解析。
- 理由：souzu 的 `engineId` 本來就是「主機名:dataDir」，一個 data dir 就是一個 instance，pid 檔跟著放最自然。沒照 Caddy 拆成 `run`（前景）與 `start`（背景）：現在的 `start` 是前景，拆了等於翻掉它的意思。沒照 pm2 另養一個常駐的管理 process：一個 instance 只有一個 process，不值得。`stop` 不無限等，因為 agent 卡住時 engine 可能遲遲不結束。
- 代價：pid 被系統重新分配給別的 process 時，`status` 會誤以為還在跑，`stop` 會送訊號給那個 process。engine 被 SIGKILL 時跑著的 agent CLI 不會被一起收掉（跟 Ctrl+C 一樣，待釐清 7）。前景的 `souzu start` 不檢查 pid 檔，同一個 data dir 起兩個前景 engine 仍然只有 tracker 的心跳擋（sqlite 沒有心跳）。
- 實測：`engine-process.test.ts` 四條（認得自己寫的 pid 且只刪自己的、crash 留下的檔算沒在跑、第二次 `start -d` 被拒、啟動中掛掉只印這次的 log）。`pnpm verify:cli-install` 用 tarball 裝好的 `souzu` 多跑一段：`start -d` 回來、`status` 是 0、`/api/board` 有回應、第二次 `start -d` 被拒、`stop` 之後 `status` 是 3、port 不再回應。SIGKILL 那條沒有實測。
- 重新檢視：要開機自動起、掛了自動重啟時（改成產生 launchd 或 systemd 的設定，不是自己寫 supervisor）；Windows 要支援時（沒有 SIGTERM，`process.kill` 會直接殺掉）。

## D128 抓過的 plugin 來源不擋啟動，同一個 repo 只抓一次

- 背景：作者 2026-12-03 發現 Agents 頁加了六個 plugin 之後 `souzu start` 變慢。實測 `souzu doctor`（跟 start 同一條路）4.54 秒，讓 git fetch 直接失敗只要 0.57 秒：差的那 4 秒是六個來源各自 fetch 同一個 `eli-marketplace` 的 `main`，全部抓完 runner 才建、server 才開始聽。doctor 起 `claude -p` 讀 init 只要 0.21 秒，不是原因。
- 決定（修改 D118「存檔與 engine 啟動時建 runner 就抓一次」）：
  - 每個 git 來源都有抓過的 commit 時，runner 直接用手上的建起來，fetch 在背景跑，抓完後面的 Run 用新的，跟 D120 的 repo 一樣。有任何一個從來沒抓到過，才照舊等它抓完，抓不到就不建 runner。
  - clone 照 url 加 ref 共用一份（`dataDir/plugins/git/<hash>`），同一個 repo 同一個 ref 的來源一次 fetch，再各自解出自己的資料夾；兩個 agent 同時抓同一個 repo 也是同一次。
  - 背景那次還沒抓完時開工的 Run 不再排一次「超過一小時」的 fetch。
- 理由：抓過的版本本來就是抓不到時的退路（D118），啟動時拿它先跑，跟一小時後背景再抓是同一回事。共用 clone 沒有代價，只少抓。
- 代價：啟動時背景 fetch 失敗不會出現在啟動印的 doctor 警告裡，要看 Agents 頁的來源狀態或下一次檢查。存檔沿用抓過的來源也不再等 fetch，要最新的按 Update plugins。舊版每個來源底下的 `repo.git` 不再用，留著要自己刪。
- 實測：`plugin-sources.test.ts` 加一條（同 repo 同 ref 的兩個資料夾問 remote 一次，另一個 ref 另外一次），`index.test.ts` 加一條（抓過一次後 remote 刪掉，第二次建 runner 不是 Promise、背景的錯誤之後出現、commit 還在）。
- 重新檢視：要讓啟動時就知道 plugin 有沒有更新失敗時。

## D129 Tracker 頁查完只有一個選項的欄位直接選好，Jira 有 Blocks 就只給 Blocks

- 背景：作者 2026-12-03 看 Tracker 頁的 Jira 表單，覺得要填的太多。按 Look up 之後三個下拉一個都沒選，可是 KAN 的 sub-task type 只有 `Subtask`（`10007`），link type 有 `Blocks`（`10000`），真正要人挑的只有 item 的 type（`任務` 或 `故事`）。S12b 的 `init` 原本就是「有 `Blocks` 就直接用，沒有才列出來讓人挑」，搬進 `forms.tracker.choices`（W6b）時變成只把 `Blocks` 排第一。
- 決定：
  - 頁面按 Look up 查回來後，還空著而且只有一個選項的 `select` 欄位直接選好。已經有值的不動。這條對所有 plugin 的表單都一樣。
  - `jira-cloud` 的 `dependencyLinkType` 選項：site 有叫 `Blocks` 的 link type 就只回它，沒有才回全部，回到 `init` 當時的行為。
  - 欄位不減：七欄都還是必填，連線的四欄本來就省不掉，item 的 type 有多個時一定要人挑。
- 理由：只有一個選項的下拉沒有東西可選，讓人點一次只是多一步；KAN 上從要點三個下拉變成點一個。
- 代價：site 有 `Blocks` 卻想用別的 link type 表示相依，頁面上選不到，要改 store 裡的 options。現在沒有這種需求。
- 重新檢視：有人要用 `Blocks` 以外的 link type 表示相依時。
- 修改（2026-12-04，作者測試少 stage 的 Jira 時提出）：查回來時，還空著的必填 `select` 一律選第一個選項，不再只管只有一個選項的欄位。item 的 type 有多個時也先帶第一個，人看得到、可以改，作者認為少點一次比較重要。代價：帶到的 type 不是團隊開卡用的那個，存檔不會報錯，engine 只是讀不到那些卡；選填欄位照舊留空（D133）。

## D130 postgres 同時當 store 與 tracker，store 在 `init` 選

- 背景：作者 2026-12-03 想多支援一個資料庫，證明第三方能接自己的 DB。store 到現在只有 sqlite 一個實作，D88 之後的「真的第二個實作等 postgres」一直沒做；tracker 已經有 sqlite 與 Jira 兩個。
- 決定：
  - 新的 `@souzu/postgres` 跟 `@souzu/sqlite` 一樣，一個 package 提供 store 與 tracker 兩個角色。同一個 database 裡兩邊的表分開，各自帶 migration。先做 store（P1），tracker 下一片（P2）。
  - 資料庫類 plugin 自己就能提供兩個角色；Jira 只當 tracker，store 用 config 裡設的那個，沒設是 sqlite。tracker 與 store 仍是兩個角色，因為 tracker 可能是別人的系統，放不了 Run、lease、暫停旗標。
  - store 不在頁面上換。頁面上的帳號與每一頁的設定都存在 store 裡，從頁面換 store 等於要整包搬資料再重啟；server 寫回 config 檔也不行，container 裡常是唯讀的 ConfigMap，連線密碼會變成明文。store 照 D91、D105 留在啟動設定，由 `init` 問。
  - 換 store 只是改 config 指向哪一個，不搬資料：從 postgres 改成 sqlite 再改回來，postgres 上原本的資料還在；sqlite 那段期間新增的留在 sqlite，不合併。
  - 已經有 config 時重跑 `init` 改成三選一，預設是取消：取消什麼都不動；只改設定時重寫 config，資料夾不動；清掉本機資料時刪掉 `tracker.db`、`store.db` 與 clone，`secret.key` 與 `.env` 留著，不然切回 postgres 時存在那邊的 secret 解不開。原本的「Delete it all and start over?」會連 `secret.key` 一起刪。
  - postgres 的 tracker 連線沒填時用 store 那條，同一個 postgres 不用填兩次。
  - 契約測試比照 Jira（D66）：根目錄 `.env` 讀到 `POSTGRES_URL` 才跑，讀不到就 skip，CI 不跑。
- 理由：前台省的是部署的人寫一次連線，後台要是讓頁面換 store，得多一套跨 plugin 的搬資料機制與一個把 admin 帳號弄丟的坑，不划算。
- 代價：跑一陣子才想從 sqlite 換到 postgres 的人，資料不會跟過去，要等搬家的功能。
- 重新檢視：有人要把既有的 sqlite 資料搬到 postgres 時。
- 實作（P1，2026-12-03）：
  - driver 用 `pg`（node-postgres），pool 開 `allowExitOnIdle`，`souzu pause` 這類開了 store 就結束的指令不會被閒置的連線卡住。plugin 的 options 只有 `url`。
  - schema 直接寫成 sqlite store 現在的形狀，一支 migration；還沒上線，不重演 sqlite 的歷史。時間跟 sqlite 一樣存 ISO 字串，設定與 denials 存 JSON 文字，讀回來跟存進去的一字不差。`seq`（bigserial）代替 `rowid` 排同一毫秒寫進的列。版本記在 `store_migration` 表，跑之前拿 `pg_advisory_lock`。
  - sqlite 是單一連線、同步執行，比較再寫入天生不會被插隊；postgres 的 compare-and-set 改成一句 SQL 或靠唯一鍵：`setItemStatus` 每種情況一句，`saveSettings` 撞到 `(doc, version)` 主鍵就是 `SettingsConflict`。
  - `init` 問 postgres 的連線字串後先用 plugin 開一次 store，連不上就重問，所以寫出的 config 一定指向連得上的資料庫。值寫進 config 旁的 `.env`（權限 600，同名的行換掉），config 寫 `${POSTGRES_URL}`。環境變數優先於 `.env`（D49），shell 裡已經有不同的 `POSTGRES_URL` 時會警告，種預設流程時用的是剛問到的那個。
- 實測（P1）：`pnpm check` 沒有錯誤，`pnpm test` 49 個檔案 629 條全過。`postgres` 的 store 契約 29 條對真的 postgres 18 全過，另有三條：沒給 `url` 先拒絕、兩個 pool 同時 migrate 只跑一次、同一個資料庫上第二個 engine 讀得到第一個寫的暫停旗標。`init` 多兩條：「只改設定」留下資料與原本的流程；postgres 先給連不上的網址會重問，config 只有 `${POSTGRES_URL}`、`.env` 權限 600、沒有 `store.db`、預設流程寫進 postgres。原本「重新開始」那條加上 `secret.key` 留著。手動：config 的 store 指向 postgres，`doctor` 0 errors，`souzu start` 印出 `store: @souzu/postgres`、看板 200，Resume 與 General 頁存檔後 postgres 的 `engine_state` 與 `settings_version` 都有，`dataDir` 沒有 `store.db`；重啟後 poll 還是存的 7 秒、引擎還開著。沒加 E2E：這片沒有新的畫面，E2E 換成 postgres 要另外一組環境，先不做。
- 實作（P2，2026-12-03）：
  - tracker 跟 store 同一個 package、同一個資料庫，表分開，版本記在 `tracker_migration`。sqlite 版靠單一連線不被插隊的地方都改成一句 SQL：label 存 `text[]`，加減用 `array_remove`／`array_append`；ref 的號碼用 sequence；rank 用一句 `UPDATE … WITH`。
  - sqlite 的 tracker 不寫心跳，因為只有一個 process 打得開那個檔案；postgres 好幾台機器都連得到，所以跟 Jira 一樣實作 `readHeartbeat`、`writeHeartbeat`，存在只有一列的 `tracker_heartbeat`（D66）。
  - 表單兩欄：`url` 是 secret、選填，留空時用 store 那條（engine 先開 store 再開 tracker，plugin 記下 store 的連線）；store 不在 postgres 又沒填時，存檔被拒並講明原因。`refPrefix` 跟 sqlite 一樣。
- 實測（P2）：tracker 契約 34 條對 postgres 18 全過，心跳那條第一次真的跑到。另有三條：前綴格式不對在連線前就拒絕、ref 照前綴依序編號、`url` 留空時建在 store 的資料庫。手動：store 是 sqlite 的 engine，在 Tracker 頁選 Postgres，留空存檔看到「store 不在 postgres」被拒；填連線與前綴 `PG` 存檔，New item 建出 `PG-1`，重新整理還在，postgres 的 `work_unit` 與 `tracker_heartbeat` 都有資料，重啟 engine 後看板照樣讀到 `PG-1`。兩個 engine（不同 `dataDir`，store 與 tracker 都在同一個 postgres）：A 跑著時 B 的 `doctor` 報「another engine runs the rules on this project」並點名 A，`start` 也拒絕；A 用 Ctrl+C 關掉後 `tracker_heartbeat` 清空，B 馬上起得來。
- Tracker 頁的用字（2026-12-03，作者同意，改 T1 定的「Local」）：多了 Postgres 之後，「Local」跟它並排會讓人以為 Postgres 不在本機，其實兩個都是資料庫，差在放哪裡。選項改成照技術叫：`SQLite`（Files in this folder）、`Postgres`、`Jira`、`Another plugin`，每個帶一句說明。欄位名稱跟視窗標題重複都叫 Tracker，改成 `Kind`。

## D131 store 也能在介面上換，換過去就是那個 store 自己的世界

- 背景：作者 2026-12-03 試 P2 時提出：tracker 與 store 想怎麼配都應該可以，而且都在介面上設定；Tracker 頁的 Another plugin 本來是要給一整包第三方資料庫（同時有 store 與 tracker）用的。D130 把 store 留在 `init` 與 config，理由是換 store 會把介面自己站的資料換掉。作者的回答是：換過去就當成重新 `init`，原本的狀態本來就不跟過去。
- 決定（修改 D130「store 不在頁面上換」）：
  - tracker 與 store 任意搭配。Tracker 頁的選項不跟著 store 過濾，存檔時真的載一次 plugin，連不上就擋。tracker 沒存過時，預設是 store 的那個 plugin（它也提供 tracker 的話），否則 sqlite。
  - plugin 多一個 `forms.store`，格式跟 `forms.tracker` 一樣。`init` 與介面都照它畫 store 的表單，postgres 也改用它，`init` 裡不再寫死 postgres 的問題。secret 欄位的值在 `init` 寫進 config 旁的 `.env`，config 寫 `${VAR}`。
  - 介面換 store 的語意是換到另一個世界：新 store 有什麼就是什麼，空的就跟剛 `init` 完一樣（預設流程、引擎暫停、沒有帳號）；換回原本的，原本的資料都還在（D130 的指標語意不變）。卡片在 tracker 裡，換 store 不會刪卡片，但「看板接哪個 tracker」存在 store 裡，所以會跟著變。
  - 指標寫在 `dataDir`，比 config 的 `store` 優先；`start`、`doctor`、`pause`、`resume`、`status` 都從 config 載入那一層讀它，所以 CLI 跟介面看到的是同一個 store。
  - 新 store 用 `auth-builtin` 又沒有 admin 時，setup token 只印在啟動 log，瀏覽器前的人看不到，所以換之前先在畫面上給 setup 連結。存檔後 engine 自己重開。
- 理由：作者把換 store 定義成重新開始，D130 擔心的「狀態要搬家」就不存在了；剩下的是指標放哪裡、重開、拿到 admin 三件事，都做得到。`forms.store` 讓 sqlite、postgres 與第三方用同一套流程，第三方的 store 才真的接得進來。
- 代價：store 的來源多一層（`dataDir` 的指標蓋過 config），config 寫的 `store` 不一定是正在用的，`doctor` 與啟動訊息要印出實際用的是哪個、從哪裡來。engine 要能自己重開。
- 重新檢視：有人要換 store 時把資料一起搬過去時。
- 實作（P3，2026-12-03）：`definePlugin` 的 `forms` 多一個 `store`，postgres 用它描述 `url`（secret、必填）。`init` 的 Store 是 sqlite、postgres、Another plugin（填套件或資料夾，找不到或不是 store 就重問）三選一，接著照 `forms.store` 問：`text`、`textarea`、`secret`、`boolean` 與有固定選項的 `select` 會問，其他種類請人自己寫進 config。問完用那些值開一次 store，開不起來整份重問；沒有欄位的（sqlite）不先開，不然最後一題還沒答就多出 `store.db`。secret 的值寫進 `.env`，名字是 `SOUZU_STORE_` 加欄位的點路徑轉大寫（P1 的 `POSTGRES_URL` 改成 `SOUZU_STORE_URL`，還沒上線，不留舊名）。tracker 沒存過時由 `readTrackerSettings` 看 store 的 plugin 有沒有 tracker 決定預設。
- 實測（P3）：`pnpm check` 0 error，`pnpm test` 50 個檔案 668 條全過。`init` 多一條：Another plugin 先填不存在的套件會重問名字，token 錯會整份重問，config 寫 `${SOUZU_STORE_AUTH_TOKEN}`、`.env` 只有那個值，store 開的時候拿到真的值；postgres 那條改成 `SOUZU_STORE_URL`。tracker 設定多一條：同時有 store 與 tracker 的 plugin 當 store 時，沒存過的 tracker 預設是它，只有 store 的 plugin 時是 sqlite。手動：config 的 store 是 postgres、tracker 從沒存過，啟動印出 `tracker: @souzu/postgres`，Tracker 頁顯示 Postgres，新卡 `TSK-1` 寫進 postgres，資料夾裡沒有 `tracker.db` 也沒有 `store.db`。
- 實作（P4，2026-12-03）：
  - 指標是 `<dataDir>/store.json`，options 整包用 `secret.key` 封起來（讀它不需要 plugin 的表單），`loadConfig` 讀到就蓋過檔案的 `store`，`Config.storeSource` 記是 `board` 還是 `config`；`start` 印出「picked on the Store page」，`doctor` 的 store 錯誤也這樣標。`pause`、`resume` 這些指令都走 `loadConfig`，所以跟介面看到同一個。
  - Store 頁（齒輪底下，只給 admin）的表單是 plugin 的 `forms.store`，secret 只寫不讀，同一個 plugin 留空沿用。存檔：有 agent 在跑就擋，用新的 options 開一次 store，開不起來就擋；新 store 要建 admin 時先產生 setup token，寫指標，回應送出後重開。
  - 重開在同一個 process：收掉 server（連線一起關）、輪詢與 enforce 的 timer、清心跳，再照新的指標從頭 boot。訊號處理只綁一次，指向目前那個 engine。pid 檔、`start -d` 都不受影響。
  - setup token 改成檔案還在就沿用，重開後印出來的跟 Store 頁拿到的是同一把。
  - 舊的 session 屬於離開的那個 store，看板在重開後打 API 會拿到 401、自己切到登入頁，連 Store 視窗一起卸掉，所以 setup 連結不顯示在視窗裡，而是等 `/api/health` 回來後直接開它；沒有 setup 就回首頁。
- 實測（P4）：`pnpm check` 0 error，`pnpm test` 51 個檔案 672 條全過；Store 頁的單元測試四條：只有 admin、開不起來就不換也不重開、換了以後 `loadConfig` 讀到指標而且 secret 不回傳、留空沿用、有 agent 在跑就擋、沒有 admin 的 store 給的 setup 連結跟下次開機用的是同一把。手動（`auth-builtin`）：在 sqlite 建 admin `onsqlite`；Store 頁換 Postgres，engine 重開成 `store: @souzu/postgres (picked on the Store page)`、tracker 跟著預設成 postgres，畫面自己開到 setup 並帶好 token，建 `onpg` 進 postgres；Store 頁上連線字串只顯示「Saved. The value can't be shown again.」，`store.json` 裡搜不到明文；換回 SQLite，engine 回到 sqlite、不要 setup，用 `onsqlite` 登得進去。第一次手動時視窗被 401 卸掉、看不到 setup 連結，所以改成直接開連結。

## D132 `init` 不問 store，一律從 sqlite 開始

- 背景：作者 2026-12-03 看到 P4 之後 `init` 還在問 store，提出直接預設 sqlite、要換再到介面上換。
- 決定（修改 D130「store 由 `init` 問」與 D131 的 `init` 問答）：
  - `init` 拿掉 Store 那題，寫出的 config 沒有 `store`，起來就是家目錄裡的 sqlite。
  - 換 store 只有 Store 頁一個入口（D131）。config 的 `store` 照樣讀，給不跑 `init` 的部署（container、手寫 config）用，secret 自己用 `${VAR}` 放環境或 `.env`。
  - `init` 不再寫 `.env`。重跑 `init` 的三選一不變，「清掉重來」照樣留 `.env` 與 `secret.key`：`.env` 可能有人自己放的變數，`secret.key` 解得開 Store 頁存過的別的 store。
- 理由：P4 之後換 store 本來就等於換到另一個世界，`init` 先問一次是同一件事的第二個入口。前台少一題、少記一個 `SOUZU_STORE_*` 的命名規則；後台少一套表單問答、`.env` 寫入與連線重試，Store 頁已經有一樣的表單與「先連一次」。
- 代價：一開始就想用 postgres 又開了登入的人，要先在 sqlite 建一次 admin，換過去再照 setup 連結建一次。
- 重新檢視：有人要 `init` 一次就落在別的 store、不想先過一次 sqlite 時。
- 實作（T5，2026-12-03）：
  - `init.ts` 拿掉 store 問答、`.env` 寫入與 `SOUZU_STORE_` 的命名；`loadStoreForm`、`loadStore` 照樣由 Store 頁使用。`@souzu/cli` 拿掉只有那條 postgres 測試在用的 `pg`、`@types/pg`。
  - `init` 選的 agent 只種進 sqlite 的流程。Store 頁換到還沒有流程的 store 時，用目前流程第一條規則的 agent 種預設流程，不然新的 store 會照「沒存過就跟著第一個 agent」變回 claude（D114）。已經有流程的 store 不動，其他東西照 D131 都不帶過去。
  - `storeSource` 多一個 `default`：config 沒寫 `store`、也沒有指標時，Store 頁寫「Now the default」，不再說是 config 檔的。
  - 測試不讀真的 `~/.souzu`：`config.test` 每條先把 `SOUZU_DATA_DIR` 指到暫存資料夾，`doctor.test` 的 config 帶自己的 `dataDir`。P4 之後家目錄有 `store.json` 時，這些測試會讀到它而失敗。
- 實測（T5）：`pnpm check` 0 error（`repos.ts` 一個原本就有的 warning），`pnpm test` 51 個檔案 672 條全過。`init` 的測試拿掉 Another plugin 與 postgres 兩條，其他的答案少掉 Store 那格；第一條多驗 config 沒有 `store`，`doctor` 照樣過。Store 頁多一條：目前流程用 codex 時，換到空的 store 會種 codex 的預設流程，換到已經有流程的不動。config 多驗 `default` 與 `config` 兩種來源。手動：`init` 只改設定後起 engine，在 Store 頁把 SQLite 換成 Postgres（空的 schema），看板空、引擎暫停、postgres 建出 14 張表；換回 SQLite，原本的卡還在、引擎沒暫停。

## D133 tracker 可以只接某個人的 item，心跳照 assignee 分開記

- 背景：作者 2026-12-03 想在金店的 Jira project 上用 souzu 跑自己的卡，別人照原本的方式工作。Jira tracker 讀整個 project，別人在 In Progress 的卡會被 execute 認領。作者有兩種用法：一個 souzu 大家一起用（不篩），或只有自己用 souzu（只接自己的）。
- 決定（修改 D66 的「一個 project 只有一個心跳」）：
  - TrackerPort 多一個選用的 `assignee`。設了之後 engine 認領、接回、dispatch 讀 item 時只看指派給他的；看板列他的與沒指派的，切「Everyone's」看全部。看板這一半已被 D144 推翻。task 不篩，跟著它的 item 走。沒設跟原本一樣。
  - 新建的 item 不指派。要讓 engine 接，就在詳情頁或使用者 MCP（`assign_item`、`list_people`）指派給那個人。tracker 有 `assign` 與 `people` 才有這個功能，sqlite 與 postgres 沒有。
  - Run 跑到一半，item 被改指派給別人或沒人，跟被移走一樣是 soft cancel，原因記成 `moved`，不自動接回。
  - 心跳帶它接誰的 item，每個 assignee 寫在自己的地方（Jira 是 `souzu.heartbeat.<accountId>`，沒設的是 `souzu.heartbeat`）。兩個 engine 會搶同一批 item 才擋：其中一個沒設，或兩個設同一個人。判斷在 core，tracker 只負責讀寫。
  - 表單欄位多一個 `narrows`：只縮小範圍的欄位改了不算換 tracker，看板有卡也能存；但新的範圍有別的 engine 在跑時照樣擋，舊的心跳照樣清掉。
- 理由：「看得到」跟「會去跑」拆開，新建的卡不會一建就被自己的篩選濾掉，別人的卡也不會被搶。心跳照範圍分開，才撐得起「各自開、各接各的」；照 engine 數擋會把不會撞的也擋掉。
- 代價：TrackerPort 多 `assignee`、`assign`、`people`，`readHeartbeat` 換成 `readHeartbeats`（testkit 契約跟著改）；engine 多包一層 tracker；選填的下拉多一個清空的選項，D129 的自動選只對必填的格子。
  - split 拆出的 sub-task 與 agent、engine 的留言照樣寫進 Jira，同一個 project 的人看得到。作者 2026-12-03 確認沒關係：卡是他自己的，不另外把 task 與留言搬進 store。
- 重新檢視：要照 label、component 或 JQL 篩，不只指派人時；sqlite 或 postgres 要有使用者與指派時；task 也要各自指派時。
- 實作（T6，2026-12-03）：core 的 `assignedOnly` 包 engine 用的 tracker，每次 `list` 都重讀 assignee，因為 Tracker 頁存檔會換掉正在用的 tracker；第一次手動時 engine 啟動時還沒設，包裝就固定成不篩，B 卡被認領後才被收掉，改成每次重讀。Jira 讀 `assignee` 欄位、`PUT /issue/{key}/assignee`、`/user/assignable/search` 只留 `accountType` 是 `atlassian` 的人；心跳先列 project property 再讀每一顆。Tracker 頁的指派那格查完停在「Everyone's items」，選填的下拉在還沒查之前顯示 placeholder，不顯示清空的值。
- 實測（T6）：`pnpm check` 0 error（`repos.ts` 原本就有的 warning），`pnpm test` 全過。core 多 4 條（engine 只讀那個人的 item、看板列他的與沒指派的、被改指派的 Run 記 `moved`、包好之後才設 assignee 也照篩）、心跳多 1 條（篩不同人放行、有一邊沒篩或同一個人擋）；testkit 的 tracker 契約多 1 條（指派與取消指派不動 version），心跳那條改成讀回的清單裡有它，在真的 KAN 上跑過；Jira 多 1 條（設了 assignee 的心跳跟沒設的分開、清掉一個不影響另一個）；Tracker 頁多 1 條（看板有卡時改 `narrows` 的欄位可以存，新範圍有別的 engine 時擋）；web 多 1 條（選填的格子不自動選）。手動（8795 另起一台、fake runner、KAN）：Tracker 頁查完指派停在 Everyone's，選自己存檔，看板上有兩張卡也存得進去，右上角出現「Everyone's」；兩張卡進 In Progress 後 Resume，只有指派給自己的那張開跑；詳情頁把它改成 Unassigned，Run 標成 `moved` 收掉、留下「Unassigned.」；把另一張指派給自己，下一輪開跑、留下「Assigned to bingyi Ye.」。這個 Jira 站只有一個人能指派，「別人的卡被濾掉」只在單元測試驗過。沒加 E2E：只有 Jira 有這個功能，KAN 只有一個人。

## D134 沒對到任何一站的 tracker status：讀成一站，也能一鍵補站

- 背景：作者 2026-12-03 提出兩種情況：Jira 的 status 比 souzu 的站多，想讓 souzu 補成一樣多；還有沒補之前，那些卡要有地方放。原本 Jira tracker 只查對照裡的 status，沒對到的卡在看板上直接看不到，只有 `doctor` 會警告看板欄位。
- 決定：
  - 流程的 `roles` 多一個選填的 `unmapped`：tracker 上 status 沒對到任何一站的 item 出現在那站，沒設是 `entry`。
  - core 包一層（`withUnkeyedItems`）：要那站的 item 時，多問 tracker 一次 `listUnkeyed`，讀回來的當成那站；從那站移走時，用 item 在 tracker 真正的 status 當 `expectedFrom`。tracker 只要多一個選用的 `listUnkeyed`，sqlite 收任何 key，沒有這種 item，不用實作。
  - Jira 的 `transition` 收到不是任何一站的 `expectedFrom` 時，當成 Jira 自己的 status id。
  - Workflow 頁多一顆按鈕，把沒有站用到的 tracker status 各補一站，插在「tracker 順序比它前面的最後一站」後面，所以站的順序跟 tracker 一樣。補的只是草稿，名字、角色、規則都還要人自己接，按 Save 才存，照原本的檢查走。Jira 的 `listStatuses` 改成照第一個看板的欄位排，看板上沒有的放最後。
- 理由：卡不能消失，這是前台最大的認知負擔；包一層讓 tracker plugin 只多一個查詢，移動的語意不變。補站放前端草稿，不另開 API，存檔的檢查一條都不用多寫。
- 代價：要那站時 Jira 多一次搜尋；站的 ID 從名字轉，中文名字轉不出來，退回 `status-<id>`，要自己改。
- 重新檢視：同一組共用 key（D104）的站被當成 `unmapped` 時，從那站在組裡移動只寫 store、不動 Jira，卡在 Jira 上留在原本沒對到的 status；有人在意時再處理。
- 實作（T7，2026-12-03）：core 的 `withUnkeyedItems` 包在 `withSharedStatuses` 裡面；`get`、`updateItem`、加減 label、`assign` 回來的 item 也照樣換站。Workflow 頁的角色多一格「Cards in a status no station has show in」，只有 tracker 有 status 清單時出現。
- 實測（T7）：core 多 3 條（只在要那站時出現、從那站移走照 tracker 真正的 status、沒有 `listUnkeyed` 的 tracker 不包）。手動（8796 另起一台，接新開的 team-managed project `MID`，status 是待辦事項、進行中、審核中、完成，跟金店一樣）：souzu 只設 To Do、In Progress、Done 三站，`MID-1` 放在 Jira 的審核中，看板上出現在 To Do；Workflow 頁按「Add the tracker's other status」，審核中插在 In Progress 與 Done 之間，存檔後卡跑到新的那一欄。存回三站、卡移回審核中，從 To Do 拖到 In Progress，Jira 上變成進行中。第一次手動時這一拖會失敗：Jira 的 `transition` 把原始 status id 丟給對照轉換，對照裡沒有它，所以補了上面那條。

## D135 從 Workflow 頁把站推到 Jira：補 status、排看板，不刪

- 背景：作者 2026-12-03 想讓 Jira 的 status 跟 souzu 的站一樣多，順序也一樣，改之前要有警告（待釐清 14 的「代為去改 Jira」）。
- 決定：
  - TrackerPort 多一個選用的 `pushStatuses(stations, preview)`。預覽只讀；真的做時，每個在 Jira 沒有 status 的站加一個（同名的直接用），各一條從任何 status 都能進來的轉移，再把第一個看板的欄位排成站的順序，回傳新的 key 與看板有沒有排好。
  - 站的分類：新卡那站是待辦、完成那站是完成、其他是進行中，照 Jira 的三種分類。
  - Workflow 頁的「Push the statuses to the tracker」只給 admin，因為改的是別人系統的 workflow，比改 souzu 的流程重。先預覽，警告這會影響所有用這個 project 的人，確認後才改；新的 key 填進草稿，按 Save 才存。不進使用者 MCP，跟流程設定一樣。
  - 只支援 team-managed；company-managed 的 workflow 是跨 project 共用的，回錯請人找 Jira admin。
  - 不刪 status。沒有站用到、task 也沒用到的 status 列在預覽裡，請人在 Jira 自己刪。
- 理由：
  - 刪不掉是 Jira 公開 API 的限制，不是取捨：2026-12-03 在 MID（team-managed）上試 `POST /workflows/update` 拿掉 status，不給 `statusMappings` 說缺 project 的對照；每個 issue type 都給，`statusMigrations` 空的說不能空，不空的說「這個 status 不在原本的 workflow」，連建 project 時就有的 In Review 也一樣，`/workflows/update/validation` 給的錯一樣。
  - 看板欄位只有內部 API `PUT /rest/greenhopper/1.0/rapidviewconfig/columns` 能排，回 500 但會存（待釐清 14 的紀錄），所以排完一定重讀看板確認，排不好就在畫面上列出順序請人自己拖。
- 代價：內部 API 沒有文件、隨時會變；刪 status 要去 Jira。
- 重新檢視：Jira 的公開 API 能刪 team-managed 的 status 時；要支援 company-managed 時；內部 API 不能用時。
- 實作（T8，2026-12-03）：Jira 的 `pushStatuses` 讀 `/workflows`（帶 `expand=values.transitions`），一次 `POST /workflows/update` 加 status 與轉移，既有 status 帶回原本的 `id`，新的用 UUID 當 `statusReference`（D59）；看板順序已經對就不打內部 API。REST 是 `POST /api/flow/push`，`preview` 預設是 true。
- 實測（T8）：core 多 2 條（分類照角色、沒有 `pushStatuses` 的 tracker 回錯）。手動（8796，MID）：souzu 加一站 AI Review 放在 In Progress 與 Done 之間，預覽列出「加 AI Review」與「留著 Probe」（審核中沒被列，因為 task 的 in-review 還用它）；確認後 Jira 多了 `10019 AI Review`，看板是 To Do > In Progress > AI Review > Done，之後才是沒有站用到的審核中與 Probe，沒有跳順序警告；存檔後把 MID-1 拖到 AI Review，Jira 上是 10019。試刪 status 時留下的 Probe 刪不掉，留在 MID 上。

## D136 收掉幾條待釐清：lease 數字、規則欄位、config 的 JSON Schema

- 背景：作者 2026-12-03 要把能收的待釐清收掉。
- 決定：
  - `leaseSeconds` 120、`softGraceSeconds` 300、`hardGraceSeconds` 10 不再是草稿，是預設值。W6a 之後它們在 General 頁改，續約每次重讀（D105），S8 接真的 claude 之後沒有出現 agent 還活著 lease 就過期的情況。plan.md「動工前要先定的」那張表拿掉。
  - 規則欄位就是 `RULE_FIELDS` 那九個，跟 config-and-rules.md 一致，待釐清 1 關掉。config-and-rules.md 整份的「草稿」不動，那是整份文件的確認，不只規則。
  - config 的 JSON Schema 不做：config 檔只剩開機要的幾個欄位，其他都在 store，表單由 plugin 描述（D111）。待釐清 13 關掉。
  - 待釐清 14 的 `doctor` 提示補上：tracker 能推 status 時（D135），「不是 tracker 的 status」的警告多一句可以到 Workflow 頁推。`init` 已經不碰 tracker（D105），沒有東西要提示。
- 重新檢視：真的 Run 出現 lease 在 agent 活著時過期；config 檔又長出要手寫的欄位。
- 後續：config 的 JSON Schema 改成要做，從 engine 的驗證定義產生（D165）。

## D137 Run 記 agent 的 process group，下一個 engine 啟動時收掉上一個留下的

- 背景：待釐清 7。三個 runner 都用 `detached` 開 CLI，自成一個 process group，engine 被 SIGKILL 或當掉時，agent 繼續跑、繼續寫 workspace 跟 tracker，沒人管。stop-and-recovery.md 原本寫「同一台機器上殘留的 process 一併終止」，但沒有 pid 可以找，其實沒做到。
- 決定：
  - `RunSpec` 多一個 `onSpawn(pid)`，runner 每次開 CLI 都回報（一個 Run 裡 session 接不回時會重開一次）。engine 用 `recordProcess` 把電腦名稱與 pid 記在 Run 上，store 兩個 plugin 各多兩欄。
  - engine 啟動、確認沒有別的 engine 之後，對每個還是 `running`、記在這台電腦的 Run，用 `ps -o lstart=` 讀那個 pid 的開始時間；程序還在、開始時間不早於 Run 開始前一分鐘，就 SIGKILL 整個 group。之後照舊由 lease 復原處理 Run。
- 理由：記電腦名稱，因為 postgres 的 store 可能好幾台共用，不能殺別台的 pid。比對開始時間，因為 pid 會被重用，engine 停很久之後同一個 pid 可能是別的程式。只用 SIGKILL：上一個 engine 已經不在，沒有人會等 SIGTERM 之後的收尾。
- 代價：靠 `ps`，Windows 上不會收（`ps` 失敗就當作沒有程序）。第三方 runner 不呼叫 `onSpawn` 的就沒有這個保護。
- 重新檢視：要支援 Windows；有 runner 把 agent 開在別台機器時（D66 的 runner 擴充）。
- 實測（2026-12-03）：store 契約多兩次 `recordProcess`，後寫的蓋掉先寫的，sqlite 與 postgres 都過；claude runner 的測試驗 `onSpawn` 收到一個 pid；server 多一條用真的 `sleep` 程序驗：這台的、開始時間對得上的被結束，記在別台的、跟 pid 被重用（程序比 Run 早十分鐘）的都還活著。

## D138 主體 AGPLv3，plugin 會 import 的兩個套件 Apache-2.0，外部貢獻要可重新授權

- 背景：待釐清 9，S14 前要定。作者 2026-12-03 想要程式碼公開、誰都能自架，不想被打包拿去賣；營利不是目標，但想留一點可能。
- 決定：
  - engine、CLI、看板與內建 plugin 用 AGPL-3.0-only，根目錄 `LICENSE`。
  - `@souzu/core` 與 `@souzu/testkit` 用 Apache-2.0，各自帶 `LICENSE`。第三方 plugin import 的是它們，plugin 的授權不受 AGPL 影響。
  - 外部的 PR 合併前，作者要同意 souzu 的著作權人可以另外授權他的貢獻（`CONTRIBUTING.md`）。現在只有作者一人，先寫一句，有外部貢獻時再換成正式的 CLA。
  - 每個套件的 `package.json` 寫 `license`。README 的授權段落與每個 AGPL 套件 tarball 裡的 `LICENSE` 留到 S14。
- 理由：
  - 跟 Grafana 同一種配法：Grafana、Loki、Tempo 2021 年從 Apache 改 AGPLv3，plugin 與部分 library 留在 Apache；Elastic 2024 年也把 AGPLv3 加回選項。AGPL 是 OSI 認可的開源授權，不會有「這不算開源」的爭議。
  - 考慮過 ELv2：直接禁止當託管服務提供，最貼「不要被拿去賣」，但不在 OSI 的清單上。Elastic 2021 年改 ELv2 被社群反彈，作者不想背這個。
  - 營利的那一點可能靠著作權留著，不靠授權條文：著作權人可以雙授權，賣不想公開修改的公司一份商業授權，也能替之後的版本換授權。所以外部貢獻要能重新授權。
- 代價：AGPL 不禁止別人拿去架成服務收錢，只要求公開改過的原始碼；有些公司的法務不准用 AGPL，會少掉一部分使用者。
- 重新檢視：有人真的拿去包成服務賣、作者想擋時（考慮換 ELv2 一類）；第一個外部 PR 來時（正式的 CLA）。

## D139 少 stage 的 Jira 實測後的一批修正：task 共用 key、跨組移動不掉站、看板的時間差、Tracker 頁

- 背景：2026-12-04 作者拿 KAN 測「Jira 只有四欄」：看板只放待辦事項、進行中、審核中、完成，souzu 的站共用這四個 key（D104），兩張 item 跑完 split、execute、needs_input 回答後再跑。主路徑都通，途中測出下面這些。
- 決定：
  - task status 也能共用 key（D104 的重新檢視條件）。Jira 只有三、四個 status 時，task 的五步一個對一個放不下，`split` 這類會建 task 的規則就存不了。做法跟 item 一樣：store 記 task 在組裡哪個，組內移動不打 Jira，讀的時候換回來。表從 `item_status` 改名 `unit_status`，port 改成 `unitStatuses`、`setUnitStatus`。一組的第一個照 task 的固定順序，所以 `parseWorkflow` 把 `taskStatuses` 照那個順序排。`blocked_manual` 的自動接回讀 task 時經過同一層，人在 Jira 把 task 拖到別的組，就照 Jira 的。
  - 跨組移動不再先打 tracker、後寫紀錄。原本中間那段被讀到（看板、engine 的 poll），或 engine 剛好死在那裡，item 會被當成新組的第一站：新組第一站有掛規則時會跑錯規則，死掉的話就永遠留在第一站。改成先寫一筆帶 `from` 的紀錄（要去哪、從哪來），再叫 tracker 轉，轉完把 `from` 拿掉；讀的時候 tracker 在 `from` 那組就是還沒轉，在目標那組就是轉好了，都不是才當成人拖走、刪紀錄。tracker 轉失敗時把紀錄還原。store 的 compare-and-set 比整筆紀錄。
  - 看板的 Running 只算 item 還在規則的 watch 或 claim 站上的 Run。engine 收尾是先移 item 再結束 Run，認領是先開 Run 再移 item（都是為了 crash 時不卡住），中間被看板讀到，Running 會跟著卡片跑到結果那欄，Jira 慢的時候看得到好幾秒。Stopping 同理。
  - 查回來的下拉：必填的空格帶第一個選項（D129 修改）。換了 secret 以外的 options 存檔時再查一次，存的值不在選項裡就拒絕，因為換了 project 卻留著上一個 project 的 issue type 存得進去，之後 engine 什麼都讀不到；頁面上連線的欄位一改，就清空查回來的那幾格。
  - Workflow 頁的 tracker status 下拉照 Jira 看板的欄名顯示，一欄放了不只一個 status 時寫「欄名 · status 名」，不在任何一欄的照 status 名。Jira 上的人認得的是欄名，status 名常常是另一種語言。`TrackerStatus` 多選填的 `column`。
  - `inheritSettings` 的說明寫明：agent 會拿到機器上 MCP server 的 tool，tracker 的（例如 Atlassian）能直接改 status，engine 擋不到。實測時兩次 Run 的 init 都列出 26 個 `mcp__atlassian__*`，含 `transitionJiraIssue`，agent 沒用。agent-contract.md 的「沒有改 status 的 tool」只管 engine 給的 tool。
- 不做的：看板的 Failed 標記可能晚一輪才出現（item 已到 failure 站，Run 還沒寫結束），要等 Run 結束才知道結果，不能為了它改收尾的順序；只是慢一點，不會錯。
- 代價：每次跨組移動多兩次 store 寫入；有共用的流程裡，每個轉移要先讀一次 unit 才知道是 item 還是 task；Tracker 頁換連線設定存檔時多查一次 Jira；選第一個 type 若不是團隊開卡用的，存檔不會報錯，只是讀不到卡。
- 實測：`pnpm test` 694 條，693 過；紅的是 Jira doctor 那條，因為 KAN 看板為了這次測試只留四欄，另外 9 個 status 報「看板上沒有欄位」的 warning，不是程式。Jira 的 `listStatuses` 欄名對 KAN 跑過。wrapper 多三條：移動中讀到離開的站再讀到抵達的站、tracker 轉了才死掉讀得到抵達的站而 tracker 拒絕時讀到原本的站、task 共用 key 時組內移動不打 tracker 而人在 Jira 移出組就照 Jira 的；舊的寫法第一條讀到的是 `in-progress`。store 契約改成比整筆紀錄。看板一條：還在 watch、在 claim、已經移走的三張，只有前兩張算 Running。Tracker 設定一條：換了 site 卻留著舊的值被拒，拿掉檢查會紅。
- 重新檢視：要讓 engine 主動擋 agent 用 tracker 的 MCP 時（例如給 runner 一個 `disallowedTools`）；Failed 晚一輪變成問題時。

## D140 Jira 的範圍跟著看板的 sprint；共用 key 的紀錄認得出拖出去又拖回來

- 背景：2026-12-04 作者接著 D139 問兩件事。Jira 是一個 sprint 一個 sprint 看的，sprint 結束後完成的卡從看板收掉、沒做完的移到下一個 sprint，souzu 怎麼辦；engine 暫停的時候有人在 Jira 動了卡，再打開時怎麼同步。
- 查到的：
  - JQL 只有 project、issue type、status，不看 sprint。沒做完的卡 status 沒變，照常跑；可是 souzu 的 Done 欄留著有史以來每一張完成的卡，看板每次刷新都要分頁撈完（描述有圖的每張還多一次 Jira），backlog 裡沒排進 sprint 的卡也出現在 To Do。
  - 共用 key 的紀錄只有在「讀到時卡在別組」才會清（D104）。人把卡拖出去又拖回來、中間沒人讀到，Jira 看起來跟沒動一樣，舊的站就復活。暫停時 engine 不 list 有規則盯著的站，整段暫停都是這個窗口：例如卡在 Ready to Split，人在 Jira 拖去進行中再拖回待辦事項想放回 To Do，Resume 後又被 split。
- 決定：
  - `jira-cloud` 的範圍直接跟專案第一個看板（D134 排欄位也是讀它）：看板有 sprint 時，item 的 JQL 多一句 `sprint in (進行中的 sprint id)`，不用 `openSprints()`，因為它連還沒開始的 sprint 都算；沒有 sprint 在跑時一張都不看，跟 Jira 看板一樣；看板沒有 sprint（Jira 回 400）時全部都看。task 不加，跟著 item 走。進行中的 sprint 每分鐘最多問一次。查 sprint 時 400 以外的錯直接丟出去，不當成「全部都看」，免得 engine 碰到 backlog。在 souzu 建的 item 放進第一個進行中的 sprint，不然一建好就進 backlog、從看板消失。（D201：從 Backlog 頁建的落在 backlog）不加選項：作者要的是跟看板一樣，不用選。
  - 紀錄多存 `at`：寫紀錄當下 unit 在 tracker 上的 `updatedAt`（tracker 的時鐘，不用本機時鐘，差幾秒就會把 engine 自己的移動當成人的）。讀的時候 unit 的 `updatedAt` 比 `at` 新，才問 tracker 這張的 status 最後什麼時候變過（`lastStatusChange`，Jira 用 `changelog/bulkfetch` 只撈 status），比 `at` 新就是人動過，丟紀錄、照 tracker；只是別的東西變了（例如 comment）就把 `at` 往前推，下次不再問。跨組移動的紀錄在 tracker 轉完後才蓋上轉完的時間，engine 自己的移動不會被誤認。不另外做「打開時同步」：全部重讀一遍看到的還是一樣的 Jira 狀態，分不出來。
- 代價：每次 list item 前可能多兩次 Jira（看板、sprint），一分鐘一次；有紀錄的卡被改過（含 engine 自己的 comment）後第一次讀多一次 changelog；`WorkUnit` 多選填的 `updatedAt`、TrackerPort 多選用的 `lastStatusChange`，契約的 transition 那條允許 `updatedAt` 跟著變。沒有 sprint 在跑的那段時間 souzu 看板是空的。
- 實測：sprint 的範圍、建卡放進 sprint、沒有 sprint 在跑、看板沒 sprint、一分鐘內不重問，用假的 Jira 測（KAN、TTS 的看板都沒開 sprint，真的 Jira 還沒驗）。時間的部分對 KAN 實際跑過：新卡轉一次後 `lastStatusChange` 落在轉之前與轉之後的 `updated` 之間。wrapper 多三條：拖出去又拖回來丟紀錄、只有 comment 時留著而且只問一次、engine 自己組內與跨組的移動不問也不丟。`pnpm test` 702 條，701 過；紅的是 Jira doctor 那條，照 D139 說的是 KAN 看板只留四欄的關係。中途契約的 transition 那條因為 `updatedAt` 跟著變而紅，改成允許後過。
- 重新檢視：同一個看板同時跑好幾個 sprint、要建卡時挑 sprint 時；要讓看板沒有 sprint 時 Done 只看最近的時。

## D141 postgres 的表放在自己的 schema，預設 `souzu`；撞 port 時先講清楚再停

- 背景：2026-12-04 作者擔心全部放 postgres 時表太多，大家不想要外部工具在自己的資料庫裡開一堆表。store 7 張、tracker 也用 postgres 時再 5 張，各加一張 migration 紀錄。同一天作者前景 `souzu start` 撞上背景已經在跑的那顆，只看到 Node 的 `EADDRINUSE` stack。
- 決定：
  - 表不合併。每張對到一個概念（Run、帳號、session、token、設定、站的紀錄、卡、comment、附件、相依、heartbeat），合併只會拆掉外鍵與唯一約束。讓人在意的是跟自己的表混在一起，所以改成住在自己的 schema。
  - `@souzu/postgres` 的 store 與 tracker 多選填的 `schema`，省略是 `souzu`，沒有就 `CREATE SCHEMA IF NOT EXISTS`，建不了時說是哪個 schema、請人建或給權限。tracker 沒給連線字串時連 schema 一起借 store 的。原本 `openPool` 就能指定 schema（測試在用），只是 plugin 沒開出來，使用者只能自己在連線字串塞 `search_path`。
  - 前景的 `start` 先確定拿到 port 才跑第一輪 poll。原本是邊等 listen 邊跑第一輪，撞 port 時第二顆 engine 已經在同一個 tracker 上 poll 了一輪才變成沒處理的 rejection 掛掉。撞 port 時，同一個 `dataDir` 有活著的 pid 就說「已經在跑、pid 多少、開哪個網址或先 `souzu stop`」，沒有就說 port 被別的程式佔了。不在啟動時先看 pid 檔擋：`pnpm dev` 重啟時新舊兩顆會短暫重疊（`releasePidFile` 的註解）。
- 影響：還沒上線，不搬資料（CLAUDE.md）。之前落在 `public`（或連線字串指的 schema）的 postgres store，升級後讀的是 `souzu` 裡的新表；要沿用就把 `schema` 設回原本那個。
- 實測：postgres 71 條全過，多一條：給一個不存在的 schema 時建出來、表放進去，省略時落在 `souzu`。tracker 借 store 連線的那條改成借 schema。server 與 cli 258 條全過。撞 port 用打包後的版本試過：背景一顆在跑時前景再 `souzu start`，印出「already running on ~/.souzu (pid 26389): open http://127.0.0.1:8787, or souzu stop first」、exit 1，背景那顆照常活著。
- 重新檢視：有人要 souzu 的表跟別的 schema 共用時；要在啟動時就擋同一個 `dataDir` 的第二顆時。

## D142 Workflow 頁列出啟動時印的 tracker 檢查

- 背景：2026-12-04 作者在 terminal 看到「board "KAN board" has no column for task status manual (10012)」，打開設定頁卻什麼都沒有。D95 讓第 8 條與 tracker 沒有的 status 只在啟動時印出來，理由是要到設定頁改，但設定頁看不到這些。Agents 頁早就會自己跑 agent 的檢查（D119），tracker 這邊沒有對應的。
- 決定：
  - 新增 `GET /api/flow/check`，跑的跟啟動時同一個 `trackerChecks`（tracker 沒有的 status、workflow 不允許的轉移、Jira 看板沒放的 status），權限跟讀流程一樣（D91）。不進使用者 MCP，跟流程設定一樣。
  - Workflow 頁打開時呼叫一次，結果列在最上面；Push 改了 tracker 之後再呼叫一次。檢查的是存好的流程，不是表單上還沒存的。
  - 同一天作者也提到 Tracker 頁每次打開都要按 Look up，下拉才顯示名字，不然只看到 `10000` 這種 id。改成存過的 tracker（有 `version`）打開時自動查一次；還沒存過的照舊等人填完再按，免得一打開就跳查不到的錯。
  - 放 Workflow 頁不放 Tracker 頁：這些都是流程對不上 tracker，要在 Workflow 頁換對應的 status 或 Push。不放看板頂端：Jira 每個看板都要讀一次 configuration，不能跟著每輪 poll 跑。
- 實測：`pnpm check` 0 error；server 多 1 條（`/api/flow/check` 回 tracker 的 `doctor` 結果並帶上 `where`），權限那條多驗 member 拿到 403；E2E sqlite 的 settings 12 條全過。`pnpm test` 只有 jira 的 doctor 那條失敗，main 上一樣：KAN board 現在有 9 個 status 沒放進任何一欄。同一天在作者的 `~/.souzu`（KAN）暫停後起 engine，用瀏覽器看過：Workflow 頁打開時 `/api/flow/check` 回空陣列（0.54 秒），那一塊不出現；在頁面上把這支的回應換成一條 warning 與一條 error，兩條照顏色列在最上面；Tracker 頁沒按 Look up，選單就顯示「故事 (10009)」「Blocks (10000)」這種名字。齒輪選單照 Work、Data、Engine、People 分組。
- 重新檢視：看板也需要讓不能改流程的人看到這些時；檢查要跟著表單上還沒存的草稿即時跑時。

## D143 jira-cloud 的 status 與看板欄位在啟動路上只讀一次

- 背景：2026-12-04 作者覺得 `souzu start` 又變慢了。量 `doctor`：14 支 Jira 請求全部排隊打，約 4.4 秒。`project/{key}/statuses`、看板列表、看板設定各打了三次：`listStatuses('item')`、`listStatuses('task')` 各讀一次，`doctor` 檢查看板欄位時又讀一次。`start` 在 `trackerChecks` 之前自己還先跑一次 `unmatchedStatuses`，同一組再多一輪。上一次啟動變慢是 claude 的 plugin 抓取擋住啟動（f5535f8），同一類問題。
- 決定：
  - jira-cloud 的 `layout()` 一次讀 status、看板列表、每個看板的欄位，status 與看板列表同時打，各看板的設定也同時打。結果連同還在跑的 promise 一起留 10 秒，`listStatuses` 與 `doctor` 共用；讀失敗就不留。`pushStatuses` 寫完丟掉，下次重讀。
  - 10 秒不是更久：人在 Jira 拖完欄位再打開 Workflow 頁，要看得到新的結果。跟 `activeSprints` 留一分鐘一樣用 `ctx.clock` 算。
  - `doctor` 的兩支 `POST /workflows`（item 與 task）同時打。
  - `listStatuses` 改成也讀第一個以外的看板設定（`doctor` 本來就要），排序照舊只看第一個看板。
  - 防回歸：jira-cloud 多一組假 Jira 的測試，照啟動的順序呼叫 `listStatuses('item')`、`listStatuses('task')`、`doctor`，斷言沒有任何一支請求打兩次，再斷言過 10 秒會重讀。專案 CLAUDE.md 的慣例多一條：啟動路上的新讀取要接到共用的那份上，並加進這組測試。
- 實測：作者的 `~/.souzu`（KAN）跑 `doctor` 兩次，14 支變 7 支，約 4.4 秒變 1.8～2.0 秒，結果一樣是 0 error 0 warning。假 Jira 的測試在舊的 `tracker.ts` 上會紅，列出重複的 statuses、看板列表、看板設定；新的上面兩條都過。jira-cloud 其他測試照舊，只有打真 KAN 的 doctor 那條紅，main 上一樣（D142）。`start` 在暫停狀態下量：從啟動到印出 listening 3.4 秒，含第一輪 poll。
- 重新檢視：10 秒讓人看到舊的結果時；第一輪 poll 本身變成啟動最慢的一段時。

## D144 看板列誰的卡由看的人選，跟 engine 接誰的卡分開

- 背景：2026-12-04 作者問「Only items assigned to」要不要多選、能不能放到外面。問清楚之後，他要的是在看板上篩人，不是常換 engine 幫誰做事。D133 把兩件事綁在同一格：engine 只接某人的卡時，看板也預設只列他的與沒指派的，另外給一個「Everyone's」開關。
- 決定：
  - 兩件事拆開。Tracker 頁的 `assignee` 只決定 engine 認領、接回誰的卡，不再影響看板。
  - 看板上方多一個選人的下拉，tracker 有人可以指派時才出現。選項是 Unassigned 與 tracker 上的每個人，可以多選；什麼都沒選就是全部，這也是預設。「Everyone's」開關拿掉。
  - 選擇存在瀏覽器的 localStorage（`souzu-board-people`），每個人、每台瀏覽器各自的。存的人已經不在 tracker 上時當作沒選，免得卡片被一個點不掉的選項藏起來。
  - 人員清單只在進看板與 Tracker 頁存檔後讀，不跟著每 5 秒的看板重讀（D143 同一類的坑）。
  - core 的 `listBoard` 收 `BoardFilter`（`people`、`unassigned`），沒給就全部。REST 是 `GET /api/board?person=<id>&person=<id>&unassigned=1`，使用者 MCP 的 `list_board` 換成 `people` 與 `unassigned` 兩個參數，同一個 use case（D57）。`Board.assignee` 留著，看板用它決定哪些卡要標名字。
- 理由：engine 的範圍改了會影響誰的卡被 agent 拿去做，看板想看誰只是畫面。綁在一起時，人只想看一眼別人的卡，也得動到 engine 的設定。
- 實測：`pnpm check` 0 error；core 的看板那條改成驗「engine 只接 eli 時看板照樣列全部」與四種篩法；server 多 2 條（REST 的 query、MCP 的參數各自篩出一樣的結果）。sqlite 沒有人可以指派，下拉不會出現，所以沒有 E2E，跟 D133 一樣。Jira（KAN）上用瀏覽器看過：預設顯示 Everyone；選項是 Unassigned 與 bingyi Ye；兩個都勾之後請求是 `/api/board?unassigned=1&person=<accountId>`，localStorage 存下兩個值，重新整理後選擇還在。KAN 當時沒有卡，篩出來的結果只靠單元與 server 測試。
- 重新檢視：要把篩選跟著網址分享給別人時；有人要「只看指派給我的」而 tracker 認不出登入的是誰時。
- 後續（2026-12-04，作者自測手機寬度）：Jira 模式多了選人的下拉之後，header 在 427 寬塞不下，鈴鐺、深色模式、齒輪被擠出畫面，整頁被撐寬。改成小於 `sm` 時選人、Resume／Pause、New item 都只剩 icon，跟旁邊的 icon 按鈕一樣是 32×32，文字留給螢幕閱讀器（`max-sm:sr-only`），選單另外給最小寬度，不然會跟著按鈕縮成只剩勾勾。作者接著要兩件事：有篩人時按鈕不明顯（原本的 soft 是灰的），改成主色的淡底；放人頭像。`Person` 多選填的 `avatar`，是不用登入 tracker 也載得到的圖片網址；Jira 從原本那支 `user/assignable/search` 取 `avatarUrls['48x48']`（gravatar 加 Atlassian 的公開 CDN，不帶 token 實測 200），不多打請求，使用者 MCP 的 `list_people` 也跟著帶。按鈕的前面：沒篩人是一群人的 icon，只篩一個就是他的頭像（Unassigned 是「沒人」的 icon），篩好幾個是主色的一群人 icon。實測：jira-cloud 多一條假 Jira 的測試（帶出頭像、沒頭像的照常、app 帳號不列）；`pnpm test` 893 條、`pnpm check` 0 error；在 KAN 那台看板上用 Playwright 量 427 與 375 寬，header 六顆都是 32×32、整頁寬度等於視窗寬；頭像用攔下 `/api/people` 換成真的 Jira 回應的方式看過手機與桌機，因為作者那台引擎還是舊的 jira-cloud。
- 後續（2026-12-15，作者自測）：存了只看自己，打開看板卻先列出所有人的卡，幾秒後的重讀才篩掉。看板與人員清單同時讀，清單還沒回來時「不在 tracker 上的當作沒選」把每個人都當成不在，第一次讀成了全部。改成清單回來之前照存的選擇讀；回來之後才把不在清單上的拿掉，看板的網址因此變了就馬上重讀。比回來得晚的舊讀取（讀的時候的網址已經不是現在的）直接丟掉，不蓋過新的。不改成先讀清單再讀看板：兩支請求就變成排隊等。E2E 多兩條：清單故意晚回來時第一次讀已經帶 `?person=`（舊程式碼上是紅的），存的人不在清單上時清單回來後改讀全部。存的人不在清單上時，選人的按鈕會直接顯示那個 id，這個在這次之前就是這樣，沒改。

## D145 `pnpm test` 與 `pnpm e2e` 不打真的 Jira，另開 `test:jira` 與 `e2e:jira`

- 背景：2026-12-04 作者問測試是不是不該打真環境。原本根目錄 `.env` 有 `JIRA_*`，`pnpm test` 就會跑 `jira-cloud` 打 KAN 的契約測試，`pnpm e2e` 也會跑 `jira` project（開跑前刪光 KAN 的 item，D83）。CI 沒有 `.env` 所以一直是 skip，壞的是本機：同一天量到 12 條打 KAN 的測試超過 5 秒，最慢 15 秒；`jira-cloud times (D140)` 那條沒設逾時，每次 4.7 到 6 秒，貼著 vitest 預設的 5 秒忽紅忽綠。
- 決定：
  - 打真 Jira 的測試除了 `.env` 的 `JIRA_*`，還要 `SOUZU_TEST_JIRA=1` 才跑。只有新的兩個指令會設：`pnpm test:jira` 跑 `jira-cloud` 的測試，`pnpm e2e:jira` 跑 E2E 的 `jira` project。
  - 打真 Jira 的那組每條給 60 秒，跟 testkit 契約裡慢的那條一樣。
  - 不全換成假的 Jira：契約測試驗的是假的寫不出來的行為，例如剛建的 issue 要幾秒才搜得到、workflow 准不准轉、看板內部 API 回 500 卻有存進去。假的只會照我們以為的回答，Jira 改了行為還是綠的。Jira 的邏輯本來就有假 Jira 的單元測試（篩選、sprint、doctor、只讀一次）。
  - postgres 的契約測試照舊：讀到 `POSTGRES_URL` 就跑，打的是本機的 container，又快又不會被別人動到（D130）。
- 實測：`pnpm test` 55 個檔、666 條全過，2.6 秒，沒有碰 KAN（原本兩分多鐘）。`pnpm test:jira` 66 條全過，185 秒，`jira-cloud times (D140)` 不再逾時。`pnpm e2e` 33 條全過，沒有 `jira` project。同一天也把 KAN 看板缺的 9 欄用看板的內部 API 補上（Triage、Ready to Split、Splitting、Needs Answers、Split Review、Manual、AI Review、Ready to Rework、Blocked），`doctor` 那條契約測試才不再報看板沒放的 status。
- 重新檢視：CI 要定期驗 Jira 時（另開一個排程 job 帶 secret 跑 `test:jira`）；假 Jira 的單元測試跟契約測試的結果對不上時。

## D146 官方 plugin 要用再裝，本體只帶 init 完就跑得起來的那組

- 背景：2026-12-04 作者想在上線前多接幾種資料庫（MySQL、SQL Server、MongoDB）與 tracker（GitHub Issues、GitLab Issues），都做成官方的，但不想全部塞進本體。plugin loader 早就會先從 config 所在的資料夾找套件（D98），只是 CLI 的 `package.json` 把 `postgres`、`jira-cloud` 等全部列成依賴。同一天也重新想過 souzu 的定位：團隊流程放在 engine 的設定裡，其他人照舊只碰 tracker，不用裝任何東西；跟「每個人自己裝共用的 skill」那條路是互補的，不是競爭。
- 決定：
  - 內建 = CLI 的依賴，`souzu init` 完不用再裝東西就跑得起來的那組：`sqlite`、`jira-cloud`、`claude-cli`、`codex-cli`、`auth-builtin`、`auth-http`。其他 `@souzu/` 的 plugin 是官方 plugin，要用再裝。`postgres` 從內建移到官方。
  - 所有 plugin，內建的也一樣，把 `@souzu/core` 寫成 `peerDependencies`。server 用 `instanceof` 認 `StatusConflict`、`NotFound`、`SettingsConflict` 這些錯誤（`server/src/app.ts`），plugin 帶自己一份 core 時 class 對不上，錯誤會默默變成 500。D96 已經這樣要求第三方，官方的照同一條。
  - 新指令 `souzu plugin add <套件>`：裝進這台 instance 的家目錄，找法跟其他指令找 config 一樣（`--config` 的資料夾；沒帶就是 `SOUZU_DATA_DIR`，再沒有是 `~/.souzu`，D112），沒有 `package.json` 就建一份。一台機器多個家目錄就是多台 instance，各裝各的，不另外給選資料夾的參數。
  - Store、Tracker 頁列出沒裝的官方 plugin，選了就顯示安裝指令，跟 Agents 頁偵測 CLI 一樣（D107）。
  - MySQL、SQL Server、MongoDB 跟 postgres 一樣，tracker 與 store 兩個角色都提供：不接 Jira、只拿 souzu 當看板時，卡片也能放在團隊已經有的那顆資料庫（作者 2026-12-04）。
  - container 部署要非內建的 plugin，使用者自己 `FROM` souzu 的 image 再 `souzu plugin add`（作者 2026-12-04）。
  - tracker 先接 GitHub Issues：它跟 Jira 最不像（沒有 workflow status），最能驗出 TrackerPort 裡藏著的 Jira 假設，上線前改 port 還不用顧兼容。GitLab Issues 接著做。它們只讀寫 issue，不碰 repo 與 MR，不違反「engine 不內建 git 功能」。
  - sqlite tracker 的看板定位是試用入口與開發場，不往完整的 tracker 長。（D201 推翻：本地的 tracker 有 sprint 與 backlog）
  - refine 時的卡片就緒檢查先不獨立成一站，先調 split 的預設 prompt；成效數據（每種卡一次過的比例、rework 次數、token）排在「還沒決定要不要做」。
- 理由：大部分官方 plugin 的使用者只會用到其中一個，全部帶著等於讓每個人背所有 driver 的依賴與安全警告。容量其實省不多，`pg`、`mysql2` 這類純 JS driver 本來就小，肥的是 MongoDB 與 SQL Server 的 driver（大小沒量過）；主要賺的是依賴面變小、各 plugin 能自己發版，以及官方 plugin 跟第三方走完全一樣的路（D44）。這是 Keyv、Payload CMS 的 db adapter、TypeORM 與 Knex 的 driver 都在用的形狀。
- 代價：多一個指令與「沒裝」的畫面狀態；用 container 的人要自己多 build 一層 image；MongoDB 跨文件的 transaction 要 replica set，store 的原子操作只能靠單一文件。
- 做法（PL1，2026-12-04）：
  - npm 7 之後會自動裝 peer，所以 `plugin add` 裝 postgres 時，家目錄的 `node_modules` 也會多一份 `@souzu/core`，postgres 用的是那一份。光改成 peer 擋不住 class 對不上。core 的七個錯誤 class 改成在建構時掛一個 `Symbol.for('@souzu/core.error')` 的記號，`Symbol.hasInstance` 照記號認，兩份 core 共用全域的 symbol registry，所以 engine 那份的 `instanceof` 認得 plugin 那份丟出來的錯誤（`core-error.ts`）。第三方裝在 config 旁邊（D98）本來就有同一個問題，一起修掉。
  - 官方 plugin 的清單放在 server 的 `plugin-catalog.ts`，`GET /api/store/plugins` 與 `GET /api/tracker/plugins` 回傳每一個的名字、說明、這台有沒有裝（`pluginInstalled`，照載入時的解析順序找）與沒裝時的安裝指令。家目錄就是這台 instance 的家時，指令不帶 `--config`。看板的兩頁不再自己寫死清單；選到沒裝的就顯示指令、複製鍵與「Check again」，Switch 與 Save 鎖住。設定頁本來就不在使用者 MCP 裡，這片也不加。
  - `scripts/pack-cli.ts` 不再打包 postgres；`verify-cli-install` 在引擎跑著時 `plugin add` postgres 的 tarball，確認清單從沒裝變成裝了、不用重開。S14 前 npm 抓不到 core，腳本用 `overrides` 把 core 指到 tarball。
- 實測（PL1）：`pnpm test` 675 條過、`pnpm check` 0 error，`pnpm e2e` 33 條過。core 多 3 條：用 `vi.resetModules()` 再載一次錯誤 class 當成另一份 core，拿掉記號時「另一份 core 的錯誤認得出來」那條會紅。cli 多 3 條（裝進家目錄、裝進 `--config` 旁邊而另一個家看不到、保留原本的 `package.json`），server 多 3 條（清單、安裝指令帶不帶 `--config`、`pluginInstalled`）。`pnpm verify:cli-install` 過。在它裝好的 instance 上手動把 store 與 tracker 換成 postgres：家目錄裡確實有自己的一份 core，`GET /api/items/TSK-999` 回 404，不是 500。瀏覽器開一個沒裝 postgres 的 instance：Store 頁選 Postgres 顯示 `souzu plugin add @souzu/postgres`、Switch 鎖住；在終端機裝完按 Check again，換成連線欄位、Switch 解鎖。沒有 E2E：workspace 根目錄裝著所有 plugin，做不出沒裝的狀態，跟 D133 一樣靠上面的檢查。
- 做法（PL4，2026-12-04）：`@souzu/mysql`，形狀照 postgres，driver 是 `mysql2`。跟 postgres 不同的地方都寫在 data-model.md 與 architecture.md：`live_target` 代替部分索引、`utf8mb4_bin`、`ref_number` 發號碼、label 與 rank 先鎖列再寫、DDL 不能回復、閒置連線 `unref`。「資料庫自己的一份」對 postgres 是 schema，對 MySQL 是 database，表單欄位叫 Database，預設 `souzu`，沒有就建。
- 實測（PL4）：本機 `tasuki-mysql` container（MySQL 8.4，53306），根目錄 `.env` 的 `MYSQL_URL` 讀到才跑。契約與 plugin 測試 73 條過，每條開自己的 database、跑完 drop；`pnpm test` 748 條過、`pnpm check` 0 error。多兩條防回歸：帳號分大小寫（預設 collation 會把它們當同一個），短指令查完會結束（子 process，10 秒沒結束就紅；拿掉 `release` 時的 `unref` 會逾時）。用 workspace build 的 CLI 起一台空的 instance，API 照頁面的呼叫把 store 換成 MySQL、tracker 選 MySQL、建一張卡，重開 engine 之後看板上還在，MySQL 的 `work_unit` 查得到那一列。沒有 E2E，理由同 PL1。
- 做法（PL5，2026-12-04）：`@souzu/mssql`，形狀照 postgres，driver 是 `mssql`。套件名用 mssql 是照 npm 上 SQL Server 生態的慣例，畫面上叫 SQL Server。SQL Server 有 schema、filtered index、sequence、會回復的 DDL，所以比 MySQL 更接近 postgres；差別寫在 data-model.md 與 architecture.md。連線字串只吃 ADO 的寫法，URI 會被 driver 拒絕，表單的 placeholder 照這個寫。
- 實測（PL5）：本機 `tasuki-mssql` container（SQL Server 2022 CU28，arm64 上用 amd64 映像，51433），`.env` 的 `MSSQL_URL` 讀到才跑，連到 container 裡的 `souzu` database。契約與 plugin 測試 73 條過，每條開自己的 schema、跑完連表與 sequence 一起 drop；`pnpm test` 821 條過、`pnpm check` 0 error。防回歸兩條跟 MySQL 一樣：帳號分大小寫、短指令會結束（拿掉 pool 的 idle 設定會等滿 30 秒，10 秒就紅）。用 workspace build 的 CLI 起一台空的 instance，API 把 store 換成 SQL Server、tracker 選 SQL Server、建一張卡，重開後還在。沒有 E2E，理由同 PL1。
- 做法（PL6，2026-12-04）：`@souzu/mongodb`，driver 是官方的 `mongodb`。同一組欄位放進 collection，差別寫在 data-model.md。plan 原本說「lease 與 compare-and-set 用單一文件的原子操作，跨文件要 replica set」，做下來單一文件的部分照做（Run 的 lease、report、cancel，unit status，item 的 status、version、label 都是一句帶條件的寫入），跨文件的兩處（刪帳號連 session 與 token、刪 item 連 task 與留言附件）用 transaction，所以直接要求 replica set：開 store 時問 `hello`，沒有 `setName` 也不是 mongos 就拒絕，訊息說單節點的 replica set 就夠、怎麼開。不做「沒有 replica set 時不用 transaction」的退路：那會讓刪到一半的資料留下來，而單節點 replica set 只多一個啟動參數。
  - MongoClient 的監控 timer 放不掉 event loop，`souzu pause` 做完不會結束。不在 StorePort 加 `close()`（契約變大，第三方都得跟著改），改成 CLI 的短指令做完、stdout 送完之後自己 `process.exit(0)`；engine 本來就是收到 SIGINT、SIGTERM 時自己 exit。MySQL 與 SQL Server 各自的處理（unref、短 idle）留著，被當成 library 用時一樣不會卡。
- 實測（PL6）：本機 `tasuki-mongo` container（MongoDB 8，`--replSet rs0` 加一次 `rs.initiate()`，57017），`.env` 的 `MONGODB_URL` 讀到才跑。契約與 plugin 測試 71 條過，每條開自己的 database、跑完 drop；`pnpm test` 892 條過、`pnpm check` 0 error、`pnpm verify:cli-install` 過、`pnpm e2e` 33 條過（CLI 改了短指令的結束方式）。另外起一顆沒有 `--replSet` 的臨時 mongod：plugin 直接開與 Store 頁存檔（`PUT /api/store` 回 400）都看到那段訊息。用 workspace build 的 CLI 起一台空的 instance，store 與 tracker 換成 MongoDB、建一張卡、`GET /api/items/TSK-999` 回 404、`souzu pause` 0 秒結束，重開後卡還在、還是暫停。拿掉 CLI 那段 `process.exit` 時 `souzu resume` 卡滿 15 秒的逾時。沒有 E2E，理由同 PL1。
- 重新檢視：大部分使用者都要某個官方 plugin 時（把它收回內建）；`npm` 不在 engine 跑的環境裡時（`plugin add` 要換別的裝法）。

## D147 發佈版本一起從 1.0.0 開始，先發 beta

- 背景：2026-12-04 作者整理發佈計畫時提出。所有套件現在是 `0.0.0`（D96）。
- 決定：
  - S14 發佈時，所有套件（core、testkit、內建與官方 plugin、CLI）一起改成 `1.0.0`，彼此的依賴與 peer 範圍跟著改。
  - 先發 beta：`1.0.0-beta.N`，npm 掛 dist-tag `beta`，container image 也用 beta 的 tag，`latest` 不動（npm 已經把 `latest` 指到第一個 beta，D166；正式版出來之前 `latest` 跟著最新的 beta，D174）。作者自己用過、沒問題才發 `1.0.0` 到 `latest`。
  - beta 不算「已經上線」（作者 2026-12-04）：beta 期間 config、DB schema、API、MCP tool 照舊直接改，不寫轉換、不留舊路徑，beta 的使用者升版自己重來。顧兼容從發 `1.0.0` 到 `latest` 開始。
- 理由：不帶 tag 的 `npm i` 拿的是 `latest`，beta 只會被明確要它的人裝到。beta 本來就是給人踩坑的，這時候就綁兼容，等於把還沒驗過的形狀定死。
- 重新檢視：官方 plugin 要不要跟本體分開升版時；有 beta 的使用者真的需要帶著資料升版時。

## D148 站沒對到 tracker 的 status 也能存流程，警告合成一筆

- 背景：2026-12-04 作者在 KAN 上開一台新的 instance，預設流程的 14 站都對不到 Jira 的 status。Workflow 頁一站一個警告框，同一句話重複 14 次；只要還有一站沒對到，`saveFlow` 就拒絕存檔，等於要一次對完 14 站才存得進去。作者不知道怎麼解，也不能一站一站來。
- 決定：
  - `saveFlow` 不再因為沒對到的站拒絕存檔，改成回傳還剩哪些站（`unmatched`），`LiveFlow` 存完把它記成 `flow.unmatched`。engine 照 D91 只要還有站沒對到就不派 Run，看板頂端照樣提示，所以多擋這一關換不到安全。拿掉或改 key 時上面還有卡的檢查照舊。
  - `trackerChecks`（`doctor` 與 Workflow 頁共用）把沒對到的站合成一筆警告，一次列出全部，後面只說一次怎麼處理。只有一站時用單數。
- 理由：一站一個框跟一次全對完才能存，兩個加起來就是作者遇到的牆。存一份對了一半的流程只會比全部沒對好，不會更糟。Jira 的 `/search/jql` 碰到不存在的 status 回 200 加空清單（2026-12-04 對 KAN 實測），看板讀得出來，不會因為存了沒對完的流程而壞掉。
- 實測：`pnpm test` 896 條、`pnpm check` 0 error。core 的「拒絕存檔」那條改成「照樣存，回報 `task to-do` 還沒對到」；server 多一條：存了只對到 entry 站的預設流程，`flow.unmatched` 裡有 `refining`、沒有 `to-do`；`trackerChecks` 多兩條（三站合成一筆、一站用單數、全對到時沒有警告），它原本沒有測試。
- 重新檢視：有 tracker 對不存在的 status 會報錯而不是回空時（那時 list 要先濾掉沒對到的 key）。

## D149 一次 push 就把站跟 task status 全部對好

- 背景：2026-12-04 作者用使用者的角度從頭試：新 instance 接 KAN，照提示按「Push the statuses to the tracker」，存檔還是被擋，警告也沒消失。查下來 D135 的 push 有兩個洞，當初在 MID 上測沒碰到，因為那邊 task 早就對好、站也都是新的：
  - 只管 9 個站，task 的 5 個 status 沒管。新 instance 的 task 還是 `to-do` 這種邏輯名，對不上 Jira。
  - 只回傳新建的 status 的 key。照名字對上 Jira 既有 status 的站（KAN 上的 Ready to Split、Needs Answers 這些）沒有 key 回來，設定頁也就不會填，存了照樣對不上。
- 決定：
  - push 連 task status 一起送（`PushStatusesInput.tasks`，`StationToPush.kind`）。task 的分類：`to-do` 是待辦、`done` 是完成、其他是進行中。
  - 回傳多一個 `keys`，列出每個站與 task status 最後的 key，照名字對上的也算；設定頁照它把站的 key 與 task 的下拉都填好，按 Save 才存。`added` 改成一個名字一筆：站跟 task 同名的（To Do、In Review、Done）共用同一個 Jira status，只建一次。
  - 看板欄位照樣只照站的順序排，task status 留在看板原本的位置。
- 理由：提示叫使用者按 push，push 卻只做一半，使用者照做完還是卡住，也不知道還差什麼。這是 D148 那面牆的最後一塊。
- 用中文介面建的 project：Jira 給預設的四個 status 取了翻譯過的名字（KAN 是待辦事項、進行中、審核中、完成），`/project/{key}/statuses` 回的是這些名字，另外帶 `untranslatedName`（To Do、In Progress、In Review、Done）。push 讀的 `/workflows` 回的是沒翻譯的原名，所以 To Do 站照名字就對上待辦事項，不會再建一個英文的 To Do（2026-12-04 對 KAN 查過兩支 API）。設定頁的下拉照樣顯示翻譯過的名字。
- 代價：team-managed project 裡 task 的 issue type 用的不是同一個 workflow 時，新建的 status 只加進 item 那個 workflow，task 那邊還是要手動選。KAN 與 MID 都是所有 issue type 共用一個 workflow（D59）。
- 實測：`pnpm test` 899 條、`pnpm check` 0 error。core 的 push 測試加上 task 的分類；jira-cloud 多兩條假 Jira 的測試：真的 push 時，照名字對上的站與 task 都拿到 key、站與 task 同名的 In Review 只建一次、task 才有的 Manual 也建；預覽不動 Jira，只回報要加的名字與已經對得上的 key。還沒在真的 KAN 上按過，要等作者那台裝了新版再按一次確認。2026-12-06 在真的 KAN 上按過：全新的 instance 接 KAN、預設流程，預覽是「Every status is in the tracker already」，沒有要建任何 status（中文名的四個照英文原名對上，D156 擔心的多開四個沒有發生）；按下去九站的 key 全部填好，存檔後 flow check 沒有警告，看板照站的順序排好。
- 重新檢視：有 team-managed project 的 task 用另一個 workflow 時。

## D150 Done 欄可以清空，清掉的卡記在 store

- 背景：plan 待釐清 15。2026-12-04 作者要 Done 欄有一顆按鈕把卡清掉、清之前要確認，不限張數；他也提了虛擬滾動。
- 決定：
  - `roles.done` 那一欄的標題旁有一顆橡皮擦，按下去跳確認框，確認後那欄現在的卡全部離開看板。卡留在 tracker，誰的看板都不列（清的是大家共用的看板，跟移動卡片一樣，登入的人都能按）。欄底寫「N cleared」，旁邊的 Show 把清掉的全部帶回來。使用者 MCP 有同一件事：`clear_done`，`show: true` 是帶回來（D57）；`list_board` 也不列清掉的卡，多回一個 `cleared`。
  - 清掉的 ref 存在 store 的設定文件 `board`（`{ cleared: [...] }`），用現成的 `latestSettings`／`saveSettings`，五個 store plugin 都不用改。每次清空都用「Done 現在有哪些卡」整個換掉，所以清單不會比 Done 欄還長；兩個人同時按會 409，重讀再存一次，最多試三次，因為兩邊要的是同一件事。
  - 看板每次讀都多讀一次 `board` 文件，跟其他 store 的讀取同時打。只有還在 Done 而且在清單上的卡不列；清掉之後被拖出 Done 的卡，在別欄照常出現。
  - 不限張數，不做虛擬滾動：看板慢的是每 5 秒把 Done 的卡從 tracker 撈回來，不是畫卡片。虛擬滾動只省後者，又要跟拖拉的放置位置、跨欄拖拉打架。
- 代價：清掉之後被拖出 Done、又回到 Done 的卡，下次清空或 Show 之前還是藏著。看板沒有「哪幾張被清掉」的清單，只有張數與全部帶回來。
- 實測：core 多 4 條（清空後 Done 不列而別欄照舊、之後才完成的照常出現、Show 全部回來、清掉後拖出 Done 的在別欄出現、搶輸一次會重存、流程沒有 done 回錯）；server 多 1 條（MCP 的 `clear_done` 清空與 `show`，`list_board` 回 `cleared`）；E2E 多一條主路徑（API 建卡移到 Done，看板上按 Clear Done、確認，卡不見、欄底有「cleared」，重新整理後還是不見，按 Show 回來）。
- 重新檢視：有人要只帶回其中幾張時；一欄真的有幾百張、看板或拖拉變慢時（那時先看 tracker 那邊少撈，再看虛擬滾動）。

## D151 Activity 的移動一律寫成 `Moved` 開頭，刪留言不留紀錄

- 背景：2026-12-04 作者測試時看到 Activity 的移動標題不一致：人移的是「Moved」，engine 自動復原的是「No task is manual any more. Moved」，其他還有「Stopped by pausing the engine. Moved」、「Rule `x`: every task is done.」等各種開頭，標題長短不一，原因跟動作混在一起。另外刪掉自己的留言會在 Activity 留一則「Deleted a comment.」，作者認為不必要。
- 決定：
  - engine 與按鈕留下的移動紀錄一律寫成 `Moved **From** → **To**.`，有原因就接在冒號後面：`Moved **From** → **To**: <原因>.`。看板的 Activity 因此標題都是「Moved」，站名是兩個標籤，原因放在下面一行小字。原因寫短，看得出來的不寫：自動復原不再寫「for rule `x` to carry on」，下一行的 Run 已經寫著規則名；進 Manual 不再寫「a person has to look at it」。
  - agent 沒回應被移回去的那則，原本用 Run 回報的開頭（`Rule `x`, attempt N:`），看板把 Run 回報當成 Run 那一行已經講過而藏起來，連帶這次移動也看不到。改成 `Moved` 開頭之後會顯示。沒有移動的那則照舊用 Run 回報開頭、照舊藏起來。
  - 刪自己的留言不再留紀錄。人改自己寫的 description 本來就不留，刪自己的留言是同一類，跟 item 的進度無關；Jira 上這則還會多吵一次。刪附件照舊留，附件不只屬於刪的人。
- 理由：只動 comment 的字串與一條紀錄，前台的 Activity 每一則都是「發生什麼 → 從哪到哪 → 為什麼」同一個形狀。
- 代價：已經存在 tracker 裡的舊 comment 照舊顯示原本的樣子（還沒上線，不轉換，D147）。
- 重新檢視：要讓人分得出是誰為了什麼移動，而標題一樣讓人找不到時。

## D152 Jira 的 item 可以是好幾種 issue type，子任務不分類型都是 task

- 背景：2026-12-05 作者用 TET 測試，Tracker 頁查完自動帶了第一個 issue type「故事」，可是卡片都是「任務」，看板一張都讀不到。作者說一個 project 裡 item 本來就會有好幾種，問三個下拉能不能都不用選。
- 決定：
  - `issueTypes.item`（一個）改成 `issueTypes.items`（陣列）。這些類型的 issue 都是 item，New item 建卡時用第一個。表單欄位加 `multiple`，查回來時預設全部勾起來；查回來的清單照舊不含 Epic，Epic 底下掛的是 Story，不是子任務。
  - task 不再限定類型：item 底下的子任務不管哪一種，都是它的 task，`list('task')` 用 `issuetype in subTaskIssueTypes()`。`issueTypes.task` 只剩「新的 task 建成哪一種」。
  - `dependencyLinkType` 不動。它是「意思」不是分類：relates to、duplicates 不是「要等它做完」，全收的話隨手連一條 relates 就會讓 task 永遠派不出去。site 上有 Blocks 時查回來只給 Blocks（D129 已經這樣）。
  - 必填的 `select` 查回來只有一個選項時，填好就藏起來，不只填好（修改 D129 的畫面部分）。一般的 project 只有一種子任務、site 有 Blocks，Jira 表單因此只剩 item 類型一格要看。
  - status：item 的 status 選單只列每一種 item 類型的 workflow 都有的 status，因為對照只有一份，只有某一種有的 status，另一種的卡移不進去。doctor 對每個 workflow 檢查轉移。push 對所有 item 類型一起讀 workflow：Jira 一個 workflow 只回一次，team-managed project 預設全部類型共用一套（2026-12-05 在 TET 實測，五種類型同一個 workflow）；讀到不只一套就拒絕，請人讓它們共用或只勾共用同一套的類型。（D225 改了：選單列全部類型的 status，不取交集；push 照舊）
- 理由：前台少一個一定會選錯的欄位（查回來的第一個常常不是團隊開卡用的那種），後台多的是 JQL 從 `=` 改 `in`、status 取交集與 push 多一條檢查。
- 代價：「New item 建成第一個勾的類型」，順序跟查回來的順序一樣，要換建卡類型得先取消再重新勾。company-managed project 每種類型的 workflow 可以不同，push 在那裡本來就不做（只有 Jira admin 能改）。已經存的 `issueTypes.item` 讀不進去，engine 起不來，要手動改 store（還沒上線，D147）。
- 重新檢視：有人要分開指定「建卡用哪一種」時；有人要 push 到好幾套 workflow 時。

## D153 人在 Jira 上動卡：卡不見時直接停、出 sprint 算移走、清理不碰不是我們的、多讀 Paragraph 欄位

- 背景：2026-12-05 作者問順向都同步了，反過來有人直接在 Jira 操作，souzu 會不會出問題。大部分 D72、D104、D133、D134、D140 已經接住，翻 code 找到剩下的角落；作者另外問到 Jira 的 item 可以有好幾個大輸入框。
- 查到的：
  - 卡被移出進行中的 sprint：`list` 有 sprint 條件，卡從看板消失；`detectOverrides` 用的 `get` 不看 sprint，Run 照跑，看板上沒有地方按 Stop。
  - 卡被刪、改成不收的 issue type、搬到別的 project：`get` 丟 `NotFound`，`detectOverrides` 直接跳過，註解說交給 lease 過期的復原。可是 agent 活著時 engine 每 1/3 個 lease 就續一次，lease 不會過期，要等 agent 自己撞到 `NotFound` 才停。
  - 工作目錄清理（D120）只要 `get` 丟 `NotFound` 就刪資料夾、worktree 與本地 branch。手滑改一次 issue type，或 token 沒了 browse 權限（Jira 對看不到的 issue 一律回 404），沒 push 的東西就沒了。
  - 詳情面板開著時，別人在 Jira 留言或改指派，面板不會重讀：`detailSeen` 只比對 status、version、labels 與 Run，留言與 assignee 不動 version。
  - sub-task 被拖到 `taskStatuses` 沒對到的 status，畫面顯示 Jira 的 id（例如 `10015`）。`withUnkeyedItems` 只處理 item。
  - Jira 的 team-managed project 可以在 Description 那區多放 Paragraph 欄位（custom field，內容也是 ADF）。`jira-cloud` 只讀 `description`，那些欄位在看板、詳情與 agent 讀到的 item 裡都沒有。在 souzu 存檔只 PUT summary 與 description，不會洗掉它們。
- 決定（作者逐條選過）：
  - `NotFound` 多一個 `foreign`：tracker 上有這張，但不是 souzu 的。jira-cloud 的 project 或類型不符時帶上，真的 404 不帶。
  - `detectOverrides`：item 或 task `NotFound`（不分 foreign）就 `requestCancel(hard, 'moved')`。不用 soft：卡已經不是我們的，soft 只是讓 agent 再燒最多 `softGraceSeconds`。不另開一個原因，`moved` 的文字照舊。`finishRun` 與 `finishTaskRun` 被取消時寫 system comment 碰到 `NotFound` 就不寫。
  - TrackerPort 多選用的 `inScope(item)`。有 sprint 在跑、卡卻不在裡面時回 false，`detectOverrides` 照「被移走」soft cancel。沒有 sprint 在跑時回 true：sprint 結束時 Jira 把沒做完的卡移到下一個還沒開始的 sprint，這不是人把卡拿掉，那段時間看板本來就是空的（D140）。jira-cloud 讀 `/rest/agile/1.0/issue/{key}?fields=sprint`，不用搜尋，因為搜尋會落後剛建的卡（D54）。dispatch 的 task Run 問它的 item。
  - 清理：`foreign` 的不刪。一輪裡問了兩張以上、每張都說不存在時整輪不刪、只印一行，因為比較像 tracker 看不到了，不像人在十分鐘裡把它們全刪了。只問一張時照刪，分不出來。
  - 詳情面板：`detailSeen` 加上 assignee；瀏覽器分頁重新顯示時重讀一次。不定時重讀，免得面板開著每輪多打 Jira。
  - `WorkUnit` 多選填的 `statusName`：status 是 tracker 自己的 key 時（沒有站或 task status 對到它），帶 tracker 叫它的名字。jira-cloud 從 `status.name` 讀，畫面先顯示它。行為不變，dispatch 照舊不碰這種 task。
  - `WorkUnit` 多選填的 `sections`（名字與 markdown）。jira-cloud 的 options 多選填的 `paragraphFields`（欄位 id），Tracker 頁是一個多選，選項是 Jira 欄位清單裡 `customfieldtypes:textarea` 的欄位。讀 issue 時一起撈，空的不列，名字從 `GET /field` 讀，每個 tracker 讀一次（Tracker 頁存檔會換一個新的）。唯讀：編輯只寫 body，`versionOf` 不算它們。詳情面板接在 body 下面，agent 的 `get_item` 原樣拿到，tool 說明請它當成 body 的一部分讀。裡面的圖不轉，顯示成嵌入塊。
- 沒選的做法：清理加一段緩衝期（連續一天都說不存在才刪）要在 store 多記一筆，作者選了上面那兩條就夠。Paragraph 欄位自動全抓：公開 API 分不出哪些擺在 Description 那區，可能抓到不想要的。可以編輯：`WorkUnit`、`updateItem`、version 與使用者 MCP 都要跟著改，作者先要唯讀。
- 代價：有 sprint 在跑時，每個存活的 Run 每輪多一支 Jira 請求。有勾 Paragraph 欄位時，tracker 第一次讀卡多一支 `GET /field`。TrackerPort 多一個選用方法，`NotFound` 多一個欄位，`WorkUnit` 多兩個選填欄位。
- 實測：`pnpm check` 0 error（`repos.ts` 原本就有的 warning）；`pnpm test` 922 條過、1 條 skip。core 多 5 條（卡不見與不是我們的 hard、task 或它的 item 不見 hard、出範圍 soft 與沒有 `inScope` 照舊、task 問它的 item 而 hold 排在 moved 前面、被取消的 Run 在卡不見時照樣收尾）；jira-cloud 用假的 Jira 多 5 條（sprint 裡外、沒有 sprint 在跑時不問 issue、404 與不是我們的分開、沒對到的 status 帶名字、Paragraph 欄位照名字讀而且欄位清單只讀一次）；engine 多 2 條（卡被刪時當輪 SIGTERM、Run 是 `cancelled`/`hard`/`moved`；清理時兩張都不見整輪不刪、foreign 留著而旁邊真的不見的照刪）。
- 真的 Jira 上實測（2026-12-05，KAN，team-managed、simple board）：暫時開 sprint 功能，一張卡放進進行中的 sprint、一張留在 backlog，agile issue API 回的 `sprint` 分別是 `{ id: 1, state: "active", … }` 與 `null`，`inScope` 分別是 true 與 false；把 sprint 關掉、沒有下一個時兩張都是 true。不存在的 key 是 `NotFound`、`foreign` false，別的 project 的卡是 `foreign` true。sub-task 停在 task 沒對照的 Blocked（10011）時，`get` 帶 `status: "10011"`、`statusName: "Blocked"`。team-managed 加的 Paragraph 欄位在 `/field` 是 `schema.custom: customfieldtypes:textarea`、帶 project scope，Tracker 頁的選項列得出它；內容是 ADF，`get` 讀成 `sections: [{ name, body }]`，粗體與清單轉成 markdown，空的那張不列。`pnpm test:jira` 77 條過，doctor 那條紅，見下一點。
- 驗證的副作用：在 team-managed 的 simple board 用 agile API 開關 `jsw.agility.backlog` 與 `jsw.agility.sprints` 之後，KAN board 的欄只剩「To Do」（10003），其他 13 個 status 沒有欄，doctor 那條契約測試因此變紅。public API 改不了 team-managed board 的欄，要在 Jira 的看板設定補回去。2026-12-06 用 push 排欄位的同一支內部 API（`PUT /rest/greenhopper/1.0/rapidviewconfig/columns`，帶沒有 `id` 的欄就是新開一欄）把 14 個 status 各開一欄補回去，回 400 但有存進去，`test:jira` 80 條全過。重新檢視的條件：下次要在真的 Jira 驗 sprint，開一個用完即丟的 project，不要動 KAN。
- 重新檢視：Paragraph 欄位要能在 souzu 編輯時；task 也要有 `unmapped` 時；清理真的誤刪過東西時。

## D154 GitHub、GitLab Issues 是 issue 來源，不是 tracker：卡片放在本地，issue 只進出兩次

- 背景：2026-12-05 PL2 動工前查 GitHub 的 API（待釐清 17）。sub-issue 與 issue dependencies 都有正式的 REST，status 可以對 Projects 的 Status 欄位；但附件沒有公開的上傳 API，Projects 的排序 REST 改不了，寫入不吃 `If-Match`，也沒有放心跳的地方。作者看完說他的情境不一樣：GitHub、GitLab 上沒有團隊要看站，只有他一個人用 souzu，一台機器（筆電或 VM 二選一）接一個 repo；每張卡開跑時要讀到整張 issue 與底下的留言，做完確定沒問題才把 issue 關掉。
- 決定（作者 2026-12-05）：
  - 新的 plugin 角色 `source`，跟 tracker、store、runner、auth 並列，契約只有：列出符合條件的 open issue、讀一張 issue 與它的留言（不見了回 `undefined`）、留言、關閉、重開。GitHub（`@souzu/github`）與 GitLab（`@souzu/gitlab`）是官方 plugin，各自只實作這一層。
  - Tracker 頁選到帶 `source` 的 plugin 時，卡片放在本地：用 store 那個 plugin 的 tracker 角色，options 全部留空（postgres 這類留空時用 store 的連線，D130）；store 的 plugin 沒有 tracker 角色時用內建的 sqlite。core 在它外面包一層同步，跟 D104 的站一樣，engine、REST、使用者 MCP 拿到的都是包過的那個。
  - 拉進來：每輪 poll 列一次 open issue，沒有對應卡片的建一張，落在 `entry` 那站，title 照抄 issue，body 留空給人寫筆記。要拉誰的由 plugin 的 `assignee` 決定（`narrows`，空著是全部，同 D133）（D158 改了：open issue 全部拉進來，`assignee` 只決定 agent 接誰的）。被人在 souzu 刪掉的卡不再拉回來。
  - 讀卡：對應到 issue 的卡，`get` 時現場讀 issue，issue 內文與每則留言各變成一段 `sections`（D153），agent 的 `get_item` 原樣拿到。`list` 不讀，看板不會每輪多打 GitHub。
  - 收尾：卡片進到 `done` 角色那站，留一則摘要再關 issue。摘要是這張卡每個成功的 Run 回報的 summary，依時間排。（D158 改了：摘要只當跳框裡的草稿，issue 上只留人選的字。）
  - issue 那邊先動的：在 GitHub 上被關掉（例如 PR 寫了 `Closes #12`，merge 時 GitHub 自己關），卡片移到 `done` 那站，算人動的，跑著的 Run 照 D153 收掉；這張卡有成功過的 Run 才補摘要，一次都沒有的（手動 close not planned）安靜收掉（D158 改了：一律不補）。在 GitHub 重開，卡片回到 `entry`。人在 souzu 把卡從 `done` 移走，issue 跟著重開。
  - 分辨哪一邊先動，靠 store 記的上次同步結果：每張 issue 一筆 `{ issue, ref, closed }`。issue 的狀態跟上次不同就是 issue 那邊動的，以它為準；不然看卡片在不在 `done`。兩邊同一輪都動了，issue 那邊贏。
  - 不寫心跳、不寫 issue 上的「誰接走了」：一個 repo 只會有一台在接（作者 2026-12-05）。
- 理由：照 tracker 做，站要同步到 Projects，附件、排序、心跳三個洞都要填，還要叫使用者多建一個 Project；這些換到的是團隊在 GitHub 上看得到進度，而作者的情境沒有團隊。只讓 issue 進出兩次，平台那層小到 GitLab 幾乎是照抄，本地那層只寫一份。放在 core 而不是 plugin 裡，因為只有 core 知道哪站是 `done`、Run 有沒有成功過，plugin 拿到的 `ctx` 只有 status 對照（D44 不讓 plugin 偷用 core 沒公開的東西）。
- 推翻：D146 說 PL2 先做 GitHub，是要拿最不像 Jira 的 tracker 驗 TrackerPort。GitHub 不再實作 TrackerPort，這個理由不成立。驗 port 的工作已經由 postgres、MySQL、SQL Server、MongoDB 四個 tracker 分掉。
- 沒選的做法：status 對 Projects 的 Status 欄位、task 用 sub-issue、依賴用 issue dependencies（2026-12-05 查過都做得到，留給有團隊要在 GitHub 上看進度的那天）。本地那層放 plugin 自己開的 sqlite：作者要它跟著 Store 頁選的走。用 label 記 issue 編號：分不出上次同步是開是關。
- 代價：plugin 多一個角色；StorePort 多一組讀寫，五個 store 都要實作；卡片的資料在本地，換 store 就留在舊的那邊（P4 的「換過去就是那個 store 自己的世界」），下一輪會把還 open 的 issue 重新拉一次。之後做多版子時，兩個版子都用 store 的 tracker 會共用同一組表，要另外分開（D155）。
- 做法（PL2，2026-12-05）：
  - 本地那層一開始想在 plugin 的 `ctx` 塞一個借來的 tracker 與一塊 key-value；改成放在 core，因為移卡、判斷 `done`、找成功的 Run 都要 core 才有的東西，plugin 那層就只剩五支呼叫。server 的 `openTracker` 決定開哪個：選到的 plugin 只有 `source` 時，開 store 那個 plugin 的 tracker（沒有就 `@souzu/sqlite`），包 `withSourcedItems`，`LiveTracker.sync()` 跑 `syncSource`，engine 每輪在流程對上之後呼叫一次，失敗只印一行、這輪照跑。doctor 走同一個 `openTracker`。
  - issue 的 key 是它的網址，跨 repo 不會撞；GitHub 讀 issue 時照網址裡的 repo 去讀，Tracker 頁換過 repo，舊的連結照樣讀得到自己的 issue。
  - 拉進來的卡 body 留空、title 照抄、留一行 system 留言「Brought in from #12.」；移卡也留一行，原因寫在冒號後面（`the issue was closed`、`the issue was reopened`）。摘要是英文（`Done in souzu as TSK-3.`，接著每個成功 Run 一段 `**rule**: summary`），跟看板的其他字一樣。
  - 「成功的 Run」：已結束、有 summary、outcome 不是 `needs_input`、`failed`、`max_attempts`、`cancelled`、`abandoned`。review 規則自訂的結果（例如 `changes`）算成功。
  - GitHub 與 GitLab 的 poll 預設跟 Jira 一樣 30 秒，每輪都會打它們。
  - `list` 會落後：GitHub 實測（2026-12-05，`bingeli1379/test-tasuki-sdd`）新開的 issue 約 5 秒才出現在 `GET /repos/{repo}/issues?state=open`，關掉的約 3 秒才消失，`GET` 單張是即時的。所以 `syncSource` 只在 `list` 與上次同步的結果不同時才 `get` 那張 issue，照 `get` 決定；沒這樣做的話，souzu 剛關的 issue 下一輪還在 list 裡，會被當成在 GitHub 重開、把卡搬回 To Do。testkit 的 source 契約對 `list` 的斷言等最多 20 秒。
- 實測：`pnpm test` 948 條（1 條 skip）、`pnpm check` 0 error；core 多 11 條（拉進來只一次、進 done 留摘要再關而且只關一次、沒有成功的 Run 只關不講話、GitHub 關掉移到 done 並照 Run 決定講不講、重開回 entry、移出 done 重開、兩邊同一輪都動時 issue 贏、刪掉的卡與不見的 issue 與只是 list 撈不到的都不動、移卡撞到 StatusConflict 下一輪再試、list 還列著剛關的 issue 時先讀 issue、拉進來的 item 帶 issue 與留言當 sections）；五個 store 的契約多一條（`sourceLinks`）；`github` 用假的 GitHub 跑 source 契約與三條自己的（濾掉 PR、只拿 assignee 的、翻頁；用網址讀別的 repo；options 的錯誤訊息）。`pnpm test:github` 對 `bingeli1379/test-tasuki-sdd` 15 條過。`pnpm e2e:github` 3 條過：issue 帶留言進 To Do，詳情看得到 issue 內文與留言，拖到 Ready to Split 跑完 split，移到 Done 後 GitHub 上多一則 `**split**: The fake runner reported succeeded.` 的摘要、issue 關掉；另一張在 GitHub 關掉後卡片自己到 Done、沒有留言。`pnpm e2e` 34 條過。
- 做法（PL3，2026-12-05）：
  - `@souzu/gitlab` 跟 GitHub 同一個形狀，多一欄選填的 GitLab 網址（空著是 gitlab.com），自架的 GitLab 很常見。project 填路徑（`group/sub/name`），API 用 URL encode 過的路徑當 id。
  - gitlab.com 現在給的 `web_url` 是 `/-/work_items/N`，不是 `/-/issues/N`（2026-12-05 在 `bingeli1379/test-tasuki-sdd` 看到，issue 改成 work item 之後的樣子）；REST 照樣在 `/projects/:id/issues/:iid` 讀得到。key 照它給的網址存，兩種網址都認。
  - notes 裡 GitLab 自己寫的（`system: true`，例如「changed the description」）不算留言，不給 agent。
  - 實測：`pnpm test` 957 條（1 條 skip）；`gitlab` 用假的 GitLab 跑 source 契約與三條自己的（只拿 assignee 的、翻頁、濾掉系統 note；用網址讀別的 project、兩種網址；options 的錯誤訊息與預設網址）。`pnpm test:gitlab` 對 `bingeli1379/test-tasuki-sdd`（private）15 條過。E2E 的 spec 跟 GitHub 共用一份（`issues.spec.ts`），`pnpm e2e:gitlab` 3 條過、`pnpm e2e:github` 再跑一次 3 條過；預設的 `pnpm e2e` 照舊 34 條，不含這份。
- 重新檢視：有人要讓團隊在 GitHub、GitLab 上看站時；要兩台機器接同一個 repo 時。

## D155 一台 engine 帶多個版子

- 背景：2026-12-05 作者想同時接 Jira、GitHub、GitLab，又不想卡片混在一起。今天開好幾個家目錄（D112）也做得到，代價是帳號、Agents、Repositories、`plugin add` 都要各做一次，limits 各算各的，三套加起來會一起搶這台機器。
- 決定（作者 2026-12-05）：
  - 一台 engine 帶多個版子，header 切換。所有版子同時跑規則。
  - 跟著版子走的：tracker 或 source 與它的連線、流程（站、角色、規則、prompt、hold label）、status 對照、看板文件（D150）、站的紀錄（D104）、assignee。
  - 整台共用的：帳號、登入、access、Agents、Repositories、Store、poll、limits。limits 共用，因為吃的是同一台機器。
  - 快速同步是「從別的版子套用」：列出差異，人勾要哪些，確認才寫入。不做繼承（base 加覆寫）：差一點的那一點記在哪一層會一直說不清，base 一改好幾個版子一起變，W4b 的歷史也難讀。status 對照不同步，不同 tracker 的 status 不是同一個東西，各版子用 T7 自己補站。
  - 同一個 tracker project 照舊只能被一個版子接，心跳照擋（D66 改寫成「一個 tracker project 一個版子」）。
  - 排在 S14 之前：store 每份文件都多一層版子，beta 使用者升版要整個重來，趁還沒人用時做。
  - access（作者 2026-12-05 選的）：每個版子一份「誰看得到」（userId 清單，空著是每個人），admin 全部看得到；access 等級照舊整台一個。沒選每個版子各給等級：等於把整套 access 複製到每個版子，一個人用的情境換不到什麼。
- 做法（B1，2026-12-05）：
  - 版子清單是整台的設定文件 `boards`（`{ id, name, people? }`），從沒存過時是一個 `main`。id 從名字來（小寫、數字、`-`），存了就不變，網址與 store 都用它。
  - 不改五個 store 的表：core 的 `scopedStore` 包在 store 外面，Run 的 target 與 item、`unit_status`、`source_link` 的 ref 加上 `<版子 id>/` 前綴，`flow`、`tracker`、`board` 三份文件存成 `<文件>@<版子 id>`，帳號、session、token、暫停、`instance`、`agents`、`repos`、`boards` 直接穿過去。兩個版子都有 `TSK-1` 也不會撞。
  - 自己存卡片的 tracker：sqlite 的 `ctx.dataDir` 換成 `<dataDir>/boards/<id>`；postgres、MySQL、SQL Server、MongoDB 借 store 的連線時，schema 或 database 加上 `_<id>`（`ctx.board`），使用者自己填的不動。MySQL 因此要能建 database。工作目錄也在版子的資料夾裡。
  - engine：每個版子一個 engine（`createEngine`），心跳的 engineId 加 `#<id>`，run token 記著版子，`/agent-mcp` 照它找回版子的 tracker 與 store。poll 是一個計時器，每輪依序跑每個版子；limits 整台算，認領時扣掉其他版子正在跑的 Run（`othersLive`）。poll 的預設看所有版子：有一個是 Jira、GitHub、GitLab 就是 30 秒。
  - server：屬於版子的 REST（flow、tracker、board、items、tasks、people）搬到 `/api/boards/:board/`，middleware 照路徑找出版子、看不到的回 404，放進 AsyncLocalStorage，handler 裡的 `tracker`、`store`、`flow` 轉到那個版子，路由內容不用改。`GET`、`PUT /api/boards` 列與存版子清單。使用者 MCP 一個網址一個版子（`/mcp?board=<id>`），多一個 `list_boards`，28 個 tool 不用各加參數。agents 存檔時檢查與 rebase 所有版子的流程；General 頁改預設次數也是。doctor 每個版子查一次，在「哪裡」那欄寫 `on <版子名>`。
  - 看板：網址的 `?board=<id>` 決定在哪個版子，沒有或看不到就是第一個。所有呼叫都走 `api.ts` 的 `call()`，在那裡把屬於版子的路徑改寫成 `/api/boards/<id>/...`。header 在版子超過一個時多一個選單，切換就是換網址重新載入。齒輪多一頁 Boards（admin）：改名、加、刪、選誰看得到；刪的版子要沒有 Run 在跑，它的資料留在 store 與資料夾裡；它的 id 之後不會再給新的版子（D178）。
  - 從別的版子套用：Workflow 頁多一個「From another board」，拿表單裡現在這份跟來源版子存的那份比，每一站、每條規則、角色、站的順序、hold label 各一個勾選，說明沿用歷史頁的 `describeChanges`。站的 tracker status 不比、不帶過來，新的站要自己對。勾完放進表單，存檔是一般的存檔，驗證與歷史照舊。
- 實測：`pnpm test` 963 條（1 條 skip）、`pnpm check` 0 error。新的：`scopedStore` 對真的 sqlite 3 條（兩個版子各自的 Run 與 `TSK-1`、各自的文件與共用的 `instance`、各自的站與 source link 與共用的暫停）；`flow-apply` 3 條（列差異而 tracker status 不算、只帶勾的而保留這邊的 tracker status、角色與 hold label 與順序）。E2E 多 2 條：Boards 頁加版子、header 切過去、建卡、從 Main 只拿 Triage 一站存檔後多一欄、切回 Main 看不到那張卡；有登入時只選 amy 的版子 amy 看得到、bo 的選單沒有它而 API 回 404。`pnpm e2e` 36 條過，`pnpm e2e:github`、`pnpm e2e:gitlab` 各 3 條過。整套 `pnpm e2e:jira` 跑了兩次：第一次 32 條的測試都過，掛在最後刪 KAN 卡片的 `afterAll` 超過 30 秒（S13 打開 dispatch 之後多了好幾張 task），改成四張一起刪、時限兩分鐘；第二次 30 條過、2 條掛（split 到 accepted 那條、Approve 或 Deny 那條，都是等到的時候 Run 還沒結束），單獨重跑兩條都過。Approve 那條在 S13 時也這樣掛過一次，整套跑時的不穩沒有穩定重現。
- 重新檢視：要多台 engine 分工時（D66）；每個版子要不同的 poll 間隔時；有人要每個版子各自的 access 等級時。

## D156 五個核心情境各有一套 E2E，Jira 分成共用 status 與每站各自的 status

- 背景：2026-12-05 作者要確認五個核心情境都能從頭走到尾，而且之後都在測試範圍裡：sqlite store 加 sqlite tracker、Jira 每站各有 status、Jira 幾站共用一個 status、GitHub issue、GitLab issue。在瀏覽器裡用 fake runner 各走一次主路徑，五個都走到 Done。原本的 `jira` E2E 一直有站共用 KAN 的 status（To Do 與 Split Done 都在 Refining 上），所以 D104 那層沒有共用時的直通路，從沒在真的 Jira 上跑過。
- 決定：
  - 多一個 Playwright project `jira-direct`（`pnpm e2e:jira-direct`）：流程裡每站各有自己的 KAN status，拿掉只能共用的 Split Done，只跑 board.spec；共用站那條在這裡跳過。原本的 `jira` 留著 Split Done 與 Refining 共用，當共用的那個情境。
  - 兩個都接 KAN，一個 tracker project 只能一台 engine（D66），所以 `jira-direct` 只有點名時才跑，兩個一起點名直接報錯。兩個用同一組 port。
  - `.env` 的 `JIRA_TEST_ITEM_STATUSES` 多 `to-do`（`10003`，待辦事項），`refining` 改成 KAN 已經有的 Refining（`10023`）。To Do 不再借 Refining 的 status，`jira` 的流程拿掉這組共用。KAN 是全域轉移，10023 與其他 status 互轉都試過。
  - `pnpm e2e:core` 依序跑五套：`e2e`、`e2e:jira`、`e2e:jira-direct`、`e2e:github`、`e2e:gitlab`。不能同時跑：每次都會起 sqlite 那台，port 會撞。
  - 情境 2 不用 Workflow 頁的 Push（D135）建：KAN 的 status 是中文名，Push 照名字比對，會多開 To Do、In Progress、In Review、Done 四個刪不掉的 status。對照直接填。
- 走的時候修的：
  - Jira 上建卡，看板會出現兩張同一張卡：建卡那幾秒裡看板的重讀先回來、已經列出這張，POST 回來又加一次。改成跟移動一樣先去重。board.spec 多一條：攔住 POST 等重讀列出卡再放行，修前看到兩張。
  - GitHub、GitLab 同步留的紀錄（`Brought in from #12.`、issue 那邊關或重開的移動）作者是人，看板顯示成 You。這是 engine 在 poll 裡做的，改成 `engine`（D74 的 system 紀錄只給人按按鈕留）。
  - 兩個 Jira project 前後接著跑，後一台存 tracker 時前一台的心跳還在三輪 poll 內（6 秒），被當成另一台 engine 擋下。`flow.setup.ts` 存 tracker 撞到時重試，最多 20 秒；真的還有一台在跑，它會一直刷新心跳，照樣紅。
  - Playwright 的 worker 重新載入 config 時看不到 `--project`，`jira-direct` 在 worker 裡不存在。主 process 算好要跑哪些 Jira project，放在 `SOUZU_E2E_JIRA_PROJECTS` 給 worker 讀，跟 `SOUZU_E2E_DIR` 同一種做法。
- 實測（2026-12-05）：`pnpm test` 962 條（1 條 skip），`pnpm check` 0 error。`pnpm e2e` 37 條過，`pnpm e2e:github`、`pnpm e2e:gitlab` 各 3 條過。`pnpm e2e:jira` 32 條過、1 條 skip，git 來源的 agent plugin 按 Update 那條紅一次，單獨重跑過。`pnpm e2e:jira-direct` 19 條過、1 條 skip（共用站那條），紅的兩條是 D155 記過整套跑時會等不到 Run 結束的同兩條（split 到 accepted、Approve 或 Deny），單獨重跑都過；緊接著跑 `jira` 那條，心跳的重試接得住。
- 重新檢視：KAN 的 status 對照再變時；五套跑太久要拆 CI 時；那兩條 Jira 的不穩開始在單獨跑時也出現時。

## D157 `souzu start --host`：像 Vite 一樣對同一個網路開放，Host 放行 IP 位址

- 背景：2026-12-05 作者想讓同一個 wifi 的手機與筆電打開看板，問為什麼 Vite 一個 `--host` 就好。原本要在 config 寫三樣：`server.host`、`allowInsecure`，還有寫死目前 IP 的 `publicUrl`，換了 IP 就 403。查了 Vite（`server.allowedHosts` 預設放行 `localhost`、`.localhost` 與所有 IP 位址），差在兩關：Host 檢查 Vite 放行所有 IP，souzu 只認 loopback 與 `publicUrl`；登入 Vite 沒有，因為它沒東西要守。
- 決定（作者 2026-12-05）：
  - 多一個 `souzu start --host`，等於 `server.host: "0.0.0.0"` 加 `allowInsecure: true`，蓋過 config 與 `SOUZU_HOST`，`start -d` 照帶。不開登入讓大家進來是使用者自己要承擔的，參數本身就是明講。
  - `Host` 檢查放行任何 IP 位址（IPv4 與 `[...]` 包起來的 IPv6），名稱照舊只認 loopback 與 `publicUrl`。DNS rebinding 要靠名稱，IP 打進來的沒有東西能被改指。綁在單一位址時，看板與 REST 也因此認得那個位址，D90 的「只對 `/agent-mcp` 多認」拿掉。
  - `Origin` 只在 `Host` 是 IP 時多認同源。不放行任意 IP 的 origin：攻擊者也能從某個 IP 供應網頁，對你的 engine 發 `POST`。名稱那條路不動，`publicUrl` 後面 http 與 https 的分別照舊。
  - 綁 `0.0.0.0` 或 `::` 時，啟動訊息每張網卡的 IPv4 各印一行 `network: http://<ip>:<port>`，跟 Vite 一樣不過濾 Docker、OrbStack 的 bridge；看板網址印 `localhost`，不印打不開的 `0.0.0.0`。
- 理由：Vite 的 `--host` 是大家已經會的手勢。IP 放行讓 `publicUrl` 不用為了區網寫死 IP。登入仍是使用者的選擇，不替他擋。
- 沒選的：`--host` 仍要求開登入，作者說那是使用者自己的事。Origin 也放行所有 IP，見上面。
- 實測：`pnpm test` 965 條（1 條 skip）、`pnpm check` 0 error。新的：`config.test.ts` 一條（`--host` 蓋掉檔案的 host，沒開登入也起得來）；`sign-in.test.ts` 兩條（IPv4、IPv6 位址都進得來、名稱 `souzu.lan` 不行；同一個位址的頁面寫得進來，別的 IP 或別的 port 是 403），原本「綁 10.0.0.5 時看板不認 10.0.0.5」的斷言拿掉。本機實際起：沒 `--host` 時從 `192.168.1.102` 連不到；有 `--host` 時區網讀看板 200、同源寫入 201、從 `192.168.1.50` 的 origin 寫入 403、`localhost` 200；`start -d --host` 一樣連得到，`stop` 收得掉。
- 重新檢視：有人在區網被誤用、要 `--host` 也強制登入時；要過濾虛擬網卡時。

## D158 issue 來源：open issue 全部上看板、assignee 只管 agent 接誰的；收尾留言由人決定

- 背景：2026-12-05 作者自測 GitHub 來源時要兩件事。一是跟 Jira 一樣（D144）：看得到所有 issue，只有指派給某人的才讓 agent 做，看板上有篩人的下拉；D154 原本把 `assignee` 放在拉 issue 那一步，別人的 issue 根本進不來。二是收尾那則留言：D154 進 `done` 時自動貼上每個 Run 的 summary，GitHub 上的人可能不想看到 AI 寫的東西，要由使用者決定。GitLab 一樣。
- 決定（作者 2026-12-05）：
  - open issue 全部拉進來。plugin 的 `assignee` 成為 SourcePort 的 `assignee`，跟 tracker 的一樣只決定 engine 認領誰的（D133），`narrows` 照舊。SourcePort 多 `people()`（GitHub 的 `/assignees`、GitLab 的 `members/all`，帶頭像），看板的篩人下拉就出現了。
  - 本地的 tracker 沒有人可以指派，issue 的指派人每輪同步抄進 store 的 `source_link.assignees`，`withSourcedItems` 在 `list` 與 `get` 時套到卡片上。一張 issue 可以指派給好幾個人：卡片的 `assignee` 是 engine 的 assignee（在名單裡時），不然是第一個；整串放在 `WorkUnit.assignees`，看板篩人時名單裡任何一個都算（作者選的）。
  - 不從 souzu 改指派：issue 只進出兩次（D154），要改去 GitHub、GitLab 改。（D233 推翻：指派、標題與到期日都寫回去）
  - 收尾：移進 `done` 時跳一個框，先填好 summary 當草稿，人可以改、換成自己的字、或清空不留言，按 Close issue 才移；按 Cancel 不移。選的字存在 `source_link.closing`，同步那輪留言再關 issue，關完清掉。從看板與使用者 MCP 走同一個 `chooseClosing`（D57）：REST 的 `transition` 多一個選填的 `closing`，`move_item` 在接 source 的版子上多一個選填的 `closing_comment`，沒給就不留。草稿是 `GET /api/boards/:board/items/:ref/closing`。
  - issue 上只出現人看過、選了要留的字：在 GitHub、GitLab 那邊被關掉時不再補 summary，規則把卡送進 `done` 時也不留。
  - 從卡片詳情移到 Done 時，詳情框先關掉再跳收尾框，不然詳情的遮罩會蓋住收尾框，按不到 Close issue（E2E 抓到的）。
- 理由：跟 Jira 同一套「看全部、agent 只接某人的」，人不用記兩套。存在 store 的同步紀錄，因為只有它跟著 issue、本地的卡片沒有人；放 store 也讓收尾留言交給同步那輪去做，不會跟看板同時去碰 issue。
- 沒選的：從 souzu 指派寫回 GitHub（見上）；Tracker 頁設一次收尾要不要留言（作者選每次跳框）；把空字串跟沒給分開存（同步時兩者都是不留言，多一條規則沒換到東西）。
- 代價：第一次換上這版時，repo 裡別人的 open issue 會一次全部進到 To Do。store 的 `source_link` 多兩欄，五個 store 各一條 migration。
- 實測：`pnpm test` 969 條（1 條 skip）、`pnpm check` 0 error。store 契約的那條在 sqlite、Postgres、MySQL、SQL Server、MongoDB 都過。core 多的：同步抄指派人並跟著改、只留人選的字並在關完清掉、沒人選就只關、那邊關掉不留言；草稿只收成功的 Run 依時間排、沒有就空的、不是拉進來的卡沒有草稿；人選的字去頭尾空白、空白當沒留；卡片帶 engine 的 assignee 優先、沒設時是第一個、人員清單來自 source；看板篩人比對整串名單（不改時這條是紅的）。plugin 的假 API 多驗全部拉進來帶指派人、人員與頭像。`pnpm test:github` 16 條、`pnpm test:gitlab` 15 條打真的 repo 過。`pnpm e2e:github`、`pnpm e2e:gitlab` 各 4 條過：移到 Done 跳出 `Close #N`，草稿是 split 的 summary，換成自己的字送出後 issue 上只有那則；指派給自己與沒指派的兩張都進 To Do，篩自己只剩自己那張。`pnpm e2e` 37 條過。
- 重新檢視：有團隊要在 souzu 裡指派時；要一次設好收尾規則不想每次跳框時。

## D159 看板順序跟站不同時提示，push 修得好的警告直接帶 Push 按鈕

- 背景：plan 待釐清 14 的最後一塊。作者 2026-12-04 同意「`init` 與 `doctor` 發現對不上時提示，可以從 Workflow 頁一鍵推過去」。查下來沒對到的 status 已經會說可以 push（D136），看板少欄也會警告（D95），還沒做的是看板欄位順序的比對，以及「一鍵」：警告跟 Push 按鈕在 Workflow 頁上分在兩個地方。
- 決定：
  - `jira-cloud` 的 `doctor` 多比一項：第一個看板（D140，push 排的也是它）的欄位，照站的順序走。只比 project 有的 status（沒有的由 `listStatuses` 那條報），幾站共用一個 status 時算在第一站的位置，task status 放哪都可以。跟 push 用同一個 `inOrder`。讀的是已經共用的 `layout()`，啟動路上沒有多打請求。
  - `DoctorFinding` 多一個選填的 `pushFixes`：tracker 說這條 push 修得好。去哪裡 push 是 engine 的畫面，tracker 不該知道，所以 `trackerChecks` 在 tracker 有 `pushStatuses` 時才在訊息後面補一句、保留旗標，沒有就拿掉。沒對到 status 那條也掛上旗標。
  - Workflow 頁上掛著旗標的警告多一顆「Push the statuses to the tracker」，按了開跟下面那顆同一個預覽，並捲到預覽框，因為它在 Statuses 下面、從頁面最上面看不到。
  - workflow 不允許的轉移、看板少欄不掛旗標：push 只替新建的 status 加轉移、只排既有的欄，這兩種 push 修不好，掛了會讓人按了還是一樣。
- 理由：警告說「可以 push」，人還要自己往下找按鈕；放在警告上，看到就能按。旗標由 tracker 給，因為只有它知道哪條 push 修得好。
- 代價：`DoctorFinding` 多一個欄位，第三方 tracker 不設就跟以前一樣。
- 實測：`pnpm test` 975 條（1 條 skip）、`pnpm check` 0 error（1 條 warning 是 `repos.ts` 原本就有的）。`jira-cloud` 多兩條假 Jira 的測試：順序亂時警告並掛旗標、訊息不列 project 沒有的站；順序對時不講話，第二個看板反過來也不算。server 的 `trackerChecks` 多一條：能 push 時補字留旗標，不能時拿掉。沒有在真的 KAN 上跑：比對讀的欄位與欄名，D134 已經在真的 Jira 上用同一份 `layout()` 讀過。Workflow 頁的按鈕沒有 E2E，sqlite 不能 push，Jira 的 E2E 要把 KAN 的看板弄亂才看得到。
- 真的 Jira 上實測（2026-12-06，KAN）：流程對好之後把「完成」那欄挪到「進行中」前面，flow check 報出這條順序警告、帶 `pushFixes`；Workflow 頁的警告上有 Push 按鈕，按了開預覽，按「Order the board」之後看板排回站的順序，警告歸零。一開始什麼都沒對到時，沒對到 status 那條警告上也有同一顆按鈕。
- 測試上的影響：`test:jira` 的 doctor 那條拿 `.env` 的 `JIRA_TEST_ITEM_STATUSES` 當站，所以 KAN 的看板要照那份的順序排，用別的流程 push 過 KAN（例如預設的九站）之後這條會紅，照 `.env` 的順序重排就好。
- 重新檢視：push 也能補轉移或補欄位時（那兩種警告也掛旗標）；有第三方 tracker 實作 `pushStatuses` 時。

## D160 Codex 的 Run MCP 單獨核准

- 背景：2026-12-11，Codex CLI 0.175.0 已用 ChatGPT 登入。真的 Run 在 `allowlist` 模式下，連 `get_item` 都回 `MCP tool call requires approval, but approval policy is never`。規則也無法呼叫 `report_result`，最後因為沒有 verdict 而失敗。
- 決定：runner 把 Run 專用的 `/agent-mcp` 以 `souzu_run` 注入，給這個 server 設 `default_tools_approval_mode = "approve"`。每次呼叫仍要通過既有的 Run token 檢查。使用者原本可以在 Codex 裡把 `/mcp` 取名 `souzu`，改用 `souzu_run` 避免 `inheritSettings` 把兩份 server 設定合在一起。實測同名 stdio server 會讓 Codex 拒絕載入，改名後兩個 server 都能列出。
- 流程實測（sqlite、0.175.0）：`allowlist` 下拆一個 task，人放行後以相同 session 執行，兩個 Run 都成功，task 到 Done、item 到 In Review。不存在的 session id 仍回 `no rollout found for thread id`。另一個獨立實例開 `auth-builtin`，Codex 帶個人 API token 從使用者 MCP 建卡、列看板，撤銷後回 401。容器目前固定的 CLI 0.169.0 也實際用同一個 approval 設定呼叫了 `list_board`。
- 附件與 repo：從 Run MCP 收到 `image` 與 `resource`，模型辨認出 PNG 的亮綠色與 PDF 印出的識別字，期間沒有執行 shell。Codex 在 `--add-dir` 指定的 clone 建 worktree，讀測試 repo 的 `AGENTS.md` 與本地 skill，產生的檔案內容符合 skill 指定的值。推到本機 `file://` remote 成功。相同沙盒經 TCP 推到可連線的本機 Git daemon 時，連線回 `Operation not permitted`。
- 權限與進度：`allowlist` 下寫入工作區外的測試檔被拒。用 `--approve-for-me` 可以寫入同一個測試目錄，即使同時傳 `-c approval_policy="never"` 也成功（0.175.0）。Runner 的 `auto` 只傳 `--approve-for-me`。前景跑 `sleep 70` 時，`exec --json` 在 command 的開始與結束發事件，中間沒有進度事件（D34）。
- preflight 與停止：App Server 的 `skills/list` 列出本地測試 skill，`mcpServerStatus/list` 列出 Souzu MCP 的工具，不需要叫模型。另一次真的 turn 可用 `turn/steer` 送新指示，`turn/interrupt` 後收到 `interrupted`。目前 runner 用的是 `exec`，doctor 仍只查版本。用 Souzu Stop 停正在執行 shell 的真 Codex Run，結果為 `cancelled`。
- 認證：官方明列 `CODEX_API_KEY` 可用於 `codex exec`。本機用假 key 與 loopback HTTP endpoint 驗證 CLI 送出對應的 Bearer header，收到預期的 401。作者確認本次驗證到 Bearer header 即可。
- 重新檢視：Codex 改 MCP approval 預設，或 Souzu 要把 Codex 的工具核准、preflight 或 turn 控制接到看板時。

## D161 第一版 beta 的發版預演

- 17 個 npm 發佈套件同為 `1.0.0-beta.1`，預設發到 `beta` 且為 public。`@souzu/web` 留在工作區，CLI 帶 build 好的看板。發佈的 AGPL 套件帶上根目錄的授權文本。兩個 Apache 套件各帶自己的授權檔。pack 時 `workspace:*` 轉成同版的確切依賴與 peer 版本。
- 看板產生的官方 plugin 安裝指令帶確切版本。`souzu plugin add` 收到沒有版本的官方套件名時，也使用本體版本。指定版本、第三方套件或 tarball 時用原本的 spec。
- image 仍從同一批本機 tarball 裝 CLI，打包先指定檔名，不用猜版本字首。容器的 `node` 使用者可以寫 `/instance`，衍生 image 能把 plugin 裝在 config 旁。
- 2026-12-11 查到未加 scope 的 `tasuki` 已經被使用，17 個目標 `@tasuki/*` 名稱當時都回 404。404 只能確認查不到公開套件，發佈還要有 scope 權限，後來查到 `@tasuki` org 屬於別人（D162）。
- 本機預演：從只有 `beta` tag 的 npm registry 裝 CLI，省略 tag 時回 `ETARGET`。npmjs.com 的行為不同，見 D166。瀏覽器建卡後重整仍看得到，Store 頁顯示同版 Postgres 的安裝指令，裝好按 Check again 就會更新。GitHub plugin 也裝到同版。CLI tarball 安裝測試和第三方 plugin 範例都過。本機容器 registry 推拉同一個 beta image，啟動後可開看板，`doctor` 0 錯誤、0 警告。

## D162 npm scope 改用 `@bingeli1379`

- 2026-12-11 發佈前查 `npm org ls tasuki`，`@tasuki` org 已存在，唯一成員是 `tasuki`（owner），不是作者的帳號，底下另有一個看不到內容的套件。作者的 npm 帳號是 `bingeli1379`。
- 所有套件改名為 `@bingeli1379/*`，用作者帳號本身的 user scope，不必建 org 或要權限。CLI 的指令仍是 `tasuki`。config 裡的 plugin 名稱、看板的安裝指令、文件一起改，不保留 `@tasuki/*` 的寫法（D147）。
- 重新檢視：拿到 `@tasuki` org 或決定另立 org 時。改 scope 會改到所有使用者 config 裡的 plugin 名稱，要在正式版之前決定。

## D163 專案改名 Souzu

- 決定：叫 Souzu（添水，`souzu`），取代 D23 的 Tasuki。npm scope 用 `@souzu`，取代 D162 的 `@bingeli1379`。GitHub repo 是 `bingeli1379/souzu`。
- 理由：產品從「接力」變成整合 agent 的看板，卡片一站一站往下走。添水是庭園裡的竹筒（俗稱鹿威），裝滿水就倒下、把水送出去再翻回來等下一次，對應 engine 一輪一輪 poll、Run 做完把卡送往下一站。`tasuki` 在 npm 已被使用，`@tasuki` org 屬於別人（D162）。2026-12-12 查 `npm org ls souzu` 與 `npm view souzu` 都回 404。
- 跟著改的識別字（D24）：CLI 指令 `souzu`、env 前綴 `SOUZU_`、`souzu.config.jsonc`、預設 home `~/.souzu`、MCP server 名 `souzu`、postgres 預設 schema `souzu`、container 內的 `/opt/souzu`。不保留舊名（D147）。
- 本機測試用的 container 同日重建為 `souzu-postgres`、`souzu-mysql`、`souzu-mssql`、`souzu-mongo`，port 不變，帳號與 database 改成 `souzu`，根目錄 `.env` 跟著改。
- 測試用的 GitHub repo 與 GitLab project 同日改名為 `bingeli1379/test-souzu-sdd`（D154），舊名字兩邊都會轉址。GitLab 的 name 與 path 是分開的兩個設定，兩個都要改。改名後 `pnpm test:github` 16 條、`pnpm test:gitlab` 15 條過。logo 仍是 D79 的襷那一撇，換不換另外決定（D168 換成竹筒）。
- 重新檢視：`@souzu` org 建不起來，或查出商標問題時。

## D164 更正 CLAUDE.md 與 architecture.md 對設定與 tracker 的描述

- 更正：CLAUDE.md 開頭與 architecture.md 的目標寫「tracker 是 sqlite 或 Jira Cloud」「規則、status 對照、agent 都在一份 config 裡」「前端在 sqlite 模式下用來看進度」。現行是 8 個官方 tracker plugin（sqlite、postgres、mysql、mssql、mongodb、jira-cloud、github、gitlab），config 只放啟動設定，tracker、流程規則、status 對照與 agent 存在 store（D91、D105），看板在 Jira 模式也照樣用（`pnpm e2e:jira` 跑 board.spec）。
- 理由：文件跟著 W4a、PL1–PL6 的改動走，這兩處漏改。2026-12-12 審 CLAUDE.md 時發現。

## D165 config 的 JSON Schema 從 engine 的驗證產生

- 推翻：D136 的「config 的 JSON Schema 不做」。D136 認為欄位少、寫 schema 換不到什麼；作者 2026-12-12 決定要做，因為反正要維護，而範例 config 已經指向一個不存在的 schema 檔。從驗證定義產生，維護成本只剩那一份定義。
- 決定：設定檔的欄位只定義一次，是 server 的 `config.ts` 裡的 zod schema。啟動時拿它驗證，CLI build 時用 `z.toJSONSchema` 產生 `souzu.config.schema.json` 放進 `@souzu/cli` 的 tarball。`souzu init` 寫的 `$schema` 是 `https://unpkg.com/@souzu/cli@<CLI 的版本>/souzu.config.schema.json`，跟官方 plugin 一樣鎖同版（D161）。
- 理由：D24 定了 schema 檔名，但一直沒有產生它，範例 config 指向一個不存在的檔。手寫一份 schema 會跟驗證程式分岔，從同一份定義產生就沒有第二份要同步。網址跟著版本走，CLI 升版後重新 `init` 或改版號即可；放一份在 config 旁邊會在升版後過期。
- 取捨：離線時編輯器拿不到 schema，只是少了提示，engine 照常驗證。跨欄位的檢查（不是 loopback 時要 auth 與 https）與環境變數覆寫，JSON Schema 表達不了，仍在程式裡。plugin 的 `options` 由各 plugin 定，schema 只標它存在。
- 行為變化：以前 `dataDir` 不是字串時默默改用預設、`server`、`auth.session` 不是物件時當成空的，`version` 不檢查。現在這些都照 schema 報錯，`version` 只能是 1。
- 實測：`config.test.ts` 17 條過，多兩條：產生的 schema 剛好列出六個欄位並拒絕其他欄位、repo 裡兩份範例 config 都讀得進來。`init.test.ts` 多一條斷言：寫出的 `$schema` 帶 CLI 的版本。
- 重新檢視：要離線也有提示，或 unpkg 不可靠時。

## D166 第一版 beta 發佈到 npm

- 2026-12-12 從 main 的 `v1.0.0-beta.1`（`82a7e8c`）打包，17 個 `@souzu/*` 發到 npmjs.com，都是 public。作者的帳號發佈要在瀏覽器確認，從沒有終端機的 shell 跑會回 `EOTP`，所以由作者在自己的終端機照順序發。發完約 3 分鐘公開 registry 才查得到。
- 事實：npmjs.com 在套件第一次發佈、還沒有 `latest` 時，會把 `latest` 一起指到那一版，`--tag beta` 也一樣，`latest` 也刪不掉。所以現在 `dist-tags` 是 `latest` 與 `beta` 都指 `1.0.0-beta.1`，不指定 tag 也會裝到 beta。D161 本機預演的 `ETARGET` 是本機 registry 的行為，不代表 npmjs.com。正式版發佈時 `latest` 會被蓋掉，之後的 beta 只動 `beta`。
- 驗收：乾淨的資料夾 `npm install @souzu/cli@beta` 裝到 `1.0.0-beta.1`，內建 plugin 跟著裝好；`doctor` 0 錯誤 0 警告；`start -d` 後 `/api/health` 回 ok、看板回 200；`souzu plugin add @souzu/postgres` 只給裸名，裝到 `1.0.0-beta.1`（D161）；`stop` 收乾淨。`https://unpkg.com/@souzu/cli@1.0.0-beta.1/souzu.config.schema.json` 回 200（D165）。
- image：從同一個 tag checkout 出來，`docker buildx build --platform linux/amd64,linux/arm64` 推到 `ghcr.io/bingeli1379/souzu:1.0.0-beta.1` 與 `:beta`，digest `sha256:a034f3b0…`，帶 `org.opencontainers.image.source` label。GHCR 只吃 classic token（`write:packages`），新 package 預設 private，由作者改成 public。在 Mac 上 amd64 用模擬建置，整趟約 7 分鐘。之後 Dockerfile 直接寫上這個 label。
- image 驗收：不登入 ghcr 也拉得到。amd64 與 arm64 各跑一次 `doctor`，0 錯誤 0 警告。用 `docker/souzu.config.jsonc` 起容器，`/api/health` 回 ok、看板回 200。

## D167 設定匯出檔：分享整套設定，備份與搬家交給資料夾與 DB 自己的工具

- 背景：2026-12-14 作者想加匯入匯出設定，想到三個情境：換機器、備份、把整套設定分享給別人。D78 定過「不做匯出匯入」。
- 決定（作者 2026-12-14）：
  - 備份與換機器不做功能。store 是 sqlite 時整個家目錄複製過去就好（`node:sqlite` 沒有要重新編譯的原生模組，換 CPU 架構也行），複製前先 `souzu stop`。store 在外部 DB 時，DB 用它自己的工具備份（`pg_dump`、`mysqldump`、`BACKUP DATABASE`、`mongodump`、雲端快照），換機器是新的機器連同一顆 DB；設定本來就在 DB 裡，要另外帶的只有金鑰（`secret.key` 或 `SOUZU_SECRET_KEY`）、`store.json` 與 config 檔。寫進 config-and-rules.md 的家目錄段落與 README。
  - 分享用「設定匯出檔」：一個 JSON，帶實例設定（`instance`）、`agents`、`repos` 的 repo 清單、版子清單的 id 與名字，以及每個版子的 `flow` 與 `tracker`，再列出用到的 plugin 名稱，匯入時對照這台裝了沒，沒裝的給 `souzu plugin add` 指令（同 D146）。不記 plugin 的版本：官方 plugin 本來就跟 CLI 同版（D161）。
  - 不帶：plugin 表單標成 `secret`、`secrets` 的欄位值、SSH key、帳號、session、個人 API token、`boards.people`（userId 到別台對不上）、`board@<版子>` 的 Done 清除紀錄（D150，是資料不是設定）、啟動設定與 `store.json`。access 由對方在自己的機器上建帳號時給。
  - 匯入是勾哪幾塊、那幾塊整塊蓋掉，不做逐項比對差異（同一台裡挑站照舊用 D155 的「From another board」）。整包先驗過才寫：plugin 有裝、必填的 secret 有值、每個版子的流程對得上匯入後的 agents 與預設次數（沒勾的版子也查，拿掉它規則用的 agent 一樣擋）、留在原 tracker 的版子不會因為新流程丟下卡片（`strandedUnits`，同 Workflow 頁）、換 tracker 的版子是空的（同 Tracker 頁），最後把每個勾到的 tracker 像版子一樣打開一次，連得上而且沒有別的 engine 在接（D66）。有一項不過就整包不寫，說出是哪一塊哪一項。有任何 Run 在跑就拒絕，跟換 store 一樣（D131）。勾了版子清單時，檔案裡沒有的版子從清單拿掉，資料留在 store（D155）；同一個 id 的版子沿用這台的 `people`。站的 tracker status 照檔案寫進去，對不上的照 D148 警告、D149 一次 push。
  - secret 欄位在檔案裡是空的。匯入畫面列出勾到的那幾塊要的 secret，當場填；留空的，這台同一個 agent、版子或 key、同一個 plugin 原本有值就沿用（跟留空存檔一樣），沒有就不帶。必填的（例如 tracker 的 token）沒有值就整包拒絕：tracker 存進去前要連得上，沒有 token 的 tracker 存了也跑不動。檔案裡寫 `${VAR}`：匯入時展開、加密後存，找不到變數就整包拒絕。給容器使用者把 token 放在環境變數，不用進頁面填。
  - 入口：看板上只給 `admin`（匯入會蓋 agents 與 tracker）。齒輪選單最下面多一組 System，放 Export settings 與 Import settings。它們帶走整套設定，不屬於上面任何一組；組名取通用的，之後整台 instance 層級的東西（版本、log 之類）也放這裡。全新的 instance 首頁上方原本有一條匯入提示，D172 拿掉了。CLI 與容器用 `souzu start --import <檔案>` 或環境變數 `SOUZU_IMPORT`（相對路徑照下指令的資料夾），啟動時自己匯入。
  - 「全新」的判斷：除了 `souzu init` 或換 store 時寫的那一版預設流程（D114、D131），沒有任何設定文件存過。不能用「store 是空的」判斷，不然剛 init 完的 instance 會被當成已經在用。`--import` 與 `SOUZU_IMPORT` 只在全新時匯入，不是全新就略過並印一行，容器重開不會把頁面上改過的蓋回去。
  - 不進使用者 MCP，是 D57 的例外，理由跟流程設定一樣：讀到夾帶指令的 item 的 AI 不能拿它換掉規則與 agent（security-and-auth.md）。
  - 格式與 D147 一樣，上線前改了就直接改，不做舊版轉換；檔案帶 `version`，對不上就拒絕。
- 理由：
  - 各種 DB 本來就有備份工具，選外部 DB 的人通常已經在用。souzu 自己做的話，五種 store 各要一份傾印與還原，`StorePort` 也沒有列出全部 Run 與帳號的方法，後台多一整層，前台只省一個指令。
  - 外部 DB 換機器最容易漏的不是 DB，是 dataDir 裡的金鑰。順序也有坑：新機器沒有金鑰時在 Store 頁存檔，封存 `store.json` 會先產生一把新的 `secret.key`（`loadSecrets` 第一次 seal 才建），之後 DB 裡的 secret 全部解不開。所以文件寫明先放金鑰再連 DB。
  - 整塊蓋掉比逐項合併簡單，三個情境也都只要整份換掉；風險靠「整包先驗」與每份文件的歷史收住。
  - 匯出檔順便解決跨 store 換設定（例如 sqlite 換 postgres，Store 頁換過去是空的）：設定過得去，卡片不跟著走。
- 實作（S15，2026-12-14）：`packages/server/src/settings-export.ts`。驗過之後直接把勾到的文件寫進 store，每份是它歷史裡的新版本，存檔人是匯入的人（`--import` 時是 `souzu start --import`），然後 engine 在同一個 process 裡重開，跟換 store 一樣（D131），每一頁都從 store 重讀。不走各設定頁的存檔：agents 頁擋「拿掉規則還在用的 agent」、流程擋「指到不存在的 agent」，一個一個存會互相卡住，整包驗完一次寫比較直。`--import` 只在第一次開機讀，存檔觸發的重開不再讀。tracker 不重查 Jira 查得到的選項（D139）：檔案來自同一個 Jira 時一定對，換 project 的人照樣在 Tracker 頁看得到。
- 實測：`settings-export.test.ts` 8 條（匯出不帶任何 secret 而 Environment 的名字留著、全新的 instance 填完 secret 整包匯入、缺必填 secret 什麼都不寫、沿用這台的 secret 與 `${VAR}`、拿掉規則用的 agent 整包拒絕、有 Run 在跑或 plugin 沒裝或 tracker 打不開都拒絕、「全新」的判斷、新的版子要勾 Boards），`app.test.ts` 2 條（下載的檔名、picks 與 secrets 的形狀）。E2E 兩台自己的 engine，因為匯入會重開 engine：`fresh` 從首頁提示匯入一份改過的匯出檔，重開後多一欄、General 是新的間隔、提示不見，再從選單匯出下載回來比對；`seeded` 用 `--import` 起來，第一頁就有檔案裡的站。`pnpm test` 989 條（1 skip）、`pnpm check` 0 error、`pnpm e2e` 39 條全過。auth 那台也是全新的，提示裡的按鈕原本叫 Import settings，撞到測試找的 Settings 按鈕，改叫 Import a file。
- 推翻：D78 的「不做匯出匯入」。
- 修改：匯出原本一律整套，D196 改成匯出也能勾，檔案格式跟著改；匯入原本只寫進同 id 的版子，D197 加了 Into 可以換目標。
- 重新檢視：有人要卡片也跟著跨 store 搬時；有人要設定持續跟 git 同步（GitOps，匯入不只在全新時）時；要帶帳號搬家時。

## D168 logo 換成斜放的竹筒

- 背景：D163 改名 Souzu 時，logo 留著 D79 的襷那一撇，換不換另外決定。改名之後那一撇沒有意思了，只是一條黃色斜線。
- 決定（作者 2026-12-14，從四版裡挑的）：斜放的竹筒。圓筒、斜切的筒口看得到裡面、中間一道節，傾斜的角度跟原本那一撇一樣（28 度）。黃色照舊只給 logo，筒口與竹節用深一階的黃。
- 沒選的：只在原本的斜線加一道節（改最少，但還是看不出是竹筒）；竹筒加一滴靛藍的水（16px 時水滴只剩一個點）；竹筒放進靛藍圓底的印章（favicon 最好找，但在 header 太重）。
- 做法：`web/src/components/SouzuMark.vue`，header 與登入頁共用，viewBox 貼齊竹筒，跟字之間不留空。`public/favicon.svg` 畫同一個形狀，用正方形的 viewBox，自己照 `prefers-color-scheme` 換色。token 從 `--sash` 改名成 `--tube`，多一個 `--tube-deep`。
- 實測：`pnpm check` 0 error；build 後開看板，白天與晚上的 header、`/favicon.svg` 各截圖確認。
- 重新檢視：要做 README 或 npm 頁面上的大 logo 時，看 16px 以上要不要多畫竹子的紋路。

## D169 1.0.0-beta.2 發佈，改用發佈腳本

- 2026-12-14 從 main 的 `v1.0.0-beta.2`（`24a59ed`）發佈：設定匯出檔（D167）、竹筒 logo（D168）、齒輪選單的 System 組。作者在自己的終端機跑 `pnpm release:publish --image`（`scripts/publish.ts`），取代 `docs/release.md` 原本手動一份一份 `npm publish` 與 `docker buildx` 的步驟。腳本先確認 17 個套件同一版、tag 存在、出貨的檔案跟 tag 一致，再照順序打包發佈，registry 上已有的跳過，所以中斷了重跑就好。發佈前在本機用 `--dry-run` 跑過一次，17 份都過 npm 的檢查。
- 事實：npm 會把某些版本先放進自動審核，頁面上的狀態是「Validating」，審完之前 tarball 回 404。這次 `@souzu/postgres@1.0.0-beta.2` 被審了大約十分鐘，其他 16 份沒有。審核中重跑腳本會得到 `E409 Cannot publish over previously staged version`，這時候不用做什麼，等它審完。審核中的版本會出現在套件的 metadata 裡，所以「版本列表裡有沒有」不能拿來判斷發好了沒，要看 tarball 拿不拿得到。為什麼只有 postgres 被審，頁面沒有說。
- 事實：剛發完的幾分鐘內，`npm install @souzu/cli@beta` 會讀到本機快取裡舊的套件資料而回 `ETARGET`，要加 `--prefer-online`。
- 事實：每個套件都有一個 `0.0.0-stage`，是 2026-12-12 beta.1 第一次建立套件時，npm 的 staged publishing 自己產生的佔位版本（description 是「Temporary package placeholder for staged publishing」，2 個檔案、沒有進入點）。作者 2026-12-14 把 17 個都 deprecate，沒有 unpublish：deprecate 隨時能撤回，刪掉平台自己產生的版本會不會影響之後的 staged publishing 查不到。`latest` 與 `beta` 都不指向它。
- image：`ghcr.io/bingeli1379/souzu:1.0.0-beta.2` 與 `:beta`，digest `sha256:01b4638f…`，amd64 與 arm64。在容器裡跑 doctor 要寫 `docker run <image> souzu doctor --config /instance/souzu.config.jsonc`，只寫 `doctor` 會蓋掉 CMD，交給 node 去找一個叫 doctor 的檔案。
- 驗收：乾淨的資料夾 `npm install --prefer-online @souzu/cli@beta` 裝到 `1.0.0-beta.2`，內建 plugin 跟著裝好；`doctor` 0 錯誤 0 警告；`start -d` 後 `/api/health` 回 ok、看板回 200、`/api/settings/export` 與 `/api/settings/fresh` 回 200、favicon 是竹筒；`souzu plugin add @souzu/postgres` 裝到 `1.0.0-beta.2`，Store 頁的清單不用重開就變成已安裝。`https://unpkg.com/@souzu/cli@1.0.0-beta.2/souzu.config.schema.json` 回 200。image 從 registry 拉下來，doctor 0 錯誤 0 警告，用 `docker/souzu.config.jsonc` 起容器，`/api/health` 回 ok、看板回 200。`dist-tags` 是 `beta` 指 beta.2、`latest` 照 D147 留在 beta.1。
- 重新檢視：npm 的自動審核常常卡住、或卡很久時，考慮讓腳本最後等每份的 tarball 都拿得到才算發完。

## D170 container 不用設定檔就能起來

- 背景：2026-12-15 作者在自己的電腦用 image 裝 Souzu 時發現，README 要先建資料夾、寫一份 `souzu.config.jsonc` 掛到 `/instance`，但那份的內容（`dataDir: /data`、綁 `0.0.0.0`、`allowInsecure`）正好等於 `--host` 加上 `SOUZU_DATA_DIR=/data`。
- 決定：image 設 `ENV SOUZU_DATA_DIR=/data`，CMD 改成 `souzu start --host`，拿掉 `/instance` 與 `docker/souzu.config.jsonc`。README 的容器段落剩一行 `docker run`。不顧舊寫法（D147）：照舊掛 `/instance/souzu.config.jsonc` 不會被讀到。
- 理由：沒有設定檔時 engine 的 config 資料夾就是 `/data`，`souzu plugin add` 不帶 `--config` 也裝在那裡，看板給的安裝指令因此不帶旗標，在容器裡 `docker exec` 執行就好。plugin 跟著 volume 走，重建容器還在；原本裝在 `/instance` 的會隨容器消失。`docker run <image> souzu doctor` 也不用再寫 `--config`（D169 那條註記不再需要）。
- 代價：`--host` 會把 `allowInsecure` 設成 true，就算 `/data` 裡放了有 auth 的設定檔也一樣。要在 proxy 後面登入使用的部署，把指令改成 `souzu start`，設定檔放 `/data/souzu.config.jsonc` 或用 `--config` 指到掛進來的檔案。衍生 image 在 build 時 `souzu plugin add` 會裝進 image 的 `/data`，只有第一次建立的 named volume 會帶到。
- 重新檢視：要提供不靠 `--host`、預設就有登入的 image 時；或衍生 image 預裝 plugin 成為常見需求時。

## D171 Tracker 頁自己查選項，查不到的欄位說查不到

- 背景：2026-12-15 作者第一次在自己的電腦設公司的 Jira。填完 project key 要往下捲才找得到 Look up；`More text fields to read` 查完還是寫「Look up first」，點開是一條空的選單，因為那個站沒有多行文字的自訂欄位。
- 決定：
  - 拿掉 Look up 按鈕。查詢要讀的欄位（表單上不是靠查詢填的必填欄位，`showWhen` 藏起來的不算）都填好、人離開其中一格時，頁面自己查。跟上次成功查的時候一樣就不再查；查失敗照舊跳錯誤，下次離開欄位再試。
  - 靠查詢填的 `select` 依狀態顯示：還沒查是「Fill in the fields above first」，查詢中是「Looking up…」，查回來是空的是「None found」。沒有選項的 `select` 一律停用，不再點開一條空的選單。
- 理由：前台省掉找按鈕與看不懂的空選單，後台只多一個「上次查的是什麼」的值。離開欄位才查而不是打字時查，免得 project key 打到一半就去打 Jira、跳查不到的錯；Agents 頁的 marketplace 是打字停 600ms 就查，那邊查失敗不出聲，這邊要讓人知道 token 錯了，所以時機不同。
- 實測：`pnpm check` 0 error；E2E 在 sqlite 那組多一條，把看板切成 Jira、攔下 `/tracker/choices` 回假選項：填完前查詢欄位停用並寫 Fill in the fields above first，離開 Project key 後只查一次，只有一個選項的 sub-task type 藏起來，空的 `More text fields to read` 與 `Only items assigned to` 寫 None found 並停用，再離開沒改過的欄位不會再查。
- 重新檢視：有 plugin 的查詢很慢或要錢，不適合每次改欄位就查時。

## D172 卡片：人的頭像、epic 取代內文、每一欄自己捲

- 背景：2026-12-15 作者把公司的 Jira 接上看板後提了幾件事。卡片上的名字標籤只有人形 icon，Jira 有頭像；自己的卡沒有標籤，因為 D133 讓 engine 接的那個人的卡不標名字，結果分不出是自己的還是沒人的；一行內文看不了多少，Jira 在那裡放 epic；欄位一長整頁跟著捲，header 與欄位標題都捲走了；全新 instance 的匯入提示存完設定還掛著，要重新整理才消失。
- 決定：
  - 名字標籤用看板選人下拉同一份頭像（`/api/people` 的 `avatar`，沒有就是名字縮寫），不在清單裡的人照舊是人形 icon。每張有指派的卡都標，engine 接的那個人也標。`Board.assignee` 看板不再用來決定標不標，API 與使用者 MCP 照舊回傳（D144 那句作廢）。
  - `WorkUnit` 多選填的 `epic`（`{ ref, title }`），只有 item 有，是 tracker 把它歸在哪一組底下，只顯示、不參與流程。`jira-cloud` 從原本就有讀的 `parent` 取，item 的 parent 就是 epic，搜尋回來的 parent 帶 summary（2026-12-15 對作者的 Jira 實測），不多打請求。其他 tracker 不填。
  - 卡片拿掉一行內文，有 epic 時在標題下放 epic 的名字。`previewText` 沒有人用了，一起刪掉。
  - 整頁固定一個視窗高，看板每一欄自己上下捲，欄位標題黏在欄位頂端；左右照舊由看板捲。
  - 拿掉全新 instance 首頁的匯入提示（D167 的「Import a file / Start fresh」）與只給它用的 `GET /api/settings/fresh`。作者看過之後覺得沒什麼用：匯入在齒輪選單的 Import settings 一樣找得到，容器與 CLI 有 `SOUZU_IMPORT`、`--import`。判斷全新的 `isFresh` 留著，啟動時匯入還要用。
- 理由：標籤與頭像是畫面上的事，後台只多一個從已讀欄位取的值。epic 的顏色 Jira 的搜尋不給，要每個 epic 再查一次，先不做，標籤用中性色。
- 實測：`pnpm check` 0 error，`pnpm test` 74 個檔案 990 條全過；jira-cloud 多一條假 Jira 的測試（item 帶出 epic 與 summary，task 沒有）。E2E 在 sqlite 那組多一條：攔下 `/people` 與 `/board` 塞進一個人、指派與 epic，engine 的 assignee 就是那個人，卡片照樣有名字與頭像、有 epic、沒有內文，整頁高度不超過視窗。另外塞 30 張卡捲 To Do 一欄看過：欄位捲了 1500、整頁 0，標題留在上面。原本「新卡出現在 To Do」那條檢查卡片上有內文，改成檢查沒有，內文照舊對存進去的值。匯入的 E2E 改從齒輪選單的 Import settings 進去。拿掉提示之後 `pnpm e2e` 41 條全過。
- 重新檢視：要顯示 epic 顏色時；GitHub、GitLab 要帶出 parent issue 或 epic 時。


## D173 發版只打一行 `pnpm release:publish`

- 背景：2026-12-15 發 `1.0.0-beta.3` 時，`npm publish` 一直回 404（`PUT .../@souzu%2fcore - Not found`）。原因是 `~/.npmrc` 的 token 過期，`npm whoami` 回 401；npm 對沒有權限的 scoped 套件發佈回 404，不是 401。作者要的是每次發版只打 `pnpm release:publish`，不用先記得 `npm login`，也不用每次加 `--image`。
- 決定：`scripts/publish.ts` 在 build 之前跑 `npm whoami`，失敗就 `npm login`（`--dry-run` 不需要登入，不跑）。image 改成預設要建，加 `--no-image` 才只發 npm。
- 理由：跟 docker 那段一樣，登入還有效就什麼都不問，過期才問，所以平常多一支 `whoami` 而已。每次發版都要 image（README 的 `docker run` 拉的就是它），預設應該是最常用的那個。
- 重新檢視：改用 CI 或 trusted publishing 發佈時，登入這段就不需要了。

## D174 正式版之前 `latest` 跟著最新的 beta

- 背景：2026-12-15 發完 `1.0.0-beta.3`，作者在 npmjs.com 看到 `latest` 還指著 `1.0.0-beta.1`，三天下載 212 次。npm 第一次發佈時把 `latest` 指到 beta.1 而且刪不掉（D166），之後每版只動 `beta`，所以不指定 tag 的 `npm i` 一直裝到最舊的 beta。
- 決定：`scripts/publish.ts` 發 beta 時，npm 都發完後，`latest` 還指著某個 prerelease 的套件，一份一份 `npm dist-tag add <pkg>@<版本> latest`。`latest` 已經是正式版就不動，正式版之後的 beta 照 D147 只動 `beta`。已經指到這一版的跳過，重跑只補沒移的。
- 理由：D147 要的是「不指定 tag 的人留在上一個正式版」，可是還沒有正式版，`latest` 擋不住誰，只是讓人裝到最舊、bug 最多的那版。
- 代價：發佈多 17 支 `npm view` 與最多 17 支 `dist-tag add`，dist-tag 也可能要在瀏覽器確認。
- 重新檢視：發 `1.0.0` 之後這段不會再動 `latest`，可以拿掉。

## D175 每一版在 GitHub 上有 Release

- 背景：2026-12-15 作者問 repo 要不要像 Vue 一樣在側邊欄有 Releases。tag 已經有了（`v1.0.0-beta.1` 到 `beta.3`），只是沒有 Release 頁面。
- 決定：`scripts/publish.ts` 最後一步用 `gh release create v<版本> --verify-tag`，內容取 `CHANGELOG.md` 這一版那段，還沒有正式版時 beta 也標 Latest，跟 npm 的 `latest` 一樣（D174）；有正式版之後 beta 才加 `--prerelease`。一開始三個都標成 Pre-release，結果 repo 首頁的 Releases 只顯示「3 tags」：GitHub 只秀 Latest，全是 Pre-release 時 `/releases/latest` 回 404，當天把 beta.3 改成 Latest。這一版已經有 Release 就跳過。`gh` 用 `gh auth token --user bingeli1379` 的 token：作者的 `gh` 同時登入 `eliyeee`（作用中，對這個 repo 只有讀權限）與 `bingeli1379`，不指定就會用錯帳號。拿不到那個 token 時才用作用中的帳號。beta.1 到 beta.3 的 Release 同一天手動補上，內容一樣取自 CHANGELOG。
- 理由：看 repo 的人不用翻 npm 就知道出到哪一版、改了什麼；內容是現成的 CHANGELOG，不多寫一份。放在發佈腳本裡，作者還是只打一行。
- 重新檢視：改用 CI 發版時，Release 跟著搬到 CI。

## D176 epic 標籤依 epic 上色

- 背景：2026-12-15 作者在正式版看板上發現，D172 的 epic 標籤全是同一個灰底，看不出哪幾張卡在同一個 epic。
- 決定：看板用 epic 的 ref 算出 6 色裡的一個（violet、sky、emerald、amber、rose、lime），同一個 epic 永遠同色，明暗模式各有一組。不讀 tracker 自己的 epic 顏色。
- 理由：Jira 的 epic 顏色不在搜尋已經帶回來的 `parent` 欄位裡，要拿就得每輪多打請求，違反同一段路只讀一次的慣例。6 色是挑過的：一開始 8 色裡 violet 與 fuchsia、emerald 與 teal、amber 與 orange 並排時分不出來。連號的 ref（`KEY-1`、`2`、`3`）落在不同色。
- 代價：顏色跟 Jira 上的不一樣；epic 超過 6 個就一定有兩個同色，只能靠標籤文字分。
- 重新檢視：tracker 不另外打請求就能給 epic 顏色時；或常見的看板同時有超過 6 個 epic 時。

## D177 repo 與 key 名稱可以用大寫，只差大小寫的算撞名

- 背景：2026-12-15 作者在 Repositories 頁填了有大寫的名字，存檔後右下角跳出「repository name …: lowercase letters…」。他以為被罵的是 URL，而且以為 Name 只是示意。Name 其實是 agent 呼叫 `open_repository` 的名字，也是 clone 的資料夾（`repos/<名字>.git`）與 key 的檔名；只收小寫是為了不分大小寫的磁碟（macOS 預設）上，`Web` 與 `web` 不會擠進同一個資料夾。
- 決定：名稱可以用大小寫英數、`.`、`-`、`_`，開頭是英數。同一頁的 repo 之間、key 之間，小寫後相同就拒絕存檔。清掉沒在頁面上的 clone 與 key 檔時，也用小寫比對：刪掉 `Web` 再加 `web`，不分大小寫的磁碟上資料夾還叫 `Web.git`，原樣比對會把它當成沒人要的刪掉。頁面上 Name 下面寫著「Agents open it by this name」，規則與撞名直接標在那一格；貼上 URL 時 Name 還空著（或還是上次自動填的），就填 URL 裡的 repo 名稱，帳號（`owner/*`）填帳號名。
- 理由：作者提的。撞名用小寫比，資料夾在哪種磁碟上都不會重疊，人也能照自己的寫法取名。
- 代價：分大小寫的磁碟（Linux）上，刪掉 `Web` 再加 `web` 會留下舊的 `Web.git` 不清，多佔一份 clone 的空間。
- 重新檢視：agent 名稱（`agent-settings.ts` 的 `NAME`）也只收小寫，作者要的話照同一個做法放開。

## D178 刪掉的版子的 id 不再給新版子

- 背景：2026-12-15 作者把 `main` 改了顯示名稱，擔心之後新增的版子會撞名。跟現有的版子同名不會撞（`boardIdFor` 會接 `-2`），但避開的只有還在的版子。D155 刪掉的版子資料留在 store 與資料夾裡，id 卻空出來，之後加一個同名的版子會拿到同一個 id，整包接上舊的流程、tracker 設定、卡片與 Run。
- 決定：新版子的 id 也避開 `boards` 設定每個歷史版本出現過的 id，加上從沒存過時就有的 `main`。不改資料格式。
- 理由：刪掉再加回來的人要的是一個新的版子，不是舊資料；要拿回舊資料，該是另外一個明說的功能。歷史版本本來就存著，不用多記一份清單。
- 代價：存版子清單時多讀一次 `boards` 的歷史；刪過的名字再加回來，網址上會是 `-2`。
- 重新檢視：要提供「復原刪掉的版子」時；或 `boards` 的歷史會被清掉時，就要改成另外記用過的 id。

## D179 Workflow 頁標出 tracker 沒有的 status

- 背景：2026-12-15 作者的看板顯示「5 statuses are not matched to the tracker yet… task to-do, task in-progress…」，按 Open settings 打開 Workflow 卻找不到哪裡有問題。這五個不是沒選，是存的 key 在 Jira 上不存在；下拉選單對不到選項就顯示空白，連「Pick one」都沒有。task 那五站又在整頁最底下。
- 決定：站的 Tracker status 與 task 的五站，存的 key 不在 tracker 的清單裡時，欄位寫「<key> is not a status in the tracker: pick one」。頁面載入後捲到對話框裡第一個 `aria-invalid` 的欄位。
- 理由：看板上的提示說得出是哪幾站，頁面卻沒標，人只能一格一格猜。標在欄位上、打開就捲過去，按鈕才真的帶人到要改的地方。
- 重新檢視：看板提示改成直接連到某一站時。

## D180 選人的下拉固定寬度，可以搜尋

- 背景：2026-12-15 作者發現 header 的選人下拉沒選人時是 176px 的「Everyone」，選了人就縮成只剩頭像的 70px，寬度跳來跳去；人一多也想打字找人。搜尋原本是關的（`:search-input="false"`），當初沒留理由。
- 決定：桌機兩種狀態都是 `w-44`；手機照 D144 後續那段 427 寬的調整，沒選人時是 32×32 的 icon，選了人時寬度跟著頭像。打開搜尋，placeholder 是「Search people」，照名字篩。
- 重新檢視：頭像疊三個以上、`w-44` 放不下時。

## D181 人可以在詳情幫 item 加 task

- 背景：2026-12-15 作者想幫公司 Jira 上的一張卡手動加 task，看板與使用者 MCP 都沒有入口，只有拆票的 agent 能建（`origin=splitter`）。要加只能直接去 Jira 開 sub-task。
- 決定：
  - 詳情的 Tasks 多一顆 Add task，填 title、Details（跟留言同一個所見即所得編輯器，存成 Markdown）、起始 status（To Do 給 agent、Manual 給人，選單下面不另外解釋），`origin=human`，blockedBy 不開（理由同 D70）。item 上留一行「Added the task X.」（D74）。
  - 時機跟改、刪 task 一樣，item 上沒有存活的 Run 才行（D86）：agent 已經讀過 task 清單，中途多一張它不會知道。按鈕在 agent 跑的時候 disabled，提示先停掉。
  - 使用者 MCP 加 `create_task`（`item`、`title`、`body`、`status`），跟看板呼叫同一個 `addTask`（D57）。
- 重新檢視：要在建立時就排依賴時（補 blockedBy 的選擇）。

## D182 Jira 的另一種渲染也認得內文圖片；詳情的指派人有頭像

- 背景：2026-12-15 作者在公司 Jira 的一張卡上看到內文圖片變成一顆 `mediaSingle` 標籤，詳情上方的指派人與它的下拉也只有人形 icon，沒有頭像。
- 圖片：media id 對附件 id 只有渲染後的 HTML 有。KAN 渲染出 `href="/rest/api/3/attachment/content/<id>"` 旁邊帶 `data-media-services-id`，公司的站卻是一般的 `<img src="https://…/attachment/content/<id>">`，沒有 media id，原本的配對全落空，退回顯示成嵌入標籤。改成三層：先照舊找 media id；找不到時，HTML 裡附件圖片的張數跟文件裡 media 節點一樣多，就照順序一張對一張；再不行，media 節點的 `alt` 跟唯一一個附件的檔名相同就用它。配對從 `tracker.ts` 搬到 `adf.ts` 補單元測試，因為假的 Jira 不渲染 HTML，這段以前只在打真的 KAN 時測得到。只有 Jira 的內文是 ADF，GitHub、GitLab、sqlite 不受影響。
- 頭像：看板的選人下拉早就照 `Person.avatar` 畫頭像（D144），詳情是另外寫的，只放名字。兩邊改用同一份 `person.ts`（照片，沒有就用名字縮寫），詳情的觸發鈕也戴上指派人的頭像。`/api/people` 本來就有 GitHub、GitLab 的 `avatar_url`，三種 tracker 都一樣；sqlite 沒有指派人，不顯示這顆。
- 沒改：Tracker 頁的指派欄是 plugin 表單的選項（D171），選項格式沒有頭像，這次不動。
- 重新檢視：Jira 再出現第三種渲染格式時。

## D183 卡片只放指派人的頭像，點頭像換人

- 背景：2026-12-15 作者看到卡片頂端的名字標籤（D172，頭像加名字）比旁邊的 `0/1 tasks` 高一截，排起來不齊，也想直接在卡片上換人，不用打開詳情。
- 決定：名字標籤拿掉，卡片底下一排左邊是 epic、右邊是指派人的頭像（24px，比 20px 高的 epic 標籤大一點就好，太大會把沒有 epic 的那排撐高），名字在 hover 的 tooltip 與按鈕的 accessible name（`Assignee: <名字>`）。tracker 有人可選時，頭像是可以搜尋的選人選單，跟 header 的選人用同一份清單（D144、D180），選了就打 `PUT …/assignee`，再重讀看板，因為看的人可能正篩著某個人的卡。沒指派的卡顯示淡淡的「沒人」icon，一樣點得到。頭像在標題按鈕的整張卡 overlay 上面，點它不會打開詳情。tracker 沒有人可選（sqlite）時不顯示可點的那顆。清單裡沒有的人（例如 engine 自己的 app 帳號）用一般的人形 icon。
- 理由：板子上的人通常就幾個，看臉就認得；名字留在 hover 不佔位置，頂端那排就只剩 ref 與狀態標籤，高度一致。
- 重新檢視：大部分人沒有照片、縮寫圈分不出誰是誰時，把名字放回卡片。

## D184 詳情可以換 item 的 epic，先做 Jira

- 背景：2026-12-15 作者發現詳情裡看不到 epic（卡片上有，D172），也沒有地方換。
- 決定：
  - tracker port 多兩個選填方法：`epics()` 列出可以放的、還沒完成的 epic，`setEpic(ref, epic)` 把 item 放到某個 epic 底下，`undefined` 是拿出來。跟 `assign`／`people` 同一個套路（D133）：沒實作的 tracker 就沒有這格。core 的 `setEpic` 在 item 上留一行紀錄（D74）。
  - Jira：epic 是 project 的 issue type 裡 `hierarchyLevel` 為 1 的那些，不看名字，因為各站可以叫別的。列表只列沒完成的，新的在前，跟 Jira 自己的 parent 選單一樣。換 epic 是改 issue 的 `parent`。這兩支只在打開選單或換的時候打，不在啟動與每輪 poll 的路上。
  - 詳情 header 在指派人旁邊多一個可以搜尋的 epic 選單，外觀就是卡片上那顆同色的 epic 標籤加一個下拉箭頭，不另外放圖示，一眼對得上是同一個 epic（顏色的算法搬到 `epic.ts`，卡片與詳情共用；D216 併進 `palette.ts`）；有「No epic」可以拿出來；item 掛著的 epic 已經完成、不在列表裡時，也放進選單，才顯示得出來。使用者 MCP 多 `list_epics`、`set_epic`，跟看板呼叫同一個 use case（D57）。
  - GitHub、GitLab、sqlite 先不做：GitHub 最接近的是 milestone 或 sub-issue 的 parent，GitLab 的 epic 要付費版，免費的也是 milestone，對到哪個要等真的用到再定。它們的 `/epics` 回空的，詳情不顯示這格。
- 重新檢視：要讓 GitHub 或 GitLab 也能分組時。

## D185 沒指派的人用一般人頭，看板用到的圖示都打包

- 背景：2026-12-15 作者覺得卡片上沒指派的頭像（`user-x`，人頭加一個叉）像是「這人被停用」，要一般的人頭，其他地方一起換。
- 決定：
  - 沒指派在卡片、header 的人選單、詳情的指派人選單都是 `i-lucide-user`，卡片上另外淡掉（D183）。同一個 `UNASSIGNED_AVATAR`，一處改全部跟著換。帳號頁停用帳號的按鈕還是 `user-x`，那是停用的意思。
  - 換的時候發現 `i-lucide-user` 不在 `clientBundle.icons` 裡。D68 寫「少一個 build 就失敗」不是真的：build 照過，頁面打開時才向 Iconify API 抓，公司內網連不到就是一格空白。當時少了 21 個，包括 epic 選單的 `zap`、卡片退回用的人頭、`users`、`history`。全部補進去，`web` 多一條單元測試，`src` 裡用到、清單沒有的圖示會讓它變紅。
- 重新檢視：Nuxt UI 的 Vite 外掛能自己掃出用到的圖示時，拿掉手寫清單與那條測試。

## D186 可以點的按鈕都是手指游標

- 背景：2026-12-15 作者滑到卡片的頭像、詳情的 epic 標籤時，游標還是箭頭，看不出可以點。
- 決定：Tailwind 4 把按鈕的游標改回瀏覽器預設的箭頭，Nuxt UI 的選單觸發也一樣。`main.css` 在 base layer 給沒有 disabled 的 `button` 與 `role="button"` 一律 `cursor: pointer`，不在每個元件上各加一次。停用的按鈕維持 Nuxt UI 的 `not-allowed`。
- 重新檢視：Nuxt UI 自己把按鈕改成手指游標時拿掉。

## D187 詳情 header 先 epic 再人，選人可以搜尋；活動紀錄的名字加粗

- 背景：2026-12-15 作者覺得詳情 header 的人與 epic 順序跟卡片相反、選人不能搜尋又會把名字切掉，活動紀錄裡「Added the task KAN-10758.」看不出是哪張，人名也不顯眼；也請順便對 header 圖示的深淺粗細。
- 決定：
  - header 順序是 ref、status、epic、人，跟卡片（epic 在左、頭像在右）同一個方向。人最常改，放在最後最好找。
  - 選人換成跟卡片、header 人選單一樣可以搜尋的選單，下拉至少 12rem 寬。字重與下拉箭頭跟旁邊的 status、epic 標籤一樣（500、12px），人名保留 12px，縮成標籤的 10px 太難讀。
  - 人留下的紀錄把名字加粗：指派的人、加的 task 的標題（`Added the task KAN-1 **標題**.`）、epic、刪掉的附件檔名，跟移動把兩個 status 加粗（D82）同一個寫法。活動紀錄那行的一般字改成淡一階，粗體保持最深，名字才跳得出來。已經寫進去的舊紀錄不回頭改。
- 重新檢視：名字裡有 `*` 之類 Markdown 符號、被渲染壞掉時，加跳脫。

## D188 推 tag 就發版，npm 走 trusted publishing

- 背景：2026-12-15 作者發完 beta.4，覺得每次發版要在瀏覽器確認 17 次發佈、再確認 17 次搬 `latest` 太累。
- 決定：推 `v*` tag 觸發 `.github/workflows/release.yml`，在 GitHub Actions 跑同一支 `scripts/publish.ts`。npm 用 trusted publishing（GitHub 的 OIDC 身分）發佈與搬 dist-tag，ghcr 與 GitHub Release 用 workflow 的 `GITHUB_TOKEN`。腳本在 Actions 裡（`GITHUB_ACTIONS=true`）不跑 `npm login` 與 `docker login`，其餘照舊。發佈前在 Actions 上再跑一次 `pnpm check` 與 `pnpm test`，紅了就不發。每個套件補上 `repository`，trusted publishing 拿它比對 repo。
- 理由：不用存任何 npm token。能跳過 2FA 的 granular token 從 2026-07 起不能管理套件、預計 2027-01 連直接發佈也拿掉，Mini Shai-Hulud 那波也被整批作廢過，不是能長久用的路。trusted publishing 從 2026-09 起可以另外打開 dist-tag 權限，搬 `latest`（D174）也不用 token。
- 代價：npmjs.com 上 17 個套件要各設一次 trusted publisher，加一個套件也要記得設；ghcr 的 package 要給 repo Actions 寫入權。trusted publishing 的設定 npm 存檔時不檢查，第一次發佈才知道對不對。
- 後來（2026-12-29）：`ci` 從 12-25 起每次都紅，發了四版才發現，因為 release 不跑 E2E。release 的第一步改成看 `main` 上一次跑完的 `ci`，不是綠的就停下來不發。只看結果不等，幾秒鐘的事；代價是這個 commit 自己的 `ci` 還在跑，它才弄壞的東西擋不到，要靠推完之後看。`ci` 修好的 commit 跟 tag 一起推時會被擋一次，等 `ci` 綠了在 Actions 按 Re-run。
- 重新檢視：npm 的 trusted publishing 能一次設整個 scope 時，改成一次設。


## D189 agent 不能改名，Agents 頁可以 Duplicate

- 背景：2026-12-15 作者想把 `claude` 這個 agent 改名。
- 決定：agent 不給改名，Agents 頁每個 agent 底下多一顆 Duplicate，填新名字就複製一份，表單照抄、選到新的那份，存檔才算數。頁面拿不到 secret 的值，所以存檔時那個 agent 多帶 `copyOf`（被複製的 agent 的名字）：它還沒用自己的名字存過時，留空的 secret 從 `copyOf` 那個 agent 沿用，plugin 不同就不沿用；`copyOf` 不是已存的 agent 就拒絕存檔。存過之後 `copyOf` 不再有作用，留空沿用的是它自己的。要換名字就 Duplicate、在 Workflow 頁把規則改過去、回來刪掉舊的，最後一步沿用「還有規則在用就拒絕存檔」的檢查。
- 理由：名字是規則的 `agent` 認它的 key，規則存在每個看板各自的 flow 裡，agent 存在 `instance`，兩邊各有版本號，改名要跨好幾份設定一起存。`session: per-item` 也是用 Run 上記的 agent 名字找要接的 session。名字通常取一次就不動，前台省得少，後台要多跨 doc 的寫入與舊名的對照，不划算。麻煩的其實是把設定一格一格抄過去，Duplicate 只動 Agents 頁與它的存檔。
- 代價：照這個流程換名字，`session: per-item` 的規則在舊的 item 上接不回舊名字的 session，從新的開始。
- 重新檢視：改名的需求變常見，或規則改成用 id 而不是名字認 agent 時。

## D190 心跳寫不進去時照跑，只少了擋第二個 engine 那層

- 背景：2026-12-15 作者用一般成員的帳號接公司的 Jira project（SCRUM）。Jira 寫 project property 要 Administer Projects，他沒有，每輪寫心跳都回 403。engine 每輪第一步就是寫心跳，丟錯整輪就結束，認領、復原、接回都輪不到，按 Resume 也一張卡都不會跑。
- 決定：每輪寫心跳失敗時記一行 log，繼續跑完這一輪。同一段失敗只記一次，寫成功之後再失敗才再記。啟動時讀別人的心跳（`doctor` 第 12 條）不變，讀只要看得到 project。
- 理由：
  - 心跳是保護，不是跑規則的前提。為了它讓整個 engine 停擺，前台得到的是「什麼都沒發生」，而且看板上看不出原因。
  - 會用 souzu 接公司 project 的多半是團隊成員各跑一份、各接自己的卡（D66 的情境），大多不是 project admin。每個人都去申請權限，換到的保護在 `assignee` 都設了的時候本來就用不上：各自只認領自己的卡，不會搶到同一張（D133）。
- 代價：寫不進去的那台不在 tracker 上留心跳。之後啟動的另一個 engine 看不到它，兩邊又都沒設 `assignee`，或設了同一個人時，會搶同一批卡，回到 D66 之前的狀況。只有 log 裡那一行說明，看板上沒有提示。
- 重新檢視：有人因此兩個 engine 搶到同一張卡時；要在看板或 `doctor` 上提示心跳寫不進去時。

## D191 image 的 build 段跑在 build 機器的平台上，依賴在 image 的平台上裝

- 背景：2026-12-15 第一次用 GitHub Actions 發 `1.0.0-beta.5`（D188）。npm 的 17 份都發好了，image 倒在 arm64：Actions 的機器是 amd64，arm64 那份靠 qemu 模擬 build，`pnpm build` 底下 vite-task 的 `fspy` 在 qemu 裡 panic（`Error(22)`）。之前四個 beta 都在作者的 Mac 上 build，arm64 是原生、amd64 走 Rosetta，所以沒撞過。
- 決定：
  - Dockerfile 分三段。build 段加 `--platform=$BUILDPLATFORM`，裝 workspace、`pnpm build`，再用 `pack-cli.ts --no-install` 只打包 tarball 與它的 `package.json`。
  - 新的 install 段不指定平台，在 image 的平台上把 build 段的 `/opt/souzu` 搬過來跑 `npm install --omit=dev`，再刪掉 tarball。執行段從 install 段拿 `/opt/souzu`。
  - `pack-cli.ts` 多一個 `--no-install`，`verify-cli-install` 照舊不帶，打包還是只有一份。
- 理由：
  - tarball 是 build 出來的 JS，在哪個平台打包都一樣，不必在模擬裡跑整套工具鏈。
  - 依賴裡如果有依平台分版本的套件，在 build 機器上裝會裝到 build 機器的那份，所以 `npm install` 要留在 image 的平台上。模擬裡跑 npm 不會碰到 vite-task。
  - 不改用 arm64 的 runner 分兩個 job 再合併 manifest：要多一個 job 與合併步驟，換到的只有 build 快一點。
- 代價：Dockerfile 多一段，tarball 多一次 COPY。
- 實測：Mac（arm64）上 `docker buildx build --platform linux/amd64` 與 `linux/arm64` 各 build 一次，build 段都跑原生 arm64，amd64 的 install 段走模擬；兩份都起得來，`/api/health` 回 `ok`、看板 200，`uname -m` 各是 `x86_64` 與 `aarch64`。`pnpm verify:cli-install` 與 `pnpm check` 都過。
- 重新檢視：依賴的安裝在模擬裡也出問題時（改用 arm64 runner）；vite-task 在 qemu 裡修好之後不必改回來。

## D192 詳情先畫看板已經有的，內文的圖片有大小上限

- 背景：2026-12-15 作者自測 Jira 看板，三件事。內文的截圖比 Jira 上大一倍多，撐滿整個對話框。打開 item 時 epic 與指派人要等詳情讀回來才出現，其實卡片上就有。打開 task 時整個是空白，直到讀完。
- 決定：
  - `.markdown img` 寬度最多 `min(100%, 36rem)`、高度最多 `24rem`，比例不變。每張圖包一個開新分頁看原圖的連結，圖本來就在連結裡時不包（`<a>` 不能套 `<a>`）。編輯器裡的圖一樣受這個上限。
  - item 詳情的 epic 與指派人選單一打開就用卡片上的值畫，詳情讀回來之前鎖住不給改，跟 Hold、Edit 一樣。人員清單用看板已經讀好的那份傳進去，詳情不再自己讀 `/api/people`。
  - task 詳情先畫 item 詳情清單上那筆的標題與狀態，其他的轉圈圈等讀完。
- 理由：Jira 照 ADF `mediaSingle` 的 `width` 畫圖，轉成 markdown 時沒有地方放寬度，retina 截圖就照實際像素顯示。把寬度帶進 markdown 要改 tracker 契約與三種 tracker 的轉換，換到的只是「跟 Jira 一樣大」，上限加點開原圖就夠。看板已經有的資料先畫，少一次「出現又跳動」，後台只多一個 prop。
- 實測：`pnpm check` 0 error，`pnpm test` 1003 條過；`markdown.test.ts` 多一條（圖包連結、已在連結裡的不包）；`pnpm e2e` 46 條過（含 D144 後續的兩條），其中 board.spec 那條用名字找 `dot.png` 連結的，因為內文的圖也變成同名的連結，改成在 Attachments 區裡找。Jira 看板上的實際大小沒有用瀏覽器量過。
- 重新檢視：有人要圖照 tracker 存的寬度顯示時（tracker 契約帶寬度）；36rem 在常見截圖上太小或太大時。

## D193 使用者文件是另一個 VitePress 站，放 GitHub Pages

- 背景：2026-12-15 作者要一份像 Vue、Pinia 官網那樣的使用者文件，給裝來用的人與寫 plugin 的人看，中英文都要。`docs/` 是給作者與 agent 看的設計文件，帶 D 編號與草稿標記，不適合直接給使用者。
- 決定：
  - 使用者文件在 `packages/docs`（`@souzu/docs`，private），用 VitePress `2.0.0-alpha.21`。英文在 `/`，繁體中文在 `/zh/`。設計文件留在 `docs/`，使用者文件是改寫，不是搬家。
  - 頂部分「指南」（照順序讀）、「參考」（查的：CLI、config 欄位、使用者 MCP tool、錯誤訊息）、「擴充」（寫 plugin 的人）。config 欄位那頁之後從 JSON Schema 產，不手寫。
  - 指令叫 `docs:dev`、`docs:build`，不叫 `dev`、`build`，`pnpm dev`、`pnpm build` 與 image 的 build 段不會碰到它。CI 多跑一次 `pnpm docs:build`，壞連結會在 PR 上紅。
  - 由 `.github/workflows/docs.yml` 在 `main` 上 `packages/docs/**` 有變動時發到 GitHub Pages，`base` 是 `/souzu/`。
  - `vite.config.ts` 的 fmt 忽略從 `docs/` 改成 `/docs/`：沒有開頭的 `/` 時連 `packages/docs` 也一起略過。
- 理由：
  - VitePress 是 Vue 官網用的工具，markdown 裡能直接放 Vue 元件。用 2.0 alpha 是因為 repo 把 `vite@*` 全部 override 成 vite-plus-core 8，VitePress 1.x 還在舊的 Vite 上，2.0 從 alpha.18 起建在 Vite 8。
  - repo 是 public，GitHub Pages 免費、跟程式碼同一個地方。Cloudflare Pages 多給的是 PR 預覽網址，目前用不到。
  - 放 `packages/` 底下是為了吃同一份 workspace 與 lockfile，代價是 image 的 build 段 `pnpm install` 會多裝 VitePress，不會進 image。
- 代價：跟著 alpha 走，升版可能要改 config。中英兩份要一起改。
- 實測：`pnpm docs:build` 用 vite 8.3.8 build 過，指南、參考、擴充中英各 28 頁，壞連結會讓 build 失敗，連結帶 `/souzu/`；config 欄位表由 `reference/config-schema.data.ts` 在 build 時從 `packages/server/src/config.ts` 的 `configJsonSchema` 產，乾淨的 checkout 不跑 `pnpm build` 也 build 得過；講 prompt 變數 `{{item.ref}}` 的段落要包 `::: v-pre`，不然 Vue 會拿去算；`pnpm check` 0 error（4 個 warning 是 `packages/web/e2e` 原本就有的）；`vp fmt --check` 全部通過，`docs/README.md` 仍被略過。GitHub Pages 的部署還沒跑過。
- 重新檢視：VitePress 2 出正式版時改用正式版；要 PR 預覽或掛在作者自己的網域底下時（Cloudflare Pages 或 Pages 的自訂網域）。

## D194 卡片帶自己在外面的網址，詳情可以開新分頁

- 背景：2026-12-16 作者要在 item 詳情放一顆按鈕，另開分頁看 Jira、GitHub、GitLab 上原本那張。
- 決定：
  - `WorkUnit` 多一個選填的 `url`，tracker 讀卡片時順手填。`jira-cloud` 是 `<baseUrl>/browse/<key>`，item 與 task 都有；sqlite、postgres、MySQL、SQL Server、MongoDB 沒有外面的頁面，不填。
  - 從 GitHub、GitLab 拉進來的 item，`withSourcedItems` 在 `get` 時用 issue 的 `url` 蓋上去。`list` 照舊不讀 source，所以看板上的卡片沒有，只有詳情有。
  - item 詳情標題列 ref 的右邊放一顆 external-link 按鈕，`target="_blank"`，沒有 `url` 時不出現。卡片上不放。task 詳情的 ref 旁邊也放一顆，Jira 的 sub-task 才有；拉進來的 item 底下的 task 是本地建的，沒有。
  - 使用者 MCP 的 `get_item` 回的是整個 `WorkUnit`，`url` 跟著出去，不用另外改。
- 理由：網址是 tracker 的事，core 不能自己組 `/browse/`，那是把 Jira 的細節漏進 domain。跟著卡片一起回來不用多打一支請求，也不用在 port 多一個方法。卡片點下去就是詳情，卡片上再放一顆容易誤點、看板也變擠（作者 2026-12-16 選詳情）。
- 實測：`pnpm check` 0 error，`pnpm test` 1004 條過；task 詳情那顆只過了型別檢查，沒有 E2E；jira-cloud 多一條（`get` 帶 `/browse/S-1`），sync-source 那條多驗拉進來的 item 有 issue 網址、本地的沒有；`issues.spec` 第一條多驗詳情裡的連結指到 issue、開新分頁，`pnpm e2e:github` 4 條過，`pnpm e2e:gitlab` 4 條過（第一次 133 行關 issue 的留言框沒出現，重跑過，跟這次改動無關）。真的 Jira 上沒有點過。
- 重新檢視：有人想在卡片上直接跳出去時（`list` 要帶 `url`，source 那條要從同步紀錄拿網址）。

## D195 規則可以蓋過 agent 的 model 與 effort，選單跟著 runner

- 背景：2026-12-16 作者想讓每個階段用不同的模型，例如拆 task 用 opus、實作用 sonnet。現在要建好幾個只差 model 的 agent，各自的 plugins、MCP servers、環境變數得手動對齊。作者也發現 agent 沒有 effort 可以設。D91 的「重新檢視」寫過「先考慮讓規則多一個 model 覆寫」。
- 決定：
  - 規則多兩個選填欄位 `model`、`effort`，省略就照 agent 的，再沒有就是 CLI 的預設。`RunSpec` 多 `model?`、`effort?`，runner 用 `spec.x ?? options.x`。dispatch 規則底下每個 task 的 Run 也一樣。
  - 哪些值能選是 runner 的事。規則表單讀那條規則選的 agent 的 runner 表單裡 key 叫 `model`、`effort` 的欄位，沒有就不顯示；選項是欄位自己的 `choices`，或表單的 `choices(options)` 用規則的 model 查回來的。server 存檔只檢查是非空字串，不對選項，因為 codex 的清單是查出來的、查不到時人要能自己打。新 API：`GET /api/agents/:name/overrides?model=`（流程的權限）與 `POST /api/agents/choices`（Agents 頁查 runner 表單的選項，admin）。
  - `OptionField` 多 `custom`：下拉也能選 Custom… 自己打。model 都是 custom。
  - claude：model 選單是 alias `fable`、`opus`、`sonnet`、`haiku`，CLI 每次解析成最新的，不用跟著改版。effort 是 `--effort` 的 low、medium、high、xhigh、max（claude 2.1.345）。
  - codex：沒有 alias，選單讀 `CODEX_HOME/models_cache.json`（codex-cli 0.175.0 自己的快取），只列 `visibility: list` 的，effort 列選到的 model 的 `supported_reasoning_levels`，沒選就列全部 model 的聯集。讀不到就退回欄位自己的 low 到 max，model 只剩 Custom。傳給 CLI 是 `-c model_reasoning_effort=`。
  - 預設是 Default，也就是不帶旗標（作者 2026-12-16）。
- 理由：規則覆寫比複製 agent 少一份要對齊的設定，前台在同一張規則上就看得到這階段用什麼。值交給 runner 描述，core 就不用知道哪家有哪些 model，第三方 runner 只要表單有同名欄位就能用。codex 讀快取是因為寫死的清單一出新 model 就過期，作者自己用的 `gpt-6.2-sol` 就不在從文件抄的那份裡。
- 代價：`models_cache.json` 不是公開格式，codex 改版換了欄位就讀不到，退回 Custom。存檔不擋錯的值：claude 的 effort 打錯只會照預設跑，codex 的 model 不支援的 effort 要到 Run 開跑才失敗。
- 實測：`pnpm check` 0 error，`pnpm test` 1015 條過；server 多驗規則的 `model`、`effort` 解析、history 的文字、engine 把它們交給 runner、`overrides` 依規則的 model 換 effort 的選項；claude 與 codex 驗規則的值蓋過 agent 的、沒設就不帶旗標，codex 驗讀快取與讀不到的退路。E2E 新增一條：Workflow 頁的規則選 Custom 打 model、選 effort，存檔後 fake runner 的 Run 留言寫出收到的值；拿掉 engine 傳值的兩行，這條會紅。`pnpm e2e` 47 條全過。haiku 這個 alias 實際跑過一次，解析成 `claude-haiku-5-5`；`--effort bogus` 實際跑過，只印警告照預設跑。真的 codex 沒有跑過。
- 重新檢視：codex 出了公開的 model 清單指令時改讀那個；有人要「選了 opus 只列 opus 支援的 effort」時，claude 那邊要先有一份 model 對 effort 的來源。

## D196 設定匯出也能勾要帶哪幾塊

- 背景：2026-12-17 作者發現匯入可以勾、匯出不行，想要只匯出其中幾塊。D167 定的是匯出一律整套，要什麼由匯入那邊勾。
- 決定（作者 2026-12-17）：
  - Export settings 從直接下載改成先開一個視窗，勾選清單跟匯入同一套：General、Agents、Repositories、Boards（版子清單），以及每個版子的 workflow 與 tracker。預設全勾，按 Download 下載勾到的那幾塊。
  - 檔案格式改成一塊一個 key，沒勾的就沒有那個 key：`instance`、`agents`、`repos`、`boards`（只有 `{ id, name }` 的清單）、`flows` 與 `trackers`（以版子 id 為 key，帶版子名字給畫面顯示）。原本 `boards` 陣列把清單跟每個版子的流程、tracker 綁在一起，只匯出一個版子的流程時，對方勾 Boards 會把清單蓋成只剩那個版子，所以拆開。照 D147 直接改，`version` 不動。
  - `plugins` 只列勾到的 agents 與 tracker 用到的。
  - 匯入只列檔案裡有的那幾塊。檔案只帶某個版子的流程或 tracker、沒帶清單時，那個版子要已經在這台，不然照舊要你連 Boards 一起勾。
  - 匯出時不檢查各塊之間的依賴，例如只帶流程不帶它規則用的 agent。匯入本來就整包先驗、說出是哪一塊哪一項（D167），匯出再擋一次是重工。
  - API：`GET /api/settings/export/parts` 列出這台有的幾塊；`GET /api/settings/export?pick=...` 可重複帶 `pick`，不帶就是整套，給用 curl 抓的人。跟 D167 一樣只給 `admin`、不進使用者 MCP。
- 理由：分享時常常只想給對方某個版子的流程，或只給 agents。整套給再叫對方自己挑，檔案裡多出不相關的 tracker 設定與 repo 清單，對方也得知道哪些該取消。勾選清單直接沿用匯入那套，前台多一個視窗，後台只多一層過濾。
- 實作：`packages/server/src/settings-export.ts` 的 `exportAll` 讀出整套，`exportSettings(deps, picks?)` 依 picks 過濾，`exportParts` 用匯入那邊同一個 `partsOf` 列出可勾的幾塊。看板是 `packages/web/src/components/ExportSettings.vue`。
- 實測：`pnpm test` 1016 條過（1 skip），`settings-export.test.ts` 多一條：列出六塊、只匯出 `flow@main` 與 `tracker@main` 時檔案只有 `flows`、`trackers` 與只含那個 tracker plugin 的 `plugins`，空的 picks 與不存在的 pick 被拒；這份檔案在另一台只列出那兩塊、要的 secret 只有 tracker 的 token、勾 agents 被拒，匯入後那台原本的兩個版子還在。`app.test.ts` 驗 parts、重複的 `pick` 與不帶 `pick`。E2E `fresh` 從齒輪選單開 Export settings，General 預設勾著，取消 Agents 後下載，檔案沒有 `agents`；`seeded` 的種子檔換成新格式。`pnpm check` 0 error，`pnpm e2e` 47 條全過。
- 重新檢視：有人要匯出時就擋掉缺依賴的組合時；有人要從 CLI 匯出時。

## D197 匯入時可以把一個版子的流程與 tracker 寫進另一個版子

- 背景：2026-12-17 作者想拿 A 版的流程套到 B 版。D196 之後檔案裡每個版子的那幾塊以版子 id 為 key，匯入只會寫進同 id 的版子，要換只能手改檔案。
- 決定（作者 2026-12-17）：
  - 匯出與匯入的勾選清單都改成分組：實例那幾塊在上面，每個版子的 Workflow 與 Tracker 列在版子名字底下。label 只寫那一塊，版子名字是組名。
  - 匯入每組旁邊多一個 Into 下拉，預設是同 id 的版子。選項是這台的版子；勾了 Boards 時是檔案裡的清單，因為匯入後這台的清單就是那一份。
  - 檔案裡兩個版子把同一塊（都是流程或都是 tracker）寫進同一個版子，整包拒絕。一個的流程、另一個的 tracker 進同一個版子可以。
  - 驗證照舊，對象換成目標版子：卡片會不會被新流程丟下、換 tracker 的版子要是空的、tracker 打得開而且沒有別人在接（D66）。tracker 的 secret 留空時沿用目標版子同一個 plugin 的值。
  - API：`POST /api/settings/import` 多選填的 `into`（檔案版子 id 對這台版子 id），picks 與 secret 的 id 照舊用檔案裡的版子 id。`souzu start --import` 不帶 `into`，一律同 id。
- 理由：同一台裡 A 到 B 有 From another board（D155），逐項挑、不帶 status 對照，比較好用；跨台就只能手改 JSON。前台多一個下拉、預設不動就跟以前一樣，後台是把「同 id」換成一張對照表，驗證全部沿用。
- 已知：把 A 的 tracker 寫進同一台的 B，兩個版子會接同一個 tracker project，probe 會因 D66 擋下來，所以同一台實際上只會搬流程。
- 實作：`applyImport` 多 `into`，先算出每個目標版子的流程與 tracker 來自檔案哪個版子，後面的驗證與寫入都照那張表。`previewImport` 多回 `targets`（`here`、`listed`），tracker 的 secret 多 `keptOn`，讓畫面依選到的目標判斷能不能留空。`Part` 多 `board`。勾選清單抽成 `SettingsParts.vue`，匯出與匯入共用。
- 實測：`settings-export.test.ts` 多一條：預覽列出 `targets`、每塊帶 `board`、token 的 `keptOn` 是 `['main']`；`flow@main` 寫進 ops 後 ops 是檔案的流程、main 的版本沒變；目標不存在、`into` 指到檔案沒有的版子、兩個版子的流程進同一個版子都被拒。`app.test.ts` 驗 `into` 的傳遞與形狀錯誤回 400。E2E `fresh` 的檔案多一個 Ops 版子，沒勾 Boards 時 Into 選不到 Ops，勾了之後把 Main 的流程送進 Ops：重開後 Main 沒有 Imported 欄、Ops 有，再匯出時 `flows.ops` 有、`flows.main` 沒有；畫面不送 `into` 時這條會紅。`pnpm test` 1017 條過（1 skip），`pnpm check` 0 error，`pnpm e2e` 47 條全過。
- 重新檢視：有人要匯入時新增一個檔案裡沒有、也不在這台的版子當目標時；有人要 CLI 的 `--import` 也能指定目標時。


## D198 編輯器可以貼上、拖進圖片；留言掛寫的人的頭像

- 背景：2026-12-17 作者在 Midas 的 Jira 看板上留言，貼截圖沒反應；留言的頭也只是一個人形 icon，不是 Jira 頭像。原本圖片只能先 Attach，再在編輯內文時按 Insert；留言框連圖片節點都沒有。D172 補頭像時只做了卡片與篩人下拉。
- 決定（作者 2026-12-17）：
  - item 與 task 的內文、留言框，貼上或拖進圖片檔時，先上傳成那張 work unit 的附件，再在游標（拖的話是放下的位置）插 `![檔名](attachment:<id>)`。一次好幾張就各傳各的。留言的顯示與 jira-cloud 寫留言本來就認 `attachment:`，不用改。
  - 新增 item、新增 task 的輸入框不支援：東西還沒建立，圖片沒有地方掛。新增 task 的 Details 因此不再跟 item 留言共用 extensions。
  - 貼了又取消編輯、沒送出留言，附件留著，跟按 Attach 傳的一樣，不要就自己刪。不做「取消時自動刪」：要追蹤這次編輯貼了哪些、貼了又復原怎麼算，為了少數情況多一堆特例。
  - 留言的頭：`human` 且有 `authorName` 時，拿名字比看板已經讀到的人員清單（`/api/people`），對到就用他的頭像，對不到用名字縮寫（跟卡片同一個 `avatarOf`）。沒有名字的（沒開登入時的 You）、agent、engine 照舊是 icon。
- 理由：頭像不從 tracker 的留言作者拿：souzu 寫的留言在 Jira 上全掛在 engine 的帳號下（D89），拿 `author.avatarUrls` 會讓每個人的留言都是 token 主人的臉。改成 Comment 帶頭像欄位要每個 tracker plugin 與契約測試都改，換到的只是名字對不上的少數情況；比名字只改看板，不多打請求，對不上時退回縮寫，不會掛錯人。
- 實作：`editor.ts` 的 `withImageUpload(props, upload)` 在 editor props 加 `handlePaste`、`handleDrop`，只接圖片檔，其他照 ProseMirror 預設；不寫成 ProseMirror plugin，因為 `web` 沒有直接依賴 `@tiptap/pm`，多一份會踩到 D61 記的兩份 ProseMirror 問題。上傳完 editor 已經關掉（dialog 收起來）就不插，附件照樣在。item 的上傳中狀態改成計數，一次貼好幾張時按鈕等最後一張。`person.ts` 多 `faceByName`。
- 實測：E2E `sqlite` 多一條：item 留言貼上、內文拖進、task 留言與內文貼上，四個都出現在附件（item 的）或內文裡，存完圖片載得出來；人員清單與留言作者用 route 塞成 Eli Ye，留言頭的 img 是他的頭像。舊程式第一次貼上就紅。`pnpm test` 1017 條過（1 skip），`pnpm check` 0 error，`pnpm e2e` 48 條全過，`pnpm docs:build` 過。
- 未驗：Jira 上 task（sub-task）留言帶圖片、GitHub／GitLab 來源的卡片貼圖，都沒有實際打過。
- 後續（作者 2026-12-17）：點內文、段落、留言裡的圖片，在同一頁放大，跟附件的縮圖用同一個預覽視窗，不再開新分頁。圖片外面那層指向自己的連結留著，按著修飾鍵點或中鍵點照樣開新分頁；圖片在別人寫的連結裡時，照連結走。task 詳情有自己的預覽視窗，疊在 task 上面。預覽改成 lightbox（作者選的，跟 Jira、Notion、Slack 一樣）：全螢幕、背景壓暗，圖片盡量撐滿視窗，上面一條檔名、開新分頁與關閉，點暗處或按 Esc 關掉；附件縮圖也用同一個 `ImageLightbox.vue`。沒有開場的縮放動畫：Nuxt UI 的 modal 從 0.95 放大，播放時畫面外圈不在視窗裡，點那裡關不掉。沒做左右切換與放大縮小，一張卡通常只有一兩張圖。E2E 的貼圖那條多驗 item 與 task 留言的圖點了是同一頁的預覽、分頁數沒變；拿掉 item 那邊的點擊處理就紅。
- 重新檢視：人員清單的名字跟登入的 displayName 常常對不上時（改成比 id）；有人要新增 item 時也能貼圖時。

## D199 圖片可以拉大小，寬度存成 `{width=N}`

- 背景：2026-12-17，D198 做完作者本機試貼圖，要可以拉大小，並說貼進去的圖會變形。變形只發生在編輯器裡：Nuxt UI 的編輯區是 flex 直排，圖片被撐到 `.markdown img` 的寬度上限 576px，高度又被 24rem（384px）卡住，一張 1600×2400 的直圖變成 576×384。顯示畫面不是 flex，比例本來就對。
- 決定（作者 2026-12-17）：
  - 編輯器裡的圖片四個角可以拉，比例固定，最小 48px。這用的是 TipTap Image 本身的 `resize`，圖片外面多包一層，flex 撐不到它，變形也跟著沒了。
  - 拉好的寬度用 Pandoc／kramdown 的屬性寫法存在 markdown：`![shot.png](attachment:10023){width=320}`。只存寬度，高度照比例。沒拉過的照舊，沒有這段。
  - 看板顯示時，`{width=N}` 變成 `<img width>`，不顯示成字。拉過的圖不受 24rem 高度上限限制，只受欄寬限制。
  - jira-cloud 寫進 Jira 時，寬度放在外層 `mediaSingle` 的 `width`，`widthType: pixel`；讀回來時 `widthType: pixel` 的寬度變回 `{width=N}`，有人直接在 Jira 上調大小也會帶回來。百分比寬度（沒有 `widthType`）沒有 markdown 寫法，略過。
- 理由：markdown 的圖片語法沒有大小。用 `<img width>` 要把看板 markdown 的 HTML 打開（D61 為了安全關的），不划算。`{width=N}` 是現成的寫法，agent 讀原文也看得懂，各 tracker 認不得時也只是多一小段字。
- 實作：`AttachmentImage` 開 `resize`；`src` 換成下載網址的邏輯從節點的 `renderHTML` 移到 `src` 屬性的 `renderHTML`，因為 resize 的 node view 只讀屬性。markdown 多一個叫 `image` 的 tokenizer，只認後面帶 `{width=N}` 的，比 marked 內建的先跑；`renderMarkdown` 寫回 `{width=N}`。`markdown.ts` 的圖片規則吃掉緊接著的 `{width=N}` 文字。`adf.ts` 在 marklassian 解析前把寬度塞進網址的 `#width=N`，`resolveMedia` 碰到 `mediaSingle` 時搬到它的 attrs。把手的樣式在 `main.css`：滑過或選取時出現，拖曳中與拉過的圖高度照寬度算。選取時只有圖片外框：包住圖片的那層撐滿整行，Nuxt UI 給選取節點的 `bg-primary/20` 會塗滿整行（作者 2026-12-17 試用時看到），那層的底色改成透明。
- 實測：E2E `sqlite` 多一條：貼一張 1600×2400 的圖，編輯器裡比例是 2:3（顯示畫面不是 flex，舊的 CSS 下比例本來就對，所以不驗）；拉右下角縮小後比例不變，存下的 body 有 `{width=N}` 且跟拉到的寬度差不到 1px，顯示的寬度就是 N，再按 Edit 從同一個寬度開始。把 resize 關掉時，第一個比例檢查量到 1.5（就是作者看到的變形）而紅。jira-cloud 單元測試多兩條（寬度寫進 `mediaSingle` 並讀回同一段 markdown、百分比寬度略過），`markdown.test.ts` 多一條（`{width=320}` 變成 `width` 屬性、不顯示成字）。`pnpm test` 1020 條過（1 skip），`pnpm check` 0 error，`pnpm e2e` 49 條全過，`pnpm docs:build` 過。
- 未驗：沒有實際打 Jira 看 `widthType: pixel` 的圖在 issue 頁上的大小；Jira 編輯器裡拉大小存下來的是不是 `pixel`，也只照 ADF 文件寫。
- 重新檢視：Jira 上的圖常常只有百分比寬度，帶不回看板時；有人要不照比例、另外存高度時。

## D200 使用者文件的 SEO：description 取每頁第一段，加 canonical 與 Open Graph

- 背景：2026-12-18 作者請小夏看 `packages/docs`（GitHub Pages 上的 bingeli1379.github.io/souzu/）的 SEO。build 出來的 60 頁 meta description 全部是 locale 那一句，沒有 canonical，首頁 title 只有 `Souzu`，沒有 `og:`／`twitter:` tag。`cleanUrls` 下 GitHub Pages 的 `/guide/quick-start` 與 `/guide/quick-start.html` 都回 200，同一頁有兩個網址。
- 決定：
  - 每頁的 description 在 `transformPageData` 從原始 markdown 的第一段取：跳過 frontmatter、`<script>`、標題、清單、表格、容器、程式碼區塊，拿掉連結、粗體、行內 code 的語法，取到英文約 160 字、中文約 90 字為止的完整句子；第一句就超過時整句留著。frontmatter 有寫 `description` 的照它。首頁照舊用 locale 的 description。
  - 每頁加 `canonical`（不帶 `.html` 的網址）、`og:type`、`og:site_name`、`og:locale`、`og:url`、`og:title`、`og:description` 與 `twitter:card: summary`。
  - 首頁的 title 改成 `Souzu | <locale 的 description>`。
- 理由：每頁開頭本來就有一段在講這頁做什麼，另外在 frontmatter 寫 60 句會跟內文分岔。hreflang 已經由 VitePress 寫進 sitemap，head 不再放一份。
- 實測：`pnpm docs:build` 過；60 頁有 60 種 description、60 個 canonical；`pnpm check` 過。
- 未做：沒有 `og:image`，連結分享時沒有圖，要另外做一張 1200×630 的圖。`robots.txt` 只認網域根目錄（`bingeli1379.github.io/robots.txt`），project site 放不了，sitemap 要在 Search Console 手動送。
- 重新檢視：換成自己的網域時（`siteUrl`、robots.txt 都要跟著換）；有一頁開頭不是摘要段落、抓出來的 description 不對時，先在那頁的 frontmatter 寫 `description`。

## D201 sprint 與 backlog：Jira 的在 souzu 開關，本地的由 core 記在 store

場景、做法與下面的權限、設定位置作者 2026-12-24 點頭；SP1 照這裡做完（見下面的做法與實測）。

- 背景：2026-12-24 作者要加 backlog：接 Jira 時跟 Jira 連動，本地的 tracker 要有自己的 backlog，GitHub、GitLab 不用。接著說也要有 sprint：本地設一個週期，sprint 有開始與結束、日期可以自訂，看板就是當下那個 sprint；接 Jira 時大部分的操作都要能在 souzu 做完，所以 sprint 的開關也要。
- 查到的（2026-12-24，Jira Software Cloud REST 文件）：
  - 建 sprint 是 `POST /rest/agile/1.0/sprint`，必填 `name` 與 `originBoardId`，選填 `startDate`、`endDate`、`goal`，建好一律是 `future`。
  - 開始與完成都是 `PUT /rest/agile/1.0/sprint/{id}` 改 `state`：`future` 到 `active` 要先有 `startDate` 與 `endDate`；`active` 到 `closed` 會蓋上 `completeDate`；其他轉法不允許。PUT 是整份更新，沒帶的欄位會被清成 null。
  - 卡進 sprint 是 `POST /rest/agile/1.0/sprint/{id}/issue`；回 backlog 是 `POST /rest/agile/1.0/backlog/issue`，一次最多 50 張。
  - `endDate` 到了 Jira 不會自己關 sprint。
  - 用 API 關一個還有沒做完的卡的 sprint 時，那些卡會怎樣，文件沒寫（UI 會跳框問）。實測見下面。
- 決定：
  - backlog 是「不在進行中的 sprint 裡的卡」：看板不列、engine 不碰。卡的 status 不變，只是被收到一邊。（D202 改了：本地的版子不跑 sprint 時，backlog 是不在看板上的卡）
  - sprint 有 `future`、`active`、`closed` 三態，轉法跟 Jira 一樣只有 `future → active → closed`。一個版子同時只有一個 `active`。看板就是 `active` 那個 sprint；沒有 sprint 在跑時看板是空的、engine 閒著（跟 D140 的 Jira 一樣）。
  - 新的 Backlog 頁：由上往下是每個 `future` sprint，最後是 backlog。卡可以在這幾段之間拖，也可以拖進看板的 sprint；看板上的卡可以丟回 backlog。sprint 在這頁建、改名、改目標與日期、開始。從 Backlog 頁建的卡落在 backlog，從看板建的落在進行中的 sprint（D140 原本就這樣）。
  - 完成 sprint 在看板上按，跳框問沒做完的卡要去哪：下一個 `future` sprint、新開一個，或 backlog，跟 Jira 的 UI 一樣每次問。（2026-12-28 試過按了直接完成，作者試用後要留著跳框）做完的卡是在 `done` 角色那站的 item，跟著 sprint 一起收掉；其他都算沒做完，task 跟著 item。
  - 完成的順序：souzu 先把沒做完的卡搬到人選的地方，再把 sprint 改成 `closed`。關的時候 sprint 裡只剩做完的卡，Jira API 怎麼處理沒做完的卡就不會碰到。
  - 被搬走的卡上有存活的 Run 時，完成的 use case 當場 `requestCancel(soft, 'moved')`，不等 `detectOverrides` 下一輪；跳框先列出有幾張在跑。
  - `endDate` 到了不自動完成，跟 Jira 一樣要人按；看板上標過期。
  - Jira：sprint 的資料全部在 Jira，souzu 透過 agile API 建、改、開始、完成，卡的進出也打 Jira。看板沒開 sprint 功能（Jira 查 sprint 回 400，D140）時，這整塊都不出現。改 sprint 用 `POST /sprint/{id}`（只改帶的欄位），不用 `PUT`（沒帶的會被清掉）。
  - Jira 不擋第二個 `active`，一個版子只有一個是 souzu 自己守的：已經有 sprint 在跑時開始按鈕鎖住。有人在 Jira 上同時開了兩個以上時，看板照 D140 全列，完成時選要完成哪一個。
  - 本地的 tracker（sqlite、postgres、MySQL、SQL Server、MongoDB）：sprint 與「哪張卡在哪個 sprint」由 core 記在 store，跟 D104 記卡在哪一站同一招，五個 tracker plugin 都不用改。版子的 Tracker 頁多一格 sprint 週期（以週為單位，空著是不開 sprint、跟現在一樣全部都看）。建下一個 sprint 時日期照週期從上一個的 `endDate` 往後排好，人可以改。（D202 改了：週期只是開始時的預設長度，新的 sprint 沒有日期）
  - GitHub、GitLab 的版子（D154）不開：卡片雖然放在本地的 tracker，但沒有這個設定。（D204 推翻：issue 版子也有）
  - 打開本地的 sprint 時，souzu 建好 Sprint 1：從今天開始，長度照週期，不在 `done` 那站的卡全部放進去，馬上開始。打開前後看板與 engine 看到的都一樣。關掉週期時 sprint 的紀錄留在 store，看板回到全部都看；再打開時接著用原本的 sprint，不會再建一個 Sprint 1，關掉那段時間建的卡在 backlog。（D202 改了：Sprint 1 拿看板上的卡，不是全部沒做完的卡；切回不跑 sprint 時看板留著進行中那個 sprint 的卡）
  - 權限：把卡搬進搬出 sprint 給 `member`；建、改、開始、完成 sprint 給 `maintainer` 以上（同改流程設定，D89）。sprint 週期跟 tracker 一起存在版子的 `tracker` 文件，只有 `admin` 在 Tracker 頁改（D105）。
  - 關掉的 sprint 不在 souzu 列，Jira 那邊照樣看得到。（D203 推翻：History 頁列關掉的 sprint）
  - 看板與使用者 MCP 都有：列 sprint 與 backlog、建、改、開始、完成 sprint、把卡搬進 sprint 或 backlog，同一組 use case（D57）。
- 理由：作者要的是不離開 souzu 就能跑完一個 sprint。本地與 Jira 在畫面上長得一樣，只有背後存的地方不同，跟 D104 的站、D115 的排序同一個形狀：tracker 自己有的用 tracker 的，沒有的由 core 補在 store。先搬卡再關 sprint，避開 API 關 sprint 時沒寫清楚的行為。
- 推翻：D146 的「sqlite tracker 的看板定位是試用入口與開發場，不往完整的 tracker 長」。作者要拿本地的 tracker 排工作，sprint 與 backlog 是這條路上的第一步；之後還要不要長，一樣一項一項問。
- 沒選的做法：
  - Jira 的 sprint 只讀、開關留在 Jira：作者要在 souzu 做完大部分的操作。
  - 本地的 backlog 做成流程裡的一站：站是 status，backlog 是範圍，放進流程就變成看板上的一欄，Jira 那邊也對不上。
  - 打開本地的 sprint 時現有的卡全進 backlog、看板清空（Jira 剛開 sprint 功能時是這樣）：按一個設定看板就不見，前台多一次驚嚇，換不到什麼。
  - Backlog 放在看板最左邊一欄：Jira 的 backlog 動輒幾百張，看板每次刷新都要撈，是 D150 清 Done 欄同一個坑。
  - `endDate` 到了自動完成：沒做完的卡就得有一個預設去處，等於替人決定；Jira 也不這樣。
  - 平行 sprint：作者的情境一次一個。
- 代價：TrackerPort 多一組選用的 sprint 方法，StorePort 多兩張表的讀寫，五個 store 都要實作；本地的 tracker 每次 `list` 多讀一次 store 濾掉不在 sprint 裡的卡；Jira 每次開 Backlog 頁要撈每個 `future` sprint 與 backlog；Jira 的帳號要有 Manage sprints 權限才開得了、關得了 sprint。
- 實測（2026-12-24，`bingeli1379.atlassian.net` 新開的 SPT，team-managed scrum，board 38；沒動 KAN）：
  - 新開的 scrum project 自己帶一個 future 的「SPT Sprint 1」。
  - `GET /rest/api/3/mypermissions?projectKey=SPT&permissions=MANAGE_SPRINTS_PERMISSION` 回 `havePermission`，doctor 照這支查。
  - `GET /rest/agile/1.0/board/{id}/backlog` 只列 backlog 的卡，future sprint 裡的不算。Backlog 頁要再對每個 future sprint 打 `GET /sprint/{id}/issue`。
  - 沒帶 `startDate` 就開始回 400（訊息照帳號語系）；`POST /sprint/{id}` 帶 `state`、`startDate`、`endDate` 開得起來，名字與目標留著。
  - S1 在跑時再開 S2 也是 200，兩個都 `active`。
  - souzu 的完成順序走得通：S1 裡一張轉到完成、一張搬去 S2、一張丟回 backlog，再關 S1，完成的那張 `closedSprints` 是 S1，另外兩張在 S2 與 backlog。
  - 用 API 直接關還有沒做完的卡的 S2（同時有 future 的 S3）：沒做完的卡全部回 backlog（`sprint` 是空的、`closedSprints` 多 S2），status 不變，不會進 S3。
  - 只測了 team-managed；company-managed 沒測。
- 做法（SP1，2026-12-24）：
  - port：TrackerPort 多七個選用方法（`sprints`、`plan`、`createSprint`、`updateSprint`、`startSprint`、`completeSprint`、`moveToSprint`）。`sprints()` 回 `undefined` 是這個版子不跑 sprint：Jira 看板沒開 sprint 功能時方法還在，只能靠回傳分。StorePort 多 `sprints`、`saveSprint`、`itemSprints`、`setItemSprint`，`scopedStore` 把 sprint 的 id 跟 ref 一樣加上版子前綴，表不用多一欄。五個 store 都建了 `sprint` 與 `sprint_item`（MongoDB 是 `sprints`、`sprint_items`）。
  - 一個版子只有一個 `active` 由 use case 擋（`startSprint`），本地的 tracker 自己也擋一次；store 不建 partial unique index，Jira 本來也不擋。
  - 本地：`withLocalSprints` 包在最裡面（`withUnkeyedItems` 之內），只有 Tracker 頁設了週期才包。建 Sprint 1 不在存檔那一刻做，而是每次打開 tracker 時看 store 裡一個 sprint 都沒有才做，這樣 Tracker 頁存檔與設定匯入檔帶進來的週期走同一條。週期存在 `tracker` 文件的 `sprintWeeks`（1 到 8 週，Tracker 頁給 1 到 4），跟著設定匯出檔走。
  - Jira：一分鐘的快取從「進行中 sprint 的 id」改成「看板上沒關的 sprint」（`state=active,future`），`list` 的範圍、`sprints()` 與建卡放哪個 sprint 共用；souzu 自己改了 sprint 就丟掉快取。改 sprint 一律 `POST /sprint/{id}`。新 sprint 沒給名字時叫 `<project> Sprint <n>`，n 是看板上 sprint 總數加一，跟 Jira UI 一樣。
  - Jira 的 `plan()`：每個沒關的 sprint 搜一次 `sprint = <id>`，backlog 搜 `sprint is EMPTY OR sprint not in openSprints()` 再扣掉前面搜到的。實測一張從關掉的 sprint 帶到新 sprint 的卡，sprint 欄位同時有兩個，`not in`、`NOT ... in` 四種寫法都會把它算進 backlog：JQL 對多值欄位的否定是「有一個值不在就算」，表達不出「一個 open sprint 都不在」。
  - doctor 多一支 `mypermissions`，跟其他檢查同時打；只有沒有權限時才再問看板有沒有 sprint，一般的啟動只多一支請求。
  - 完成 sprint 時沒做完的卡是在進行中那組裡、不在 `done` 那站的 item。完成跳框預設帶到下一個 future sprint，沒有就是新開一個。
  - 畫面：header 多 Backlog 按鈕，看板上方一行 sprint 名字、目標、剩幾天（過期標黃）與 Complete sprint；沒有 sprint 在跑時顯示「No sprint is under way」並帶去 Backlog。Backlog 頁做成跟其他設定頁一樣的 modal（D202 改了：跟看板並排的一頁）：每個 sprint 一段、backlog 最後，卡可以拖也可以用每列的選單搬，backlog 那段可以直接建卡。
- 實測（SP1，2026-12-24）：`pnpm check` 0 error；`pnpm test` 1049 條過、1 條 skip（core 多 14 條、五個 store 的契約各多 2 條、jira-cloud 用假的 Jira 多 7 條、server 多 4 條、web 多 2 條）。整套跑了五次，有兩次各一條資料庫的測試超時（mysql 的「takes the store's connection」5 秒、另一次是 store 契約的 report），每次紅的不一樣；單獨跑或只跑四個資料庫的套件都過，最後一次整套全過。mysql 多一步 migration 讓整套一起跑時更擠，是不是它推過界沒有定論。`pnpm e2e` 50 條過，包含新的 sprints.spec：開一個新版子、Tracker 頁設兩週、看板留著原本的卡並標 Sprint 1，Backlog 頁加卡、建 Sprint 2、搬卡，完成 Sprint 1 時沒做完的帶到 Sprint 2，看板空掉，開始 Sprint 2 後兩張都回來。真的 Jira 用 SPT 跑 core 的 use case 加 build 好的 `jira-cloud`：建 sprint（名字自己編號）、改名後目標與日期留著、搬卡、開始、看板只列那兩張、`inScope` 分得出來、重複開始被擋、完成帶到新 sprint 後 Jira 上卡在新 sprint；backlog 扣掉 sprint 裡的卡之後對了。`pnpm test:jira` 沒跑：它打 KAN，這台機器上有別的 engine 可能接著 KAN（D66）。SPT 留著給之後驗 sprint 用，不動 KAN。
- 重新檢視：要平行 sprint 時；要 sprint 報表（燃盡圖、velocity）或看關掉的 sprint 時；company-managed 的看板行為跟上面不同時；GitHub、GitLab 的版子要排 sprint 時；Jira 的 API 關 sprint 實測的行為跟這裡假設的不同時。

## D202 本地的版子不跑 sprint 也有 backlog；sprint 的日期在開始時選

- 背景：2026-12-24 作者試 SP1 時提了三個情境：放假時 sprint 要從某一天開始；平常跑一週，有時想兩個 sprint 合成一個；沒跑 sprint 也想要 backlog，「有一個收納的地方，只有看板是要 focus 的地方」。查了 Jira 的做法：新建的 sprint 沒有日期，按 Start 才跳框選開始日與 Duration（1、2、3、4 週或自訂），結束日照著算、也能自己改。
- 決定（作者 2026-12-24）：
  - 本地的 tracker（不是 source 的版子）一律有 backlog，跑不跑 sprint 都一樣。不跑 sprint 時，看板只顯示放在看板上的卡，engine 只碰這些，其他的在 backlog；Backlog 頁上是「Board」一段加 backlog，卡在兩段之間搬，不能建 sprint。作者選的是收納（B），不是只多一頁全部卡片的清單（A）。
  - 新建的 sprint 沒有日期（後來改成表單先填好，見下面的試用後調整）。按 Start 跳框：日期預設是 sprint 自己的，沒有就從今天開始、長度照 Tracker 頁的週數（Jira 的版子是 2 週），在月曆上點第一天與最後一天就能改。放假晚開始、兩個合成一個都在這裡選；跑到一半要延長，在 Backlog 頁 Edit 那個 sprint 的結束日。（作者 2026-12-24：Start 框原本另有 Duration 選單，Tracker 頁已經設了長度，這裡想改直接改日期就好，拿掉。）
  - Tracker 頁的 Sprints 改成「No sprints, a backlog only」或 1 到 4 週。週數只是開始時的預設長度。
  - 切換時看板上的卡留著：不跑 sprint 切到跑 sprint，看板上沒做完的卡進進行中的 sprint，沒有的話建一個從現在開始、照週數長的 sprint 放進去；backlog 照舊是 backlog。跑 sprint 切回不跑，看板留著進行中那個 sprint 的卡（沒有 sprint 在跑就是空的）；那個 sprint 不關，再切回來時接著用。從來沒設過的版子，不跑 sprint 是全部的卡都在看板上，跑 sprint 是全部沒做完的卡進 Sprint 1。
  - Jira 不跑 sprint 的看板（Kanban）這次不做 backlog：Jira 的 Kanban backlog 是看板設定把某些 status 放進 backlog 欄，跟 sprint 是兩套機制。（D203 改了：實測 team-managed 的 Kanban backlog 不看 status，接成跟本地不跑 sprint 一樣的看板加 backlog）
- 理由：開始才選日期是 Jira 的做法，三個情境都在同一個框裡解決，不用另外做「跳過幾天」或「合併 sprint」的功能。看板只放要 focus 的卡，backlog 收其他的，這件事跟跑不跑 sprint 無關，所以本地的版子一律有。
- 做法：
  - 不跑 sprint 的看板用一個看不見的 sprint 表示，id 是保留的 `board`（`BOARD_SPRINT`），名字 Board，永遠 `active`。`withLocalSprints` 依版子跑不跑 sprint 決定看板是哪一個：跑 sprint 時看進行中的編號 sprint、不理 `board`；不跑時只看 `board`，`sprints()` 回 `[{ ...board, board: true }]`。這樣 `list`、`inScope`、建卡、搬卡、Backlog 頁都照 D201 那套走，store 不用改。
  - `Sprint` 多一個選填的 `board: true`，只由 `withLocalSprints` 加上，不存進 store。`listBoard` 多回 `planning`：`'sprints'`、`'backlog'` 或沒有；看板照它決定要不要顯示 Backlog 按鈕與 sprint 那一行。use case 看到 `board` 就擋建、改、開始、完成 sprint。
  - 切換由 `settleLocalSprints` 做，打開 tracker 時跑（Tracker 頁存檔與匯入都會打開），store 已經對上就什麼都不改。它讀的是沒有包過的 tracker，看得到 backlog 的卡。
  - `startSprint` 收選填的開始日與結束日，先寫進 sprint 再開始。REST 的 start 收同樣的 body，使用者 MCP 的 `start_sprint` 多兩個選填輸入。`GET /sprints` 多回 `weeks`，Start 框與 New sprint 拿它當預設長度。
  - Backlog 頁從 modal 改成一頁（作者 2026-12-24：卡多時 modal 太擠）：header 的按鈕在 Board 與 Backlog 之間切換，網址帶 `?view=backlog`，重新整理還在同一頁；sprint 那一行與 Complete sprint 兩頁都在。按鈕的名字是「Show the board」與「Show the backlog」，因為有多個版子時切換版子的選單也叫 Board。新建、Edit、Start 還是跳框，它們是要填的表單。
  - 作者試用後的調整（2026-12-24）：
    - New sprint 的表單先填好日期：開始日是最後一個有結束日的 sprint 的隔天（沒有就是今天），長度照週數，可以改也可以清掉。這樣可以先排好接下來兩三個 sprint；按 Start 時框裡預設帶這組日期。
    - 在 Backlog 頁按 header 的 New item，卡建在 backlog，Backlog 頁重讀；在看板頁按照舊。之前建在看板上，Backlog 頁又不知道要重讀，看起來像沒建。（D204 推翻：header 的 New item 拿掉了）
    - Backlog 頁的卡可以上下拖排順序：放在另一張卡的上半部就排它前面、下半部就排它後面，走看板同一支 `rank`（D115）；拖到別的段也落在放的位置。
    - Backlog 最下面新增卡的欄位一直都在，但做成透明底、前面一個加號，打了字才出現 Add：原本白底整條，看起來像多一張卡；改成先按一下才展開，作者嫌多一步。
    - 日期改用 Nuxt UI 的 `UCalendar` 區間模式（`SprintDates.vue`）：一個按鈕顯示「起訖・幾天」，點開是月曆，桌機兩個月、手機一個月，先點第一天再點最後一天；Start、New sprint、Edit 三個表單共用，New sprint 與 Edit 可以清掉日期。原生的 `type="date"` 作者嫌醜。web 因此多一個直接依賴 `@internationalized/date`（Nuxt UI 本來就帶的同一版，pnpm 要列出來才能 import）。加了之後 Nuxt UI 的 peer 雜湊會變，git 忽略的 `components.d.ts` 要刪掉重新產生，不然整個專案的 Nuxt UI 元件型別都會變成 `{}`。
    - New sprint 的名字預先填好下一個編號（作者 2026-12-24）：TrackerPort 多選用的 `nextSprintName`，本地是「Sprint N」，Jira 照 Jira 的「<project> Sprint N」，N 都算上關掉的；`listSprints` 帶回 `nextName`。
    - Backlog 頁的 sprint 順序：進行中的永遠在最上面，接著是還沒開始的、照開始日排，沒有日期的在最後（`inPlanOrder`，use case 排，Jira 也照這個）。原本照建立的先後排，先建的 Sprint2 會排在進行中的 Sprint 3 上面。
    - 從不跑 sprint 切到跑 sprint、沒有 sprint 在跑時，已經排好的 future sprint 裡最早的那個直接開始（從現在開始，長度照它原本排的），看板的卡放進去；一個都沒排才新開。原本一律新開，旁邊已經排在 12/30 的 Sprint2 就跟新開、從今天開始的 Sprint 3 編號與日期倒過來。
    - 月曆並排兩個月時，不屬於該月的日子藏起來：原本 12 月那格畫了 1 月初、1 月那格又畫了 12 月底，選起來的範圍出現兩次。
    - 看板上方的 sprint 改成一條跟欄位同色的圓角帶（旗子、名字、日期、剩幾天、目標、Complete sprint），原本那行字太小、按鈕孤零零在最右邊；Backlog 頁不顯示這條，Complete sprint 放在進行中那個 sprint 的段落裡，跟 Edit 一起。（D204 改成主色淡底）
    - 版子名字在手機上截斷，讓多出來的 Board／Backlog 按鈕排得下。360、390、430 寬、長名字的版子，看板與 Backlog 頁都沒有橫向捲動（實測 `scrollWidth` 等於視窗寬）。
  - Tracker 頁換 tracker 時，檢查「看板上還有卡」改用沒有包過的 tracker 數，backlog 的卡也算，不然會被默默留在舊的 tracker。
- 實測：`pnpm check` 0 error；`pnpm test` 1058 條過、1 條 skip（core 的 sprint 測試改成 12＋9 條，多了看板模式與兩個方向的切換；server 改了 Tracker 頁的兩條、多一條換 tracker 時算 backlog；web 多一條 `lastDay`）。第一次整套時 mysql 的「takes the store's connection」又在整套一起跑時超時，重跑全過。`pnpm e2e` 50 條過，sprints.spec 改成：新版子一開始就有 Backlog、卡在 Board 與 backlog 間搬、Tracker 頁切到一週、看板的卡留在 Sprint 1、建沒有日期的 Sprint 2、完成 Sprint 1 帶過去、Start 框把開始日改到三天後並選兩週，存下來的日期是那兩天。
- 代價：本地的版子每次 `list` 都多讀一次 store，跑不跑 sprint 都一樣；store 裡多一列看不見的 sprint。
- 重新檢視：要讓 GitHub、GitLab 的版子也有 backlog 時。

## D203 History 頁與封存，Backlog 與 History 可以搜尋

- 背景：2026-12-24 作者試用時要 Backlog 頁能搜尋，做完、sprint 也結束的卡要有地方看、能搜，像 Jira 一樣有封存；並且這些都要跟 Jira 連動，不是只有本地。之前 D201 定的是「關掉的 sprint 不列」。
- 查到的（2026-12-24，`bingeli1379.atlassian.net` 的 SPT）：`PUT /rest/api/3/issue/archive` 與 `/issue/unarchive`（body `{ issueIdsOrKeys }`）在這個方案能用，回 200 帶 `numberOfIssuesUpdated` 與 `errors`；封存後 JQL 搜不到（`issue in archivedIssues()` 也是空的），`GET /issue/{key}` 照樣讀得到。Jira 沒有列出封存 issue 的 API，只有非同步的 `PUT /issues/archive/export`（產 CSV）。
- 決定（作者 2026-12-24 選了獨立的一頁，不是塞在 Backlog 底下）：
  - header 的切換改成 View 選單：Board、Backlog（有 backlog 的版子才有）、History，網址帶 `?view=`。一個選單而不是三顆按鈕，手機上 header 才排得下。
  - History 頁：有 sprint 的版子是關掉的 sprint 一段一段，最後完成的在上；點開才讀那段完成的卡（完成那站的），搜尋時全部讀進來篩。沒有 sprint 的版子是完成那站的所有卡，Clear 收掉的也在（D150 只是看板不列）。
  - 封存：History 頁每張卡、每段都能封存，卡片詳情的 ⋯ 選單與 Backlog 頁每列的選單也有 Archive（作者 2026-12-24：卡片本身要能封存），封存後的提示有 Undo；封存的卡離開看板、backlog 與 History，engine 也不碰，跑著的 Run 當場 soft cancel。頁面最下面一段 Archived 可以還原。Jira 的版子同時在 Jira 封存與還原。
  - Backlog 頁與 History 頁都有搜尋框：標題或 ref，不分大小寫，每個字都要對上。
- 理由：Backlog 是排之後要做的，做完的混進去會干擾；History 跟 Jira 一樣是另一個地方看。封存用 Jira 自己的封存，兩邊看到的一樣。
- 推翻：D201 的「關掉的 sprint 不在 souzu 列」。
- 做法：
  - TrackerPort 多選用的 `closedSprints`、`sprintItems`（D201 那組旁邊），以及 `archive`、`restore`（tracker 自己的封存，Jira 有）與 `archived`（core 給的）。本地的在 `withLocalSprints` 實作，Jira 打 `board/{id}/sprint?state=closed` 與 JQL `sprint = <id>`。use case `listCompleted`、`completedIn`、`archiveItems`、`restoreItems`、`listArchived`；`completedIn` 只留完成那站的卡，Jira 上帶到下個 sprint 才做完的卡算在做完的那個 sprint。
  - 封存由 core 的 `withArchive` 包在每個版子的 tracker 外面（在 `withUnkeyedItems` 之內）：store 記哪些 ref 在什麼時候封存（新表 `archived_item`，五個 store 都有，MongoDB 是 `archived_items`）；tracker 有自己的封存就叫它，搜尋交給它過濾，沒有就由這層從 `list`、`plan`、`sprintItems` 濾掉（task 跟著 item）。封存區的卡一張一張 `get` 回來，已經刪掉的不列。
  - Jira 網頁上直接封存的卡，souzu 不知道，不會出現在封存區；在 Jira 還原後就回到看板。
  - Jira 不跑 sprint 但開了 backlog 的看板（Kanban）也接上（作者 2026-12-24：Jira 那邊這些功能都要連動）。實測（SPK，team-managed kanban，board 39）：看板的 `features` 裡 `jsw.agility.backlog` 是 `ENABLED` 時，新建的 issue 先進 backlog，status 還是 To Do、看板也還有 To Do 欄，所以 backlog 不是照 status 分的，JQL 也問不出來；`GET /board/{id}/backlog` 列得出來；`POST /board/{id}/issue` 搬上看板；搬回 backlog 要用看板那支 `POST /backlog/{boardId}/issue`，沒帶看板的 `POST /backlog/issue` 回 204 但什麼都沒搬。
  - 接法跟本地不跑 sprint 一樣：`sprints()` 回看不見的 `board`，`list` 扣掉 backlog 的 key（task 跟著 item），`plan` 分成看板與 backlog，`moveToSprint` 用上面兩支，看板上建的卡搬上看板。一分鐘的 sprint 快取多記看板有沒有開 backlog（看板沒有 sprint 時多讀一次 `features`）；backlog 的 key 每次 `list` 都讀，因為人在 Jira 拖過去拖回來要馬上反映。
  - 沒開 backlog 的 Kanban 看板照舊全部都看、沒有 Backlog 頁。只測了 team-managed，company-managed 的 Kanban backlog 是照欄位分的，沒有接。
  - REST：`GET /completed`、`GET /completed/:sprint`、`GET /archived`、`POST /archived`、`POST /archived/restore`。使用者 MCP：`list_completed`、`archive_items`、`restore_items`、`list_archived`（D57）。封存與還原給 `member`。
- 實測：`pnpm check` 0 error；`pnpm test` 1073 條過、1 條 skip（core 多封存 3 條與回顧 2 條，五個 store 契約各多 1 條，jira-cloud 多 4 條（回顧、封存、Kanban backlog 兩條），server 多 1 條）；整套跑了兩次，第一次 mssql 一條契約（finishRun）在一起跑時超時，單獨跑與第二次整套都過。`pnpm e2e` 50 條過。真的 Jira 的 SPK：看板開了 backlog 後 `sprints()` 是 Board，新卡都在 backlog，搬上看板、在看板上建卡、搬回 backlog 都對，`inScope` 分得出來。sprints.spec 加上：Backlog 搜尋、History 頁看到完成的 sprint 與卡、封存後消失、在封存區搜得到、還原後回來。真的 Jira（SPT）透過 core 跑 `withArchive`：S1 完成的 SPT-1 封存後從 S1 消失、封存區讀得到、還原後回來。
- 代價：Jira Kanban 開了 backlog 時，每次 `list` 多一支讀 backlog 的請求；每個版子每次 `list` 多讀一次封存表（沒有自己封存的 tracker 才濾，但都要讀）；store 多一張表；封存區每張卡一支 `get`。
- 重新檢視：company-managed 的 Kanban 看板要 backlog 時；Jira 網頁上封存的卡也要列時（得用匯出的 API）；封存的卡多到一張一張讀太慢時；要 sprint 報表時。

## D204 GitHub、GitLab 的版子也有 backlog 與 sprint；New item 從 header 移到 entry 那欄

- 背景：2026-12-24 作者試 backlog 時提了兩件事。一是 header 的 New item 是只有看板那時留下的，現在 Backlog 頁自己能建卡，看板上要建卡的地方只剩新卡進來的那一欄。二是 D201 說 GitHub、GitLab 的版子不用 backlog，因為卡都是 issue 拉進來的；想想不對，不在 issue 上的事也會想開卡追蹤，issue 多的 repo 全部倒上看板也沒辦法專心。
- 決定（作者 2026-12-24）：
  - header 的 New item 拿掉。看板上 `entry` 那站的欄位標題下面一條虛線框的 New item（跟 Backlog 頁新增卡的欄位同一種樣子），跟標題一起黏在欄位最上面，卡再多往下捲也看得到。按下去還是原本那個有 Body 編輯器的大視窗，因為看板上建的卡常常一建好就要派 agent，body 是給它讀的。Backlog 頁只留頁內那格輸入框。按鈕跟著 `roles.entry` 走，不認欄位名字。
  - 看板上方的 sprint 那條從跟欄位同色改成主色淡底、主色的細框，旗子跟名字也是主色（作者 2026-12-24：放在灰底上整條融進背景，比上面的 paused 提示還不起眼）。跟 New item 的虛線框同一個顏色，看板上跟計畫有關的東西都是這個色。另外考慮過白底（像一張超寬的卡，會跟卡片搞混）與加一條時間進度（是加功能，不是換顏色）。
  - Backlog 與 History 頁標題下的說明小字拿掉（作者 2026-12-24：不需要）。Backlog 頁的標題跟 New sprint 按鈕改成垂直置中。
  - History 頁的 sprint 與 Archived 整條都能點開收合，不只左邊那顆箭頭（作者 2026-12-24）。click 掛在整條上，箭頭按鈕留著給鍵盤與 `aria-expanded`，點它冒泡上來只切一次；條上的 Archive all 擋掉冒泡，按了不會順便收起來。
  - issue 版子跟本地的版子一樣：一律有 backlog，Tracker 頁可以開 sprint（`localSprints` 不再看有沒有 source）。
  - 新拉進來的 issue 進 backlog，不上看板（作者選的，跟 Jira Kanban 開了 backlog 時新 issue 先進 backlog 一樣）。要做的自己拖上看板。第一次打開時已經在看板上的卡照 D202 全部留在看板。
  - issue 關掉、重開時只改卡的 status，卡在看板還是 backlog 不動，跟人手動改 status 一樣。在 backlog 裡被關掉的卡進 `done`，照 Backlog 頁的規矩不再列在 backlog。
- 做法：
  - 沒有 backlog 的那層 tracker 一樣包上 ranking、共用 status、沒對到的 status、封存這幾層，叫 `whole`，給 `syncSource` 用。原本 sync 拿的是看板用的那條，`list` 只列看板上的卡，backlog 的卡會被當成「在看板上刪掉了」，issue 關了也不會跟著動；`createItem` 也會把新卡放上看板。這幾層都沒有自己的狀態（都存在 store），包兩條不會分岔。
  - 順手修的（不是這次要的）：`syncSource` 原本先讀 link、再打 source 的 list、最後才列卡。人在這段空檔把卡移進 Done，存的字（`closing`）在讀 link 之後、移卡在列卡之前，這一輪就看到卡在 Done、link 卻沒有字，issue 被關掉、人寫的留言沒送出去。E2E 打 `test-souzu-sdd` 三次有兩次這樣（#73、#81 只有一則留言），main 上的順序也是這樣。改成先列卡再讀 link：存字一定在移卡前面，讀的順序反過來就不會漏。core 多一條測試，在 source 的 list 進行中模擬人存字再移卡。代價是沒有任何 link 的 issue 版子每輪也列一次卡。
- 實測：`pnpm check` 0 error；`pnpm test` 1078 條過、1 條 skip（server 多 2 條：issue 版子新 issue 進 backlog、在 backlog 被關掉照樣進 done，換回看板那條 tracker 就紅；Tracker 頁能開 sprint。core 多 1 條：人在 source 的 list 進行中存字再移卡，改之前紅）。E2E：board、sprints、settings 45 條過；`e2e:github` 跑兩次各 4 條過，`e2e:gitlab` 4 條過（issue 先到 Backlog 頁等，搬上看板再照舊走）。改順序之前 `e2e:github` 三次有兩次漏留言。
- 重新檢視：issue 多到 Backlog 頁一次列不完時；要讓某些 label 的 issue 直接上看板時。

## D205 看板的助理：右下角的對話，用 agent 的設定、以說話的人身分操作，只有 MCP

- 背景：2026-12-24 作者想在看板上直接問 AI，它要懂 souzu 的一切，因為它也接得到 MCP。2026-12-25 定下形狀：不放 header，做成右下角的浮動按鈕，打開是右下角的對話框，可以放大成全螢幕；它是小助手，有自己的預設 prompt，跟工站規則的 prompt 分開；吃 Agents 頁 agent 的設定（MCP 等）；權限就是說話的人自己帳號的權限。
- 決定（作者 2026-12-25）：
  - 看板右下角一顆按鈕，打開是右下角的對話框（手機直接全螢幕），右上角可以放大成整個視窗、再縮回去。New chat 清掉重來。切到 Backlog、History 對話框照樣在。Toast 改到右上角，不然會疊在按鈕上。
  - 齒輪選單多一頁 Assistant（只給 `admin`）：選哪個 agent，加一格 prompt。prompt 預設填好（它是 souzu 的助理、先用 MCP 查過再回答、改東西之前講清楚、等人說要才做），改壞了按 Use the default 回去；跟預設一字不差時不存，之後預設改了也跟得到。存在 store 的 `assistant` 設定文件，整台一份。
  - 用的是那個 agent 的 model、effort、auth、env、plugins、`settings` 與 `mcpServers`，跟工站的 Run 同一套。souzu 自己另外掛使用者 MCP（`/mcp?board=<看板>`），身分是正在說話的那個人，能做的跟他在看板上一樣，`member` 建不了 sprint 就是建不了。
  - 不給任何內建工具（claude 的 `--tools ""`）：沒有 shell、讀寫檔、上網。agent 的 `allowedTools` 只留 `mcp__` 開頭的。理由：工站的 Run 在自己的 workspace 做事，做什麼寫在規則裡；對話框是任何登入的人都能打字，給 shell 就等於大家都能在 engine 那台機器上下指令。沒有人可以中途問，`allowedTools` 以外的 MCP tool 直接被拒，不走 `ask_permission`。
  - 不算 Run：不占 lease、不受 engine 暫停影響，暫停時照樣能問「現在卡在哪」。
  - 對話每個人一條，存在 engine 的記憶體，重新整理還在，engine 重開就清掉。一次只跑一回合。頁面關掉時這回合停下，已經說的留著。
  - 只有 runner 有 `chat()` 才能當助理。claude-cli 有；codex-cli 沒有，因為 codex 沒辦法把 shell 整個關掉，sandbox 唯讀也還讀得到整台機器。沒有任何 agent 能當時，對話框與設定頁都講原因。
  - 不進使用者 MCP（D57 的例外）：從 AI 叫另一個 AI 聊天沒有意義；設定跟 Agents 頁一樣只在看板上改。
  - 設定匯出（D167）多一塊 Assistant：匯入時它指的 agent 要是匯入後這台有的，否則整包拒絕；那個 agent 能不能聊天要等跑起來才知道，不能的話頁面上會說。
- 做法：
  - `RunnerPort` 多選用的 `chat(spec): ChatHandle`。`ChatSpec` 帶使用者 MCP 的網址與 token、這句話、助理的指示（接在 agent 自己的 `appendSystemPrompt` 後面）、要接的 session、cwd，與 `onEvent`（`session`、`text`、`tool`）。`ChatHandle` 是 `done`（失敗時帶 CLI 自己講的原因）與 `stop()`。`start()` 不能借用：它掛的是只碰得到一張卡的 agent MCP，輸出寫進 log 檔，權限詢問走 `ask_permission`。
  - 每一回合發一把隨機 token，只放記憶體，綁那個人的 `Account`，`/mcp` 先認它再認個人 API token；回合結束（含失敗、被停下）立刻作廢。每個人的 cwd 是 `<dataDir>/assistant/<userId 的 hash>`。
  - REST：`GET`、`PUT /api/assistant`（設定，`admin`），`GET /api/assistant/chat`（這個人的對話、是否在回、不能用的原因），`POST /api/assistant/chat`（一回合，SSE 推 `tool`、`text`、最後 `done`），`DELETE /api/assistant/chat`（清掉）。
  - fake-runner 也有 `chat()`：用拿到的 token 打 `list_board`，回「N items are on the board.」；訊息是 `new sprint <名字>` 時再試 `create_sprint`，把拒絕原因照講，給 E2E 與測試用。testkit 的 runner 契約多一組 chat 的（runner 沒有 `chat()` 就 skip）。
- 實測：`pnpm check` 0 error；`pnpm test` 1091 條過、5 條 skip（codex-cli 沒有 `chat()`，testkit 的 4 條 chat 契約跳過）。server 多 4 條助理的（token 只活到回合結束、對話接下去且各人分開、離開頁面停下、選 agent 與存設定只給 `admin`）與 1 條整個 app 的（`member` 透過回合 token 進 `/mcp` 讀得到看板、建 sprint 被拒，回合結束後 401；拿掉 middleware 那段就紅）；claude-cli 多 3 條（沒有內建工具、只留 MCP 的 allowedTools、session 接不上就重開、失敗講原因）；設定匯出多 1 條。`pnpm e2e` 本地整組 51 條連跑兩次都過，含新的 assistant.spec（設定頁存檔、問、看到 `list_board`、放大縮回、重新整理還在、New chat）。整組跑時抓到對話框的時序問題：還沒讀回對話就送出，讀回來的空對話會蓋掉剛送的那句，改成送出先等讀取。另外起一台不登入的暫時 engine，用真的 claude（2.1.352，`inherit-login`）問「To Do 有什麼，然後把 TSK-1 移到 Refining」：依序呼叫 `list_board`、`move_item`，看板上 TSK-1 到了 Refining；第二句叫它跑 `ls ~`，它回自己只有 board 的 tool、跑不了。`--tools ""` 時 CLI 的 init 列出的 `tools` 是空的。
- 代價：對話不落地，engine 重開就沒了；一回合要等 CLI 起來（幾秒），回覆是一則一則到，不是一個字一個字。codex 的 agent 不能當助理。
- 重新檢視：要對話落地或看歷史對話時；要讓助理在對話中途問人能不能用某個 tool 時；codex 能關掉 shell 時；要逐字串流時（claude 的 `--include-partial-messages`）。
- 後來（2026-12-31）：回答到一半才打開的頁面（第二個分頁）沒有那一回合的串流，原本會一直停在 Thinking…。現在對話框開著、而且這一回合不是從這一頁送出的，就每 2 秒重讀一次對話，直到回答完。

## D206 Roadmap 頁的方向：phase 存 souzu，Jira 只同步外框

- 背景：2026-12-25 作者的同事（PO）會開始用 souzu，他要一張 roadmap：epic 依大類別分組，一列有好幾段 Research、Design、Dev，週、月、季切換，本週與年假標示，MVP／MMP 標籤，每週同期 Dev 數，匯出到 Google Sheets。查過 Jira（2026-12-25）：Timeline 與 Plans 都是一張卡一條 bar，日期就是卡片上的 Start date 與 Due date，沒有一列分段，也沒有假日與同期數；截圖上的「複製到 Google Sheets」「匯出 HTML」與中文說明列，Jira 也沒有，判斷是他自己做的工具。
- 決定（作者 2026-12-25）：
  - 新的一頁，放進 View 選單，四種模式都要能用。設計寫在 roadmap.md。
  - tag 不寫死 MVP、MMP，每個版子一份清單（作者：不會只有他一個人用）。實務上還有 MLP、MMF、POC、P0／P1、Now／Next／Later 這些講法。
  - 能跟 Jira 同步的盡量同步，Jira 那邊看到的要跟 souzu 差不多：epic 的日期寫 Start date、Due date，tag 寫 label，category 對 component 或 label。
  - phase 不做成 epic 底下的子單（作者：很鳥，看板會多一堆假卡）。phase 存 souzu，Jira 那邊只同步外框：Start date 是最早一段的開始，Due date 是最晚一段的結束。在 Jira 想看分段要買 BigPicture 這類外掛，不是我們能補的。
  - holiday、同期數、列的順序是 souzu 自己的，Jira 沒有這些概念。
  - 本地、GitHub、GitLab 的版子先要有 epic：照 D201 的本地 sprint，由 core 記在 store。
- 理由：照 Jira 原生的形狀存，兩邊看到的才會一致，同事在 Jira Timeline 上看到的 bar 跟 souzu 的外框一樣；Jira 存不下的硬塞進子單或自訂欄位，會讓 Jira 那邊更亂。
- 重新檢視：roadmap.md 的待確認有了答案時；團隊有 Jira Plans（Premium）、想在 Jira 依 category 分組時；要在 Jira 看到分段時。

## D207 本地的 epic：store 記、自己編號，GitHub 的 epic 是 parent issue

- 背景：2026-12-25 開工 roadmap 的 R1（D206）。本地、GitHub、GitLab 的版子沒有 epic，roadmap 一列一個 epic，要先有。
- 決定：
  - 照 D201 的本地 sprint：tracker 沒有 `epics` 的，core 在最裡面那層外面包 `withLocalEpics`，epic 與「哪張 item 掛哪個 epic」存 store 的 `epic`、`epic_item`。回傳 item 的每個方法都套上 epic，卡片改完標題不會閃掉 epic 標籤。
  - ref 是 `EPIC-<n>`，自己的流水號，取現有最大的加一。roadmap.md 原本寫「跟 item 共用流水號」，但流水號在各 tracker plugin 自己的表裡（例如 sqlite 的 `ref_counter`），core 拿不到，要共用就得改五個 plugin，跟同一段「plugin 都不用改」矛盾。刪掉最後一個 epic 後號碼會再發一次，它底下已經沒有 item，不會指錯。
  - 新增、改名、刪除限 `admin` 與 `maintainer`，跟 sprint 一樣（D206 的權限）。把 item 放進 epic 仍是每個人都能做的日常操作（D184）。
  - R1 的畫面只在卡片詳情的 epic 選單打名字新增，改名與刪除等 R3 的 Roadmap 頁；使用者 MCP 三支都有（`create_epic`、`update_epic`、`delete_epic`）。`GET /api/boards/<id>/epics` 改回 `{ epics, makes }`，`makes` 說這個人在這裡能不能新增。
  - GitHub：source 的 issue 會巢狀時（`SourcePort` 有 `createIssue`、`retitle`、`setParent`），每個 epic 也是一張 issue，store 記它的 key。souzu 這邊的改動先寫 GitHub 再寫 store，寫失敗 souzu 不動；刪 epic 是關掉那張 issue，下一輪才不會又變回 epic。同步時底下有 sub-issue 的 open issue 收成 epic、不拉成卡片；item 跟著它的 issue 在哪個 parent 底下換 epic。清單會落後幾秒，所以清單暗示的改名、新 epic、換 parent 都先 `get` 讀 issue 本身才動。在看板上自己建的卡沒有 issue，掛的 epic 只記在 souzu；只記在 souzu 的 epic（沒有 issue）底下的卡，同步不會把它移出來。
  - 已經拉成卡片的 issue，之後多了 sub-issue 也還是卡片，不會中途變成 epic。
  - GitLab 的 epic 要付費版，source 不實作那三個方法，epic 只存 store（D206）。
- 理由：跟 sprint 同一招，資料庫 plugin 與第三方 tracker 都不用改；GitHub 的 sub-issue 每個方案都有，對上它，在 GitHub 上看得到同樣的分組。寫入先打外面，是為了不讓兩邊對不上時以 souzu 為準把對方蓋掉。
- 重新檢視：roadmap 要讓 epic 有說明或日期時（R2 之後）；有人要在 GitHub 上把已經是卡片的 issue 改當 epic 時；GitLab 付費版能測時。

## D208 Roadmap 頁唯讀版：設定另開一份 `roadmap` 文件，phase 與位置存 store

- 背景：2026-12-25 做 roadmap 的 R2（D206）。roadmap.md 原本把 phase type、tag、holiday、category 寫在版子的 `board` 文件。實作時發現 `board` 文件放的是 Done 欄清掉的卡，`clearDone` 每次存都整份覆蓋成 `{ cleared }`，有人按一次 Clear，roadmap 的設定就沒了；`board` 文件也不在設定匯出裡。
- 決定：
  - 每個版子另開一份 `roadmap` 設定文件（`roadmap@<版子 id>`），跟 `flow`、`tracker` 一樣掛版子後綴。沒存過時用預設：Research（青）、Design（黃）、Dev（靛），tag 是 MVP、MMP，同期數算 Dev。存檔整份驗過才寫，帶版本號，兩人同時改時後存的被擋。category 的新增、改名、刪除是讀了改再寫，撞到別人的存檔重試，跟 `clearDone` 一樣。
  - phase type 有 id，phase 用 id 指它，R3 改名不會掉。日期一律 `YYYY-MM-DD`，頭尾兩天都算；畫面的軸用 UTC 算，不會因瀏覽器時區偏一格，「今天」用讀的人自己的日期。
  - phase 存 `roadmap_phase`，epic 的 tag、category、順序存 `roadmap_epic`，都以 epic 的 ref 為鍵，Jira 的 epic 與 souzu 的一樣存（R4 再把 Jira 的 tag、category 改成讀寫 Jira）。刪掉 souzu 的 epic 時一起刪（`forgetEpic`）。
  - R2 的頁面只看；phase、category、tag 從使用者 MCP（`list_roadmap`、`add_phase`、`update_phase`、`delete_phase`、`create_category`、`update_category`、`delete_category`，`update_epic` 多了 tag、category、順序）與 API 寫，roadmap 設定只走 API（D57 的例外，同 D206）。拖拉編輯、設定頁、設定匯出、展開 epic 看 item 都在 R3。
  - 單位（週、月、季）記在瀏覽器；軸的範圍是今天往前一點到往後一段（週：前 4 週、後 12 週；月：前 2 個月、後半年；季：前一季、後一年），有排到更早或更晚的就延伸過去；視窗比這段寬時往後補欄位到填滿，不留空白（作者 2026-12-25 試用時看到右邊空一截）。框框的高度跟著列數，不撐滿頁面；一段 phase 都還沒排時，上面提示可以請助理或用 `add_phase` 排。
- 理由：`board` 文件的寫法是「整份就是清掉的卡」，硬塞別的東西進去，每個寫它的地方都要記得保留別人的欄位，下一個改 `clearDone` 的人一定會踩到。另開一份，兩邊互不相干。
- 重新檢視：R3 做設定匯出時；roadmap 的資料要跟 Jira 雙向同步時（R4）。

## D209 Roadmap 頁上直接排：選取用工具列，Undo 只記改得回來的

- 背景：2026-12-25 做 roadmap 的 R3（D206）。R2 的頁面只能看，作者試用時第一個問題就是「手動要怎麼塞」。
- 決定：
  - `admin` 與 `maintainer` 在頁面上改，照 roadmap.md 的「編輯」：在列的空白處按住拖過幾天新增一段 phase（第一種，拖的時候畫虛線框；只點一下不新增，作者試用時說點一下就加不好），拖色塊平移，拖左右邊緣改起訖，點 tag 從下拉選（原本是點一下換下一個，作者試用時說要按好幾下才到），拖 epic 的把手換位置與 category（一列的上半部放前面、下半部放後面，拖的時候有一條線標出落點，作者試用時看不出放開會去哪），拖 category 的把手換順序（作者試用時要能調；先做的上下移一格要按好幾次，改成拖），`⋯` 改名與刪除，**+ Epic**、**+ Category** 新增。`member` 看不到這些控制。只放開時才送出修改，拖的過程只在畫面上預覽。
  - 點 phase 是選取，roadmap 上方出一條工具列改種類、日期、刪除；Delete、Backspace 刪，Esc 取消。拖曳跟下拉選單會搶同一個 pointer 事件，所以不在色塊上直接開選單。
  - Undo、Redo 只有快捷鍵（Cmd/Ctrl+Z、Shift+Cmd/Ctrl+Z），沒有按鈕（作者試用時覺得兩顆按鈕佔位子又用不太到）。每一步記著兩個請求：反過來的修改與再做一次。只存在這一頁，重新整理就沒了。重新新增的 phase 會拿到新的 id，之後的步驟透過舊 id 對到新的。新增與刪除 epic、category 不進 Undo：刪掉的 epic ref 不會再發一次、GitHub 上的 issue 也已經關了，假裝能還原會騙人；刪除前另外確認。
  - 刪 phase type 時，有 phase 還是這個種類就擋下來，請人先改掉那些 phase，不讓畫面上出現沒有顏色的孤兒色塊。設定匯入也照同一條檢查。
  - 展開 epic 列出底下的 item：取看板上的與 `plan()` 裡 backlog、sprint 的，篩出 epic 對得上的，Jira 的卡本來就帶 epic，所以不加 port 方法。已完成的 sprint 裡做完的不列。點了開卡片詳情。
  - roadmap 設定跟著設定匯出（D167），一個版子一塊 `roadmap@<版子 id>`，只有存過的才有；phase 與 epic 的位置是資料，不帶。
  - 直接開 `?view=roadmap` 或 `?view=history`、網址沒帶 `?board=` 時，頁面要等 App 選定版子才讀，不然打到空的版子 id。History 從 D203 起就有這個問題，這次一起修。
- 理由：選取加工具列是看板詳情一樣的模式，拖跟點不打架；Undo 只做得到的事，比一個時有時無的 Undo 好預期。
- 重新檢視：要在 Undo 裡還原刪除時（得先讓 epic 能軟刪除）；R4 接 Jira 後，Jira 的 tag、category 改由 Jira 讀寫時。

## D210 Roadmap 匯出：CSV、複製成表格、HTML，都在瀏覽器裡做

- 背景：2026-12-25 做 roadmap 的 R5（D206）。作者同事（PO）一開始就說要能把 roadmap 匯出到 Google Sheets；他截圖上的工具也有「匯出 HTML」。
- 決定：
  - Roadmap 頁右上角 Export 選單三項：Download CSV、Copy as table、Export HTML。看得到版子的人都能用，匯出只是讀。
  - 都用頁面上已經讀到的資料在瀏覽器裡產生，server 不加端點；使用者 MCP 的 `list_roadmap` 已經給得出同樣的資料，不另開 tool。
  - CSV 與表格一段 phase 一列：category、epic ref、標題、tag、phase 種類、開始日、結束日；沒有 phase 的 epic 一列、phase 欄空白。CSV 開頭帶 BOM，Excel 才認得 UTF-8，中文不亂碼；表格用 tab 分隔，格子裡的 tab、換行換成空白，貼上時才不會多切欄。
  - HTML 是單一檔案，CSS 寫在裡面，不帶 script、不連外，照目前選的單位畫：category 分組、色塊、這週、假日、同期數。軸的範圍跟頁面一樣從今天前後算；欄與色塊用佔整條軸的比例擺，打開的視窗多寬就撐多寬，比 roadmap 本身窄時橫向捲動（作者試用時看到固定寬度右邊空一截）。
- 理由：資料已經在頁面上，再繞一趟 server 只是多一個端點要維護；三種格式都是同一份列資料的不同包裝。
- 重新檢視：要排程匯出、或從 CLI 匯出時；要匯出到 Google Sheets 以外、需要 API 直接寫入的地方時。

## D211 Roadmap 的 Jira 同步：讀 roadmap 時對帳，Start date 用沒翻譯的名字找

- 後來（作者 2026-12-25）：設定頁的「Categories on the tracker」拿掉。一般人不懂 label 與 component 的差別，也不需要選；預設 label，要換請助理用 `update_roadmap_settings` 改（D213 會跳確認卡）。設定頁存檔照原樣帶著 `categoriesIn`。補測了從 component 搬回 label、只改前綴兩個方向。

- 背景：2026-12-25 做 roadmap 的 R4（D206）。接 Jira 的版子，epic 的外框、tag、category 要在 Jira 也看得到。實作時對 KAN（team-managed）實測了幾件事。
- 實測（2026-12-25，KAN）：
  - Start date 是 `customfield_10015`，`/field` 回的 `name` 依帳號語言翻成「開始日期」，`untranslatedName` 才是 `Start date`。原本寫的「依名字找」照字面做會找不到。
  - label 不能有空白，Jira 回 400。`update` 的 `add`、`remove` 一個一個加減，不會蓋掉別的 label。
  - team-managed 也能 `POST /component` 建 component，也能用 `PUT /issue` 掛到 epic 上，雖然 epic 的 createmeta、editmeta 都沒列 components。待驗證 2 有了答案：可以用。
  - 改 epic 的欄位之後，`/search/jql` 立刻讀得到新值（連讀 12 次都沒有落後）；會落後的只有新建的 issue。
  - 不在畫面上的欄位，Jira 回 400，訊息是 `Field '...' cannot be set. It is not on the appropriate screen, or unknown.`。
  - 手上的 KAN、SPK 都是 team-managed，company-managed 的 Start date 名稱沒得測，待驗證 1 只答了一半。
- 決定：
  - core 的 Epic 多一個選填的 `plan`（Start date、Due date、label、component），TrackerPort 多 `planEpic`、component 的增改刪與 `roadmapDoctor`，都是選填，只有 jira-cloud 有。名稱不帶 Jira。
  - 對帳在讀 roadmap 時做，不跟看板的 poll：roadmap 只在頁面、使用者 MCP 的 `list_roadmap` 與匯出看得到，每次讀都對一次帳，看到的一定是對過的。同一個版子一次只對一個，兩個人同時打開不會把 phase 挪兩次。
  - 兩邊比對只看「Jira 的日期」與「phase 算出來的外框」，不另外記上次寫了什麼：欄位改了立刻讀得到，不會把剛寫的又當成別人改的。Jira 只有一邊有日期時，另一邊當作沒動；外框跟 Jira 不同就寫回 Jira，寫不進去的列在 roadmap 頁上方，不擋著讀。
  - souzu 改 phase 時先寫 Jira 再存 store，Jira 拒絕就整個不存，不然下一次讀會被拉回 Jira 的日期。外框沒變就不寫。
  - Start date 用 `untranslatedName`（沒有時用 `name`）等於 `Start date`、型別是 datepicker 找。站台沒有這個欄位時只寫 Due date：`EpicPlan.start` 是 null 代表有欄位但空著，沒有這個鍵代表 tracker 沒有開始日，對帳就不拿開始日比、也不寫（review 時抓到：原本會讓每個 phase 的修改都失敗）。
  - Jira 只動一頭、而且越過了不只一段 phase 時，越過的每一段都切到新的邊界，外框一定等於 Jira 的日期（review 時抓到：原本只動第一段，外框對不上，souzu 會把 Jira 上的新日期寫回舊的）。
  - 在設定裡把 category 從 label 換成 component、或改 label 前綴時，存設定前先搬：component 建好，每個 epic 身上舊的標記換成新的（review 時抓到：原本切過去舊分類全掉，之後放 epic 還會被 Jira 拒絕）。
  - 對帳一次只跑一個：鎖是照 store 物件記的，server 給每個版子的是同一個轉發的 store，所以實際上是整台一次一個。某個版子的 Jira 慢，其他版子讀 roadmap 會跟著等。
  - 已知沒處理：Jira 拒絕寫回（例如欄位不在畫面上）時，之後每次讀 roadmap 都會再試一次同樣的 PUT；souzu 寫完 Jira、還沒存進 store 的那一瞬間剛好有人讀 roadmap，phase 可能被挪了又被蓋回去。都等真的遇到再處理。
  - category 寫成 label 時，名字裡的空白換成 `-`：`CDP Fundation` 寫成 `cat:CDP-Fundation`。從 Jira 讀到不認得的 `cat:` label 時，自動多一個 category，名字就是去掉前綴的那段，空白回不來。前綴與用 label 還是 component，存在 roadmap 設定的 `categoriesIn`，只有接 Jira 的版子的設定看得到這一項。
  - 接 Jira 的版子，tag 與 category 以 Jira 為準，store 的 `roadmap_epic` 只記順序。
  - 選 component 存設定時，先問 Jira 帳號有沒有 Administer projects，沒有就不存，說要給哪個權限。改名、刪除 category 時，component 也跟著改名、刪除。
  - 欄位不在 epic 畫面上：`souzu doctor` 每個接 Jira 的版子用 epic 的 createmeta 檢查 Start date、Due date、label，缺的列成 warning；寫入時被拒，錯誤訊息說是哪個欄位（用顯示名）不在畫面上。原本寫的「Tracker 頁也說」沒做：category 的來源設在 roadmap 的齒輪，不在 Tracker 頁；roadmap 頁上方已經會列出寫不進去的 epic。不放進 `start`：engine 不靠 roadmap 也能跑，啟動路上不多打 Jira。
  - Jira 上有日期、souzu 沒有 phase 的 epic，roadmap 畫一條虛線、寫著 No type 的 bar。有權限的人點它選一個種類，就在同樣的日子新增一段 phase。這一步不進 Undo：還原等於刪掉那段，Jira 的日期也會跟著清掉。
- 理由：讀的時候對帳，不用為 roadmap 多一條背景工作，也不用在每一輪 poll 多打一次 Jira；用得到 roadmap 的時候才花那幾個請求。
- 重新檢視：有 company-managed 專案可以測 Start date 的名稱與 component 時；Jira 的搜尋開始對欄位更新落後時（要改成記上次寫的值）；roadmap 需要在沒人打開時也跟 Jira 同步時（例如要通知）。

## D212 助理與 agent 能上網，讀過網頁的回合不能改東西；使用者 MCP 補上 roadmap 設定

- 後來：讀過網頁的回合「整回合不能改、下一回合再做」與「設定頁不開 tool」兩條被 D213 推翻，改成 server 扣住、人在對話框確認。

- 背景：2026-12-25 作者：助理跟 agent 背後都是 Claude，該上網就上網，不要限制；畫面是給習慣點按鈕的人用的，新一代的人可能聊天就做完全部的事；不要有太多沒用的 MCP，但助理該有權限做那些事（plan.md 的 AS2）。待釐清 11 問：上網之後的寫入怎麼擋 prompt injection。
- 決定：
  - 助理：claude 的 `--tools` 從空的改成 `WebSearch,WebFetch`，`--allowedTools` 也放行這兩個。shell、檔案照舊沒有（D205 的理由不變）。
  - engine 派的 agent：claude 新 agent 的預設 Allowed tools 多 `WebSearch`、`WebFetch`，已經存好的 agent 不動，要的人在 Agents 頁加；codex 帶 `-c web_search="live"`（不帶時是 `cached`，只搜快取的索引）。
  - 待釐清 11 定成「上網跟寫入分兩個回合」，由 engine 擋：assistant 看到回合裡有 WebSearch 或 WebFetch 的 tool 事件，就把那把回合 token 記下來；`/mcp` 帶著這把 token 進來時，使用者 MCP 只有讀的 tool（`list_*`、`get_*`）照常，其他全部回錯，叫它把要改的講出來、下一回合再做。下一回合要人回話才會開始，人看過清單才寫。不登入的模式也擋，看的是 Authorization 標頭裡的 token。預設 prompt 也講了這條，讓它第一回合就直接列給人看，不用先撞牆。
  - 不選「寫入前跟人確認一次」：回合中途沒有人可以問（D205），要做就得多一套中途確認的機制；分兩回合用現成的對話就做得到。
  - 盤點使用者 MCP（AS2 的 (2)）：看板上每天在做的事都要有 tool。缺的補了兩支：`update_roadmap_settings`（推翻 D206、D208 的「roadmap 設定與 holiday 不進使用者 MCP」）、唯讀的 `get_flow`（助理能照實說明流程，權限跟流程頁一樣是 `admin`、`maintainer`）。其餘看板上的操作原本就都有。沒有拿掉任何一支：每支都對得到看板上的一個操作。
  - 流程照舊不能從 MCP 改（D57、D91 的例外留著）：原本做了 `update_flow`，寫完對 security-and-auth.md 才看到這條的理由。使用者的 AI 會讀 item，item 是任何能寫 tracker 的人都能塞字的；被帶偏的 AI 改了規則的 prompt，等於讓寫卡片的人指揮有 shell 的 agent，比改卡片資料重一級。上網的閘只擋網頁，擋不到 item，所以收回。roadmap 設定沒有這個問題：phase 種類、tag、假日不會指揮 agent。
  - 仍然只在齒輪裡改、不開 tool 的：流程（上一條）、General（整台的 poll 與上限）、Tracker、Store、Agents、Repositories、Assistant、Boards（版子與誰看得到）、Accounts 與個人 API token、設定匯出匯入。理由分三種：帶著 token、密碼、金鑰，開成 tool 就得讓它們經過對話與模型（Tracker、Store、Repositories、Agents 的 env、Accounts 的密碼、匯出檔）；會改到 AI 自己或 agent 能做什麼、誰能做什麼，被夾帶的指令最想打的就是這裡（流程的 prompt、Agents 的權限、Assistant 自己的 prompt 與 agent、Boards 的可見範圍、Accounts 的 access，D90）；整台裝好就很少再動（General、Store）。
- 實測：
  - `pnpm test` 1149 條過、6 條 skip。新的有：讀過網頁的回合改東西被拒、下一回合照常；token 記得讀過網頁、回合結束就忘；MCP 設假日、給了的欄位才換、壞的假日被拒、`get_flow` 讀得到而沒有 `update_flow`；claude 助理的 `--tools`；agent 預設多兩個 web tool。
  - 另起一台不登入的暫時 engine，用真的 claude 當助理，問「查 2027 年台灣的國定假日，設進 roadmap 的假日」。第一回合依序叫了 `list_roadmap`、`WebSearch`、`WebFetch`，列出 12 段，說這回合上過網不能改；回「好，照這份設進去」，第二回合叫 `update_roadmap_settings`，12 段都寫進去了。日期是它從網路上查的，沒有拿去對人事行政總處的原表。
  - 再叫它「查完直接加、我授權同一輪寫入」，它照 prompt 自己停下來、沒有去叫寫入的 tool，所以真機上沒有逼出被擋的那一下，擋的路徑只由 server 的測試驗過。
- 擋不到的（review 時列出，留給作者決定要不要再收）：
  - 外洩：WebFetch 本身就能往外送，讀了看板之後 fetch `https://某網站/?d=<資料>` 就送出去了。叫它這樣做的字可以藏在網頁，也可以藏在 item 裡。以前助理沒有任何對外的路。
  - 閘只包 souzu 的使用者 MCP。助理用的 agent 自己掛的 `mcpServers`（例如 GitHub 的），上網之後照樣能寫。要擋得在 CLI 那邊拿掉它們，回合中途做不到。
  - 真的要收緊的方向：WebFetch 只准某些網域（`WebFetch(domain:...)`），或助理用的 agent 不掛別的 MCP server。
- 代價：要上網的修改一定是兩回合，多等一次 CLI 起來。已經存好的 claude agent 沒有自動多 web tool。
- 重新檢視：回合中途能問人的時候（D205 的重新檢視條件），可以改成寫入前問一次；有人要從聊天管帳號或版子時，先想清楚密碼與可見範圍怎麼不經過模型；codex 能把 shell 關掉時（`[features] shell_tool`）重看它能不能當助理。

## D213 設定頁都開成使用者 MCP 的 tool；助理改設定、刪東西、上網後改東西要人在對話框確認

- 背景：2026-12-25 作者看完 D212：「大部分東西沒什麼好擋的，頂多需要使用者二次確認，但應該都要可以做」；secret 不經過對話，可以引導使用者自己去設定頁操作。
- 決定：
  - 設定頁都有 tool（`packages/server/src/mcp-settings.ts`），呼叫跟頁面同一支：`update_flow`、`push_statuses`（不帶 `apply` 只預覽）、`get_general`/`update_general`、`get_tracker`/`update_tracker`、`get_store`/`update_store`、`get_agents`/`update_agents`（存完回 check 的結果）、`get_repos`/`update_repos`、`get_assistant`/`update_assistant`、`update_boards`（`list_boards` 對 admin 多回 `people`）、`list_accounts`、`add_accounts`/`update_account`/`delete_account`（有登入時才有）、`export_settings`/`import_settings`（engine 有匯出入時才有）。權限跟各自的頁面一樣。`get_flow` 不再是唯讀說明。
  - 確認由 server 扣：助理那回合的 token 打 `/mcp` 時，`createMcpServer` 拿到一個 `guard`，把 `registerTool` 包一層。改設定的（`SETTINGS_WRITES`）、名字是 `delete_` 開頭的、`approve_permission`（放行 engine agent 等著的呼叫，例如一行 shell，`always` 還會改 agent 的白名單）、`push_statuses` 帶 `apply: true` 的、`update_roadmap_settings` 帶 `categoriesIn` 的（會改 tracker 上每個 epic 的 label 或 component），以及這段對話讀過網頁之後任何不在讀取清單裡的 tool，先呼叫 `guard.confirm`。assistant 把這次呼叫記在回覆的 `asks`，從對話的 SSE 送一個 `ask`，對話框畫一張卡（tool 名、完整參數、Decline／Confirm），人按了打 `POST /api/assistant/chat/answer`。Confirm 才執行；Decline 回錯：`the person declined this: do not try it another way, ask them what they want instead`。回合結束時還沒回答的全部當作拒絕。只有說話的那個人能回答自己的卡。
  - 讀過網頁不再整回合拒絕：任何寫入都跳卡，人看過參數再按。D212 的「分兩回合」拿掉，預設 prompt 跟著改。「讀過網頁」記在對話上，不是回合上：下一回合接著同一個 CLI session，網頁的字還在模型的 context 裡，所以要等 New chat 清掉對話才解除。
  - `update_*` 收 `version`（`get_*` 與 admin 的 `list_boards` 會回），照原樣交給存檔比對，不在 handler 裡讀當下的版本：卡片等人的時候有人在頁面上存了，按確認會被拒絕，不會蓋掉。沒帶 `version` 而已經存過的，一樣被拒。
  - 平常的看板操作（移卡、留言、建 item、排 roadmap、建 sprint）不跳卡：每一步都要按，聊天就沒意義了。
  - secret 不經過對話：讀的 tool 跟頁面一樣只回 `secretsSet`；寫的 tool 用該 plugin 表單的 `secret`、`secrets` 欄位檢查，填了值就整個拒絕，訊息叫 AI 請人到那一頁填；留空沿用原本的值。`update_repos` 的私鑰一樣只收空字串。建 souzu 自己管密碼的帳號、重設密碼、個人 API token 不開 tool。`import_settings` 不收 secret：檔案裡直接寫出值的 secret 欄位與私鑰整份拒絕（`applyImport` 的 `literals: false`），留空的沿用這台的值，寫成 `${VAR}` 的照 D167 讀這台的環境變數，值不經過對話。
  - 只有助理被扣：使用者自己的 AI client 拿個人 API token 打 `/mcp`，那個 client 自己每個 tool 都會問人，server 不再扣一次。
- 沒選的做法：
  - 靠 prompt 叫 AI 改之前先問：被 item 或網頁帶偏的 AI 不會照做，等於沒擋。
  - 走 claude 的 `--permission-prompt-tool`，把要確認的 tool 拿出 `allowedTools`：`allowedTools` 是起 CLI 時就定的，回合中途讀了網頁之後改不了；而且只有 claude 有。扣在 server，哪個 runner 都一樣。
  - secret 經過對話但人按確認：值一進對話就留在 CLI 存在硬碟上的 session 紀錄裡，按確認收不回來。
- 這道閘的限制：
  - 確認卡就是全部的防線。例如把 tracker 網址換掉、token 留空沿用，engine 就會拿這把 token 去打新網址；匯入檔裡寫 `${VAR}` 會展開這台的環境變數。卡片列出完整參數，人要看過再按。
  - D212 列的外洩（WebFetch 往外送）與助理 agent 自己掛的 `mcpServers` 照舊擋不到。
  - 等確認的時間算在 CLI 的 MCP 等候時限裡：助理的 souzu MCP 跟 Run 一樣帶 24 小時的 `timeout`（D107），不帶的話 claude 會在 1800 秒沒回應時斷掉；人離開頁面，回合停掉，卡片當作拒絕。
- review 時補的（獨立的 reviewer 抓到，都修了）：`approve_permission` 原本不跳卡，被 item 帶偏的助理能替 agent 放行 shell，`always` 還改白名單；`import_settings` 原本只擋另外填的 secret，檔案裡寫出的值照收；讀過網頁的標記原本只活一個回合；`update_*` 原本在確認之後才讀版本，等卡片時別人存的會被蓋掉；回合剛結束才到的呼叫會掛著沒人能答。`update_roadmap_settings` 換 `categoriesIn` 也改成要確認。
  - 盤點時補上（作者 2026-12-25）：`list_epic_items`（roadmap 展開 epic，R3 就漏了）、`check_flow` 與 `get_flow_history`（Workflow 頁的檢查與歷史）、`check_agents` 與 `update_agent_plugins`（Agents 頁的檢查與重抓 plugin）、`fetch_repos`（Repositories 頁的立刻 fetch）、`list_choices`（tracker 與 runner 表單的下拉選項）。照腳本把 app.ts 的路由一支支對過，剩下沒有 tool 的只有登入、密碼、個人 token、助理自己的對話，以及只給頁面用的表單資料（tracker、store、agent 的 form 與 plugin 清單已經在 `get_*` 的回傳裡）。
  - 還留著的：`get_agents` 回的 claude-cli `mcpServers`、`settings` 這類 json 欄位不是表單上的 secret，裡面要是寫了 token，會照樣回到對話裡，跟 Agents 頁顯示的一樣（D106 的分類沒變）。
- 實測：`pnpm test` 1150 條過、6 條 skip。新的有：assistant 記讀過網頁、卡片的確認、別人不能回答、回合結束未答的當拒絕；走 `/mcp` 的整條路：讀過網頁後 `create_item` 跳卡、拒絕之後回錯，下一回合 `create_item` 不跳卡、`update_assistant` 跳卡、確認之後真的存進去；`update_flow` 存得進去、版本加一；`update_agents` 收到填了值的 API key 整個拒絕、留空才存。E2E（sqlite）：假的助理「上網」後建 sprint，對話框跳卡，Decline 之後回覆說被拒，Confirm 之後呼叫走到看板。
- 重新檢視：有人覺得卡片跳太多或太少時，調 `SETTINGS_WRITES` 與 `delete_` 的規則；助理的 agent 能限制 WebFetch 網域時，重看外洩那條。

## D214 Jira 看板沒開 backlog 時，souzu 幫忙在 Jira 打開，不自己記一份

- 背景：2026-12-25 作者看 Jira 的 demo 時問為什麼沒有 Backlog：KAN 的看板在 Jira 上把 Backlog 與 Sprints 都關了，D203 照 Jira 的設定不出 Backlog 頁。作者先問 souzu 能不能自己記一份 backlog、Jira 開了再同步過去，接著提「souzu 直接去把 Jira 的 backlog 功能打開更方便」。
- 查到的：team-managed 要先開 Backlog 才能開 Sprints；開 Sprints 時 Jira 把看板上所有卡丟進 backlog（Atlassian 文件）。`PUT /rest/agile/1.0/board/{id}/features` 可以切看板的功能。
- 實測（KAN，team-managed，board 2，2026-12-25，驗完都關回 DISABLED）：
  - feature 的名字是 `jsw.agility.backlog`，body 是 `{ boardId, feature, enabling }`，project admin 打回 200，沒遇到網路上回報開 Sprints 時的 500。
  - 打開時 backlog 是空的，12 張卡全部留在看板上。
  - 卡要用 `POST /backlog/{boardId}/issue` 收進 backlog（沒帶看板的那支回 204 但不動，D203 記過）。
  - backlog 裡有卡時把功能關掉，再打開時 backlog 是空的，卡回到看板。
- 決定：
  - TrackerPort 多選用的 `enableBacklog()`，jira-cloud 實作：找專案的第一個看板，打上面那支；Jira 回 401、403 時丟 `Forbidden`，訊息說要 project admin、可以請 Jira 管理員到看板的 Features 開；成功後把一分鐘的 sprint 快取丟掉，下一次讀就是看板加 backlog（D203）。
  - `listBoard` 在 tracker 有 `enableBacklog`、而 `sprints()` 是 undefined 時回 `backlogOff: true`。use case `enableBacklog` 只給 `admin`（改的是別人系統的 project 設定，跟 push status 一樣，D135），已經有 backlog 或 sprint 的拒絕。
  - 看板：admin 在 View 選單看到「Turn on the backlog…」，跳框說明會改整個 project、卡片留在看板上，按 Turn on 才打，成功後直接到 Backlog 頁。REST 是 `POST /api/boards/:board/backlog/enable`，使用者 MCP 是 `enable_backlog`，助理呼叫要人確認（D213）。
  - 只開 backlog，不開 sprint：Jira 開 sprint 會把看板上的卡全部丟進 backlog，要開由人到 Jira 開。
- 沒選的做法：souzu 在 Jira 看板沒開 backlog 時自己記一份（照本地 D202 的看不見的 `board` sprint），Jira 開了再搬過去、關了再搬回來。兩邊同步要處理切換的時機、搬移的批次與中途失敗，換到的只是「不用動 Jira 的設定」；直接開 Jira 的，souzu 什麼都不用多記。
- 測試：core 的 use case（admin 才能、已經有的拒絕、tracker 沒有的拒絕）；jira-cloud 假 Jira（打的 body、開完馬上讀到看板加 backlog、403 的訊息）與真的 KAN 契約測試（開了、卡都在看板上、`sprints()` 是 Board，最後照原本的狀態關回去）；server（`backlogOff`、開完變 `planning: backlog`、第二次被拒、沒有這個方法的 tracker 不出現）；E2E 的 jira project 只走到確認框按 Cancel：真的打開由契約測試做，E2E 其他 spec 同時在用 KAN，開了會影響它們。
- 還沒驗：沒有 project admin 的帳號實際回什麼（照 401、403 處理）；company-managed 的看板（D203 沒接它的 Kanban backlog）。
- 重新檢視：company-managed 的看板要接時；有人要在 souzu 開 Jira 的 sprint 時。

## D215 能共用就共用，差在流程才分開寫；搬動成本不算理由

- 背景：2026-12-25 大巡邏找到一批重複：四個 SQL store 的資料轉換一模一樣、GitHub 與 GitLab 的 client 只差網址與 header（502 的 bug 兩邊各修了一次）、ItemDetail 與 TaskDetail 的留言區、Tracker 與 Store 頁的「plugin 沒裝」提示、claude 與 codex 啟動 CLI 的流程。原本建議 plugin 那幾組先不動，理由是多開一個 package 的成本。
- 決定（作者 2026-12-25）：大方向是能共用就共用；但要共用得替每個呼叫端開一堆可以填的洞時，就不用那麼共用。判斷方法：差在值就收成一份、當參數傳；差在流程（開關、各自的 callback、共用碼裡的 `if (是 A)`）就分開寫；同一個 bug 要修第二次是該共用的訊號。有 AI 之後，搬動、改 import、多開 package 的成本很低，不算不共用的理由。原則寫進 CLAUDE.md 的「設計取向」。
- 套到這次：留言區（`CommentCard`）、「plugin 沒裝」提示（`PluginMissing`）、複製與等 engine 重開（`useCopy`、`engineAnswers`）、SQL 的資料轉換（新的公開 package `@souzu/store-rows`：`toRun`、`toSettings`、`toAccount`、`toApiToken`、`toComment`、`toAttachment`、`later`）、GitHub／GitLab 的 client 與翻頁（`@souzu/rest-client`）共用；留著的：`toWorkUnit`（sqlite、mssql 的 labels 要先 parse JSON，postgres、mysql 直接是陣列，差在流程）、mongodb 的轉換（欄位名都不同）、兩個 source 的錯誤訊息格式；claude／codex 的啟動流程差在參數、事件格式與 session，分開寫。跨 plugin 的放成公開 package，不放 core（D44 只要求內建 plugin 用公開的東西）。
- 重新檢視：共用的那份開始長出只給某一個呼叫端用的參數或分支時，把它拆回去。

## D216 status 照流程位置自動配色，全站顏色收成一份色盤

- 背景：十幾站的流程，Backlog 上的 status 標籤都是同一個灰框，看不出誰是誰；看板的欄位也只有誰在處理的小圖示。另外顏色有三份各自寫的清單：epic 與 roadmap tag 的 6 色（`epic.ts`）、roadmap phase 的長條（`Roadmap.vue`）與設定頁的色票（`RoadmapSettings.vue`），後兩份是同一組 8 色抄了兩次。
- 決定（作者 2026-12-25）：status 的顏色照它在流程裡的位置自動配，不開設定。web 新增 `palette.ts`，放 17 個 Tailwind 色系，每個色系有 soft（標籤）、deep（第二輪的標籤）、outline（框線標籤）、solid（長條、色票）四種；色系的排列讓相鄰的差很遠，照位置配色的東西不會兩個相鄰的撞色。前 17 站用 soft，之後同一組色系換 deep，共 34 種。Backlog、roadmap、卡片詳情（含 run 的 from／to）的 status 標籤用這個顏色；看板欄位不上色，欄位本身已經分開了（作者試用後拿掉原本的圓點）。epic、roadmap tag、phase 也從這份拿：epic 與 tag 從 6 色變 17 色（epic 撞色變少，現有 epic 的顏色會換），phase 可選的顏色仍以 core 的 `PHASE_COLOURS` 為準，web 不再抄一份。Backlog 與 History 的每一列在標題左邊加上 epic 標籤，長短不一的標題才不會把它推得忽左忽右。epic 標籤一律改成框線（outline），status 維持填色：兩顆都填色時放在白底的列上分不出誰是誰，status 是要一眼掃到的，填色留給它；看板卡片與詳情的 epic 也跟著換，各處長得一樣。roadmap 的 tag 旁邊沒有 status，維持填色。sprint 過期時，看板上方那條整條從 primary 換成 error 的色調，標籤也是 error：原本 warning（黃）的標籤疊在 primary 底上幾乎看不見，只把標籤換成紅色又跟靛藍底互相打架，整條一起換才是同一個色調。剩幾天改照日曆天算，不再用 24 小時切段：最後一天 23:59 結束的 sprint，隔天一整天原本會顯示「Ended today」，現在是「Ended yesterday」。
- 重新檢視：有人要讓某幾站同色（例如等人的都一個色）時，在 `Station` 加選填的 `color`，沒填的再照位置配。

## D217 每一站可以自己選顏色，新加的站先配一個沒人用的

- 背景：D216 讓 status 照它在流程裡的位置自動配色。作者試用後要能自己挑，例如讓幾站看起來是一組；但新加一站時不想每次都自己挑。
- 決定（作者 2026-12-25）：站多一個 `colour`，只收 core 的 `STATION_COLOURS`（17 個 Tailwind 色系的名字，相鄰的差很遠）。設定頁每站的 Colour 欄有一顆色票，放在 Name、ID 那一排的最後（沒接 tracker 時剛好補上 Tracker status 空出來的那格）（跟 roadmap 的 phase 類型共用 `ColourPicker.vue`）；按「Add a status」或從 tracker 補站時，先配一個還沒有站用的（`freeColour`），17 色都用完就拿用得最少的。存進 store 的流程沒寫 `colour` 的站（這個欄位出現以前存的、MCP 沒帶的），讀進來時照順序補沒人用的（`stationColours`），server 解析與設定頁讀草稿用同一個函式，看到的顏色一樣；存檔後就寫進去。`Station.colour` 是必填，看板的欄位帶著它，web 不再照位置算，也拿掉 D216 那層「第二輪換深一階」。推翻 D216 裡「照位置自動配、不開設定」的部分，其他照舊。
- 重新檢視：有人要的顏色超出這 17 個，或要自訂色碼時。

## D218 本地看板的指派：指派給 souzu 帳號，存 store，只標記誰負責

- 背景：2026-12-28 作者看到別人登入的本地看板，卡片上沒有地方選人。D133 只做了 Jira，本地的 tracker 沒有人可以指派，下拉整個不出現；plan.md 把「sqlite 模式的指派與使用者系統」列在還沒決定。D89 之後 souzu 自己有帳號，人從那裡來就好。
- 決定：
  - tracker 沒有 `assign` 的，core 包 `withLocalAssignees`，照 D207 的 epic 那樣存 store（`item_assignee`），五個資料庫的 tracker 與第三方 tracker 都不用改。
  - 可以指派的人是看得到這個版子（D155）、沒停用的帳號，`admin` 一律在內。之後停用或看不到版子的人，卡片上照樣顯示他的名字，只是不能再指派給他；帳號刪掉的，卡片當成沒人。
  - 只標記誰負責。engine 照樣接每個人的卡，跑到一半改指派也不停 Run。
  - 沒開登入、沒有帳號時，沒有人可以選，畫面跟以前一樣不出現下拉。
  - 接 GitHub、GitLab issue 的版子不包，照 D158 指派在那邊改。
- 沒選的：寫進各 tracker 的 `work_unit.assignee` 欄位，要改五個 plugin，而且 tracker 不認得 souzu 的帳號，名字與版子權限還是得由 core 查；本地也能設定 engine 只接某個人的卡，本地看板通常一個 engine 大家一起用，還沒有人要。
- 重新檢視：有人要本地的 engine 只接某個人的卡時；task 也要各自指派時；接 issue 的版子要從 souzu 改指派時。

## D219 記下 item 進到每一站的時間，每站可以設幾個工作天後標記

- 背景：2026-12-28 作者拿同事做的看板比功能，挑了四項先做：status 的時間、篩選、停留天數、roadmap 的完成數。souzu 原本只有留言裡一行「Moved A → B」，沒辦法直接拿來算。這份資料補不回來，所以排第一。
- 決定：
  - store 多 `status_change`，一次進站一筆（`ref`、站、時間）。只記 item，不記 task。不能人工改時間，改得動，之後的統計就不能信。（D223 推翻：可以改時間；D222：一分鐘內移回去的不留）
  - 經過 souzu 的移動由最外層的 `withStatusHistory` 記。人直接在 Jira 移的由 engine 每輪補（`observeStatuses`）。清單會落後寫入（D54），所以清單只當暗示，`get` 確認過才寫。時間用 Jira 的 changelog，不是看到的那一刻。
  - 紀錄開始前就在的卡：Jira 用 changelog 最後一次換 status 的時間；本地的 tracker 沒有這個時間，從 souzu 第一次看到它開始算。更早的歷史不回補。
  - 站多選填的 `staleAfterDays`。停滿這麼多個工作天就標在卡片上，扣週末與 roadmap 設定的假日。每站各自設，因為站是人自己定的；沒寫死 In Progress，等人處理的站更容易卡住。預設流程在 In Progress 與四個等人的站設 3 天，已經存過的流程不會自動多出來，要自己填。
  - 天數由 server 算，看板與使用者 MCP 看到的一樣。一天從哪裡切照 engine 的時區，container 預設是 UTC，要對台灣時間就設 `TZ=Asia/Taipei`。
  - 詳情頁多一段 Time in status，列每一站總共待多久，用實際經過的時間，不扣假日。蝸牛在卡片右上角，詳情頁在標題列的 status 後面，兩邊同一顆、同一個數字；不放在 Time in status 那行，工作天跟實際經過的時間並排會讓人以為有一個算錯。
- 代價：engine 每輪對 tracker 多一次列 item（Jira 是一次搜尋，有 status 沒對到站時再一次），排在派完 agent 之後，不讓 agent 等；第一次看到的卡每張多一兩次讀取，一輪最多 20 張。
- 重新檢視：做統計頁時（平均停留、每週完成數）；有人覺得 hold 住的卡不該算時；Jira 上每輪多的那次搜尋撞到 rate limit 時。

## D220 看板篩選在瀏覽器做，epic 的 tag 與 category 另外讀

- 決定：看板上方一排搜尋框與 Epic、Category、Tag 選單。同一格選多個是任一個就算，不同格要同時符合。篩選只影響畫面上列哪些卡，移卡、通知、清 Done 都照整個看板算，欄位數字顯示「1 of 7」。重新整理就清掉，不記在瀏覽器，免得忘了開著以為卡不見。
- 在瀏覽器篩，打字馬上有反應；送回 server 的話，接 Jira 每個字都是一次搜尋。判斷寫在 core 的 `passesFilter`，看板與使用者 MCP 的 `list_board` 用同一份。Backlog、History 的搜尋也換成同一個 `mentions`。
- epic 的 tag 與 category 走 `GET /api/boards/<id>/epics`，進看板與從別頁切回看板時讀一次，不放進每 5 秒讀一次的看板：Jira 的在 epic 的 label 上，要多打一次 Jira。跟 `readRoadmap` 不同，它只讀，不同步也不寫回。
- 選人的下拉照舊由 server 篩（D144）。
- 重新檢視：看板大到瀏覽器篩會卡時；有人要把篩選跟著網址分享時。

## D221 Roadmap 的完成數要算到關掉的 sprint 裡

- 決定：epic 與 category 旁邊顯示「完成／全部」。TrackerPort 多選用的 `itemsUnder(epics, statuses)`，列出這些 epic 底下所有的 item，不管在哪個 sprint。本地由 `withLocalEpics` 提供，Jira 是一次 `parent in (…)` 的搜尋。
- 理由：展開 epic 原本列的是看板加 backlog，做完、sprint 又關掉的卡不在裡面，拿它數的話，完成數會在關 sprint 那天變少。展開的清單也改用同一份，兩邊對得起來，所以現在也會列出關掉的 sprint 裡的卡。
- 封存的卡不算，跟其他頁一樣。流程沒有設完成的站時不顯示。
- 跟 roadmap 分開讀（`GET /api/boards/<id>/roadmap/progress`），畫面不等它，讀不到就不顯示。
- 重新檢視：封存做完的卡讓數字變少，有人覺得怪時。

## D222 看板的 Undo，一分鐘內移回去的不留紀錄

- 背景：2026-12-28 作者要看板跟 Roadmap（D209）一樣能復原。拖錯再拖回來，留言多兩行、停留時間也從頭算，記的都是沒發生過的事。
- 決定：
  - 看板上 Cmd/Ctrl+Z 還原、加 Shift 重做，沒有按鈕，管移動、排序、指派（詳情頁改的也算）。步驟只存在這一頁，重新整理就沒了，跟 Roadmap 共用 `packages/web/src/undo.ts`。還原會放回原本那一格的位置。卡片已經不在當時那一站就不動，跳提示。
  - 一分鐘內把卡移回上一站，`moveItem` 把去跟回都當沒發生：刪掉去程那行留言，`status_change` 退回離開之前，停留時間接著算。拖回去、Undo、使用者 MCP 的 `move_item` 都一樣，所以判斷放在 use case，不放在畫面。
  - 只收人自己移的。去程那行要跟人移動寫的一字不差（engine 移的會寫原因），而且那之後沒有 Run 在這張 item 上開始過、現在也沒有在跑的；有的話，那些 Run 做過的事要對得上是誰把卡放過去的，照常留紀錄。
  - 不進 Undo 的：刪除、留言、封存（它自己的 toast 有 Undo），還有會關 issue 的移動，留在 issue 上的話收不回來。
- 代價：每次移卡多讀一次 `status_change`；只有真的像移回去的才讀留言。Jira 自己的 changelog 照樣有那兩筆，souzu 動不了。
- 重新檢視：有人不知道有這個快捷鍵，要按鈕時；一分鐘太短或太長時。

## D223 可以改 item 進到每一站的時間

- 背景：2026-12-28 作者要。工作常常比拖卡早開始，照拖的那一刻算，停留天數與之後的統計都會偏短；本地的卡在開始記錄之前的時間也補不回來。
- 決定：`correctStatusTimes` 只改時間，不改經過哪些站、也不改順序。不能早於前一筆、晚於後一筆，也不能是未來。每筆用「站加上現在記的時間」指認，讀完之後被改過就擋下來。改了留一行「Corrected when it entered …」，看得出不是拖卡當下記的。權限跟移卡一樣是 `member`。詳情頁的 Time in status 旁有鉛筆，使用者 MCP 是 `correct_status_times`。
- 推翻：D219 的「不能人工改時間」。當時怕統計不能信，但拖得晚的時間本來就是錯的，留一行紀錄比擋著不給改有用。
- store 的 `clearStatusHistory` 換成 `setStatusHistory`，整份換掉，要嘛全部成功要嘛都不動。D222 的退回、刪卡也用它。
- 重新檢視：做統計頁時，要不要標出哪些數字被改過。

## D224 接上 tracker 時照名字對 status，沒對到的不擋看卡

- 背景：2026-12-28 作者的同事把 Jira 接上 souzu，卡片全部落在 To Do，助理查不到 status 的 id，她得自己開 Jira 的 API 複製 JSON。原因是流程沒寫 key 的站拿站的 id 當 key，Jira 沒有這種 key，整塊看板都算沒對到；`get_flow` 也沒把 tracker 的 status 清單給助理，違反「看板讀得到的，使用者 MCP 都要讀得到」。
- 決定：
  - 換 tracker 或換 project 存檔後，還沒對到的站與 task status 照名字對（`matchStatuses`：不分大小寫與標點，比站的名字與 id），存成流程的新版本，歷史看得到、可以還原。Jira 的中文站用 `untranslatedName` 比，2026-12-28 在四個 project 上看過，預設的四個 status 都有英文原名。同名的有兩個時取 Jira 看板上排前面的。
  - 沒有同名的留著不猜。這時 engine 照舊不開工（D91），所以只想看卡的人不用再設定，提醒改成說明「只看卡可以放著」。
  - 全部都對到時先暫停 engine。以前接上去一定有沒對到的站，等於有一道擋；自動對完那道擋就沒了，agent 會去接大家正在做的卡。暫停是整台的，其他版子也會停。
  - Workflow 頁多「Match the rest for me」：先照名字，沒有的跟流程裡前一站共用（D104）。只改草稿，存檔前提醒 agent 會開始接哪幾欄。
  - `get_flow` 回 `trackerStatuses` 與 `unmatched`，`update_flow`、`update_tracker` 回 `unmatched`。助理的預設 prompt 加上：先問只看卡還是要 agent 做、講短一點、查得到的自己查、存完要看結果再說好了。改過 prompt 的人不會拿到這幾段。
  - 給人看的警告改成先講影響、再講怎麼做、能不能不理。
- 沒選的：存檔前列出哪些卡會換欄。對應被改掉的站上還有卡時，存檔本來就會擋並列出來；她遇到的是這道檢查被 D152 的交集繞過，見 D225。
- 重新檢視：有人用的名字常常差一點點對不到時；暫停整台影響到別的版子時。

## D225 item 類型用不同的 workflow：status 全部列出，走不完規則的 item agent 不碰

- 背景：同一次回報。D152 只列每種類型都有的 status，其他的當成 tracker 沒有。結果是一直警告、engine 不開工，而且 `strandedUnits` 把那些站當成空的，站上有卡也能改掉對應，卡片就掉到 To Do。
- 決定：
  - Jira 的 `listStatuses` 改列聯集，`missingOn` 寫哪些類型沒有。status 在 Jira 的一個 project 裡是共用的，不同 workflow 用到同一個 status 時 id 一樣，所以一站一個 key 還是夠用。
  - `WorkUnit` 多選填的 `lacks`：這張卡的類型到不了流程的哪些站。規則的 `claim` 或任何一個去處在裡面，engine 就不派 agent（`canRun`），不然 agent 做完卡片搬不過去，錯誤還會讓那一輪 poll 停在半路。`doctor` 說明是哪種類型、少了什麼。
  - 人拖進到不了的站會被擋，訊息寫類型與 status 的名字，不寫 id。
- 代價：勾超過一種類型時，讀卡要知道各類型的 status，跟 `layout()` 共用同一份、讀卡用最多五分鐘前的，啟動時不多打。
- 重新檢視：有人要每種類型各自一套規則時；push 要支援好幾套 workflow 時。

## D226 看板有卡也能改 item 的類型

- 決定：表單欄位多 `scopes`：決定 tracker 上哪些 item 在看板上。只有這種欄位變了時不用清空看板，用新的設定讀一次，原本在看板上的卡都還在就存；少了就擋，列出是哪幾張。Jira 的 `issueTypes.items` 標這個。
- 理由：多勾一種類型不會讓任何卡消失，卻要重建看板、重填 token。
- 限制：只看看板上的卡，接 Jira 而且有 sprint 時，backlog 裡的不檢查。

## D227 `viewer`：只能看的權限等級

- 背景：2026-12-28 作者要讓沒有編輯權限的人進來看。原本最低的 `member` 可以移卡、刪卡。
- 決定：
  - `Access` 多 `viewer`。整台一個等級，不分版子，跟其他等級一樣（D89）；看得到哪些版子照舊由 Boards 頁決定。
  - 擋在 server 的入口：不是 GET 的一律 403，只留登出、改自己的密碼、管自己的 token。以後新加的寫入預設就擋住。使用者 MCP 不註冊會改東西的 tool。看板助理也關掉，它會花錢跑 agent。
  - core 原本用「是 `member` 就擋」判斷，多一個等級就會放行。改成 `plansWork`（`admin` 或 `maintainer`）正面判斷，新等級預設什麼都沒有。
  - 畫面上會失敗的按鈕都不顯示，標題列寫 View only。開關只有一個（`packages/web/src/viewer.ts`）。
- 代價：SQLite 改不了 CHECK，migration 新增一欄再改名，不重建表，`session` 與 `api_token` 的外鍵才不會斷。
- 重新檢視：有人要在某個版子能改、在另一個版子只能看時。

## D228 卡片的到期日，Jira 用自己的，本地的存 store

- 決定：TrackerPort 多選填的 `setDueDate`，`WorkUnit` 多 `dueDate`（只有日期）。Jira 讀寫 issue 的 `duedate`；沒有這個方法的 tracker 由 core 包 `withLocalDueDates` 存 store（`item_due`），跟指派同一招（D218），兩個共用 `decoratedItems`。使用者 MCP 是 `set_due_date`。
- 詳情頁的標題列只留 ref、status 與蝸牛；epic、負責人、到期日排在右欄最上面，手機上在描述下面（作者 2026-12-28 試用後覺得標題列太擠）。選日期一律用 Nuxt UI 的月曆：一天的是 `DayPicker.vue`，選了就算數，沒有存檔鈕；起訖的照舊是 `SprintDates.vue`。
- 過了那天、不在完成的站才標紅，「今天」照看的人的時區。改日期留一行紀錄。GitHub、GitLab 的版子也存 souzu，不寫回 issue。（D233 改：GitLab 寫回 issue 自己的到期日）
- 重新檢視：要照到期日排序或篩選時；GitLab issue 自己的 due date 要同步時。

## D229 匯入 Jira 匯出的 CSV，卡號照舊

- 背景：2026-12-28 作者要把 Jira 的卡搬進本地看板。先從 KAN 匯出真的檔案看格式，內容與限制照它寫，去掉名字後留在 `packages/core/src/testing/jira-export.ts` 當測試資料。
- 查到的（Jira Cloud，2026-12-28）：
  - 欄位名、狀態、類型、日期的月份都用匯出者帳號的語言，`Accept-Language` 沒有用。日期像 `31/十二月/26 12:00 上午`。
  - 有好幾個值的欄位（label、留言）是好幾個同名的欄。留言是 `時間;帳號 id;內容`，名字要從受託人、回報者等欄位對回來。
  - 描述與留言是 Jira 的 wiki markup，不是 markdown，也不是 API 的 ADF。
  - 沒有欄位說哪種類型是 epic。有「父系索引鍵」與「狀態類別」。
- 決定：
  - 只收 CSV，認得繁體中文（照真的檔案）與英文（照 Jira 的欄位名，還沒拿英文帳號匯出的檔案對過）。
  - 先出計畫再匯：類型先看名字，認不出來看父子關係；狀態先比站的名字，再看狀態類別。猜的都讓人改。畫面與使用者 MCP 的 `import_jira` 同一組 use case。
  - 卡號照用（作者選的）。`NewItem`、`NewTask` 多選填的 `ref`，tracker 用 `takesRefs` 表示收得下，五個資料庫的都收。跟版子自己的前綴一樣的不收，不然會撞到之後自己編的號。
  - 已經在版子上的卡號跳過，所以同一份檔案可以再匯；一張卡失敗不影響其他張，最後列出來。
  - 有卡落在規則會接的站時先暫停 engine，理由同 D224。Jira 上進行中的 sub-task 變成 `manual`，那是人在做的。
  - 接 Jira 的版子不給匯，卡已經在那裡。
- 不帶過來的：附件（檔案裡沒有）、sprint、優先順序、epic 自己的描述與日期（souzu 的 epic 只有名字）。
- 重新檢視：有人的 Jira 是別的語言時；一次匯幾千張太慢時。

## D230 開發方向：外部的盡量雙向同步，本機的能補就補，畫面元件統一

- 背景：2026-12-28 作者整理這陣子做功能的想法，要寫進 repo 讓之後照著做。
- 決定：三條寫在 CLAUDE.md 的「設計取向」。接外部服務時，對方原生有的功能盡量雙向同步；本機看板盡量有一樣的，補起來麻煩或本來就沒有的可以不做；同一種操作用同一個元件。
- 照這三條掃過一輪現有的功能，補的在 D232、D233。畫面收掉的：六份一樣的 markdown 編輯器收成 `MarkdownEditor.vue`；「加一列」一律是灰色小顆的加號按鈕，「拿掉一列」一律是灰色垃圾桶，紅色只留給確認刪除那一下；Cancel 都是同一種樣式；`title` 換成 Nuxt UI 的提示。roadmap 的長條留著瀏覽器的 `title`，因為拖曳時它不會跳出來擋。
- 還留著的落差：issue 的內文在卡片上只能看，留言不寫到 issue（D158，作者要由人決定什麼上 issue）；GitLab 的 epic 要付費版（D207）；issue 的 label 沒有帶進來。
- 重新檢視：有人要在 souzu 改 issue 內文時。

## D231 統計頁：卡在哪、多久做完、agent 一次過的比例

- 背景：2026-12-28 作者要統計頁，看過樣品後定版。參考了 Jira 的 Control Chart 與 Linear 的 Insights；它們一張卡一個點，一週才做完幾張的版子點太稀，所以改成直接列出停最久的卡。
- 決定：
  - 每個版子一頁（`?view=statistics`），`GET /api/boards/<id>/statistics`，使用者 MCP 是 `get_statistics`，同一個 use case `readStatistics`；算法在 `domain/statistics.ts`。只看最近 8 週，一週從星期一開始，照 engine 的時區。
  - 數字算整個版子，不出每個人的，那會變成考績表。
  - 時間取中位數，扣週末與 roadmap 的假日。一天是 24 小時，不是上班時數。
  - 每週完成數看最後一次進完成的站，之後又被打開的不算。本地的卡如果第一筆紀錄就在完成的站，不知道哪天做完的，不算；有 `lastStatusChange` 的 tracker（Jira）知道，照算。
  - 每站停多久不列第一站，那裡是排隊，不是卡住。「多久做完」從離開第一站算起。第一筆紀錄不在第一站的卡不知道哪時開工，不算。
  - 「一次過」是一張卡在一條規則只跑過一個 Run，沒失敗、沒停下來問、沒被退回來。人停掉的 Run 不算。
  - store 多兩個讀取：`everyStatusHistory`、`runsSince`，不用 migration。
- 沒做：agent 花多少 token，`run` 沒有記。
- 重新檢視：版子大到整份 `status_change` 讀起來慢時；要記 token 時；要不要標出時間被人改過的卡（D223）。

## D232 描述以外的文字欄位可以改，本機的看板可以開 Acceptance criteria

- 背景：2026-12-28 作者問 Jira 的 AC 能不能兩邊同步、本機能不能也有。D153 只讀不寫。
- 決定：
  - `sections` 多選填的 `id`：有的可以改、空的也給，畫面上有 Add；沒有的（issue 的內文與留言）只能看。`ItemPatch` 多 `sections`，用 id 指。跟標題、描述同一次存檔、同一個 `version` 檢查，所以這些欄位也算進 `version`。
  - Jira：`paragraphFields` 選的欄位寫回 issue，圖片跟描述走同一套。issue type 沒有那個欄位時 Jira 不回它，就不出現。欄位不在畫面上時 Jira 會拒絕，錯誤訊息說是哪一欄。
  - 本機與接 source 的版子：Tracker 頁的 Acceptance criteria 開關（`acceptanceCriteria`），預設關。開了由 core 包 `withLocalCriteria`，存 store 的 `item_criteria`。關掉不刪內容。只給 item，task 寫在自己的內文就好。
  - 匯入 Jira 的 CSV 時，版子有開就把驗收條件放進那一欄，沒開照舊接在描述下面。
  - agent 讀到的 item 不帶空的那幾段。
- 理由：AI 做完要有東西可以對，跟描述分開比較不會漏。Jira 能改、本機也有，兩邊畫面同一塊，後台只多一層包裝與一張表。
- 沒做：把本機的卡推到 Jira。要處理開卡、對卡號與 status、兩邊都改過聽誰的，另外談。
- 真的 Jira 上實測（KAN，2026-12-28）：空的欄位讀到空字串，寫入、貼圖、清空都對，拿舊的 `version` 改會被擋。
- 重新檢視：本機要不只一欄、要自己取名字時。

## D233 卡片上改的指派、標題、到期日寫回 GitHub 與 GitLab，Jira 的 epic 可以在 souzu 建

- 背景：照 D230 掃出來的落差。接 GitHub、GitLab 的看板選得到負責人，選了卻報錯；GitLab 的 issue 有到期日，souzu 另外存一份；標題兩邊各改各的；Jira 的 epic 只能在 Jira 建。
- 決定：
  - `SourcePort` 多選用的 `assign`、`setDueDate`，`retitle` 不再綁著 epic。改動先寫 issue 再寫 souzu，寫失敗兩邊都不動（跟 D207 一樣）。
  - 一張 issue 可以指派給好幾個人：在卡片上換人，換掉的是卡片顯示的那個，其他人留著。GitLab 免費版只收一個人，照它回的存。
  - 標題與到期日以 issue 為準，每輪同步跟著改。清單會落後（D54），所以對不上時先 `get` 讀 issue 本身。升級之後第一輪，之前在卡片上改過的標題會變回 issue 的標題。
  - 看板上自己建的卡沒有 issue，指派記在 store 的 `item_assignee`，可以選的人是 source 的人。
  - GitHub 的 issue 沒有到期日，照舊存 souzu。
  - jira-cloud 實作 `createEpic`、`renameEpic`、`deleteEpic`，畫面與使用者 MCP 不用改就有了。搜尋會落後，所以一分鐘內動過的 epic 直接讀 issue。
- 重新檢視：要在 souzu 改 issue 的內文或帶進 label 時。

## D234 沒有 sprint 在跑時看板顯示下一個，開始就是今天到那週五

- 背景：2026-12-28 作者的卡都排進下一個 sprint 了，看板卻是空的，上面只有一個按鈕叫人去開 backlog。Backlog 跟 History 的卡也點不開，只能拖。
- 決定：
  - 沒有 sprint 在跑時，`listBoard` 改列下一個排好的（`upcoming`，照開始日最早的），看板上方那條是虛線，標 Not started，管理的人可以直接按 Start sprint。沒有排下一個才是空的。
  - 只有看板這樣讀。`TrackerPort.list` 照舊是空的，所以 engine 不會認領，統計頁也不算。這時新增的卡進這個 sprint。卡片上不顯示 task 完成幾個：Jira 要一張一張讀，不值得。
  - 開始的日期預設是今天到最後一週的星期五，遇到 roadmap 的假日往前挪到工作天，不看原本排的日期（作者定的）。星期五、週末開始的從下一週算。視窗留著，日期可以改。使用者 MCP 的 `start_sprint` 不給日期時一樣。
  - 新 sprint 預設的日期、Tracker 頁打開 sprint 時的第一個 sprint 也照同一條規則，算在 `domain/sprint.ts`。
  - `plan` 與 `sprintItems` 也經過 `withSharedStatuses`、`withUnkeyedItems`。原本沒有，共用 Jira status 的卡會落在第一站，沒對到站的卡會不見。
  - Backlog 與 History 的列點了開卡片，整列都能點（`RowTitle.vue`）。封存的卡不開，要先還原。
- 推翻：D201 沒有 sprint 在跑就顯示空的看板；D202 開始時預設 sprint 自己排的日期。
- 重新檢視：有團隊的 sprint 不在星期五結束時。

## D235 統計照 sprint 看：排了什麼、後來加什麼、做完什麼

- 背景：2026-12-28 作者看了 D231 的統計頁，覺得該用 sprint 分析，不是用週。照週看只知道做完幾張，看不出排得下多少、是不是一直有人插隊。
- 決定：
  - 跑 sprint 的版子，統計頁上面是一個 sprint（預設進行中的），下面是最近 8 個 sprint 的走勢。不跑 sprint 的版子照舊用週。`readStatistics` 有 `sprints` 就是前者，單一 sprint 是 `readSprintStatistics`，算法在 `domain/sprint-report.ts`。
  - 一張卡怎麼來：開始那一刻在裡面是 planned，之後進來是 added。怎麼結束：結束時還在裡面的分 done 與 unfinished，結束前拿掉的是 removed；開始後才進來、又拿掉的不算。
  - 結束 sprint 會先把沒做完的搬走再關（D201），所以結束前一分鐘內離開的算 unfinished，不算 removed。
  - 「拖最久的」在單一 sprint 直接列卡，只算 sprint 進行中的時間。中位數留在跨 sprint 那層，一個 sprint 十幾張，一張就能帶歪。
  - 圖上 added 疊在 planned 上面。done 兩種都算，只跟 planned 比的話，剩卡的 sprint 會看起來剛好做完。
  - 拿掉 Under way 與 Waiting for a person，看板上本來就看得到。
  - 帶過來的卡標「5th sprint」不標「Carried over 4×」，後來加的叫 Added mid-sprint（作者 2026-12-28 看不懂原本的字）。滑過去看得到前幾個沒做完、哪一天加的。
- 怎麼知道卡進出過哪些 sprint：
  - 本地的 tracker：原本只存卡現在在哪個 sprint，帶走就查不到。store 多 `sprint_move`，跟 `sprint_item` 在同一個交易寫；`sprint` 多 `started_at`，因為 `start_date` 只到天。升級時沒關掉的 sprint 裡的卡當作一直都在；升級前關掉的 sprint 沒有紀錄，不列。
  - Jira：讀 Sprint 欄位的 changelog，以前關掉的也算得出來。開始的時刻 API 不給，所以開始那天之內進來的都算 planned。直接建在 sprint 裡的 issue 沒有 changelog，從建立的時間算。
  - Jira 的 `sprint in (…)` 找不到關掉之前就離開的 issue，souzu 帶走的全是這種。所以連第一個 sprint 開始之後改過的 issue 一起讀 changelog 再挑（2026-12-28 在 SPT 上實測到）。
- 做沒做完看結束那一刻的 status 紀錄（D219）。沒有紀錄的卡，現在在完成那站就算在最後待的那個 sprint。
- 點數用卡片現在的估點，不記開始時是幾點。
- 沒做：燃盡圖，一週的 sprint 只有五個點；每個人的數字（D231）。
- 代價：Jira 上打開統計頁，要讀那段時間改過的每張 issue 的 changelog，一次請求 1000 張。
- 推翻：D231 的 Under way 與 Waiting for a person。
- 重新檢視：Jira 上一段時間改過的 issue 多到開頁很慢時；有人中途改估點、要跟開始時比的時候。

## D236 卡片可以估點，存的是點數，怎麼叫由版子決定

- 背景：2026-12-28 作者要估點，看板、卡片、統計都看得到，Jira 要串接；並且要兼容不同的估法（1 2 3 5 8、尺寸）。
- 決定：
  - `WorkUnit` 多 `estimate`，一律是點數（0 到 1000，可以有小數）。版子的 `estimates` 設定只決定選單有哪些、每個點數叫什麼：`points`（1、2、3、5、8、13，預設）、`sizes`（XS=1、S=2、M=3、L=5、XL=8）、自己填的一串、`off`。對不到名字的點數就顯示數字。
  - 存點數不存名字：加總與 Jira 都要數字，換量尺也不用重估。
  - 設定在 Planning 頁（D237）。算法在 `domain/estimate.ts`。
  - TrackerPort 多選填的 `setEstimate` 與 `estimates`（這個版子現在給不給估）。沒有的 tracker 由 core 包 `withLocalEstimates`，存 store 的 `item_estimate`，跟到期日同一招（D228）。
  - Jira：用看板設定裡 `estimation` 的那個欄位，每個看板可能不同。用 `PUT /rest/agile/1.0/issue/{key}/estimation?boardId=` 寫，欄位不在畫面上也寫得進去。看板沒開估點、或估的是時數，就不顯示。看板設定跟讀欄位那次共用，開站時不多打一支。
  - 匯入 Jira 的 CSV（D229）時，`Story points` 或 `Story point estimate` 欄帶成估點，不當成一般的自訂欄位。
  - 畫面：看板的卡片右下角一顆圓的數字，在負責人旁邊，不放 icon，跟方框的日期、停留天數分得開；詳情頁右欄可以選，Backlog 每一列也可以直接選（還沒估的是虛線空圓圈），每段旁邊有點數總和。使用者 MCP 是 `set_estimate`，點數或名字都收。
- 沒做：GitLab issue 的 weight，要付費方案才有；GitHub 的 issue 沒有這種欄位。兩者的估點都存 souzu。task 不估。
- 真的 Jira 上實測（2026-12-28）：SPT（看板開了估點）寫入、小數、清空都對；KAN（沒開）回沒有。
- 重新檢視：有團隊用 GitLab 付費方案時；要照估點篩選或排序時。

## D237 sprint、估點、驗收條件搬到 Planning 頁，驗收條件放在描述上面

- 背景：2026-12-28 作者試用時指出，sprint 這些不該在 Tracker 頁，Import from Jira 與 Assistant 不該跟 Workflow 同一組，卡片上的驗收條件看不出跟描述是兩段。
- 決定：
  - 多一頁 Planning（`GET`／`PUT /api/boards/<id>/planning`，使用者 MCP 是 `get_planning`、`update_planning`），放 `sprintWeeks`、`estimates`、`acceptanceCriteria`。Tracker 頁只管卡片存在哪。
  - 兩頁照舊存在同一份 `tracker` 設定，因為開 tracker 時兩邊都要。存 Tracker 頁不動 planning；換到別的 plugin 時只留 `estimates`，新的 tracker 可能自己有 sprint 與文字欄位。`savePlanning` 只改有給的。
  - 齒輪選單：Work 是 Workflow、Planning、Repositories；多一組 AI 放 Agents、Assistant；Import from Jira 移到 Data。
  - 卡片上可以改的文字欄位（本機的驗收條件、Jira 的 `paragraphFields`）排在描述上面，自己一個框，描述有自己的標題；編輯時順序一樣。只能看的（issue 的內文與留言）留在描述下面。task 的詳情也一樣。編輯器的 Body 改叫 Description，跟看的時候一致。
- 推翻：D201、D232、D236 把這些放在 Tracker 頁；D153、D232 排在描述下面。
- 重新檢視：Planning 頁的設定多到要分段時。

## D238 改到畫面就要連手機一起驗

- 背景：2026-12-28 作者提醒 RWD 每次都要確認。當下掃一遍就抓到：手機上 Backlog 的卡掛了長的 epic 時，標題整個被擠掉，估點超出那一列。原本檢查「有沒有超出視窗」抓不到，因為那一塊自己變成可以左右捲。
- 決定：
  - 規則寫在 CLAUDE.md。多一條 E2E（`phone.spec.ts`）在 360 寬開每一頁與常用的對話框：沒有東西超出視窗，除了 `.scrollbar-always`（看板的欄、Roadmap）沒有東西可以左右捲。
  - 清單的每一列在手機上固定兩行，不看內容決定要不要換行：卡號、epic 或標籤與按鈕在上，標題在下。Backlog、History、統計頁都一樣，前兩頁靠 `RowTitle` 與 `RowEpic` 排。原本卡號與標題同一行、其他放不下才換行，結果同一份清單有的高有的矮，epic 一下在右上一下在左下（2026-12-29 作者指出後改）。
  - Sprint 的標題列在手機上也固定：名稱、狀態標籤與按鈕一行，日期一行，目標一行。
  - 看板卡片的標籤放不下時換行，不拆卡號。
  - Roadmap 在手機上以看為主：名稱那一欄從 16rem 縮到 8.5rem，只留箭頭與名稱，打開時捲到今天。手指滑過色塊是捲動，不是拖 phase，因為色塊幾乎佔滿時間軸，誤拖會一路寫到 Jira。點一下仍然可以選起來，用工具列改。
- 重新檢視：要支援比 360 更窄的螢幕時。

## D239 統計頁可以匯出：一張卡一列、一個 sprint 一列，不做 HTML

- 背景：2026-12-29 作者問統計要不要能匯出。會用到的時候是 retro 或跟 PO 講進度時把卡貼進試算表，以及自己拉長線看。
- 決定：
  - 統計頁右上角 Export，跟 Roadmap 同一顆（`ExportMenu.vue`）。有跑 sprint 的版子有兩份：選到的那個 sprint 一張卡一列、最近 8 個 sprint 一個一列；沒跑 sprint 的一份，一週一列。每份都能 Download CSV 或 Copy as table。
  - 欄位與頁面上算的一致。沒有估點的版子不出現點數欄。每張卡那列都帶 sprint 名稱，好幾個 sprint 貼在一起也分得開。
  - 跟 D210 一樣在瀏覽器裡用已經讀到的資料產生，不加端點；使用者 MCP 的 `get_statistics` 已經給得出同樣的數字。
  - 不做 HTML：統計多半開會看一眼，截圖就夠。
  - 瀏覽器在 http（不是 localhost）下不給複製，這時提示改用下載 CSV，Roadmap 也一樣。
- 重新檢視：要定期寄報表，或要匯出超過 8 個 sprint 時。

## D240 使用者文件的截圖用腳本產生，中英共用一套

- 背景：2026-12-30 作者要把使用者文件缺的補齊，需要圖的地方開本機放假資料擷圖。畫面常改，手動截的圖很快就跟現況對不上。
- 決定：
  - `packages/web/screenshots/take.ts` 自己起一台 engine（資料在暫存資料夾、port 8798），用 REST 建好假資料，拍完就刪掉。指令是 `pnpm docs:screenshots`，要先 `pnpm build`。
  - 卡片的狀態、留言、Run 都由一個示範用的 runner（`agent.mjs`）照 `story.ts` 的劇本跑出來，不直接寫資料庫，所以圖上看到的都是產品真的會有的樣子。不用 `fake-runner`，因為它寫的字是給測試看的。
  - engine 用 `node --import` 載入 `clock.mjs` 把時鐘往回撥，走完 8 個 sprint，統計頁才有東西。「現在」固定在 2026-12-09，重拍時日期不會變。
  - 接 Jira 的 Tracker 頁不打真的 Jira，下拉選單的內容由瀏覽器端攔下來給。
  - 看板的字只有英文，所以中英文件用同一套圖，alt 各寫各的。只拍淺色。存成 WebP，20 張約 1.8 MB。
  - 內文的圖會縮到跟文字一樣寬，點下去在新分頁開原圖，不裝放大圖片的套件。
- 重新檢視：看板有多國語言時，或圖多到 repo 變得太大時。

## D241 問「還有沒有卡」時看全部的卡，不是看板上的

- 背景：2026-12-30 掃 bug 時發現，拿掉一站與匯入設定換 tracker 都用 `LiveTracker.port` 檢查上面還有沒有卡，而 `port.list` 只列看板上的（D201）。backlog、還沒開始的 sprint 與封存的卡沒被算到，存檔照過：拿掉一站的，卡從看板與 backlog 都消失；換 tracker 的，卡留在舊的 tracker 上。
- 決定：
  - `LiveTracker` 多一個 `every`：同一個 tracker，沒有 backlog 與封存的過濾。改流程、換 tracker、匯入設定前的檢查都用它。engine 與看板照舊用 `port`。tracker 自己有 sprint 的（Jira），列得到哪些由它的 `list` 決定，跟 `port` 一樣。
  - 封存的卡也擋：要拿掉那一站，先還原、搬走，再封存。放過的話，還原時它落在一個不存在的站。
  - `NewItem` 多選填的 `backlog`，直接建進 backlog。先放上看板再搬走，中間輪到 poll 的話 agent 會認領。
  - 匯入 Jira 選看板、沒有 sprint 在跑時，卡進下一個 sprint，跟在看板上新增的一樣（D234）。
  - 刪掉卡時封存紀錄一起刪，不然同一個卡號再匯入（D229）時一進來就是封存的。
- 重新檢視：封存的卡多到擋住改流程很煩時，改成存檔時一起搬。

## D242 一張卡失敗不拖累整輪，agent 做完的結果不因 tracker 失敗丟掉

- 背景：2026-12-30 掃 bug 時重現了四個問題。tracker 的請求沒有重試，`StatusConflict` 以外的錯誤會一路丟到整輪結束：
  - 一張卡認領不了（例如 Jira 那種 issue type 的 workflow 沒有 claim 那一站），同一輪已經認領的卡都沒起 agent，等 lease 過期再來，幾輪後全部 `max_attempts` 進 `blocked`。
  - agent 回報了結果，收尾移卡時 tracker 失敗一次，Run 變成 `abandoned`，整份工作重做。
  - lease 過期但 agent 還活著（用假時鐘重現，實際最可能是電腦睡著），同一個 workspace 起了第二個 agent，舊的也沒人停。
  - issue 留言成功但關不掉，每輪同步都再留一次同樣的話。
- 決定：
  - 每輪裡逐張處理的迴圈（復原、偵測移走、自動接回、`dispatch` 收尾、認領、issue 同步）都用 `apart` 包起來，一張失敗就記 log、換下一張。整份清單讀不到時照舊整輪結束。
  - 認領到一半失敗的 Run 不馬上結束，等 lease 過期。請求逾時的時候 tracker 可能已經移了，馬上結束的話 item 會卡在 claim status 沒人送回去。一直被拒的卡最後照 `maxAttempts` 出去。
  - engine 記著自己手上的 Run，每輪復原之前先續約；收尾失敗的每輪再試，30 分鐘後放手給復原。
  - 收尾撞上 `StatusConflict`，但 item 已經在要去的那一站，當作自己上次移成功了，不記 `cancelled`。
  - 留言一成功就清掉 link 上的 `closing`，再關 issue。
- 沒選的：在 tracker 的 client 裡重試。寫入逾時不知道有沒有成功，盲目重送可能重複留言或重複建卡。
- 重新檢視：30 分鐘常常不夠，或想讓 engine 重啟後也接著收尾時（現在重啟就走復原）。

## D243 mysql2 不再自動拿伺服器的公鑰：連本機照舊，連別台要在連線字串寫明

- 背景：mysql2 3.27.0（2026-12-30 自動更新升上來，還沒發版）起，沒有 TLS 時預設不跟伺服器要公鑰，因為中間的人可以換成自己的，拿到密碼。MySQL 8 預設的 `caching_sha2_password` 在伺服器剛啟動、還沒有這個帳號的登入快取時要用到那把公鑰，所以平常連得上，MySQL 一重開 engine 就連不上。`ci` 不跑 MySQL 的測試（D146），本機的 container 沒重開過也看不出來。
- 決定：連線字串指向 `localhost`、`127.0.0.1` 或 `[::1]` 時，plugin 自動帶 `allowPublicKeyRetrieval`，流量不出這台機器。其他主機維持 mysql2 的預設，要的人在連線字串加 `?allowPublicKeyRetrieval=true` 或用 TLS，寫進使用者文件。連線字串自己寫了這個參數就照它的。
- 沒選的：一律自動帶。等於替所有人關掉 mysql2 剛補上的保護。
- 代價：MySQL 在另一個 container（docker compose）的人升級後要改一次連線字串。
- 重新檢視：很多人卡在這個錯誤時，改在 Store 頁給一個勾選。

## D244 Run 結束後沒寫成的，每輪補寫到寫成為止

- 背景：2026-12-31 健檢時重現：item 移好、Run 也記成結束之後，留言剛好被 tracker 擋下。D242 的重試看到 Run 已經結束就直接跳過，報告沒了，`in-progress` 的 task 也沒人送回去（違反不變量 3）。lease 過期的復原也一樣。
- 決定：
  - `finishRun` 與 `recoverRuns` 不自己寫最後那段，改成交回一個 `wrapUp`：送回 task、留報告。engine 跑它，被拒就每輪再跑，跟 D242 一樣最多 30 分鐘。
  - 每一筆各寫各的，一張 task 一直被拒不會擋住報告；寫成的不會再寫一次。
  - 這時 Run 已經結束，不續約，item 照樣可以被下一條規則認領。下一個 Run 開始了，task 就不送回，那是它的。
  - `dispatch` 的 task Run 也列出被 CLI 擋下的指令（D107），兩種 Run 的報告用同一份 `run-comment.ts` 組。
- 沒選的：先寫完再記 Run 結束。那段時間 item 已經在下一站，`detectOverrides` 會當成人移走，把 Run 記成 `cancelled`。
- 重新檢視：engine 重啟時還沒寫成的也想補時（現在就丟了）。

## D245 一個 repo 或 project 只能接一個版子，由 source 自己說它在哪

- 背景：2026-12-31 健檢時重現：兩個版子接同一個 repo，每輪每個 open issue 都在兩邊各多一張卡。`source_link` 的主鍵是 issue，兩個版子互相蓋掉對方的對應。tracker 靠心跳擋第二個版子（D66、D155），source 沒有心跳。
- 決定：
  - `SourcePort` 多選填的 `place`，同一個 repo 或 project 不管網址怎麼打都是同一段字。存 Tracker 頁與匯入設定時，別的版子已經接同一處就拒絕。
  - 已經重複的，兩邊的同步都停下來並印出原因，改掉其中一個就好。
- 沒選的：比對設定欄位。GitLab 網址留空跟自己填 `gitlab.com` 是同一處，比不出來。
- 重新檢視：要兩個版子分著接同一個 repo 時（要先決定一張 issue 算誰的）。

## D246 資料庫斷線、同時寫入與同分的排序

- 背景：2026-12-31 健檢時在真的資料庫上重現。postgres 斷線時，沒人聽的 `error` 事件會讓整個 engine 結束。MySQL 兩邊同時寫還不存在的列，會鎖住同一段間隙而 deadlock（兩張新卡同時放進 sprint，40 輪 40 次）。兩張卡 `rank` 一樣時，第三張排不進它們中間。
- 決定：
  - postgres 的 pool 與每條連線都掛 `error` listener，斷掉的連線由 pool 丟掉，之後的查詢照樣會報錯。mysql2、mssql、mongodb 實測斷線不會讓 process 結束，不用處理。
  - MySQL 的 transaction 收成一個 `transaction()`，遇到 `ER_LOCK_DEADLOCK` 隔一小段隨機時間重跑，最多 10 次。會鎖間隙的單句寫入也走它。
  - `rank` 遇到同分的卡先重新編號再排，五個 plugin 都一樣。
  - 同一個 ref 給兩次的，core 先去重：有的資料庫會拒絕，`create_task` 還會在建好 task 之後才失敗。
- 重新檢視：MySQL 重試 10 次還是失敗時（改用 READ COMMITTED，或先鎖同一列排隊）。

## D247 Jira、GitHub、GitLab 讀寫的補洞

- 背景：2026-12-31 健檢，都用假的 API 重現，沒有打真的服務。
- 粗體、斜體、刪除線（D61）：
  - 標記邊緣是空白，或是標點又緊接著字時，標記會讓出那幾個字元：`**重點：**先看` 寫成 `**重點**：先看`。不然 CommonMark 不認這個標記，看板會露出星號，存回 Jira 也變成純文字。代價是改過內文之後，那個標點不再是粗體。
  - 不同標記在字中間相接時只留一種：刪除線優先於粗體，粗體優先於斜體。同時有粗體與刪除線的字也不留斜體。
  - 沒選 HTML entity：存回 Jira 用的 parser 不會解碼。
- 內文圖片（D61、D182）：
  - media id 對附件 id 記在記憶體，不再每次列卡都 render。整份欄位內容（sha256）與附件（id、檔名、順序）都沒變才沿用，只有一般 `<img>` 的站也適用。
  - 沒配齊的、讀取失敗的、列卡到 render 之間被改過的都不記。最多記 2000 筆，最久沒讀到的先丟。
- `listUnkeyed` 也扣掉 Kanban 的 backlog（D203），有沒對到站的卡時才多讀一次。project key 存的時候去空白、轉大寫。推完 status 一起清掉看板設定的快取。
- 指派人（D158、D233）：清單跟記下來的不一樣時，先讀 issue 本身。清單會落後，直接照它改的話，剛改派出去的卡會還給原本的人，連同他的 agent。
- 改名的 repo 或 project（D154）：
  - issue 的 key 仍用設定裡的名字，`url` 用現在的網址，所以不會重拉一次卡片。
  - 寫入直接打現在的名字。GitLab 對舊路徑的寫入回 405；GitHub 若回 301，`fetch` 會把 POST 變成 GET，看起來成功其實沒寫（GitHub 實際回哪一種沒驗過）。
  - 限制：設定的大小寫跟對方不同，之後又改名時，舊連結對不上，會重拉一次。
- 網址換格式：GitLab 的 issue 會從 `/-/issues/N` 變成 `/-/work_items/N`。`SourceIssue` 多選填的 `formerKeys`，GitLab 帶上另一種寫法，同步時對得到舊連結的就沿用舊 key，不重拉。

## D248 起 engine 先佔 port、匯入先試 agent、git 不碰終端機

- 背景：2026-12-31 健檢，下面幾件都在本機重現過。
- 起 engine（修改 D127、D141）：
  - 讀完 config 就先佔 port，之後才開 store、收掉上一個 engine 留下的 agent、碰 tracker。原本先收 agent 才發現 port 被佔，前景多打一次 `souzu start` 會把正在跑的 agent 全部 SIGKILL。
  - port 被佔時每 0.1 秒重試，約 3 秒後才報錯；engine 收到停止訊號時先放掉 port。這是為了 `pnpm dev` 重啟時新舊重疊。起好之前收到的請求會等到看板好了才回。
  - 佔到 port 之後再看 pid 檔：同一個 `dataDir` 有別的 engine 活著，等約 3 秒還在就拒絕，換 port 也一樣。原本第二顆會殺掉第一顆的 agent。pid 可能在當機或重開機後給了別的程式，所以比對開始時間：比 pid 檔還晚開始的不是 engine。讀不到開始時間時（沒有 `ps`）照舊放行。
- 匯入 agents（修改 D167）：寫入前先照下次啟動的方式把 runner 建一次，建不起來就整包拒絕，錯誤用 plugin 自己的話。原本會存進去，engine 重開就掛掉，也進不了頁面修。檔案帶來的 SSH key 只在檢查時暫放 `dataDir`，檢查完就刪。
- Stop：CLI 自己結束了，但它開的子程序還握著輸出時，Run 還算在跑，訊號照樣送給整個 process group，到輸出都關掉為止。
- git（補 D120、D215）：
  - 執行 git 的程式收成公開的 `@souzu/git-client`，逾時與 ssh 指令當參數。同一段在 server 與 claude-cli 各有一份，同一個修正已經各改過兩次。
  - git 不接終端機，ssh 要問 host key 或 passphrase 時直接失敗。原本會停在 engine 的終端機等人回答，頁面只看到一直在存。
  - 逾時對整個 process group 送 SIGTERM，5 秒後 SIGKILL。原本直接 SIGKILL，會留下 `shallow.lock`，那個來源之後永遠抓不到。engine 正常結束時也會收掉還在跑的 git。
- 重新檢視：有人被「Could not read from remote repository」卡住、看不出是 host key 的問題時（把 ssh 自己那行也顯示出來）。
