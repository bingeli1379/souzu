# 備份與搬家

這篇說明要備份 Souzu，或是搬到另一台機器時，要帶走哪些東西，還有設定匯出檔帶了什麼、沒帶什麼。Souzu 還在 beta，升級之前先備份。

## 東西放在哪

一個 instance 就是一個資料夾：`~/.souzu`，或是 `SOUZU_DATA_DIR` 指到的那個資料夾。

```
~/.souzu/
  souzu.config.jsonc     souzu init 寫的，選用
  .env                   選用，放 token
  secret.key             第一次存 secret 時建立
  store.json             Store 頁選的 store，加密過
  store.db               執行、設定、帳號，store 是 SQLite 時才有
  logs/
  boards/<版子 id>/      每個版子一個
    tracker.db           這個版子的卡片放在 SQLite 時才有
    workspaces/          每張卡一個工作資料夾
```

卡片放在 tracker 裡。接 Jira 的話，卡片就是 Jira 上的 issue，要在那邊備份。用 SQLite 的話，卡片在 `tracker.db`。從 GitHub、GitLab 的 issue 拉卡的版子，卡片也是 Souzu 自己存的，放在 `tracker.db`，store 不是 SQLite 的話就在 store 那顆資料庫。在 GitHub、GitLab 上的只有 issue 本身。

設定、帳號跟執行紀錄放在 store 裡。預設是 `store.db`，或是你在 Store 頁選的資料庫。

## SQLite store：整個資料夾帶走

1. 先 `souzu stop` 關掉 engine，這樣才不會有檔案正在寫入。
2. 把整個資料夾複製起來。

備份跟搬家都是這樣做。到新機器上裝好 Souzu，把資料夾放到想放的地方（或用 `SOUZU_DATA_DIR` 指過去），再 `souzu start` 就好。資料夾裡有解開 secret 用的 `secret.key`，要當成密碼檔一樣保管。

`workspaces/` 跟 `logs/` 可能很大。只備份設定跟卡片的話不用帶，不過 workspace 裡可能還有 agent 沒 push 出去的成果。

## 其他資料庫：備份資料庫，另外保管金鑰

Store 用 Postgres、MySQL、SQL Server 或 MongoDB 的話，設定、帳號跟執行紀錄都在那顆資料庫裡，用資料庫自己的工具備份就好。

裡面的 secret（token、API key、SSH key）是加密過的，而金鑰不在資料庫裡。它放在資料夾的 `secret.key`，如果你有設環境變數 `SOUZU_SECRET_KEY`，就是那個值。只備份資料庫、沒有金鑰的話，secret 就拿不回來了。所以要備份 `secret.key`，或是把 `SOUZU_SECRET_KEY` 的值另外存好。

搬到新機器的步驟：

1. 先把舊機器上的 engine 停掉。同一個 tracker 專案有兩個 engine 的話，會搶同一批卡片。
2. 在新機器上裝好 Souzu，把這三樣放進資料夾：`secret.key`（或設成同一個 `SOUZU_SECRET_KEY`）、`store.json`，還有你的設定檔（有的話）。
3. 啟動 Souzu，它就會連到同一顆資料庫。

金鑰要在連資料庫之前就放好。沒有金鑰的時候在 Store 頁存檔，Souzu 會產生一把新的，資料庫裡原本的 secret 就用它解不開了。

用 SQLite 當 tracker 的話，檔案在資料夾的 `boards/<版子 id>/` 底下，這個也要一起帶。

如果金鑰不對，secret 打不開，Souzu 啟動時會講。把正確的金鑰放回去，或是重新填一次 secret 就好。

## 設定匯出檔

齒輪選單裡的 **Export settings** 會下載一個 JSON，裡面是你的設定。**Import settings** 則是把它讀進另一個 instance。

匯出檔可以帶的：

- General 設定
- Agent
- 助理用的 agent 跟 prompt
- Repository 清單
- 版子清單
- 每個版子的流程跟 tracker 設定
- 每個版子的 [roadmap](/zh/guide/daily/roadmap) 設定（有存過的才有）

每一塊一開始都勾著，檔案裡只會有你留著勾的那幾塊。匯入時也只會列出檔案裡有的。檔案只帶某個版子的流程、沒帶版子清單的話，目標上的版子維持原樣。

![Export settings 可以選的部分](/images/export-settings.webp)

沒帶的：secret、帳號、session、API token、SSH key、卡片，還有 roadmap 上的 epic 跟 phase。

匯入的時候，你勾要的那幾塊。勾了的每一塊，都會整塊蓋掉目標原本的，舊的版本還留在歷史裡。接著畫面會列出這幾塊需要的 secret，用跟設定頁一樣的密碼框。目標上已經有同一個 plugin 的話，留空就是沿用原本的值。檔案裡寫成 `${NAME}` 的 secret，匯入時會去讀環境變數，加密之後存起來。

全部檢查過才會寫入。照檔案給的內容 agent 會跑不起來時，例如 API key 留空，或 plugin 的資料夾這台沒有，整份匯入會被拒絕並說明原因，什麼都不會改。

版子的流程、roadmap 跟 tracker 預設寫進目標上同一個 ID 的版子，要寫進別的版子，就在版子名字旁邊的 **Into** 選單改。

想把設定分享給同事，或是換 store 的時候把設定帶過去，用這個。它不能當備份，因為卡片跟帳號都沒有。

不想開看板就想用檔案建一個新的 instance，可以在第一次啟動時帶這個檔案：

```sh
souzu start --import souzu-settings.json
```

也可以改設環境變數 `SOUZU_IMPORT`。只有全新的 instance 才會匯入，已經存過設定的 instance 會直接略過。

匯出跟匯入只有 admin 能做，admin 的 [AI client](/zh/reference/user-mcp-tools#設定) 也可以。

## 相關頁面

- 要升到新版，看[升級](/zh/guide/daily/upgrade)
- 要把 store 換成別的資料庫，看 [Store](/zh/guide/advanced/stores)
- Secret 怎麼加密，看[登入與安全](/zh/guide/advanced/security)
