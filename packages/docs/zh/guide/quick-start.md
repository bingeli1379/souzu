# 快速開始

這篇會帶你在自己的電腦上把 Souzu 裝起來，然後讓 AI 實際跑完一張卡。資料直接用內建的 SQLite，不用先準備 Jira 或資料庫。

## 事前準備

- Node.js 24 以上
- Claude Code 或 Codex 至少裝一個，而且確定能正常使用。安裝方式可以看 [Claude Code](https://code.claude.com/docs/en/setup) 跟 [Codex](https://learn.chatgpt.com/docs/cli) 的官方說明

## 安裝

```sh
npm install --global @souzu/cli@beta
```

## 初始化

```sh
souzu init
```

執行之後會問你幾個問題：

- 設定檔跟資料要放在哪裡，不確定的話用預設的 `~/.souzu` 就好
- 看板要不要登入
- 看板要用哪個 port
- 預設流程要用 Claude Code 還是 Codex

tracker 跟資料庫不會在這裡問。一開始都是用內建的 SQLite，之後想換再到看板上改。

## 檢查環境

```sh
souzu doctor
```

`doctor` 會幫你檢查設定檔、plugin 能不能正常載入、流程跟 tracker 有沒有對上、AI 能不能啟動，也會確認有沒有另一個 Souzu 正在處理同一批卡片。

有問題的話它會一次全部列出來，不會遇到一個就停。只要有一項是 error，exit code 就是 1，只有 warning 的話還是 0。

## 啟動

```sh
souzu start
```

啟動後打開 `http://127.0.0.1:8787`，或是終端機上印出來的網址，就能看到看板。

## 跑第一張卡

1. 打開齒輪選單裡的 **Agents**，設定 AI 要用什麼方式登入。
2. 按下 **Resume**。剛建好的 Souzu 是暫停的，沒按之前不會動任何一張卡。
3. 新增一張卡，寫下想做的事，然後拖到 **Ready to Split**。
4. 稍等一下，卡片會自己移到 **Split Review**，上面會多出 AI 拆好的 task。

   ![停在 Split Review 的卡片，下面是 AI 拆好的 task](/images/split-review.webp)

5. 確認 task 沒問題，就把卡片拖到 **In Progress**。

接著 AI 會一個一個把 task 做完，做完後卡片會移到 **In Review** 等你檢查。

::: tip 該用哪種登入方式
在自己電腦上用的話，AI 可以直接沿用你平常登入的帳號。要給多人共用，或是放在伺服器上自動跑，建議改用 API key。
:::

## 接下來

- [看板](/zh/guide/daily/board)：看板上還能做哪些事。
- [用 AI 操作看板](/zh/guide/ai/mcp)：把你自己的 Claude Code 或 Codex 接上來，不用開看板也能新增、移動卡片。
- [疑難排解](/zh/guide/daily/troubleshooting)：卡片沒有動的時候看這篇。
