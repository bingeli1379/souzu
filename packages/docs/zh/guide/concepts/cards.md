# 卡片

這篇講看板上最常碰到的三樣東西：卡片、卡片底下的 task，還有 AI 每做一次事留下的 Run。看完你會知道卡片上那些標記跟紀錄是從哪來的。

## 卡片

卡片就是 tracker 裡的一張工作單。用內建 SQLite 的話，它是 Souzu 自己存的一筆資料；用 Jira 就是一張 issue；從 GitHub、GitLab 拉進來的，是 Souzu 存的一筆資料，連著它來的那張 issue。畫面上有些地方寫 item，指的是同一個東西。

一張卡片有標題、內文（markdown）、留言、附件，還有它現在放在哪一欄。欄位就是卡片的 status，Souzu 看它在哪一欄，才知道現在輪到誰。欄位怎麼排、誰處理，看[流程](/zh/guide/concepts/flow)。

## task

task 是卡片底下的子單，Jira 上就是 Sub-task。task 只有一層，task 底下不能再放 task。卡片是要交付的事，task 是把它做完要走的幾個步驟。

task 的 status 固定五種，不像卡片的欄位可以自己加減、改名：

| Status          | 意思                 |
| --------------- | -------------------- |
| **To Do**       | 還沒開始             |
| **In Progress** | 正在做               |
| **In Review**   | 做完了，等檢查       |
| **Manual**      | 要人來做，或要人決定 |
| **Done**        | 做完了               |

task 之間可以有相依。一張 task 設了它要等哪幾張，那幾張都 **Done** 之後才輪得到它。相依只能指同一張卡片底下的 task。

```
To Do ──▶ In Progress ──▶ In Review ──▶ Done
  │            │
  └────────────┴──────▶ Manual ──▶ Done    （人做完）
                           └─────▶ To Do    （人交回去）
```

上面沒畫的還有兩條：**In Review** 沒通過會退回 **In Progress**，**In Progress** 也可以退回 **To Do**。

誰能移 task，要看是誰在動：

- AI 用一個 agent 統籌的模式（見[規則](/zh/guide/concepts/rules)）時，它自己照上面的圖移 task。每次移動都得寫一句理由，那句話會變成 task 上的 system 留言，你看得到它為什麼這樣移。它覺得某一步要人決定，就把 task 轉成 **Manual**。
- 用 `dispatch` 的規則時，task 的 status 是 Souzu 照 AI 回報的結果移的，AI 自己不能動。這種模式不走 **In Review**，AI 回報做完，task 直接到 **Done**。
- 你用 task 詳情裡的按鈕移它。**Take over** 是接手，把 **To Do**、**In Progress** 轉成 **Manual**。**Manual** 的 task 做完按 **Mark done**，不想做了按 **Hand back** 交回 **To Do**。誤按的 **Done** 用 **Reopen as To Do** 或 **Reopen as Manual** 改回來，不過只有卡片上沒有 AI 在跑的時候才行。

不管 AI 還是 Souzu，都不會把 **Manual** 的 task 移出來，也不會重開 **Done** 的 task。打回去重做的工作，一律開新的 task。

新增、修改、刪除 task 也一樣，AI 正在做這張卡片的時候不行，會看到 "Stop the agent first"。要改的話先按 **Stop**。

### 誰建的 task

卡片詳情的 **Tasks** 清單，每張 task 旁邊標著它的 origin，也就是誰建的：

- `splitter`：AI 建的。拆 task 的規則跑完留下的，或 AI 做事做到一半自己加的。
- `human`：人建的。你在卡片上按 **Add task** 加的，或直接在 Jira 上建的 Sub-task。

**Add task** 可以選 task 一開始放在 **To Do** 還是 **Manual**。

### 手動 task

**Manual** 的 task 是要人做的步驟，比方要你去後台開個設定，或是有件事要你拍板。AI 拆 task 時覺得某一步要人做，會直接把它建成 **Manual**，你也可以自己加。

AI 把能做的 task 都做完、只剩 **Manual** 的時候，它會回報 `blocked_manual`，卡片跑到失敗欄（預設流程是 **Blocked**）。你把那些 **Manual** 的 task 都做完，Souzu 會自己把卡片送回原本做事的那一欄，不用你手動拖，細節在[流程](/zh/guide/concepts/flow)。

## Run

Run 是 AI 在一張卡片或一張 task 上做一次事的紀錄。每次規則派 agent 出去，就產生一筆。

一筆 Run 記著幾件事：哪條規則派的、用哪個 agent、這是第幾次嘗試、怎麼結束的（結果，英文叫 outcome），還有 agent 交代的一兩句總結。這些都會出現在卡片詳情右邊的 **Activity**，跟移動、刪附件這類系統紀錄混在一起，新的在上面。**Comments** 那一區只放人跟 agent 講的話。

同一張卡片或同一張 task，同一時間最多一個 Run 在跑。卡片自己的 Run 跟它底下 task 的 Run 也不會同時存在：只要有一張 task 的 Run 還活著，Souzu 就不會去認領那張卡片。

### 嘗試次數

Run 上有個 attempt，是同一張卡片在同一條規則上的第幾次嘗試。

它不是「失敗了幾次」。只有上一個 Run 是中途斷掉的（engine 當機、agent 沒結束就消失，租約過期後 Souzu 把它標成 `abandoned`），數字才會加一。上一個 Run 不管是做完、失敗還是被你停掉，下一個都從 1 重新算。所以你把失敗的卡片拖回去重跑，次數是清掉的。

嘗試次數超過規則的上限，Souzu 就不再派 agent，改記一筆「放棄」的 Run，把卡片送去規則設的出口。卡片上會標 **Gave up after N tries**。上限怎麼設看[規則](/zh/guide/concepts/rules)。

用 `dispatch` 的規則是以 task 為單位算，而且 `failed` 也會累計，因為失敗的 task 會回到 **To Do** 重派。到了上限，那張 task 轉成 **Manual**，留一則留言說明。

## 附件

卡片詳情右邊的 **Attach** 可以傳檔案，單檔上限 10 MB。圖片可以按 **Insert** 放進內文。刪掉附件就真的沒了，救不回來。

AI 開始做事時，可以列出卡片跟底下每張 task 的所有附件（不管內文有沒有連到），也讀得到內容：圖片它看得到，文字檔讀文字，其他格式拿到原始檔案。所以截圖、規格書、log 直接附上去就好，不用貼進內文。

## hold 跟 Blocked

這兩個很像，但是不同的東西。

**hold** 是你叫 AI 別碰這張卡。卡片貼著 hold label（預設叫 `hold`），Souzu 就不會認領它，已經在跑的 Run 也會被取消。卡片詳情的 **Hold** 按鈕會貼上它，**Release** 拿掉；直接在 Jira 上貼 label 也算。label 的名字可以在 **Workflow** 的 Hold 區改。

**Blocked** 是一個欄位，通常是流程裡的失敗欄。Souzu 發現 AI 卡住了（失敗、放棄，或只剩人要做的 task），就把卡片送到那裡等你。

按 **Stop** 會同時停掉執行中的 Run 跟貼上 hold，不然卡片還在 AI 負責的欄位，下一輪又會被撿起來重跑。之後想讓它繼續，按 **Release**。停止與復原的細節看[停止與復原](/zh/guide/daily/stop-and-recover)。
