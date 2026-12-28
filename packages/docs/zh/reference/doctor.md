# doctor

`souzu doctor` 會把所有檢查都跑完，再把全部的結果列出來，不會遇到第一個問題就停。`souzu start` 跑的是同一組檢查，所以 `doctor` 報的問題，就是啟動時會碰到的問題。

```sh
souzu doctor [--config <file>]
```

## 怎麼看輸出

每個結果是一行：

```
error: tracker @souzu/jira-cloud on Main: ...
warning: agent claude-main: ...
```

先是等級，再來是這個結果跟誰有關，最後是訊息。最後一行是統計：`doctor: <n> errors, <m> warnings`。

| 等級      | 意思                           | exit code        |
| --------- | ------------------------------ | ---------------- |
| `error`   | 有東西壞了。                   | 只要有一個就是 1 |
| `warning` | 有東西不會照你預期的方式運作。 | 不影響           |

同樣的結果在啟動時效果不一樣。設定檔、store、已存的設定或 auth plugin 出 error，或是同一個專案上已經有另一個 engine，`start` 會停下來。tracker 的結果只會印出來，`start` 照常啟動。有 error 的 agent 不會被使用：在它通過檢查之前，用到它的規則都不會開始任何 Run。

結果裡有看板名稱的（`... on Main`），代表這項檢查是針對那個看板的 tracker 跟流程跑的，每個看板各自檢查。

## 檢查的順序

1. 設定檔。
2. store。
3. 已存的設定：agent、repository、看板、tracker、輪詢間隔，還有每個看板的流程。
4. 每個看板：tracker、有沒有另一個 engine 在跑它、流程跟 tracker 對不對得上，接 Jira 的還有 roadmap 要寫的東西。
5. 規則有用到的 agent。
6. 有設 `auth` 的話，檢查 auth plugin。

第 1、2、3 步只要有一步失敗，`doctor` 報完那個結果就停了，因為後面的檢查要靠它才做得下去。第 4 到 6 步會把找到的全部報出來。

`doctor` 不會寫出 `secret.key`，最多只是讀它。

## 設定檔

顯示為 `config`。訊息會點出是哪個 key，欄位的說明在[設定檔](/zh/reference/config)。

| 訊息                                                                                            | 怎麼處理                                                                                                   |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `config file not found: <path>`                                                                 | `--config` 給的路徑不存在，把路徑改對。                                                                    |
| `config <key>: not a field of the config file (...)`                                            | 有 key 打錯，或是不該放在設定檔裡。訊息裡會列出允許的最上層 key。                                          |
| `config <key>: environment variable <NAME> is not set`                                          | 檔案裡的 `${NAME}` 沒有值。設定那個環境變數，或是放進設定檔旁邊的 `.env`。                                 |
| `config server.host must be a string`                                                           | `server.host` 是空的，或不是文字。                                                                         |
| `config server.port must be a port number`                                                      | `server.port` 不是 1 到 65535 的整數。                                                                     |
| `SOUZU_PORT must be a port number`                                                              | 環境變數 `SOUZU_PORT` 不是 port 號碼。                                                                     |
| `config server.publicUrl must be a URL`                                                         | `server.publicUrl` 不是有效的網址。                                                                        |
| `config auth.plugin must be a package name or a folder`                                         | `auth` 少了 `plugin`，或它不是文字。`store.plugin` 也有一樣的訊息。                                        |
| `config auth.session.ttl must be a length such as 30m, 24h, 7d, or "never"`                     | 要寫整數加上 `m`、`h` 或 `d`，或是 `"never"`。                                                             |
| `config server.host is <host> with no auth: ...`                                                | server 監聽 localhost 以外的位址，卻沒有人要登入。設定 `auth`，或是把 `server.allowInsecure` 設成 `true`。 |
| `config server.publicUrl must be the https address people open when server.host is <host>, ...` | 把 `server.publicUrl` 設成 Souzu 前面那層 proxy 的 https 位址，或是把 `server.allowInsecure` 設成 `true`。 |

檔案不是合法的 JSON（註解跟尾逗號沒問題）的話，會直接顯示解析器自己的錯誤訊息。

## store

顯示為 `store <plugin>`，是在看板上選的就會再加上 `(picked on the Store page)`。意思是 store 打不開。訊息會以 `plugin "<name>":` 開頭，後面接下面其中一個步驟：

| 步驟           | 意思                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `resolve`      | Souzu 找不到這個套件。它會先找設定檔所在的資料夾，再找 Souzu 本身安裝的位置。執行 `souzu plugin add <package>` 安裝。     |
| `import`       | 套件找得到，但載入時出錯，後面接的是原本的錯誤。                                                                          |
| `check export` | 這個套件不是 Souzu plugin、它的 `apiVersion` 跟這版 Souzu 要的不一樣，或是它沒有提供 store。請裝跟你的 CLI 對得上的版本。 |

再後面是 plugin 自己的錯誤，例如連線被拒絕或密碼錯誤。

## 已存的設定

顯示為 `settings`。store 裡已存的設定讀不出來，或是存的 plugin 選項不合法，訊息會說是哪一個。最常見的原因是已存的 secret 打不開：

| 訊息                                                                                                               | 怎麼處理                                                                           |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `a saved secret cannot be opened: the key in secret.key or SOUZU_SECRET_KEY is not the one it was saved with. ...` | 把原本的金鑰放回 `secret.key` 或 `SOUZU_SECRET_KEY`，或是到看板上重新輸入 secret。 |

## Tracker

顯示為 `tracker <plugin> on <board>`。

| 訊息                                                                  | 等級    | 怎麼處理                                                                                                                                                                     |
| --------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| plugin 自己的錯誤，像是 token 不對或連不上主機                        | error   | tracker 打不開，到看板上檢查它的設定。                                                                                                                                       |
| `no agent starts yet: <status>, ... have no status in the tracker...` | warning | 流程用到的 status，tracker 上沒有。卡片照樣看得到，只想看卡可以放著。要讓 agent 做事，到 Workflow 頁把它們對應好。tracker 可以建立 status 的話，也可以從那裡直接 push 過去。 |

流程的規則有用到轉移的話，Jira 還多這幾項檢查：

| 訊息                                                                          | 等級    | 怎麼處理                                                                                                                                                                                     |
| ----------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no workflow for <kind> issue type <ids>`                                     | error   | Jira project 沒有那個 issue type 的 workflow。                                                                                                                                               |
| `Jira does not let a <kind> go from <from> to <to>, which a rule does: ...`   | error   | 有規則要把卡片從一個 status 移到另一個，但 Jira 的 workflow 不允許，agent 做完卡片會卡住。到 Jira 加上這個轉移，或是改規則。                                                                 |
| `agents leave <type> cards alone: ...`                                        | warning | 這種 issue type 的 workflow 少了規則會用到的 status，所以 agent 不碰這種卡。到 Jira 補上 status，或是把這種 type 從 **Issue types for items** 拿掉。agent 本來就不用做這種卡的話，可以不管。 |
| `cards in <kind> status <status> do not show on the Jira board "<name>", ...` | warning | Jira 看板上沒有任何一欄放這個 status，卡片在那裡看不到，agent 照樣會做。有人在看那個 Jira 看板的話，把它加進某一欄。                                                                         |
| `the Jira board "<name>" has its columns in another order than here ...`      | warning | 第一個 Jira 看板的欄位順序，跟流程裡各站的順序不一樣，不影響運作。Workflow 頁可以 push 順序。                                                                                                |
| `the Jira account cannot manage sprints in <project>: ...`                    | warning | 看板有用 sprint，但帳號沒有 Jira 的 Manage sprints 權限。卡片照樣會跑，只是在 Souzu 建立、開始、完成 sprint 會失敗。到 Jira 把權限開給這個帳號。                                             |

GitHub、GitLab 跟 SQLite 的 tracker，除了能不能打開，還有 status 對不對得上之外，沒有別的檢查。

## Roadmap

顯示為 `roadmap on <plugin> on <board>`，只有接 Jira 的看板有，而且只有 `souzu doctor` 會跑。啟動 Souzu 時不跑，engine 不靠 roadmap 也能運作。

| 訊息                                                                                 | 等級    | 怎麼處理                                                                                                             |
| ------------------------------------------------------------------------------------ | ------- | -------------------------------------------------------------------------------------------------------------------- |
| `the epic's screen in <project> has no <field> (<id>): ...`                          | warning | roadmap 會寫 epic 的 Start date、Due date 跟 label。到 Jira 把這個欄位加到 epic 的畫面上，不然那部分只會留在 Souzu。 |
| `this Jira site has no Start date field: ...`                                        | warning | 只會寫 Due date。                                                                                                    |
| `project <project> has no epic issue type for the roadmap to plan`                   | warning | 這個專案沒有 epic，roadmap 上不會有任何一列。                                                                        |
| `souzu's Jira account needs Administer projects on <project> to make components ...` | error   | roadmap 設定把 category 放在 component。到 Jira 把權限開給這個帳號，或改回用 label。                                 |

## Engine

顯示為 `engine on <board>`。

| 訊息                                                                                     | 怎麼處理                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `another engine runs the rules on this project: <id>, seen <n>s ago. Stop it first; ...` | 另一個 Souzu 正在輪詢同一個專案。兩個 engine 會搶同一張卡，所以要停掉其中一個。engine 最後一次的活動訊號，距離現在不到三個輪詢間隔，就算它還活著。它如果是當掉的，等過這段時間就好。 |

## Agent

顯示為 `agent <name>`。只會檢查有規則用到的 agent。

| 訊息                                                                                                     | 等級    | 怎麼處理                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<command> does not run: ...`                                                                            | error   | 找不到 CLI，或它的 `--version` 失敗。Claude Code 用 `curl -fsSL https://claude.ai/install.sh \| bash` 安裝，Codex 用 `npm install -g @openai/codex`。有自訂 `command` 的話，檢查那個路徑。 |
| `allowedTools is empty: the agent can call the souzu tools and nothing else, so it cannot change a file` | warning | `permissions` 是 `allowlist` 的 Claude agent，沒有放行任何 tool。到 Agents 頁加上它需要的 tool。                                                                                           |
| `plugins: <source> could not be fetched (...); running on <commit>`                                      | warning | plugin 來源抓不下來，agent 會用上一次的 commit 跑。                                                                                                                                        |
| `plugins: <source> did not load: ...`                                                                    | error   | Claude Code 沒有載入那個 plugin 資料夾，訊息會說原因，例如少了 `.claude-plugin/plugin.json`。                                                                                              |
| `plugins: <skill> did not load: its SKILL.md has to start with a name and a description`                 | error   | 在那個 skill 的 `SKILL.md` 開頭補上 `name` 跟 `description`。                                                                                                                              |
| `mcpServers: <name> needs a sign-in: ...`                                                                | error   | 在 MCP server 的 headers 或環境變數給它 token，或是在這台機器上登入一次。                                                                                                                  |
| `mcpServers: <name> is <status>`                                                                         | error   | MCP server 沒有連上。status 是 Claude Code 回報的，它沒列出這個 server 的話就是 `missing`。                                                                                                |
| `<command> printed no init line within 60s`、`<command> exited with <code> before its init line`         | error   | Claude Code 還沒走到列出 MCP server 跟 plugin 那一步。自己手動執行看看原因。                                                                                                               |

前三列，Claude agent 都會檢查（第一列 Codex agent 也會）。其他的只在 agent 有 `mcpServers` 或 plugin 的時候才跑，因為它們要先啟動一次 Claude Code，看它實際載入了什麼。

agent 自己的選項有錯，像是 `options.auth must be inherit-login, api-key or oauth-token`，或是 `options.auth api-key needs options.env.ANTHROPIC_API_KEY`，也會用同樣的 `agent <name>` 當開頭。

## Auth

顯示為 `auth <plugin>`。auth plugin 載入失敗。訊息跟 store 一樣，也是 `resolve`、`import`、`check export` 這幾個步驟。
