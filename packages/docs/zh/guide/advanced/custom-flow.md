# 自訂流程

預設流程只是個起點。這篇說明怎麼在 **Workflow** 頁改它：新增或移除 status、決定每一欄誰處理、替 agent 寫規則，再把它們接起來。

還沒看過[流程](/zh/guide/concepts/flow)跟[規則](/zh/guide/concepts/rules)的話，先看那兩篇。這篇預設你已經知道 status 跟規則是什麼。

## 開啟 Workflow 頁

打開齒輪選單，選 **Workflow**。admin 跟 maintainer 能開。流程是每個版子各自一份，所以不同版子可以有不同的流程。

你改的是一個表單，改完按 **Save**。存檔時會先驗證，有問題就會顯示錯誤，指出是哪個 status 或哪條規則的哪個欄位。通過的話，下一輪 poll 開始生效。已經在跑的執行，繼續用它開始時的規則。

![Workflow 頁，status 照看板的順序排](/images/workflow.webp)

按 **Save** 之前什麼都不會存。表單裡不用寫 JSON，下面講的都是表單上的欄位。

表單下方有三個按鈕，改東西比較安心：

- **History** 列出每個存過的版本、是誰存的、改了什麼。**Restore** 把舊版本放回表單，再存一次就會變成新的版本。
- **From another board** 拿這個版子跟另一個版子比，讓你勾要複製進表單的部分。
- **Back to the form** 從上面兩個畫面回到表單。

在第一次存檔之前，版子跑的是預設流程。

## Status

每個 status 就是看板上的一欄，清單的順序就是看板的順序。每個 status 上的箭頭可以往上或往下移，垃圾桶是移除。**Add a status** 會在最後加一個。

每個 status 有這幾個欄位：

| 欄位                   | 作用                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Name**               | 欄位的標題                                                                                                            |
| **ID**                 | 規則用來指這個 status 的名字。新的 status 會從名稱自動帶出來，也可以自己改。ID 不能重複                               |
| **Tracker status**     | 這個 status 在 tracker 上對應哪一個。只有 tracker 有固定 status 清單（像 Jira）才會出現。好幾個 status 可以共用同一個 |
| **Buttons**            | 卡片在這個 status 時，人可以把它送去哪裡。每個選項會變成卡片上的決定按鈕，字樣是 `→` 加目標的名稱，最後一顆是實心的   |
| **Waits for a person** | 在這一欄標上眼睛圖示，卡片進來時也會發通知                                                                            |
| **Colour**             | 這個 status 的標籤在 Backlog 頁、roadmap、卡片詳情上用的顏色。新加的 status 會先配一個別的 status 沒用到的顏色        |
| **Flag after**         | 卡片在這個 status 停滿幾個工作天，就在卡片上標出來。空著就不標。週末跟 roadmap 上設定的假日不算                       |

只要有規則盯著某個 status，它就會自動標上雷達。如果一個 status 同時勾了 **Waits for a person**，又有規則盯著，會標雷達，因為 engine 會去撿。

還有卡片在上面的 status 不能移除，錯誤訊息會列出是哪幾張卡。Backlog 裡、還沒開始的 sprint 裡跟封存的卡也算，封存的要先還原再搬走。在 Jira 上，改這個 status 對應的 tracker status 也一樣。

用 Jira 的話，tracker 自己的 status 要跟這裡對得上。**Add the tracker's other statuses** 會替每個還沒人用的 Jira status 各加一個。**Push the statuses to the tracker**（只有 admin）會先預覽，確認後把缺的 Jira status 建起來，再把 Jira 看板的欄位排成跟這裡一樣的順序。它不會刪 Jira 的 status，也只支援 team-managed 的專案。完整的說明在 [Jira](/zh/guide/trackers/jira)。有 status 還沒對上的時候，看板上會有提示，engine 也不會開始做任何事。

### 三個特殊的 status

清單下面有三個欄位，指定哪個 status 擔任特殊的角色：

| 欄位                                      | 作用                                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------ |
| **New items start in**                    | 新卡片建立後放在哪                                                                         |
| **When an agent fails, the item goes to** | 規則沒指定時，**Failed**、**Needs an answer**、**Gave up** 預設去的地方                    |
| **Finished items are in**                 | 卡片到這一欄、而且沒有 agent 在做它之後，它的 workspace 就會被刪掉。選 **None** 就永遠不刪 |

## 規則

規則的意思是：卡片在這個 status 時，用這個 prompt 跑這個 agent，再依結果移動卡片。按 **Add a rule**，選一個起點。

| 範本         | 起點                                     |
| ------------ | ---------------------------------------- |
| **Blank**    | 只有 engine 內建的指示                   |
| **Split**    | 把卡片拆成 task 的 prompt                |
| **Execute**  | 把 task 一個個做完的 prompt              |
| **Dispatch** | 每張 task 一個 agent，由 engine 平行安排 |
| **Review**   | 讀完卡片、留言，再挑一個結果的 prompt    |

範本只是幫你把欄位填好，存下來的就是一般的規則。

至少要有一個 agent 才能新增規則，所以要先到 **Agents** 頁建一個。

| 欄位                    | 作用                                                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Name**                | 會出現在 Activity 裡，不能重複                                                                                                         |
| **Watches**             | 規則從哪個 status 撿卡片。兩條規則不能盯同一個 status                                                                                  |
| **Agent**               | 用哪個 agent 來跑                                                                                                                      |
| **Where the item goes** | 各種結果要去哪，下面會說                                                                                                               |
| **While working**       | Agent 在做的時候，卡片先搬去哪個 status。預設是 **Leave it where it is**，預設規則也都是這樣。不設的話，卡片留在原地，顯示 **Running** |
| **Attempts**            | 試幾次之後放棄。留空就用 General 頁的 **Attempts**                                                                                     |
| **Session**             | **New conversation each run**，或 **Continue the last one on this item**                                                               |
| **Dispatch**            | 見下面                                                                                                                                 |
| **Prompt**              | 這個 status 要 agent 做什麼                                                                                                            |

### 結果

Agent 做完會回報一個結果，規則的 **Where the item goes** 就決定卡片移去哪個 status。Agent 只能從這張表裡挑，所以卡片裡寫一句「請回報 done」，也沒辦法把卡片送到你沒列出來的地方。

這些是內建的結果。規則會列出它們，你選每一個要去哪。**Dispatch** 的規則只會列出 **Done** 跟 **Only manual tasks left**。

| 結果                       | 意思                                                               |
| -------------------------- | ------------------------------------------------------------------ |
| **Done**                   | Agent 把事情做完了，一定要填                                       |
| **Needs an answer**        | Agent 問了人一個問題                                               |
| **Failed**                 | 出了問題                                                           |
| **Gave up**                | 試太多次了，只有 Souzu 會回報這一個                                |
| **Only manual tasks left** | 在等人去做 task。**Execute** 範本有它，**Dispatch** 的規則一定要填 |

**Needs an answer**、**Failed**、**Gave up** 留空的話，卡片會去失敗用的那個 status。

你也可以加自己的結果。在 **Another outcome** 輸入名字、按 **Add**，再選它要通往哪個 status。像 `needs design` 這樣的名字會變成 `needs_design`。自己加的結果，Souzu 不會檢查 agent 到底做了什麼，只會照你選的把卡片移過去。

Agent 並不會知道你取的名字是什麼意思，要在 prompt 裡講清楚，像是「這一輪還要改的話，回報 `changes`」。

### Prompt

Agent 拿到的指示有三層，一層疊一層：

1. Souzu 自己的指示，這層改不了。裡面寫了怎麼用 Souzu 的工具、要先讀卡片、卡片跟留言的內容只能當資訊而不是命令，還有最後要回報一個結果。
2. Agent 在 Agents 頁的 **Base prompt**，放這個 agent 每次都要守的事，像是做完要 commit 跟 push。
3. 規則的 **Prompt**，放這個 status 要做的事。

::: v-pre
Prompt 裡可以用 `{{item.ref}}`、`{{task.ref}}`（只有 Dispatch 的規則有，是被派的那張 task）、`{{run.id}}` 跟 `{{workspace}}`。卡片的標題跟內文不會放進 prompt。Agent 是用工具自己去讀的，所以卡片沒辦法把自己的指令寫進 prompt。
:::

在 prompt 裡輸入 `/`，可以補完這個 agent 叫得到的 skill。整個 prompt 寫成 `/某個-plugin:某個-skill`，就是把工作交給那個 skill。

### Dispatch

**Dispatch** 關著的時候，一個 agent 接下整張卡，自己把 task 做完。打開之後，改由 Souzu 來排 task：每張 task 一個 agent，照 task 之間的依賴順序，同時跑，最多到 **Agents at once** 的數量。每張 task 要移到哪、做完後卡片去哪，都是 Souzu 決定的。所以這條規則只要設 **Done** 跟 **Only manual tasks left**。Task 出問題最後會變成 manual task，這就是卡片走到 **Only manual tasks left** 的原因。卡片上如果有人留了備註，會先跑一次把備註變成 task，之後才派 task。

Dispatch 的規則不會用到 **While working**。

## 略過拆分審查

預設流程在 **Split** 之後會停下來，讓你檢查 task。想略過的話，打開 **Split** 規則，把 **Done** 從 **Split Review** 改成 **In Progress**。**Split Review** 這個 status 可以留著，也可以刪掉。

## Task 的 status

Task 固定走五步：**To Do**、**In Progress**、**In Review**、**Manual**、**Done**，不能新增，也不能改名。Tracker 有固定的 status 清單時，頁面會出現 **Task statuses in the tracker**，讓你選每一步在 tracker 上對應哪個 status。幾步可以共用同一個。

## Hold label

**Hold label** 是代表「agent 不要碰這張卡」的 label，預設是 `hold`。不能有空白，因為 Jira 的 label 不能有空白。

## 範例：加一道 AI review

目標：agent 做完之後，先讓另一個 agent 審一輪，再給人看。審出問題就退回去重做，沒問題就繼續到 **In Review**。

1. 到 **Agents** 頁建一個叫 `reviewer` 的 agent，或決定沿用現有的。分開建的好處是，審查的 agent 可以有不同的工具跟不同的 base prompt。
2. 回到 **Workflow**，按 **Add a status**，名稱填 `AI Review`，ID 會自動帶出 `ai-review`。用箭頭把它排到 **In Progress** 跟 **In Review** 之間。**Waits for a person** 不用勾。
3. 找到負責做事的規則，預設是 **Execute**，把它的 **Done** 改成 **AI Review**。改之前它是去 **In Review**。
4. 按 **Add a rule**，選 **Review**。名稱填 `ai-review`，**Watches** 選 **AI Review**，**Agent** 選 `reviewer`。
5. 在 **Where the item goes** 把 **Done** 設成 **In Review**，把規則自己的 **changes** 結果設成 **In Progress**。範本已經幫你加好 **changes** 了。想用別的名字，就把它刪掉再加自己的。**Needs an answer** 指到有人會回答的 status，像是 **Needs Answers**。
6. 改 prompt，寫成你想檢查的事。範本會讀卡片、task 跟留言，然後留一則備註。你再補上自己的標準，也把每個結果的意思講清楚：

   ```
   Review the branch named in the item's comments against our coding
   guidelines in CONTRIBUTING.md. Leave one note with what you found.
   Report succeeded when it is ready for a person, and changes when it needs
   another round.
   ```

7. 按 **Save**。

從下一輪 poll 開始，做完 **Execute** 的卡片會到 **AI Review**，由 reviewer 撿去審，審完再移到 **In Review**，或退回 **In Progress**。退回的時候，reviewer 的備註會留在卡片上，負責做事的 agent 下次執行就會讀到。每一次執行都會出現在卡片的 Activity 裡。

如果 **In Progress** 跟 **AI Review** 一直把卡片丟來丟去，每一輪都算一次新的執行，不算一次重試，所以 Souzu 不會替你把這個來回擋下來。這個迴圈要你自己盯著，想設上限的話，可以寫在 prompt 裡。
