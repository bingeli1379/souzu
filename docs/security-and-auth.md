# Security and auth

狀態：已確認。loopback 檢查作者曾問過是否過嚴，見該節。身分與權限一節依 D89 改寫，port 簽名是草稿。

## 威脅模型

這個 engine 的 API 能把 item 拉進觸發 status、能改 item 的內容，而那些內容會被交給掛著工具的 agent 去執行。所以：

- API 被未授權的人碰到，等於遠端驅動一個有工具權限的 agent，不只是看板被偷看。
- ticket 內容是 prompt injection 的入口。一張惡意的 item 可能夾帶指令。
- agent 的環境裡有 git token、MCP 之類的憑證。

## Server 綁定

- `server.host` 預設 `127.0.0.1`。
- 啟動檢查：`host` 不是 loopback、沒設 `auth`、而且沒設 `server.allowInsecure: true`，就拒絕啟動並說明原因。loopback 指 `localhost`、`::1` 與 `127.x.x.x`。
- 這只是一個啟動檢查，成本很低，理由是上面的威脅模型。作者問過是否太嚴。若要放寬，退一步是改成啟動時大聲警告，仍建議保留拒絕啟動。
- Docker：容器內本來就要綁 `0.0.0.0`。image 預設用 `souzu start --host`，等於明寫 `allowInsecure`，所以 host 端的 port 只開在 `127.0.0.1`；要設 auth 時改跑 `souzu start` 配設定檔（D170）。
- engine 自己不做 TLS。綁在非 loopback 的部署一律放在負責 HTTPS 的 reverse proxy 或 ingress 後面，engine 只聽 proxy 轉進來的 HTTP。理由：公司環境本來就有一層 proxy，憑證在那裡管理與更新；engine 自己做 TLS 只會多一份要輪替的憑證（D60）。
- `server.publicUrl`：使用者從瀏覽器打開的網址，例如 `https://souzu.example.com`。`host` 不是 loopback 時必填，而且必須是 `https`，否則拒絕啟動。`Host` header 與 `Origin` 的檢查都拿它來比對。
- `allowInsecure: true` 同時豁免上面兩條：沒有 auth 也能綁非 loopback，`publicUrl` 也可以不填或不是 https。這是給上面 Docker 那種「container 綁 `0.0.0.0`、host 端只開在 `127.0.0.1`、從 `http://localhost` 打開」用的，那時候根本沒有 https 可填（D90）。
- engine 派出的 agent 在同一台機器上連 `/agent-mcp`。綁 `0.0.0.0`、`::` 或 loopback 時走 `127.0.0.1`；綁某一個非 loopback 的位址時走那個位址（D90）。
- `souzu start --host`：跟 Vite 的 `--host` 一樣，讓同一個網路的其他機器打 IP 進來。等於 `server.host` 設 `0.0.0.0` 加上 `allowInsecure: true`，蓋過 config 與 `SOUZU_HOST`。打這個參數就是明講要對外，有沒有開登入由使用者自己決定、自己承擔；沒開登入時同網路的人都能叫 agent 做事，有開登入時密碼走 http 明文。啟動時像 Vite 一樣列出每張網卡的 IPv4 網址（D157）。

## 身分與權限

「你是誰」與「你能做什麼」分開管（D89）：

- 身分交給 auth plugin。它只回答這組帳密是不是某個人，回傳 `userId` 與 `displayName`。
- 權限一律放在 souzu 的 store，用 `userId` 對到一個 access。不管帳號是 souzu 自己管還是外部管，指派都在看板上做。

```ts
// draft; the code is the source once it exists
interface AuthPort {
  login(credentials: { username: string; password: string }): Promise<Identity | undefined>
}
```

auth 是 plugin 的一個角色，config 寫法跟其他角色一樣（`plugin` 加 `options`）。省略 `auth` 就是不登入。

| plugin | 帳號在哪 | 行為 |
|---|---|---|
| 省略 | 沒有帳號 | 不登入，本機用。每個請求都當成 `admin`，看板不顯示管理帳號的頁面。 |
| `@souzu/auth-builtin` | souzu 的 store | souzu 自己管帳號：`admin` 在看板上建帳號、重設密碼。不提供預設帳號或預設密碼。帳號沒有另外的顯示名，大家看到的就是帳號名。 |
| `@souzu/auth-http` | 外部系統 | 登入頁收到的帳密轉給使用者提供的 API：`POST <url>` 帶 JSON `{ username, password }`，成功回 `200 { userId, displayName }`，帳密不對回 4xx。`displayName` 沒給就用 username。5xx、逾時、連不上算驗證服務壞了，登入回 500，不當成密碼錯。options 可以加 `headers`（例如公司 API 要的 key，用 `${VAR}` 放 `.env`）與 `timeoutSeconds`（預設 10），一般不用設（D90）。外部改了名字，下次登入就更新。 |

`auth-http` 不是 SSO：使用者每次都在 souzu 的登入頁打帳密，密碼會經過 souzu，所以非 loopback 時一定要在 HTTPS proxy 後面，engine 也不把它寫進 log。公司只開 OIDC 或 SAML 時，另做一個 `auth-oidc` 之類的 plugin，權限那一半不用動。

### access

| access | 能做的事 |
|---|---|
| `admin` | 下面全部，加上管帳號：建帳號或加人、重設密碼（builtin）、改別人的 access、停用與刪除帳號；改實例設定（Tracker 頁的 tracker 與它的 token、Agents 頁的 agent 與它們的 key 或 token、General 頁的 poll 與 limits，D105、D107）。在看板上對 agent 等著的呼叫按 Always allow（會寫進那個 agent 的白名單，D107）。 |
| `maintainer` | 下面全部，加上改流程設定（stage、規則、prompt）；建立、開始、完成 sprint（D201）；新增、改名、刪除 souzu 存的 epic（D207）；改 roadmap 的 phase、tag、category 與設定（D208）。 |
| `viewer` | 只能看（D227）。除了登出、改自己的密碼、管自己的 token，所有寫入都在 server 入口被擋；使用者 MCP 只註冊讀取的 tool；看板助理不出現。 |
| `member` | 用看板與 `/mcp` 做所有操作：建 item、移動、留言、Stop、hold、刪 item，對 agent 等著的呼叫按 Approve 或 Deny（D107）。 |

- 版子（D155）：每個版子可以指定誰看得到（userId 清單），沒指定是每個人，`admin` 永遠看得到全部。看不到的版子不在 header 的選單上，它的 REST（`/api/boards/<id>/...`）與 `/mcp?board=<id>` 回 404，跟不存在的版子一樣，不透露名字。版子清單在齒輪的 Boards 頁，只給 `admin`。access 等級整台一個，不分版子。
- 看板的齒輪是下拉選單，照 access 列出能改的：Workflow 給 `admin` 與 `maintainer`，Tracker、General 與 Accounts 只給 `admin`（D105）。`maintainer` 在網頁上改得到的只有流程設定，agent 的工具、plugin、環境變數在啟動設定的檔案裡，網頁上碰不到，所以拿到 `maintainer` 也不能放寬 AI 在 engine 機器上的權限（D91）。
- 外部帳號要 `admin` 先加進來才能登入，外部系統說帳密對也一樣（D90）。加人只填 username 與 access，可以一次貼一整串，一行一個；已經在的跳過並列出來。名單上沒有的人登入時跟密碼錯看起來一樣，不透露名單上有誰。
- 外部帳號第一次登入時，把外部系統回的 `userId` 綁到這筆帳號（`external_id`），之後都用它對。公司把同一個 username 給了別人，新的人對不上，進不來。加了還沒登入過的帳號在帳號頁標「Not signed in yet」，顯示名在第一次登入時換成外部系統給的。
- 停用的帳號不能登入，它的 session 與個人 API token 立刻失效。
- 刪除帳號連同它的 session 與個人 API token 一起刪。外部帳號刪掉就是從名單拿掉，要再加一次才進得來。它寫過的 comment 與紀錄照樣顯示當時的名字，因為名字是寫入當下複製過去的。自己不能刪自己。
- 最後一個啟用中的 `admin` 不能被降級、停用或刪除，不然就沒有人能管帳號了。還有別的 `admin` 時可以。
- 身分用來記錄操作者：人寫的 comment 與按鈕留的 `system` 紀錄帶登入者的顯示名（`authorName`）。Jira 上 souzu 寫的 comment 都顯示 engine 的帳號，所以名字放在 comment property `souzu` 的 `name`，看板讀它；Jira 網頁照樣顯示 engine 的帳號。
- 管帳號：列帳號、從外部系統加人、改 access、停用、刪除都有使用者 MCP 的 tool（D213）；助理做這些要人在對話框按確認。建 souzu 自己管密碼的帳號、重設密碼、個人 API token 只在看板上做：密碼與 token 走 MCP 就會留在 AI 的對話紀錄裡（D90、D213）。大量加人用帳號頁的貼上。

### 第一個 admin

builtin 與 http 用同一招：

1. engine 啟動時發現 store 裡沒有任何啟用中的 `admin`，就產生一次性的 setup token，印在啟動 log，也寫進 `<dataDir>/setup-token`（權限 600）。跟 Jenkins 的 initialAdminPassword 一樣，container 的主人看 log 或讀檔都拿得到。檔案還在時重開沿用同一把，用掉才刪；Store 頁換到沒有 admin 的 store 時，先產生這把再重開，畫面直接帶著它開登入頁，因為在瀏覽器前的人看不到 log（D131）。
2. 登入頁同時填 setup token、username、密碼。builtin 用它們建第一個帳號；http 把帳密交給外部系統驗，通過就建成 `admin`（D90）。名單一開始是空的，所以 http 沒辦法先登入再升級。
   有設 `publicUrl` 時，log 另外印一條 `<publicUrl>/?setup=<token>`，點開後登入頁自動帶入 token，網址列隨即拿掉它（D90）。沒有 `publicUrl` 時不印，因為看板在 S12 之前跟 engine 分開跑，engine 不知道看板在哪。
3. 有 `admin` 之後 token 立刻作廢，檔案也刪掉。engine 重啟時如果還是沒有 `admin`，就再產生一個新的；已經有 `admin` 時啟動會把殘留的檔案刪掉。

不讓「第一個打開網頁的人自動變 admin」，因為綁在非 loopback 時誰先搶到就是誰的。不做 CLI 指令，因為 container 裡看 log 比 exec 進去容易。

### session

登入成功後 engine 發自己的 session token。

- 看板用 cookie 帶 session：`HttpOnly`（前端 JavaScript 讀不到，XSS 偷不走）、`Secure`、`SameSite=Lax`。`Secure` 只在 `publicUrl` 是 https 時加，因為有些瀏覽器在 `http://localhost` 不收 `Secure` cookie，只綁 loopback 時就登不進去（D89）。`Lax` 而不是 `Strict`，是為了從 Slack 或信件點連結進看板時還是登入狀態。
- session 存在 store，cookie 裡只放隨機值，DB 只存它的 hash。登出或過期就刪掉，server 端立刻失效，不靠 cookie 自己過期。
- CSRF：會改東西的請求（`POST`、`PUT`、`PATCH`、`DELETE`）帶了 `Origin` 時，它必須是 loopback、`server.publicUrl` 的 origin，或是 `Host` 為 IP 位址時跟請求同源（從 `http://192.168.1.5:8787` 打開的頁面寫回同一個位址），對不上回 403。別的 IP 不算：攻擊者也能從某個 IP 供應網頁（D157）。沒帶 `Origin` 的是瀏覽器以外的 client，不是 CSRF 的對象。不登入時也檢查，因為惡意網頁一樣能讓瀏覽器對 `127.0.0.1` 發 `POST`。`SameSite=Lax` 已經擋掉大部分跨站請求，`Origin` 檢查補上同站子網域與舊瀏覽器的缺口。
- 有效期由 `auth.session.ttl` 設定，吃時間長度（`"7d"`）或 `"never"`。預設 7 天。
- 改了 ttl，之前發的 session 全部失效：session 記著發出時的 ttl，驗證時跟現在的設定不同就刪掉、回 401。不只在啟動時清，因為 W4 之後 ttl 會在執行中被改。
- `never` 允許，但不建議：有登入的情況下 token 洩漏等於永久通行證。
- 測試過期機制不實際等待，時間從可注入的 `Clock` 取，測試裡直接撥快。
- 除了 `/api/health`（只回 `{ ok: true }`）、登入與 setup token 本身，所有 REST 與 `/mcp` 都要通過驗證。新加的 route 預設要驗證，例外要明寫，不是反過來。

### builtin 的密碼

- store 只存密碼的 hash。演算法用 Node 內建的 scrypt，不另外裝套件。
- 密碼由 `admin` 在看板上設定或重設，帳號本人登入後可以改自己的（要先輸入目前的密碼）。設新密碼時要輸入兩次。
- 規則只看長度，至少 8 個字元，不要求大小寫、數字、符號的組合。NIST SP 800-63B 第 4 版反對組合規則；它對「只有密碼一道關」要求至少 15 個字元，作者選擇維持 8（D89）。
- 帳號不存在時也跑一次 scrypt，讓回應時間不透露哪些帳號存在。

### 防暴力破解

- 登入失敗以帳號計數。同一個帳號連續失敗 5 次以內不延遲，從第 6 次起，下一次登入的回應延遲 1 秒、2 秒、4 秒，一路加倍到 30 秒為止，成功就歸零。
- 不鎖帳號：鎖帳號讓任何人都能故意把別人鎖在外面。
- 以帳號而不是 IP 計數，不用信任 proxy 帶的 `X-Forwarded-For`。計數放記憶體，engine 只有一個 instance，重啟歸零可以接受。
- `auth-http` 也套用同一套，不假設使用者提供的驗證 API 自己有擋。setup token 也算，以固定的 key 計數。
- 錯誤訊息不分「帳號不存在」與「密碼錯」。

## Run token（agent 用的 MCP token）

- 每個 Run 發一個，跟人登入的 token 是兩套，互不相干。
- 綁定該 item 與它底下的 task，每條規則的 agent 拿到全部的 tool，`dispatch` 的 worker 少幾個（D109，見 agent-contract.md）。
- Run 結束、取消、`abandoned` 時立刻失效。
- 只放在 engine 的記憶體，不落地。engine 重啟時所有 Run 本來就會變成 `abandoned`，token 不需要活過重啟（D63）。
- agent 帶著它打 `/agent-mcp`（`Authorization: Bearer <token>`），對不到存活的 Run 一律 401。
- agent 拿不到 tracker 的 token。Jira 的 token 只存在 engine 裡。

## 助理的 token

看板的助理（D205）每一回合拿一把自己的 token 打 `/mcp`：

- 隨機產生，只放 engine 的記憶體，綁正在說話的那個人。權限跟他的 access 一樣，`/mcp` 先認它，再認個人 API token。
- 回合結束（回完、失敗、人關掉頁面）立刻作廢，不能拿來做下一件事。
- 助理的 CLI 內建工具只有 WebSearch、WebFetch（claude 的 `--tools WebSearch,WebFetch`，D212），沒有 shell、檔案；其他都是 MCP：這個人的 souzu，加上 agent 自己設定的 `mcpServers`。對話框是任何登入的人都能用的，給了 shell 就等於讓每個登入的人在 engine 那台機器上下指令。
- CLI 那層不會中途問人，`allowedTools` 以外的 MCP tool 直接被拒。要人點頭的是 souzu 自己扣的（下一條）。
- 要人確認的呼叫（D213）：助理拿這把 token 打 `/mcp` 時，改設定的 tool（`SETTINGS_WRITES`）、`delete_` 開頭的、`approve_permission`、在 tracker 上打開 backlog 的 `enable_backlog`（D214）、真的去改 tracker 的 `push_statuses`、換 `categoriesIn` 的 `update_roadmap_settings`，還有這段對話讀過網頁之後任何會改東西的 tool，server 都先扣住不跑：對話框跳一張卡，寫著 tool 名與完整的參數，人按 Confirm 才執行，按 Decline 回錯給 AI，叫它不要繞路、問人要什麼。回合結束時還沒回答的一律當作拒絕。扣在 server，不是靠 prompt 請 AI 先問，被 item 或網頁帶偏的 AI 跳不過去。回合裡一出現 WebSearch 或 WebFetch 就把這段對話記成讀過網頁，按 New chat 才清掉，因為下一回合接著同一個 session，網頁的字還在（D212、D213）。不登入的模式也一樣：看的是 Authorization 裡的 token，不是登入身分。只有助理的回合 token 會被扣；使用者自己的 AI client 拿個人 API token 打 `/mcp` 不扣，由那個 client 自己每個 tool 先問人。
- 確認卡是這道閘的全部：例如把 tracker 的網址換掉而 token 留空沿用，engine 就會拿這把 token 去打新網址。卡片上一定列出完整參數，人要看過再按。
- 這道閘擋不到的：WebFetch 本身可以把讀到的看板資料帶在網址裡送出去（網頁或 item 裡的字都能叫它這樣做）；助理那個 agent 自己掛的 `mcpServers`，上網之後照樣能寫。要收緊就限制 WebFetch 的網域，或不給助理的 agent 掛別的 MCP server（D212）。

## 使用者 MCP

`/mcp` 的身分是使用者，能做的事跟看板一樣，包含改 item status，所以它跟 REST API 是同一個威脅面，套同樣的綁定與 auth（D57）。S9 之前只綁 `127.0.0.1`，沒有登入。

Claude Code 與 Codex 不會填登入表單，也不適合放一個幾天就過期的 session，所以 `/mcp` 用個人 API token（D60）：

- 登入後在看板上產生，可以取名字（例如「筆電上的 Claude Code」），產生時只顯示一次。
- DB 只存 hash。每張 token 綁產生它的使用者，權限跟著那個人的 access 走，看板上列得出來、可以一張一張撤銷，撤銷立刻生效。
- 可以設到期日，預設不過期；token 只能用在 `/mcp`，撤銷是主要的防線。
- `/mcp` 只收 `Authorization: Bearer <token>`，不吃看板的 cookie。惡意網頁就算讓瀏覽器對 `/mcp` 發請求，也帶不到使用者的身分。
- 沒設 `auth` 時不需要 token，跟看板一樣。

Codex CLI 可以在使用者的 `config.toml` 設定這個 server。從啟動 Codex 的環境提供 `SOUZU_USER_MCP_TOKEN`，值是在看板上產生的個人 API token。沒開登入時省略 `bearer_token_env_var`。

```toml
[mcp_servers.souzu]
url = "http://127.0.0.1:8787/mcp?board=main"
bearer_token_env_var = "SOUZU_USER_MCP_TOKEN"
```

`souzu_run` 是 Souzu runner 留給 `/agent-mcp` 的名字。使用者的 `/mcp` 用上例的 `souzu`，就能跟 Run 的設定分開（D160）。

已知風險：只綁 loopback 擋不住 DNS rebinding，惡意網頁可以讓瀏覽器把請求送到 `127.0.0.1:8787`。REST 與 `/mcp` 都受影響，所以每個請求都檢查 `Host` header：只接受 loopback 的名稱（`localhost`、`127.0.0.1`、`[::1]`）、`server.publicUrl` 的 host（S9c），以及任何 IP 位址，對不上回 403。不登入時也檢查。IP 位址放行是因為 DNS rebinding 要靠一個名稱被改指過去，`Host` 是 IP 代表使用者自己打了那個位址，跟 Vite 的 `server.allowedHosts` 預設一樣（D157）。

## 附件與內容

附件與 ticket 內容都是任何人都能寫進來的東西，看板當成不可信內容處理（D61）：

- 附件最大 10 MB，server 在讀完 body 之前就擋。
- 只有 png、jpeg、gif、webp 在瀏覽器裡直接顯示；其他一律 `application/octet-stream` 加 `Content-Disposition: attachment` 強制下載。SVG 也算其他，因為它可以帶 script。
- 每個附件回應都帶 `X-Content-Type-Options: nosniff` 與 `Content-Security-Policy: default-src 'none'; sandbox`。
- 讀附件時檢查它屬於網址上那張 item，不能拿 A 的網址讀 B 的附件；Jira 模式下 souzu 也只讀自己 project 的 item。
- markdown 用 markdown-it 畫，關掉 HTML，`javascript:` 這類連結它本來就不產生。連結開新分頁並帶 `rel="noopener noreferrer"`。

## Plugin 的信任範圍

- plugin 是 in-process 的 npm 套件，與 engine 同一個 process、同樣的權限。它是受信任的程式碼，信任程度等同 `package.json` 裡的其他相依。
- 所以 plugin 能讀到 process 的環境變數與檔案系統。只裝信任的來源，沒有沙箱可以擋。
- `doctor` 與啟動 log 要列出載入了哪些 plugin 與版本，讓人看得出實際跑的是什麼。

## Secret 處理

- config 不放明文，使用 `${ENV_VAR}`。本機開發可以放在 config 旁邊的 `.env`，它不進 git（D49）。
- `agents.<name>.env` 只傳給被 spawn 的那個 CLI，engine 自己不用。
- 反過來，engine 自己的環境不傳給 agent。`.env` 會載入 engine 的 process，裡面有 tracker 的 token，所以 runner 只放行找得到 CLI、登入與 shell 需要的幾個變數，其他要給 agent 的寫進 `options.env`（D76）。
- tracker 的 secret（Jira token）在 Tracker 頁輸入，agent 的 secret（Anthropic、OpenAI 的 API key、claude 的 OAuth token）在 Agents 頁輸入，一樣處理（W7）。兩邊都在存進 store 前用 AES-256-GCM 加密，API 只回傳有沒有設、不回傳值（D106）。金鑰是 `SOUZU_SECRET_KEY`，沒給時第一次存 secret 才在 `dataDir` 產生 `secret.key`（權限 600）。只拿到 store 解不開；拿到整個 `dataDir` 就解得開，正式環境用環境變數給金鑰。金鑰換了，存過的 secret 解不開，啟動時說明，重填就好。
- SSH key 在 Repositories 頁輸入，有名字，跟 repo 分開存，一樣加密存進 store、API 只回傳名字（D120）。輸入框跟 token 一樣是密碼框，key 不會出現在畫面上；密碼框貼上會吃掉換行（Chrome 刪掉、Firefox 換成空白），server 存之前把 `-----BEGIN … PRIVATE KEY-----` 中間的內容去掉空白、每 64 字換一行排回去，OpenSSH 格式與 PEM 都讀得到。git 要讀得到檔案，所以 engine 另外把每把解開寫成 `<dataDir>/repos/keys/<名字>`（資料夾 700、檔案 600），用它的 repo 在 clone 自己的 `core.sshCommand` 指到它，加 `IdentitiesOnly=yes`，git 只用這把，不會拿 `~/.ssh` 裡的；第一次連的主機照 `StrictHostKeyChecking=accept-new` 信任。這份明文跟 `secret.key` 一樣，拿到整個 `dataDir` 就拿得到。key 拿掉時檔案跟著刪。agent 跑在同一個使用者底下，讀得到這些檔案，所以給 agent 用的 key 權限越小越好：deploy key 只開那個 repo，帳號 key 用專門的機器人帳號。沒給 key 的 repo 用這台機器的 git 登入，runner 因此多放行 `SSH_AUTH_SOCK`。Agents 頁的 plugin 從 git 拉的網址落在有 key 的那一列底下，也用同一把 key 拉（`GIT_SSH_COMMAND`），key 只交給 git，不進 plugin 的 options。
- engine 不把 secret 寫進 log、`system` comment 或 API 回應。
- 設定匯出檔不帶 secret：plugin 表單標成 secret 的欄位、SSH key、帳號、session、API token 都不寫進去。匯入畫面列出要填的 secret，跟設定頁一樣是密碼框；留空的沿用這台同一個 plugin 原本的值；檔案裡寫 `${VAR}` 的，匯入時展開、加密後存（D167）。匯出入只給 `admin`。使用者 MCP 有 `export_settings` 與 `import_settings`（D213）：匯出一樣不帶 secret；匯入不收 secret：檔案裡直接寫出的 secret 值與私鑰整份拒絕，留空沿用這台的值、寫成 `${VAR}` 讀這台的環境變數，這台沒有的要人匯入後到設定頁填。
- 只備份外部 DB 不夠：secret 的金鑰在 `dataDir` 的 `secret.key` 或 `SOUZU_SECRET_KEY`，不在 DB 裡，沒帶走就解不開（D167）。
- 流程設定（store 裡、設定頁上改的那份）沒有 secret 也沒有機器上的路徑，agent 的 `env`、`plugins`、`allowedTools` 都在檔案裡（D91）。
- 設定頁都有使用者 MCP 的 tool（D213）：`get_flow`/`update_flow`、`get_general`/`update_general`、`get_tracker`/`update_tracker`、`get_store`/`update_store`、`get_agents`/`update_agents`、`get_repos`/`update_repos`、`get_assistant`/`update_assistant`、`update_boards`、`push_statuses`，權限跟各自的頁面一樣。被 item 帶偏的 AI 改規則的 prompt 是最重的那種（D57、D91 原本的理由），擋法是助理改設定一律要人在卡片上確認。
- secret 不經過對話（D213）：讀設定的 tool 跟頁面一樣只回哪些 secret 有設（`secretsSet`），不回值；寫設定的 tool 收到填了值的 secret 欄位（表單標成 `secret`、`secrets` 的，`update_repos` 的私鑰）整個拒絕，留空的沿用原本的值。要換 secret 由 AI 請人到設定頁填。原因是值一進對話，就留在 AI CLI 存在硬碟上的 session 紀錄裡，人按確認也收不回來。

## Agent 的權限

- headless 的授權由各 runner 的 [權限設定](config-and-rules.md) 決定。Claude 在 `allowlist` 模式會把需要許可的呼叫送到 [看板等人核准](agent-contract.md#等人核准)。
- 不建議用跳過所有權限檢查的模式，除非整個 runner 在沙箱或容器裡。
- 雲端部署的 runner 放在容器裡。
- 人工把關有兩處：`split-review`（檢查 AI 開的 task）與 `in-review`（檢查成果）。

## Claude 的認證方式

| `auth` | 說明 |
|---|---|
| `inherit-login` | 沿用本機 CLI 已登入的帳號。local 模式用。 |
| `api-key` | 用 API key。雲端部署的預設。 |
| `oauth-token` | 用訂閱的 OAuth token。 |

三種都會支援，選哪種是使用者的事，README 要把風險寫清楚。
2026-12-03 對過原文（頁面沒有標更新日期）。Claude Code 的 [legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) 頁：

- 「OAuth authentication is intended exclusively for purchasers of Claude Free, Pro, Max, Ultra, Team, and Enterprise subscription plans and is designed to support ordinary use of Claude Code and other native Anthropic applications.」
- 「Developers building products or services that interact with Claude's capabilities, including those using the Agent SDK, should use API key authentication through Claude Console or a supported cloud provider.」
- 「Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users.」以及「developers may not collect, store, or intermediate Claude.ai credentials or session tokens」。
- 同頁也寫「Nor does it prevent an end user from signing in to the unmodified Claude Code binary with their own Claude subscription」，但「Advertised usage limits for Pro, Max, and Ultra plans assume ordinary, individual usage」，而且可以不先通知就執行限制。

對 souzu 的意思（README 照這個寫，是不是違規由使用者自己判斷，文件不下定論）：

- 一個人在自己的機器上用 `inherit-login`：souzu 跑的是沒改過的 `claude`，登入是本人自己做的，最接近原文允許的那句；但大量自動跑會碰到「ordinary, individual usage」的前提。
- 團隊共用一台 engine、用某個人的訂閱替其他人跑：就是原文禁止的「on behalf of their users」，要用 `api-key`。
- `oauth-token` 是使用者自己貼的 token，souzu 把它存起來給 CLI 用；這在共用部署下碰到「collect, store, or intermediate」那句。README 要講明它只適合本人自用。

`claude setup-token` 這類繞法不寫進官方文件。

## Codex 的認證方式

- `inherit-login` 沿用本機 Codex CLI 的登入。OpenAI 的 [Authentication](https://learn.chatgpt.com/docs/auth) 說明，本機 CLI 支援 ChatGPT 訂閱或 OpenAI Platform API key。ChatGPT 登入受該帳號與 workspace 的控制。
- `api-key` 把 Agents 頁填的 OpenAI Platform key 以 `CODEX_API_KEY` 傳給該次 `codex exec`。[Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode) 建議自動化預設用 API key，並說明受信任且私有的 CI 才適用其 ChatGPT-managed auth 流程。團隊或共用部署的 README 照這個預設寫。
- 2026-12-11 對過 OpenAI 的 [Terms of Use](https://openai.com/policies/terms-of-use/)。個人條款限制共享帳號或憑證、以自動或程式化方式擷取資料或輸出，以及規避用量限制。API 使用適用 [Business Terms](https://openai.com/policies/business-terms/)。本機能以 ChatGPT 登入跑完 `codex exec` 是實測結果（D160），部署時仍要依帳號與使用方式適用的條款。

## Jira 的身分

engine 用的 token 是誰，寫入的東西就顯示成誰。用專用 bot 帳號或個人 token 都可以。comment 一律帶標記（見 data-model.md），所以兩種情況都分得出來是人還是 engine。
