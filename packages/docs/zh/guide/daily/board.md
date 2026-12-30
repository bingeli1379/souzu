# 看板

這篇帶你認識每天會用到的看板：欄位、卡片、卡片詳情，還有放其他設定的齒輪選單。

## 版子

一台 Souzu 可以同時跑好幾個版子。每個版子有自己的 tracker（或 issue 來源）、自己的流程跟自己的卡片。Agent、repository、store，還有 General 頁的上限，則是所有版子共用。

看得到的版子超過一個時，header 的 Souzu 標誌旁邊會出現版子名稱，點下去就能切換。只有一個版子的話，名稱不會顯示。

新增、改名、刪除版子，都在 **Boards** 頁，只有 admin 能開。開了登入的話，每個版子還有 **Who sees it** 欄位。留空就是所有人都看得到，admin 則永遠看得到全部。看不到的版子不會出現在選單裡，直接打它的網址，得到的回應跟版子不存在一樣。

## 欄位與卡片

每一欄是流程裡的一個 status，順序照流程設定的排。欄位標題右邊的數字是這一欄有幾張卡。每個 status 有自己的顏色，在流程設定裡改。Backlog 頁、roadmap、卡片詳情上的 status 標籤都是同一個顏色。

![有 sprint 在進行的看板](/images/board.webp)

標題前面的小圖示，表示這一欄的卡片是誰在處理。雷達是 agent 會自己來撿，眼睛是卡片在等人。兩個都沒有的，就是沒人在等它。把滑鼠停在圖示上，也會跳出同樣的說明。

每張卡會顯示 ref、標題，符合條件時再加上幾個標籤：

| 標籤                                    | 意思                                                                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Waiting for you**                     | Agent 想執行某個工具，等你核准                                                                                           |
| **Running**                             | Agent 正在做這張卡，外框會有一圈藍光在轉。有人按了 Stop 之後會變成 **Stopping**                                          |
| **Failed** 或 **Gave up after N tries** | 上一次執行失敗，把卡片送到這裡。外框會變紅，直到你把它移走或下一次執行開始。滑鼠停在標籤上可以看是哪條規則送來的         |
| **On hold**                             | 卡片貼了 hold label，agent 不會碰它                                                                                      |
| 右上角的 **4d**，旁邊有隻蝸牛           | 卡片在這一欄停了 4 個工作天，已經到了流程設定的天數。週末跟 roadmap 上的假日不算。點進去也看得到，在標題列的 status 後面 |
| 右上角的日期                            | 卡片的到期日。過了那天還沒做完會變紅                                                                                     |
| **2/5 tasks**                           | 底下 task 做完了幾個                                                                                                     |

卡片放在某個 epic 底下的話，卡片上也會顯示 epic。版子知道有哪些人的時候，右下角的頭像是 assignee，點下去可以換指派的人。

要移動卡片，把它拖到別欄就好。放在兩張卡之間，就會排在那個位置。在同一欄裡拖，則是調整順序。如果你拖的那一刻，別人剛好先移走了這張卡，畫面會跳出提醒，卡片也會顯示它實際所在的位置。

不想拖的話，打開卡片，按 **⋯**，選 **Move to** 也行。

拖錯了，在看板上按 **Cmd/Ctrl+Z** 還原，**Shift+Cmd/Ctrl+Z** 重做。打開這頁之後的移動、調整順序跟指派都可以還原。刪掉的卡片、留言，還有會關掉 GitHub 或 GitLab issue 的移動，不能這樣還原。

一分鐘內把卡片移回去，用拖的或用還原都算，Activity 不會留下紀錄，停留時間也會接著原本的算。中間有 agent 做過這張卡的話，兩次移動都會留著。

版子知道有哪些人的時候，header 上會有人選單（預設文字是 **Everyone**）。它只決定你看到誰的卡，不影響 engine 要撿哪些卡。按選單上的 **×** 可以一次清掉選到的人，手機上是打開選單後最底下的 **Clear**。你的選擇會記在瀏覽器裡。

看板上方有一排篩選。搜尋框找標題或編號，旁邊可以選 **Epic**、**Category**、**Tag**，後兩個是 roadmap 上設定的。同一個選單選好幾個，符合其中一個就會列出來，按選單上的 **×** 可以把那一格清空；不同的篩選要同時符合。篩選的時候，欄位的數字會寫成 **1 of 7**。這也只影響你自己看到的，按 **Clear filters** 或重新整理就會恢復。

放完成卡片的那一欄，標題旁有個小橡皮擦。按 **Clear** 會把完成的卡從看板上拿掉，所有人都看不到，但它們還在 tracker 裡。欄位底下會寫有幾張被清掉，按 **Show** 就能全部叫回來。

Engine 暫停時，最上面會有一條提示。怎麼暫停跟恢復，看[暫停、停止與復原](/zh/guide/daily/stop-and-recover)。

## 新增卡片

新卡片從哪一欄開始，那一欄的標題下面就有 **New item**，欄位往下捲也一直看得到。預設流程是 **To Do**，流程設定的 **New items start in** 可以換成別欄。按 **New item**，填 **Title**，需要的話再用 Markdown 寫 **Body**，然後按 **Create**，卡片就會出現在那一欄。

用 Jira 當 tracker 的話，新卡片可能要幾秒才會出現在看板上。

如果版子的卡片是從 GitHub 或 GitLab 的 issue 來的，把卡片移到完成那欄時，會跳出標題是 **Close** 加上 issue 名稱的對話框。裡面預設放了 agent 的摘要，當作要留在 issue 上的留言。你可以改、整個換掉，或清空，再按 **Close issue**。清空就是不留言直接關掉 issue。

## 卡片詳情

點一張卡就會開啟詳情。最上面是 ref 跟目前的 status。Epic、assignee、估點跟到期日在右邊，手機上會排在描述下面。卡片放在 Jira 上，或是從 GitHub、GitLab 的 issue 拉進來的，ref 旁邊會多一個箭頭圖示，點了會另開分頁打開原本那張。下面是標題、內文，還有圖底下那張表列的按鈕。

![等檢查的卡片，有 task、留言跟 Activity](/images/card.webp)

| 按鈕                   | 功能                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **Stop**               | 只有 agent 正在做這張卡時才會出現。馬上停掉 agent，同時把卡片設成 hold                                                          |
| **Hold** / **Release** | 貼上或拿掉 hold label。貼著的時候 agent 不會開始做這張卡。正在跑的會被叫停，超過 soft stop 的寬限時間還沒停，Souzu 就會強制停掉 |
| **Edit**               | 改標題跟內文                                                                                                                    |
| **⋯**                  | **Move to** 移到別的 status、**Archive** 收起來，或 **Delete item**                                                             |

刪除前會再確認一次，刪掉之後卡片連同它的 task、留言跟附件就都沒了。

### 到期日

點詳情裡 **Due** 旁邊的日期，在月曆上選一天。再點一次就能改掉或清掉。接 Jira 跟 GitLab 的版子，這就是 issue 自己的到期日，兩邊看到的是同一天。其他版子由 Souzu 自己存。

### 估點

在卡片右欄的 **Estimate** 選這張卡有多大，或是在 Backlog 頁直接點那一列的估點。看板上的卡會顯示它，Backlog 每一段的旁邊也會加總。

估法在齒輪選單的 **Planning** 頁，用 **Estimates** 選：

- **1, 2, 3, 5, 8, 13**，預設是這個。
- **XS, S, M, L, XL**，依序算 1、2、3、5、8 點。
- **A scale of your own**：自己填，像 `1, 2, 4` 或 `S=1, M=3, L=8`。
- **No estimates**：不顯示估點。

![Planning 頁](/images/planning.webp)

Souzu 存的都是點數，之後換一種估法，舊的卡不用重估。

接 Jira 時，用的是 Jira 看板自己的估點欄位，例如 Story points，在哪一邊改都一樣。Jira 看板沒打開估點，或估的是時數，Souzu 就不顯示。其他 tracker 的估點由 Souzu 存，不會寫到 GitHub 或 GitLab 的 issue 上。

### 驗收條件

卡片除了描述，還可以有自己的一段文字，像 **Acceptance criteria**。它顯示在描述上面，自己一個框，跟其他內容一樣按 **Edit** 修改，AI 也會讀到。還沒寫的時候會有一個 **Add** 按鈕。

- 接 Jira 時，這是 issue 上的 Paragraph 欄位，在 Tracker 頁的 **More text fields to read** 選要哪幾個。你寫的內容會存回 Jira。
- 其他 tracker 在 Planning 頁打開 **Acceptance criteria**，內容由 Souzu 存。關掉之後只是不顯示，寫過的不會刪掉。

### Epic

點詳情裡的 epic，可以把卡片換到別的 epic，或是移出來。admin 或 maintainer 在選單裡打一個新名字，點 **Create "…"**，就會建好 epic，並把這張卡放進去。改名跟刪除在 [Roadmap](/zh/guide/daily/roadmap) 上做，刪掉之後底下的卡片就不在任何 epic 裡。接 Jira 的版子用的是 Jira 的 epic，所以這些動作也會改到 Jira。其他 tracker 的 epic 由 Souzu 自己存。

接 GitHub 時，每個 epic 也是一張 issue，從 issue 拉進來的卡會變成它的 sub-issue，見 [GitHub Issues](/zh/guide/trackers/github#epic)。

### 編輯衝突

你按 **Save** 的時候，Souzu 會檢查從你開始編輯到現在，卡片有沒有被別人改過。有的話，會跳出「卡片被別人改了」的提醒。你改的內容還留在編輯器裡，對方的版本則顯示在下面。看過之後，還是要用自己的版本就再存一次，這次會蓋掉對方的。

### 決定按鈕

有些 status 在 **Tasks** 標題旁邊有一排按鈕，每顆代表一個可以把卡片送過去的地方，字樣是箭頭加目標，像 **→ In Progress**。最後一顆是實心的，就是往前走的那條路。按下去的效果跟拖到那一欄一樣。

預設流程裡，**Split Review** 有 **→ Refining** 跟 **→ In Progress**，**In Review** 有 **→ In Progress** 跟 **→ Done**。哪些 status 有按鈕、通到哪裡，都是流程決定的，見[自訂流程](/zh/guide/advanced/custom-flow)。

### Task

**Tasks** 區列出卡片底下的 task 跟它們的狀態，點一個就能打開。task 是 Jira 上的 sub-task 的話，ref 旁邊一樣有箭頭圖示可以另開分頁。**Add task** 可以新增，**Starts in** 選 **To Do** 或 **Manual**。Agent 正在做這張卡的時候，不能新增也不能改 task，要先按 **Stop**。

### 留言與 Activity

這兩區分開是有原因的。

**Comments** 放人跟 agent 之間講的話：你的備註、agent 的提問、審查意見。新留言的輸入框在最上面，底下有一行像 **3 comments · Show** 的按鈕，按下去會展開留言列表，新的在上面。每則留言會標出是誰寫的。人寫的留言，名字對得上看板人員清單裡的人，就顯示他在 tracker 上的頭像，對不上就顯示名字的縮寫。Agent 的留言是機器人圖示，engine 的是齒輪。不是一般備註的留言，會多一個小標籤，像是 `question`。留言可以用垃圾桶圖示刪掉，刪之前會再問一次。

**Activity** 是發生過什麼事的紀錄，新的在上面。先列最新的五筆，更早的按底下的按鈕展開。裡面有 agent 的每次執行（哪條規則、第幾次、怎麼結束、把卡片從哪個 status 移到哪個），也有你跟 engine 做過的動作，像是移動卡片、刪附件，或是卡住的卡片被自動接回去。

Agent 停下來問你問題的時候，留言框會變成 **Answer the agent**。按 **Comment** 只是加一則留言。按 **Answer and send to** 加上 status 名稱，除了留言，還會把卡片送回 agent 那條規則盯著的 status，agent 就會重新來撿。

要把成果打回去重做，留言寫清楚哪裡要改，再把卡片拖回 agent 盯的 status，或是按決定按鈕就好。Agent 會讀上次執行之後寫的備註。

**Time in status** 在 Activity 上面，列出這張卡在每個 status 總共待了多久，現在這個還在算。這裡是實際經過的時間，週末也算進去。Souzu 開始記錄之前的部分不會補，接 Jira 的卡會從最後一次換 status 開始算。

工作常常比拖卡早開始。點 **Time in status** 旁邊的鉛筆，可以改卡片進到每個 status 的時間，改完按 **Save**。先後順序不能變，所以時間要在前後兩筆中間，也不能是未來。改過之後 Activity 會多一行，說這個時間改過。

### 附件

詳情右邊是附件。按 **Attach** 上傳檔案，每個檔案最多 10 MB。圖片會顯示縮圖，點了可以預覽。其他類型的檔案不會在瀏覽器裡直接打開，而是下載。編輯內文的時候，圖片附件旁邊會有 **Insert**，可以把圖放進內文。

也可以直接把圖片貼上，像是截圖，或是把圖檔拖進內文或留言框。圖片會先上傳成附件，再出現在你貼上的位置。Task 的內文跟留言也一樣可以，圖片會掛在那張 task 上。新增卡片跟新增 task 的輸入框不行，因為東西還沒建立，圖片沒有地方掛。取消編輯或最後沒送出留言，附件還是會留著，不要的話從附件清單刪掉。

編輯的時候，拉圖片的角落可以把它縮小或放大，比例會維持不變。拉好的寬度會跟著內文一起存，卡片上就是那個大小；Jira 的卡片在 Jira 上也一樣。

點內文或留言裡的圖片，會在同一頁放大來看，背後的看板會變暗。點變暗的地方或按 Esc 就關掉。想開在新分頁的話，按著 Cmd（Windows 是 Ctrl）再點，或是用滑鼠中鍵點。

### 核准

Agent 想用一個不在自動放行名單上的工具時，卡片會多一個 **Waiting for you** 區，列出工具跟它的輸入。**Approve** 只放行這一次，**Deny** 拒絕。**Always allow** 只有 admin 看得到，除了放行，還會把這個工具加進那個 agent 的允許清單。

## 齒輪選單

Header 的齒輪按鈕裡放的是整台 engine 的設定，只會列出你有權限開的項目。

| 分組   | 頁面                                     | 誰能開            | 用途                                                                                 |
| ------ | ---------------------------------------- | ----------------- | ------------------------------------------------------------------------------------ |
| Work   | **Workflow**                             | admin、maintainer | 這個版子的 status、規則跟 prompt，見[自訂流程](/zh/guide/advanced/custom-flow)       |
| Work   | **Planning**                             | admin             | Sprint 多長、怎麼估點，還有卡片要不要有驗收條件那一欄                                |
| Work   | **Repositories**                         | admin             | Agent 要處理的 git repository，跟連它們用的 SSH key                                  |
| AI     | **Agents**                               | admin             | 規則用的 agent，還有它們怎麼登入                                                     |
| AI     | **Assistant**                            | admin             | 看板[助理](/zh/guide/ai/assistant)用哪個 agent、prompt 寫什麼                        |
| Data   | **Tracker**                              | admin             | 這個版子的卡片放在哪，見 Trackers 底下的各篇                                         |
| Data   | **Store**                                | admin             | Engine 自己的資料放在哪，見 [Store](/zh/guide/advanced/stores)                       |
| Data   | **Import from Jira**                     | admin、maintainer | 把 Jira 匯出的卡片搬進來，見 [Jira](/zh/guide/trackers/jira)。接 Jira 的版子沒有這項 |
| Engine | **Boards**                               | admin             | 新增版子，決定誰看得到                                                               |
| Engine | **General**                              | admin             | Poll 的間隔跟執行的上限                                                              |
| People | **Accounts**                             | admin             | 帳號跟權限，只有開了登入才有                                                         |
| System | **Export settings**、**Import settings** | admin             | 在不同的 instance 之間搬設定                                                         |

沒開登入的話，每個人都算 admin，全部看得到。`member` 完全看不到齒輪。

設定是一頁一頁各自儲存的。Workflow 改了，engine 從下一輪 poll 開始用。General、Planning 跟 Tracker 存了就立刻生效。Agent 改了，下一次執行才用新的。已經在跑的執行，維持它開始時的設定。

### General

**General** 頁有 poll 的間隔，跟這幾個上限：

| 設定                          | 作用                                 | 預設                                    |
| ----------------------------- | ------------------------------------ | --------------------------------------- |
| **Poll every (seconds)**      | Engine 多久看一次 tracker            | SQLite 是 5，Jira、GitHub、GitLab 是 30 |
| **Agents at once**            | 同時跑幾個執行                       | 2                                       |
| **Attempts**                  | 規則沒設次數時，每張 item 最多試幾次 | 3                                       |
| **Lease (seconds)**           | 沒人續約的執行，撐多久就放棄         | 120                                     |
| **Soft stop grace (seconds)** | 要求 agent 收尾後，等多久才強制停    | 300                                     |
| **Hard stop grace (seconds)** | 強制停止後，等多久才砍掉             | 10                                      |

### Agents、Repositories、Tracker 與 Store

在 **Agents** 頁按 **Add agent**，要填名稱跟 **Runs on**（Claude Code、Codex，或其他 plugin）。名稱建了就不能改，因為規則是用名稱找 agent 的。想改名的話，用 **Duplicate** 複製一份，連 secret 一起複製，把規則改指到新的，再刪掉舊的。還有規則在用的 agent 不能刪。裡面要填什麼，看 [Agent](/zh/guide/ai/agents#agents-頁)。

**Repositories** 頁列出 agent 會動到的 git repository，每個有名稱跟網址。Souzu 會幫每個 repository 留一份 clone，每次執行前先 fetch。網址寫成 `acme/*` 這種就代表整個帳號，底下的 repository 在 agent 第一次要用時才 clone。SSH key 只貼一次，之後加密存起來。每個 repository 可以指定用哪把 key。

**Tracker** 頁選卡片放在哪：[資料庫](/zh/guide/trackers/database)、[Jira](/zh/guide/trackers/jira)、[GitHub](/zh/guide/trackers/github)、[GitLab](/zh/guide/trackers/gitlab)，或[自訂的 plugin](/zh/guide/trackers/custom)。換成別的 tracker，要求看板是空的，而且沒有 agent 在跑。

**Store** 頁選 engine 自己的資料要放哪個資料庫。要換的話，同樣不能有 agent 在跑。

### 匯出與匯入設定

**Export settings** 會列出設定的每一塊：General 設定、agent、助理、repository 清單、版子清單，還有每個版子的流程、roadmap 設定跟 tracker。一開始全部都勾著，把不要的取消，按 **Download** 就會下載只有那幾塊的 `souzu-settings.json`。不含 secret、帳號跟卡片。

**Import settings** 讀這種檔案，列出裡面有哪幾塊，讓你勾要的。勾的每一塊，都會整塊蓋掉這台原本的，舊的還留在歷史裡。檔案裡沒有 secret，所以畫面會列出這幾塊需要你補填的 secret。留空的話，就沿用這台已經設好的值。匯入完 engine 會用新設定重開。檔案用到這台沒裝的 plugin 時，畫面會告訴你要先裝哪些。

每個版子的流程跟 tracker 會列在版子名字底下，旁邊有一個 **Into** 選單。一開始選的是這台同一個 ID 的版子，改選別的版子，那幾塊就會寫進那個版子，例如拿 A 版的流程套到 B 版。選單列的是這台的版子；有勾 **Boards** 的話，列的是檔案裡的版子，因為這台的清單會被換成那一份。檔案裡兩個版子不能把同一塊寫進同一個版子。

檔案沒帶什麼，看[備份與搬家](/zh/guide/daily/backup)。

## 帳號選單

開了登入之後，右上角你的名字會展開一個選單，有 **Change password**（內建帳號才有）、**API tokens** 跟 **Sign out**。API token 是給你自己的 AI client 連進來用的，見[用 AI 操作看板](/zh/guide/ai/mcp)。

## 通知與佈景主題

瀏覽器支援的話，會有一顆鈴鐺按鈕可以開桌面通知。卡片跑到等人處理的欄位，或是 agent 要求執行工具時會通知你，但只在看板的分頁不在前景時才會跳。月亮跟太陽的按鈕，切換深色跟淺色模式。
