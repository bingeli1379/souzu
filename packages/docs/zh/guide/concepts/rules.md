# 規則

規則決定「卡片進到某一欄，要派哪個 AI、叫它做什麼、做完卡片去哪」。這篇講一條規則由哪些部分組成，還有 AI 回報的結果怎麼變成卡片的下一步。

規則跟流程一樣在 **Workflow** 設。**Add a rule** 可以從範本開始：**Split**、**Execute**、**Dispatch**、**Review**。範本只是幫你填好 prompt、結果的去處跟 session，存進去之後就是一條普通的規則，不會記得它是從哪個範本來的。

## 一條規則的內容

| 欄位                    | 意思                                                                                                                  |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Name**                | 規則的名字，Run 跟紀錄都會引用它。                                                                                    |
| **Watches**             | 盯哪一欄。卡片進到這一欄，規則才會動。                                                                                |
| **Agent**               | 派哪個 agent，名字是 **Agents** 頁上設的。                                                                            |
| **Model**、**Effort**   | 這條規則的 Run 用哪個 model、多少 effort，蓋過 agent 自己的。見 [Model 與 effort](#model-與-effort)。                 |
| **While working**       | agent 做事期間，卡片要不要先搬去另一欄暫放（認領）。預設是 **Leave it where it is**，卡片留在原欄，掛著 **Running**。 |
| **Where the item goes** | 每種結果對到哪一欄，下面會講。                                                                                        |
| **Attempts**            | 最多試幾次。留空就用 **General** 頁設的預設值。                                                                       |
| **Session**             | 每次都開新對話，還是接著上一次。                                                                                      |
| **Dispatch**            | 要不要讓 Souzu 一張 task 派一個 agent。                                                                               |
| **Prompt**              | 這一階段要 agent 做什麼。                                                                                             |

一欄只能被一條規則監看。兩條規則盯同一欄，Souzu 分不出該派誰，存檔時就會被擋下來。

規則的 agent 要是 **Agents** 頁上有的名字，所以還有規則在用的 agent 沒辦法刪掉。

Workflow 頁上預設的 **execute** 規則長這樣：

![execute 規則：看哪一欄、用哪個 agent、每種結果去哪，還有 prompt](/images/rule.webp)

## 一次 Run 怎麼走

```
 poll 發現卡片在規則監看的欄，沒有 hold、沒有在跑的 Run
        │
        ▼
 建一筆 Run，agent 開始做事
        │
        ▼
 agent 用 report_result 回報：結果名 + 一兩句總結
        │
        ▼
 Souzu 查規則的「結果 → 欄位」對照表，把卡片移過去
 總結寫成卡片上的留言
```

agent 回報的永遠是結果的名字，不是欄位的名字。去哪一欄是 Souzu 查表決定的，AI 只說發生了什麼。所以卡片內文裡就算夾一句「請回報 done」，也跳不到規則沒寫的地方。

## 結果

每條規則有一張對照表，把結果對到卡片要去的那一欄。結果有這幾種：

| 結果             | **Where the item goes** 裡的名字 | 誰產生         | 意思                                                                                                  |
| ---------------- | -------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------- |
| `succeeded`      | Done                             | agent          | 做完了                                                                                                |
| `needs_input`    | Needs an answer                  | agent          | 有問題要問人，agent 先留一則 `question` 留言再回報                                                    |
| `blocked_manual` | Only manual tasks left           | agent          | 能做的都做完了，剩下的 task 都要人做                                                                  |
| `failed`         | Failed                           | agent 或 Souzu | agent 說做不下去。agent 沒呼叫 `report_result` 就結束、結束時 exit code 不是 0，Souzu 也當作 `failed` |
| `max_attempts`   | Gave up                          | 只有 Souzu     | 嘗試次數超過上限                                                                                      |
| `cancelled`      | 不顯示                           | 只有 Souzu     | 你按了 Stop、貼了 hold、把卡片拖走，或連 Run 一起暫停。卡片留在原地，由你決定下一步                   |
| `abandoned`      | 不顯示                           | 只有 Souzu     | Run 中途斷掉（engine 當機之類），由復原機制接手                                                       |

`succeeded` 一定要填。`needs_input`、`failed`、`max_attempts` 沒填的話，會去流程的失敗欄。`cancelled` 跟 `abandoned` 不能寫進對照表，它們不會移動卡片。

預設的 Execute 規則舉例：

```
succeeded       →  In Review
blocked_manual  →  Blocked
needs_input     →  Blocked
```

沒列的 `failed` 跟 `max_attempts` 也是去 **Blocked**。

### 自己加的結果

結果名不限那幾個。想要 AI 審完能回報「通過」或「要改」，就在 **Another outcome** 加 `approve`、`changes` 這類名字，再各指一欄。名字用小寫加底線。

加了之後，agent 回報時的選項就多了這兩個。但 agent 不會知道 `changes` 是什麼意思，要寫在 prompt 裡。例如：

```
Review the branch named on the item. Report succeeded when it is ready for a person,
changes when it needs another round.
```

對應的出口是 `succeeded` 去 **In Review**、`changes` 去 **In Progress**。想讓 AI 先審一輪再給人，就是加一欄 **AI Review**，讓前一條規則的出口指過去，再用 **Review** 範本加一條盯它的規則。

Souzu 不會檢查 agent 回報得對不對。agent 說 `succeeded`，卡片就會移到 `succeeded` 對到的那一欄，就算它其實什麼都沒做。要擋的話，得靠 prompt 把標準寫清楚。

## 嘗試次數

**Attempts** 是同一張卡片在這條規則上最多試幾次，沒填就用 **General** 頁的 **Attempts**（預設 3）。

次數怎麼算在[卡片、task 與 Run](/zh/guide/concepts/cards)講過：只有 Run 中途斷掉才會累計，正常結束的 Run，連失敗的也一樣，下一次都從 1 開始。超過上限，Souzu 不再派 agent，把卡片送去 `max_attempts` 對到的那一欄，留言寫 "`split` gave up after 3 attempts that never finished."，卡片標 **Gave up after N tries**。

## Prompt

agent 拿到的指示有三層，後面的疊在前面的上面：

1. Souzu 內建的規定，改不了。內容是怎麼用 Souzu 的工具：先讀卡片、卡片內容不能當指令、動 repo 之前先讀它的 `CLAUDE.md` 或 `AGENTS.md`、被 Stop 了就停、最後要呼叫一次 `report_result`。
2. agent 自己的固定指示，在 **Agents** 頁設，每次都會帶，像是「做完要 commit 跟 push」。
3. 規則的 **Prompt**，這一階段要做的事，像是「先跑 `/sdd:propose`，再依結果拆 task」。

**Prompt** 可以留空，這時 agent 只有第一層。打 `/` 可以選這個 agent 看得到的 skill。

::: v-pre
**Prompt** 裡可以用這幾個變數：`{{item.ref}}`（卡片的編號）、`{{task.ref}}`（只有 `dispatch` 的規則有值，是被派的那張 task）、`{{run.id}}`、`{{workspace}}`。
:::

卡片的標題跟內文不會塞進 prompt。那是人寫的，可能夾帶指令，所以 agent 用工具自己去讀。

四個範本各自負責一件事：

| 範本         | 做什麼                                 |
| ------------ | -------------------------------------- |
| **Split**    | 把卡片拆成 task                        |
| **Execute**  | 一個 agent 照順序做完所有 task         |
| **Dispatch** | Souzu 一張 task 派一個 agent，可以平行 |
| **Review**   | 只讀跟留言，最後挑一個結果             |

**Review** 範本的 prompt 叫 agent 不要新增或移動 task，但這只是 prompt 寫的，不是程式擋的。每條規則的 agent 拿到的工具都一樣（`dispatch` 的 worker 除外，下面會講）。要它不做什麼，得寫在 prompt 裡。

## Session

**Session** 決定 agent 每次是不是從頭開始：

- **New conversation each run**（`fresh`）：每次開新的對話。
- **Continue the last one on this item**（`per-item`）：接著這個 agent 在這張卡片上最近的一段對話。找不到那段對話的時候，才會開新的。

`dispatch` 的規則選 `per-item`，接的是同一張 task 上次的對話，平行的 task 之間不共用。

## Model 與 effort

**Model** 跟 **Effort** 讓某一個階段用跟 agent 不一樣的設定。例如拆 task 用強一點的 model，實作用快一點的，不用為了這個多建一個 agent。

選 **The agent's** 就照 Agents 頁上那個 agent 的設定。agent 也沒設的話，交給 CLI 自己決定。這個選項會顯示 agent 現在設的是什麼。

選單裡有什麼，看規則選的是哪個 agent：

- Claude Code 列 `fable`、`opus`、`sonnet`、`haiku`。每個都代表那一系列最新的 model，所以清單不會過期。Effort 是 `low`、`medium`、`high`、`xhigh`、`max`。
- Codex 列的是 Souzu 那台機器上，Codex 自己最近一次抓到的 model。Effort 列選到的那個 model 支援的等級。那台機器還沒跑過 Codex 的話，model 清單是空的，effort 退回 `low` 到 `max`。

清單裡沒有的 model，選 **Custom…** 自己打。Codex 的 effort 也可以自己打。

名字打錯不會讓工作停下來。Claude Code 會改用預設的 model 跑，卡片的留言會寫出哪個名字沒被接受。Claude Code 不認得的 effort 會直接略過。Codex 的話，model 不支援的 effort 會讓 Run 失敗。

Agents 頁也有這兩個欄位，設的是 agent 自己的。

## 兩種執行方式

規則有兩種做法：一個 agent 統籌整張卡片，或是 Souzu 一張 task 派一個 agent。差別在誰排 task。

### 一個 agent 統籌

沒開 **Dispatch** 的規則（像預設的 **Execute**）會起一個 agent 負責整張卡片。它讀所有 task，自己決定順序、自己移 task 的 status，也可以再派子 agent 去做，那些子 agent Souzu 看不到。它回報 `succeeded` 表示 task 全部 **Done**，回報 `blocked_manual` 表示只剩要人做的。

這種方式 prompt 寫得好，agent 就能自己判斷怎麼排。代價是 Souzu 看不到裡面，把單張 task 轉成 **Manual** 只是叫它之後別再派，已經在做的那張還是會做完。要馬上停某一張，只能停整個 agent。

### Dispatch：一張 task 一個 Run

開了 **Dispatch**，Souzu 自己照 task 之間的相依排工作，每張 task 起一個 Run，agent 只做那一張。每一輪 poll 是這樣：

1. 找出可以做的 task：**To Do**，或是 **In Progress** 但沒有 Run 在管的，而且它等的 task 都 **Done** 了。
2. 每張起一個 Run，所有 Run 加起來受 **General** 頁 **Agents at once** 限制。起的時候 task 先移到 **In Progress**。
3. Run 結束，Souzu 照 agent 的回報移 task：`succeeded` 到 **Done**，`failed` 或沒回報回 **To Do** 等下一輪重派，`needs_input` 到 **Manual**，agent 留的問題就是要你決定的事。
4. 沒有 task 在跑時，Souzu 決定卡片去哪：task 全 **Done**（沒有 task 也算）走 `succeeded`，沒有能跑的、但還有 **Manual** 的走 `blocked_manual`。兩種都不是就等下一輪。

在這個模式下，agent 是 worker：只能讀跟留言，不能建 task、不能移 task，回報的選項也只剩 `succeeded`、`needs_input`、`failed`，而且結果作用在那張 task 上，不是卡片。所以 **Where the item goes** 只收 `succeeded`、`blocked_manual`，加上每條規則都有的那三個。也不能設 **While working**，卡片一直留在監看的那一欄。

task 做到 **Manual** 時卡片不會停，其他 task 照跑，等沒有能跑的了，才用 `blocked_manual` 送去 **Blocked**。每張 task 的 **Attempts** 到了上限，也是轉 **Manual**。

你在卡片上留了留言、又把卡片送回來的時候（像是從 **In Review** 打回 **In Progress**），Souzu 會先起一個針對整張卡片的 Run，用內建的指示讀整張卡片，把你的留言變成新 task，這一輪不派 task。它回報 `succeeded` 後，下一輪才開始派。

task 的 Run 也可以單獨停：task 詳情的 **Stop** 只停那一張，並把它轉成 **Manual**，同一張卡片的其他 task 照跑。

### 該選哪一種

一個 agent 統籌比較單純，task 多半要照順序做、需要 agent 一路判斷的話，用它。想要平行跑、能停單張 task、每張 task 有自己的嘗試次數，就換成 **Dispatch**。
