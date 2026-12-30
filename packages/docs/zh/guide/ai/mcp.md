# 用 AI 操作看板

Souzu 在 `/mcp` 提供一個 MCP 入口，給你自己的 Claude Code 或 Codex 用。這篇說明怎麼連上去，之後新增卡片、移動卡片、回覆 agent，都可以不用開看板。

## 能做什麼

你的 AI client 是以你的身分登入的。看板上你能做的事，它大多也能做：列出卡片、新增跟編輯、在 status 之間移動、留言、傳附件、hold 跟 release、停掉一次執行、暫停跟恢復 engine，還有核准或拒絕 agent 要用的工具。移動、hold、停止這類動作，都會當成你做的記在 Activity 裡，權限也不會超過你自己的。

設定頁它也能改，像流程、tracker、agent 跟別人的權限，前提是你自己的權限改得了。這些修改 Souzu 不會像[看板上的助理](/zh/guide/ai/assistant#確認修改)那樣跳出來等你確認，所以請讓你的 client 在呼叫會改東西的工具之前先問你。不然讀到一張夾帶惡意文字的卡片，它可能就照著改了。

secret 只能在看板上填：token、密碼、SSH key 不會給 client 看，它送過來也會被拒絕。同樣的原因，建立有密碼的帳號、重設密碼跟個人 API token 也只能在看板上做。

所有工具的清單，見 [User MCP 工具](/zh/reference/user-mcp-tools)。

## 網址

網址就是看板的網址後面加 `/mcp`：

```
http://127.0.0.1:8787/mcp?board=main
```

`board` 指定哪個版子。每個版子有自己的卡片跟流程，所以各有各的網址。打開那個版子時，瀏覽器網址列裡的 `board=...` 就是它的 id。第一個版子的 id 預設是 `main`，除非有人改過。不寫 `board` 的話，連到的是你看得到的第一個版子。

連上之後，client 也可以呼叫 `list_boards` 看有哪些版子。

## 取得 token

沒開登入的話，這一步可以跳過，入口不用 token。

開了登入，AI client 沒辦法填登入表單，所以改用個人 API token：

1. 打開右上角的帳號選單，選 **API tokens**。
2. 取個看得出用在哪的名字，像是 `Claude Code on my laptop`。想設到期日也可以，預設不會過期。
3. 按 **Create**，然後把 token 複製下來。它只會顯示這一次。

Token 屬於你，只能用在 `/mcp`，權限跟著你的 access 走。所以 admin 把你降級或停用你的帳號，token 的權限也同時跟著變。你可以在同一頁看到自己所有的 token，隨時按 **Revoke** 撤銷，撤銷馬上生效。

Token 的地位等同密碼，拿到的人就能以你的身分做事。

## Claude Code

```sh
claude mcp add --transport http souzu "http://127.0.0.1:8787/mcp?board=main" \
  --header "Authorization: Bearer <你的 token>"
```

沒開登入就把 `--header` 那行拿掉。接著在 Claude Code 裡執行 `/mcp`，確認 `souzu` 顯示已連線。

習慣直接改設定檔的話，在 `mcpServers` 底下加這段也一樣。專案的 `.mcp.json` 或是 `~/.claude.json` 都可以：

```json
"souzu": {
  "type": "http",
  "url": "http://127.0.0.1:8787/mcp?board=main",
  "headers": {
    "Authorization": "Bearer ${SOUZU_USER_MCP_TOKEN}"
  }
}
```

`${SOUZU_USER_MCP_TOKEN}` 會在 Claude Code 啟動時從環境變數讀進來，token 就不用寫死在檔案裡。沒開登入就把 `headers` 整段拿掉。

## Codex

在 Codex 的 `config.toml` 加上這個 server：

```toml
[mcp_servers.souzu]
url = "http://127.0.0.1:8787/mcp?board=main"
bearer_token_env_var = "SOUZU_USER_MCP_TOKEN"
```

Codex 是從環境變數讀 token 的，所以在啟動 Codex 的 shell 裡，要先把 `SOUZU_USER_MCP_TOKEN` 設成你的 token。沒開登入就不用寫 `bearer_token_env_var` 那行。

Server 的名字請用 `souzu`，不要用 `souzu_run`。`souzu_run` 是 Souzu 自己派 agent 時用的名字，兩邊不要撞名。

## 網址不同的時候

Engine 跑在別台機器的話，把網址裡的 `127.0.0.1:8787` 換成它的位址，跟你打開看板用的位址一樣就行。看板前面有 HTTPS 的話，就用 `https://` 開頭的那個。

## 可以怎麼叫它

連上之後，直接用平常講話的方式跟你的 client 說要做什麼，它會自己挑 tool。幾個例子：

- 「看板上現在有什麼？哪些卡在等我？」會用 `list_board` 讀整個看板。
- 「開一張卡，要在報表頁加 CSV 匯出，開好送去 Ready to Split。」會先 `create_item` 再 `move_item`，那個 status 的規則接著就會派 agent。
- 「TSK-12 在問日期要用什麼格式，跟它說用 ISO 8601。」會用 `answer_item` 回覆 agent，卡片回到原本停下來的那一步。
- 「有沒有 agent 在等我核准？」會用 `list_approvals` 列出來，你可以一個一個核准或拒絕。
- 「TSK-7 的 agent 方向錯了，先停掉。」會用 `stop_run`，卡片也會跟著被 hold。

## 注意事項

這個入口只認 `Authorization: Bearer` 標頭，看板登入用的 cookie 在這裡不算數。

請你的 AI client 做事時，想成是你自己在看板上操作。如果有 agent 正在處理某張卡片，要改 task 就得先把 agent 停掉，跟看板上一樣。`stop_run` 這個工具就是做這件事的。
