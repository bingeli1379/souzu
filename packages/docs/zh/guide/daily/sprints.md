# Sprint 與 backlog

這篇講怎麼把卡分成看板上跟 backlog 裡兩邊：看板只放現在要做的卡，其他的收在 backlog。想要的話，還可以用 sprint 一段一段排工作。

## 哪些版子有

- SQLite、Postgres、MySQL、SQL Server、MongoDB：一定有 backlog，sprint 可以開也可以不開。
- Jira：看板有開 sprint 功能就有 sprint 跟 backlog。Sprint 存在 Jira 上，在 Souzu 建立、開始、完成，都會寫回 Jira。Jira 帳號要有 Manage sprints 權限，沒有的話 [`souzu doctor`](/zh/reference/doctor) 會提醒你。沒開 sprint、但在 Jira 看板設定打開 backlog 的 Kanban 看板，也有 backlog，在 Souzu 把卡搬上看板或搬回 backlog 都會寫回 Jira。兩個都沒開的 Jira 看板沒有 backlog。
- GitHub、GitLab Issues：跟資料庫一樣，因為卡片放在 Souzu 自己的 store。拉進來的 issue 會先放在 backlog。

## Backlog 頁

從 header 的 **View** 選單選 **Backlog** 換到這頁，選 **Board** 或點左上角的 Souzu logo 回看板。網址會帶 `?view=backlog`，重新整理還是停在同一頁。最下面是 backlog，上面是會出現在看板上的卡：沒跑 sprint 的版子是 **Board** 一段，有跑 sprint 的版子是每個還沒完成的 sprint 一段，進行中的在最上面，接著照開始日排，沒有日期的放最後。

![Backlog 頁，進行中的 sprint、下一個 sprint 跟裡面的卡](/images/backlog.webp)

- 每一列有卡片的編號、標題、status，有掛 epic 的也會顯示 epic。點一下就會打開卡片。
- 上面的搜尋框可以用標題或編號找卡，每一段只留對得上的。
- 卡片可以拖到別段，也可以按每列右邊的按鈕選要搬去哪裡。上下拖可以排先後順序，放在另一張卡的上半部就排在它前面。
- Backlog 最下面有一格可以直接輸入標題新增卡片。這些卡不會出現在看板上。
- 已經在完成那一站的卡不會列在 backlog。

Agent 只會做看板上的卡。把正在做的卡搬到 backlog，它會從看板消失，agent 也會停下來。

## 開或關 sprint（資料庫、GitHub、GitLab）

打開齒輪選單的 **Planning**，**Sprints** 選一到四週，按 **Save**。週數是開始 sprint 時預設的長度。

切換的時候，看板上的卡會留在看板上：

- 從沒有 sprint 切到有 sprint：看板上還沒完成的卡放進進行中的 sprint。沒有 sprint 在進行的話，已經排好的 sprint 裡最早的那個會從現在開始；一個都沒排，Souzu 才建一個從現在開始、長度照週數的 sprint。
- 從有 sprint 切回 **No sprints, a backlog only**：看板留著進行中那個 sprint 的卡。那個 sprint 不會結束，之後再切回來會接著用。

Backlog 裡的卡兩種情況都留在 backlog。

## 看板上的 sprint

有跑 sprint 的時候，看板上方會有一行，寫著這個 sprint 的名稱、目標跟還剩幾天。過了結束日期會標紅色，但 sprint 不會自己結束，要有人按完成。

看板只放進行中 sprint 的卡。沒有 sprint 在進行的時候，看板是空的，agent 也不會開始任何工作。在看板上新增的卡會放進進行中的 sprint。

## 建立跟開始 sprint

Admin 跟 maintainer 在 Backlog 頁可以：

- 按 **New sprint** 建 sprint。名稱會先填好下一個編號，像 Sprint 4，Jira 的版子是「project 代號 Sprint N」，想換就直接改。日期會先幫你填好，從上一個 sprint 結束後的下一個工作天，到某個星期五，長度照 Planning 頁的週數，所以可以一次排好接下來幾個 sprint。日期也可以清掉，留到開始時再選。
- 按 **Edit** 改名稱、目標跟日期。進行中的 sprint 想延長，就在這裡改結束日。
- 按 **Start** 開始，或是按看板上方的 **Start sprint**。不管原本排哪幾天，跳出來的視窗都會先填今天到最後一週的星期五。那個星期五如果是 [Roadmap](/zh/guide/daily/roadmap) 上設定的假日，就提前到前一個工作天。在星期五或週末開始的話，從下一週算起。要改就點日期，在月曆上先點第一天、再點最後一天。一次只能有一個 sprint 在進行。

平常一週一個 sprint、這次想兩個合成一個，最後一天就點兩週後的星期五。

## 完成 sprint

Admin 跟 maintainer 在看板上方的 sprint 那一條，或 Backlog 頁進行中 sprint 那一段，按 **Complete sprint**。

在完成那一站的卡會跟著 sprint 一起結束。其他的卡要選去哪裡：下一個還沒開始的 sprint、開一個新的 sprint，或是 backlog。還沒排下一個的時候，會先幫你選好新的，寫成 **Sprint 4 (new)**，按下完成就會建好，準備好了再開始。如果這些卡上有 agent 正在工作，agent 會停下來，跳出來的視窗會先列出是哪幾張。結束的 sprint 不能再打開。

![完成 sprint：沒做完的卡去哪、哪些 agent 會停下來](/images/complete-sprint.webp){width=520}

完成之後，看板會直接顯示下一個排好的 sprint，標著 **Not started**，可以先看看有哪些卡。按 **Start sprint** 之前 agent 不會動，卡片上也先不會顯示 task 做完幾個。沒有排下一個的話，看板是空的。

## History 與封存

從 **View** 選單選 **History**，看做完的工作。所有版子都有這頁。

- 有跑 sprint 的版子：關掉的 sprint 一段一段，最後完成的在上面。點 sprint 名稱展開，列出那個 sprint 完成的卡，點卡片就會打開。
- 沒跑 sprint 的版子：完成那站的所有卡，在看板上按過 Clear 的也在。

有掛 epic 的卡，標題旁邊會顯示它的 epic。

![History 頁，展開其中一個 sprint](/images/history.webp)

上面的搜尋框會一起找所有關掉的 sprint 跟封存區。

不想再看到的卡可以封存：History 頁每張卡右邊的封存按鈕、一段的 **Archive all**，或在卡片詳情的 **⋯** 選單、Backlog 頁每列的搬移選單選 **Archive**。封存之後跳出的提示可以按 **Undo** 馬上復原。封存的卡會離開看板、backlog 跟 History，agent 也不會再碰它。最下面的 **Archived** 那段列出封存的卡，按 **Restore** 就回到原本的地方。

接 Jira 的版子會同時在 Jira 上封存跟還原。在 Jira 網頁上直接封存的卡，Souzu 不知道，不會出現在 Archived 那段。

## 用 AI 工具操作

使用者 MCP 有同樣的操作：`list_sprints`、`create_sprint`、`update_sprint`、`start_sprint`、`complete_sprint`、`move_to_sprint`，回顧跟封存是 `list_completed`、`archive_items`、`restore_items`、`list_archived`，`create_item` 也可以直接把卡建在 backlog。輸入怎麼填，看 [MCP tools](/zh/reference/user-mcp-tools)。
