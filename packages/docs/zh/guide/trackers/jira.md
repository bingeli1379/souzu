# Jira Cloud

這篇說明怎麼讓 Souzu 讀寫 Jira Cloud 的一個 project：Tracker 頁要填什麼，Souzu 的流程怎麼對到 Jira 的 status，還有兩個 Souzu 同時接一個 project 會怎樣。

Jira 跟 CLI 一起裝，不用另外裝 plugin。

## 開始前

你需要一個 Jira Cloud 的 project，跟一組 Atlassian 帳號的 API token。Souzu 用這個帳號操作 Jira，所以它寫的留言、建的 task 在 Jira 上都顯示成這個帳號。用你自己的帳號可以，另外開一個給 Souzu 用的 bot 帳號也可以。

Souzu 寫的留言開頭會多一行「souzu · agent」之類的標記，看得出是 AI 還是人寫的。從看板上留言的話，看板會顯示你登入的名字，不過在 Jira 網頁上看到的還是那個 token 的帳號。

## 在 Tracker 頁填

打開齒輪選單的 **Tracker**（要 admin 才看得到），**Kind** 選 Jira。

![Tracker 頁，填好一個 Jira project](/images/tracker-jira.webp)

| 欄位                            | 填什麼                                                                                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Jira URL**                    | 你的 Jira 網址，像 `https://<site>.atlassian.net`                                                                                  |
| **Email**                       | token 所屬帳號的 email                                                                                                             |
| **API token**                   | 剛建的 API token。存檔後不會再顯示，只看得到「已設定」，之後想換再按 Replace                                                       |
| **Project key**                 | project 的 key，像 `KAN`                                                                                                           |
| **Issue types for items**       | 哪些 issue type 算一張卡。新建的卡用清單裡第一個 type                                                                              |
| **Sub-task type for new tasks** | Souzu 建 task 時用的 sub-task type。item 底下不管什麼 type 的 sub-task，Souzu 都當成它的 task                                      |
| **Link type that means blocks** | 表示「擋住」的 link type，task 之間的先後順序靠它。Jira 有 `Blocks` 的話，清單裡就只有它                                           |
| **Only items assigned to**      | 選填。選了人，AI 只接指派給他的卡，空著就是大家的卡                                                                                |
| **More text fields to read**    | 選填。要一起讀的 Paragraph 欄位，會顯示在描述上面，也會跟描述一起交給 AI。在卡片上改了會存回 Jira，所以 issue 的畫面上要有這個欄位 |

你不用自己去 Jira 抄 id。**Jira URL**、**Email**、**API token** 跟 **Project key** 填好、游標離開欄位後，Souzu 會自動去 Jira 查，下面幾個選單就會列出名字。必填的選單查完會先幫你選好，不對再改。只有一個選項的就直接填好、不顯示，sub-task type 跟 link type 常常是這樣。**Issue types for items** 預設全選，Epic 這種比一般 issue 高一層的 type 不會列出來。

**Only items assigned to** 只決定 AI 接誰的卡。看板上要看誰的卡，是在看板上自己選，跟這個欄位無關。

存檔就直接生效，不用重啟。

### 換 project 或換設定

改了 project 之類的設定，看板上要是空的，而且沒有 AI 在跑，才存得下去。卡片不會跟著搬到新的 project。只換 **API token** 不受這個限制，換 **Only items assigned to** 也不用清空看板。

**Issue types for items** 看板上有卡也能改。多勾一種隨時可以。拿掉一種的時候，看板上還有那一種的卡就存不下去，會列出是哪幾張。

## Souzu 看得到哪些卡

Souzu 看的是這個 project 的第一個看板：

- 看板有用 sprint，只看進行中的 sprint 裡的卡。沒有 sprint 在進行的時候，一張都看不到。在 Souzu 新建的卡會放進進行中的 sprint。
- 看板沒用 sprint，全部的卡都看得到。

所以卡片「明明在 Jira 上卻沒出現在 Souzu」，先確認它在不在進行中的 sprint。

Sprint 也可以在 Souzu 裡管：在 Backlog 頁排卡、建 sprint、開始，在看板上完成，都會寫回 Jira。Jira 帳號要有 Manage sprints 權限。怎麼用看 [Sprint 與 backlog](/zh/guide/daily/sprints)。

Jira 的看板也可以把 backlog 關掉，這時 Souzu 就沒有 Backlog 頁。管理員可以從 Souzu 打開：打開 **View** 選單，選 **Turn on the backlog…**，確認就好。這會在 Jira 上幫整個 project 打開 backlog，用這個 project 的人都看得到。卡片全部留在看板上，之後就能把不想 focus 的卡收進 backlog。Jira 帳號要是 project admin，不是的話 Souzu 會說明，請 Jira 管理員到看板的 Features 打開。Souzu 不幫忙開 sprint，因為 Jira 開 sprint 時會把看板上所有卡都丟進 backlog。

## 流程怎麼對到 Jira 的 status

Souzu 的流程是一串 status，每個 status 是看板上的一欄。每個 status 要對到一個 Jira 的 status，對法在齒輪選單的 **Workflow** 頁，每個 status 底下的 **Tracker status** 選單。

接上 Jira 的時候，同名的會自動對好，卡片一開始就在對的欄位。Jira 是中文介面也對得到，因為 Souzu 會看翻譯前的名字，**進行中** 就是 In Progress。

- **只想看卡片**：到這裡就好了。沒對到的 status 會讓看板上方一直有一個 **No agent starts yet** 的提醒，放著沒關係。
- **要讓 AI 做事**：打開 Workflow 頁，按 **Match the rest for me**，剩下的會先照名字對，沒有同名的就跟流程裡前一個共用。看過沒問題再按存檔，存完 AI 就會開始接有規則在看的那幾欄的卡。

剛好全部都對到的時候，Souzu 會先把 engine 暫停，免得 AI 一接上就去做大家正在做的卡。看過 Workflow 再按 **Resume**。

```
Souzu 的 status          Jira 的 status
To Do          ───┐
                  ├───▶  To Do
Refining       ───┘
Ready to Split ──────▶  Ready to Split
In Progress    ──────▶  In Progress
```

幾個 Souzu 的 status 可以對到同一個 Jira status。上面的 To Do 跟 Refining 就共用 Jira 的 To Do，這樣你的 Jira 看板只有三、四欄，也跑得動完整的流程。共用的時候，卡片在 Souzu 裡是哪一個，Souzu 自己記著。Jira 上沒有這筆紀錄的卡，會算在共用那組排最前面的那個 status。

兩個共用同一個 Jira status 的 status 之間移動，Souzu 不用去動 Jira。

這裡有兩個要小心的地方：

- 共用的那一組換了排最前面的 status，原本在 Jira 上沒有紀錄的卡，會整批跑到新的第一個。
- 一個 status 被改成對到別的 Jira status，或是被拿掉的時候，上面不能還有卡或 task，存檔會擋下來，並列出是哪幾張。

Jira 裡有 status 但 Souzu 沒有任何一個 status 對到它，那些卡會出現在 **Cards in a status no station has show in** 選的那一欄，預設是新卡進來的那一欄。這裡的 station 指的就是上面清單裡的 status。把卡從那欄拖走的時候，Souzu 是照卡在 Jira 真正的 status 去轉。

### 不同 issue type 用不同的 workflow

**Tracker status** 的選單會列出每一種 issue type 的 status，只有部分 type 有的會寫明，像 **In Review (not on Bug)**。

某一種 type 少了規則會用到的 status 時，AI 不會碰那種卡，免得做完了卡片卻搬不過去。人還是可以照常移動它，要拖進它沒有的 status 時，Souzu 會說明不行的原因。Workflow 頁上方的 **Tracker check** 會寫是哪種 type、少了哪些。

### task 的 status

task（Jira 的 sub-task）固定走五個步驟。同一頁下面的 **Task statuses in the tracker** 讓你挑每個步驟放在哪個 Jira status。步驟也能共用，這時 Jira 上顯示的是排最前面的那個。選 Not used 的步驟，就不會有 task 走到那裡。

### 為每個沒用到的 status 補一欄

Jira 裡有 status 沒被任何 status 用到時，Workflow 頁會多一顆 **Add the tracker's other status**（有好幾個的話是 **Add the tracker's other N statuses**）。按了之後，每個沒用到的 Jira status 都會補成一個新的 status，順序照 Jira 看板的欄位，名字照 Jira 的。存檔之前都還能改。

### 把 status 推回 Jira

反過來，你在 Souzu 把流程排好了，Jira 那邊還沒有對應的 status，可以用 **Push the statuses to the tracker**。這顆按鈕在 Workflow 頁的 status 清單下面，只有 admin 推得動。如果 Souzu 檢查出 Jira 缺 status 或看板欄位的順序不一樣，頁面上方的 **Tracker check** 警告也會附上這顆按鈕。

按下去不會直接動 Jira，會先出現預覽，列出：

- 會新增哪些 status。Jira 已經有同名的就直接用，不會重複建。新增的 status 在 Jira 上可以從任何 status 轉過去。
- 哪些 Jira 的 status 沒有任何 status 用到，所以會留著。

你確認（按鈕是 **Add them and order the board**，沒有要新增的話是 **Order the board**）之後，Souzu 才會把新的 status 加進 Jira，再把 Jira 看板的欄位排成 Souzu 的順序，最後把新的 status 填進 **Tracker status**。這時表單只是填好了，要按存檔才算數。

幾件事先知道：

- 這會改 Jira project 的 workflow，所有用這個 project 的人都會看到。
- 只支援 team-managed 的 project。company-managed 的 workflow 是好幾個 project 共用的，要請 Jira admin 去改，Souzu 會直接回報這一點。
- 「Issue types for items」選的這些 type 要共用同一個 workflow，不然 Souzu 不知道該改哪一個，會請你先改成共用同一個的 type。
- 沒有 status 用到的 Jira status 不會被刪。Jira 的公開 API 刪不掉 status，要刪的話到 Jira 自己的 workflow 編輯器去刪。

## 兩個 Souzu 接同一批卡

同一批卡只能有一個 Souzu 在處理，不然兩邊會各派一個 AI 去做同一張卡。為了擋住這件事，Souzu 每輪都會在 Jira project 上寫一筆心跳，記著自己還活著。

另一個 Souzu 要啟動時，如果看到這筆心跳在三輪 poll 之內，而且兩邊會搶同一批卡，它就拒絕啟動，並說出是哪一個 Souzu 在跑。所謂搶同一批卡，是任何一邊沒有設 **Only items assigned to**，或是兩邊設了同一個人。`souzu doctor` 也會檢查這一項。

所以想讓兩個人各跑自己的 Souzu、接同一個 project，各自設 **Only items assigned to** 成自己就好。

正常關掉（`souzu stop` 或 Ctrl+C）會把心跳清掉，下一個 Souzu 馬上就能啟動。被強制殺掉的話，心跳會留著，三輪 poll 之後才過期。

要是 Souzu 寫不進這筆心跳，它還是會照常跑，只是少了這層保護，log 裡會留一行說明。

## Jira 的內容在 Souzu 裡長什麼樣子

Jira 的描述跟留言用的是 Jira 自己的格式，Souzu 在看板上顯示成 markdown。大部分內容，像標題、清單、程式碼區塊、連結、粗體斜體、圖片，都可以直接對應。

markdown 表達不了的，像 @提到某人、表格、panel、表情符號、日期、status 標籤和智慧連結，Souzu 會換成一個 embed token，長得像這樣：

```
[[embed:@Eli|eyJ0eXBlIjoibWVudGlvbiIs…]]
```

`|` 前面是顯示用的標籤，`|` 後面是 Jira 原本那段內容。在看板上它是一個小標籤，不是那串字。存回 Jira 的時候，Souzu 會把原本的內容原樣放回去，所以你在看板上改前後的文字，不會弄壞它。

要留意的是，把 embed token 刪掉，Jira 上那段內容也跟著刪掉。想改那段內容的話，到 Jira 裡改。

另外，底線、文字顏色、上下標和對齊在 markdown 沒有對應的寫法，從看板存回 Jira 之後這些格式會不見，文字還在。

## Roadmap

[Roadmap](/zh/guide/daily/roadmap#接-jira-時) 上的 epic，Start date、Due date、tag、category 都存在 Jira。epic 的畫面上要有 **Start date**、**Due date** 跟 **Labels**，跑 `souzu doctor` 可以確認。

## 把 Jira 的卡搬到本機看板

不想接 Jira、想直接把卡放在 Souzu 的話，可以用檔案搬過來。自己存卡片的版子都可以，admin 跟 maintainer 能用。接 Jira 的版子選單裡沒有這一項，因為卡本來就在那裡。

1. 在 Jira 列出要搬的卡，匯出成 CSV，選全部欄位。只匯出目前欄位也可以，但不會有描述跟留言。
2. 在 Souzu 打開齒輪選單，選 **Import from Jira**，挑剛剛的檔案。
3. 看一下 Souzu 猜得對不對：每種 issue type 要變成卡片、epic、卡片底下的 task，還是不要；每個 Jira status 要放到哪一欄。自訂欄位可以勾起來接在描述下面。版子有打開 **Acceptance criteria** 的話，驗收條件會放進那一欄。

   ![Souzu 從匯出檔猜的對應：issue type 跟 status](/images/import-jira.webp)

4. 選要放到看板還是 backlog，按 **Import**。

卡號會照 Jira 的，像 `CDPP-12`。標題、描述、epic、sub-task、label、到期日、Story points 跟留言都會一起過來。版子上剛好有一個同名的人，就會指派給他。附件、sprint 跟優先順序不會過來。

同一份檔案可以再匯一次，已經在版子上的卡不會動。匯完之後兩邊就各走各的，一邊改了，另一邊不會跟著變。

如果有卡會落在 AI 會接手的那一欄，Souzu 會先把 engine 暫停。看過看板沒問題，再按 **Resume**。

Jira 匯出的欄位名稱跟著匯出那個帳號的語言走，Souzu 看得懂英文跟繁體中文。
