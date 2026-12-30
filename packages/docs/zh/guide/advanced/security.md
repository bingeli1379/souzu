# 安全性

這篇說明誰能使用看板、第一個 admin 怎麼進來、Souzu 怎麼保管 secret，還有選 Claude 跟 Codex 的登入方式時要想的事。

## 為什麼要在意

Souzu 的 API 可以把卡片移進會啟動 agent 的 status，而 agent 手上的工具能對它所在的機器做事。所以任何碰得到 API 的人，都能指揮 agent。另外，卡片的內容是別人寫的，你不一定管得到，卡片可以試圖對讀它的 agent 下指令。Souzu 會要求 agent 把卡片文字只當資訊，但沒辦法強迫它們照做。

只有你自己在自己機器上用的看板，預設值就夠了。只要是多人共用的，就把登入打開。

## 登入

登入關閉的時候（`souzu init` 會問），不用登入，每個請求都算 admin，也不會顯示 Accounts 頁。這只適合只有你自己碰得到的機器。

開了登入，要選帳號放在哪。不管選哪種，「這個人是誰」由那邊決定，「這個人能做什麼」則存在 Souzu 裡，在 Accounts 頁設定。

### 內建帳號

帳號由 Souzu 自己管。admin 在 **Accounts** 頁按 **Add account**，填使用者名稱、權限等級跟密碼。沒有預設帳號，也沒有預設密碼。密碼至少 8 個字元，存的是雜湊值，每個人可以在帳號選單自己改密碼。

你在 `souzu init` 說看板要登入，它就會設成這個。

### 外部 HTTP 登入

Souzu 把使用者在登入頁輸入的帳號密碼，轉給你提供的 API。它送出的內容是：

```
POST <你的網址>
{ "username": "...", "password": "..." }
```

登入正確時，你的 API 回 `200` 加 `{ "userId": "...", "displayName": "..." }`，不正確就回 4xx。沒給 `displayName` 的話，顯示使用者名稱。回 5xx、逾時或沒有回應，都算你的服務壞了，登入頁會顯示錯誤，而不是密碼錯誤。

設定寫在設定檔裡，改完要重啟：

```jsonc
{
  "auth": {
    "plugin": "@souzu/auth-http",
    "options": {
      "url": "https://sso.example.com/verify",
      "headers": { "X-Api-Key": "${COMPANY_AUTH_KEY}" },
      "timeoutSeconds": 10,
    },
    "session": { "ttl": "7d" },
  },
}
```

`headers` 跟 `timeoutSeconds` 可以不寫。其他欄位看[設定參考](/zh/reference/config)。

這不是單一登入（SSO）。使用者還是在 Souzu 的頁面輸入密碼，密碼會經過 Souzu 才到你的 API。Souzu 不是只跑在你自己的機器上的話，前面要放 HTTPS。Souzu 不會把密碼寫進 log。

外部使用者要先由 admin 加進來才能登入，就算你的 API 說密碼是對的也一樣。在 Accounts 頁按 **Add people**，一行貼一個使用者名稱，再選權限等級。不在名單上的人，看到的錯誤跟密碼錯誤一樣，所以名單不會洩漏出去。使用者第一次登入時，Souzu 會把這個帳號綁到你的 API 回傳的 id，之後公司就算把同一個使用者名稱給了別人，那個人也進不來。

### Session 與登入失敗

登入預設維持 7 天。`session.ttl` 可以寫 `"24h"`、`"7d"` 這種長度，或是 `"never"`。`"never"` 雖然可以設，但不建議，因為 session 一旦外洩就永遠有效。改了長度之後，所有人都會被登出。

同一個帳號連續登入失敗 5 次之後，每次再試都要多等：1 秒、2 秒、4 秒，一路加倍到 30 秒為止。登入成功就歸零。Souzu 不會鎖帳號，因為鎖帳號會讓人故意把同事鎖在外面。

## 權限等級

![Accounts 頁，四種權限各一個人](/images/accounts.webp)

| 等級         | 能做的事                                                                                                                                |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `viewer`     | 只能看看板、卡片跟 roadmap，什麼都不能改。AI client 也只拿得到讀取的工具。自己的密碼跟 API token 還是可以自己管                         |
| `member`     | 用看板跟 AI client：新增、移動、留言、停止、hold、刪除卡片，核准或拒絕 agent 要用的工具                                                 |
| `maintainer` | member 能做的全部，加上改 **Workflow** 頁、管 sprint、改 epic 跟 roadmap，還有從 Jira 匯入卡片                                          |
| `admin`      | maintainer 能做的全部，加上管理帳號、改 tracker、agent、repository、store、版子跟 General 設定、按 **Always allow**，還有匯出與匯入設定 |

權限等級是整個 engine 一個，不分版子。哪個版子給誰看，由 Boards 頁的 **Who sees it** 決定。

Maintainer 可以改流程跟 prompt，但改不了 agent 在機器上被允許做什麼。那是在 Agents 頁設的，只有 admin 進得去。

帳號相關的事只有 admin 能做：

- 重設密碼、停用或刪除帳號、改某人的權限等級，都在 Accounts 頁。
- 停用的帳號不能登入，它的 session 跟 API token 也立刻失效。
- 刪除帳號時，它的 session 跟 token 一起刪掉。這個人寫過的內容，還是顯示原本的名字。
- 最後一個啟用中的 admin，不能被降級、停用或刪除。
- 你不能刪自己。

admin 的 AI client 也能改權限等級、停用或刪除帳號，還有把外部登入的人加進來。建立有密碼的帳號、重設密碼跟產生 API token 只能在看板上做，因為交給 AI 的東西會留在它的對話紀錄裡。一張夾帶惡意文字的卡片，可能會試著說服 AI client 去改別人的權限，所以請讓你的 client 改東西之前先問你。

## 第一個 admin

全新的 instance 沒有 admin，Souzu 用一次性的 setup token 解決這件事：

1. Souzu 啟動時發現沒有啟用中的 admin，就產生一個 setup token，印在啟動的 log 裡，也存進資料夾裡的 `setup-token` 檔案。能執行 engine 的人，兩邊都讀得到。
2. 打開看板，登入頁會要你填 **Setup token**、**Username** 跟 **Password**。用內建帳號的話，這會建立第一個帳號。用外部 API 的話，由你的 API 驗證帳密，通過就把這個人建成 admin。
3. 一有 admin，token 就立刻作廢，檔案也會刪掉。

Log 還會另外印一條帶著 token 的連結。有設 `publicUrl` 就用它組連結，沒設就用本機的位址。打開連結就會自動把 token 填進去。

重啟之後如果還是沒有 admin，會再產生一個新的 token。

## 誰碰得到看板

Souzu 預設只聽 `127.0.0.1`，所以只有你這台機器打得開。

如果 host 不是 loopback 位址、沒開登入、又沒開 `allowInsecure`，Souzu 會拒絕啟動。有開登入、host 又不是 loopback 的時候，必須把 `publicUrl` 設成一個 `https` 的位址。

Souzu 自己不處理 HTTPS。請把它放在會處理 HTTPS 的 reverse proxy 後面，並把 `publicUrl` 設成大家實際打開的位址。

`souzu start --host` 是在自己的網路上試用的捷徑，跟 Vite 的 `--host` 一樣。它會聽所有位址、打開 `allowInsecure`，並把位址印出來。沒開登入的話，同一個網路上的任何人都能叫你的 agent 做事。有開登入的話，密碼是明文在網路上傳的。只在你信得過的網路上用。Docker 的做法在[容器](/zh/guide/container)有說明。

Souzu 也會檢查 `Host` 標頭，以及會改東西的請求上的 `Origin` 標頭。這是為了防止你剛好開著的某個網頁，偷偷對你本機的 Souzu 發請求。

## Token

Token 有兩種，用途不一樣。

**個人 API token** 是你的，給你的 AI client 用。在帳號選單裡產生，只能用在 MCP 的網址上，見[用 AI 操作看板](/zh/guide/ai/mcp)。Souzu 只存雜湊值，所以弄丟了沒辦法再顯示，請產生新的，再把舊的撤銷。

**Run token** 是給 agent 的。每次執行發一個，綁定那張卡跟它底下的 task。Token 只放在 engine 的記憶體裡，執行結束、被停止或被標成 abandoned 的當下就失效。重啟的話，全部都會作廢。Agent 拿不到 tracker 的 token，Jira 的 token 只會在 engine 裡面。

## Secret 怎麼存

你在頁面上輸入的 token 跟金鑰，像是 Jira 的 token、API key、資料庫的連線字串、SSH key，存進 store 之前都會先加密。頁面不會再顯示它們，只會告訴你有沒有設。Log、留言跟 API 的回應裡也不會出現。

加密用的金鑰，有設環境變數 `SOUZU_SECRET_KEY` 就用它。沒設的話，Souzu 第一次要存 secret 時，會在資料夾裡建立 `secret.key`。只拿到資料庫的人，讀不到 secret。整個資料夾連同金鑰一起被拿走，就讀得到了。正式環境請設 `SOUZU_SECRET_KEY`，並且把金鑰跟資料分開放。金鑰不見了或換掉，存過的 secret 就打不開，要重新輸入。怎麼妥善保管，看[備份與搬家](/zh/guide/daily/backup)。

設定檔裡請寫 `${NAME}`，值放在環境變數，或放在設定檔旁邊的 `.env`，並且不要進 git。

設定匯出檔裡沒有 secret。

Agent 只會拿到啟動需要的東西：CLI 跟 shell 要用的環境變數，加上你在那個 agent 頁面給它的。Souzu 自己的環境變數可能放著 tracker 的 token，不會傳給 agent。

### SSH key

SSH key 存起來是加密的，但 git 只能從檔案讀 key。所以 Souzu 還會把每一把解密後，寫進資料夾裡的 `repos/keys/`，權限設成只有檔案擁有者讀得到。用到某把 key 的 repository，會被設成只用那一把。

Agent 跟 Souzu 是同一個作業系統使用者，讀得到這些檔案。所以給 agent 用的 key，權限越小越好：只開一個 repository 的 deploy key，或是專門給機器人用的帳號。

## Agent 能做什麼

每個 agent 在 Agents 頁有一個權限模式：

| Agent  | 模式               | 效果                                         |
| ------ | ------------------ | -------------------------------------------- |
| Claude | Default mode       | 你列的工具直接放行，其他的要等你在看板上核准 |
| Claude | Auto mode          | 由 Claude Code 自己判斷什麼需要核准          |
| Claude | Bypass permissions | 什麼都不檢查                                 |
| Codex  | Workspace write    | Agent 只能寫 workspace，超出的一律拒絕       |
| Codex  | Approve for me     | 由 Codex 自己判斷什麼需要核准                |
| Codex  | YOLO mode          | 沒有沙箱，也不檢查                           |

跳過檢查的模式，只適合 agent 在容器裡跑的時候用。

## Claude 與 Codex 的登入

每個 agent 在 Agents 頁各自選登入方式。怎麼選是你的決定，符不符合服務商的條款，也要你自己確認。下面是摘要，條款會變，決定之前請讀最新的版本。

### Claude

| 選項                                | 用的是什麼                                     |
| ----------------------------------- | ---------------------------------------------- |
| **This machine's claude login**     | Souzu 所在的機器上，Claude Code 已經登入的帳號 |
| **An Anthropic API key**            | 你貼上的 API key，加密存起來                   |
| **A token from claude setup-token** | 你貼上的訂閱 token，加密存起來                 |

Anthropic 的[法律與合規頁面](https://code.claude.com/docs/en/legal-and-compliance)，截至 2026 年 12 月寫的是：

- 用 Claude 訂閱登入，是給個人正常使用 Claude Code 的。訂閱方案公告的用量上限，也是以這種用法為前提。
- 在 Claude 上開發產品或服務的人，包含用 Agent SDK 的，應該用 API key。
- 第三方不可以在自己的應用程式裡提供 Claude.ai 登入，也不可以替其他使用者走某人的訂閱額度送請求，或是收集、保存 Claude.ai 的憑證。

對照到 Souzu：

- 一個人在自己的機器上用 **This machine's claude login**：Souzu 跑的是沒改過的 `claude`，登入也是你自己做的，這最接近條款允許的情況。不過大量、不間斷地跑，可能就碰到「個人正常使用」這個前提。
- 一個團隊共用一台 Souzu，靠某個人的訂閱替其他人跑，就是條款禁止的情況，請用 **An Anthropic API key**。
- **A token from claude setup-token** 是你貼上訂閱 token，由 Souzu 存起來給 CLI 用。在共用的環境裡，這會碰到「收集、保存憑證」那一點，只適合自己用。

要是 Souzu 跑在伺服器上，或是要多人共用，請用 API key。

### Codex

| 選項                           | 用的是什麼                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------------- |
| **This machine's codex login** | Souzu 所在的機器上，Codex CLI 的登入，可以是 ChatGPT 帳號，也可以是 OpenAI Platform 的 API key |
| **An OpenAI API key**          | 你貼上的 OpenAI Platform key，加密存起來，每次執行 Codex 時帶進去                              |

OpenAI 的[驗證說明](https://learn.chatgpt.com/docs/auth)列出 CLI 支援哪些方式。它的[非互動模式說明](https://learn.chatgpt.com/docs/non-interactive-mode)建議自動化用 API key，ChatGPT 管理的登入只適合受信任的私有 CI。團隊或共用的環境，請用 API key。

OpenAI 的[使用條款](https://openai.com/policies/terms-of-use/)限制共用帳號或憑證、用自動化方式擷取資料或輸出，還有規避用量限制。API 的使用適用[商業條款](https://openai.com/policies/business-terms/)。用 ChatGPT 登入的 Codex，你這樣用算不算符合條款，要看你的帳號跟用法。

## 內容與 plugin

任何人能寫進卡片或附上的東西，都當成不可信的內容處理。附件上限 10 MB。只有 PNG、JPEG、GIF 跟 WebP 圖片會在瀏覽器裡直接顯示，其他類型都是下載，SVG 也一樣。Markdown 渲染時 HTML 是關掉的。

Plugin 跟 Souzu 在同一個 process 裡跑，權限一樣大，讀得到它的環境變數跟檔案。跟裝其他相依套件一樣，只裝信得過的來源。
