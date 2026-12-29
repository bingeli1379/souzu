# Roadmap

Roadmap 頁排的是 sprint 再往上一層的計畫：一個 epic 一列，依 category 分組，把它研究、設計、開發各花多久，畫在以週、月或季為單位的時間軸上。

## 打開

從 header 的 **View** 選單選 **Roadmap**，選 **Board** 或點左上角的 Souzu logo 回看板。網址會帶 `?view=roadmap`，重新整理還是停在同一頁。每個版子都有這頁，一列就是一個 epic。接 Jira 的版子是專案裡的 epic，其他 tracker 是 Souzu 自己存的 epic，見 [Epic](/zh/guide/daily/board#epic)。

## 上面有什麼

```
┌ Roadmap ─────────────────────────────────────── [Week|Month|Quarter] ┐
│ Epic / Category       │Dec 7 │Dec 14│Dec 21│Dec 28│Jan 4 │ ...      │
│ User Journey          │      │      │░░░░░░│      │      │          │
│   SMS           [MVP] │[Research───][Dev─────────]      │          │
│ No category           │      │      │░░░░░░│      │      │          │
│   Permission          │             │░[Dev]│      │      │          │
│ Dev at once           │  0      0      2      1      0              │
└──────────────────────────────────────────────────────────────────────┘
```

- 每一列是一個 epic，放在它的 category 底下。沒有 category 的放在最後的 **No category**。像 **MVP** 這種 tag 會標在名字旁邊。
- 每一段色塊是一個 phase，也就是 epic 裡的一段時間，有種類、開始日跟結束日。滑鼠移上去看得到日期。一個 epic 可以有好幾段，中間可以空著。
- **Week**、**Month**、**Quarter** 切換每一欄的單位。一週從星期一開始。選了哪個記在這個瀏覽器。
- 今天那一天會有一條標著 Today 的直線，切到月或季也一樣準。這週（或這個月、這一季）的欄名是粗體。
- 假日是灰色的，標在欄名下面。名字置中寫在那幾天上面，天數太少就寫得比實際範圍寬一點。名字不會超過下一個假日開始的地方，放不下會先往旁邊挪，再不行就截斷，真的完全沒空間才變成小點。靠得太近、沒辦法各寫一個名字的假日，例如連續好幾個單日假日，會併成一個標記，寫著有幾個，例如 **4 holidays**，滑上去一行列一個。滑上去都會顯示名字跟日期。下面的列會畫斜線標出範圍。roadmap 下面也會列出來。
- 最下面那列算每一欄有幾個 epic 有某種 phase 落在裡面。預設算 **Dev**，roadmap 的設定可以改成算別種。
- 時間軸從今天往前一點開始、往後延伸一段，有排到更早或更晚的，就延伸到那天。

## 怎麼排

admin 或 maintainer 可以直接在這頁上改，其他看得到這個版子的人只能看。

- 在 epic 那列的空白處按住，往旁邊拖過要的那幾天，會出現一個虛線框，放開就在那幾天加一段第一種的 phase。只點一下、沒有拖，不會新增。
- 拖色塊可以整段平移。拖左右兩邊的邊緣，可以改開始或結束那天。
- 點一下色塊會選起來，roadmap 上面會出現一條工具列，可以改種類、改日期或刪掉。按 **Delete** 或 **Backspace** 也會刪，按 **Esc** 取消選取。
- 點 epic 旁邊的 tag，從清單裡挑一個，或選 **No tag** 拿掉。
- 抓著 epic 左邊的把手拖到另一個 epic 上：滑過那列的上半部會放在它前面，下半部放在它後面，category 也跟著換。拖到 category 的名字上，就放在那個 category 的第一個。拖的時候會有一條線標出放開會落在哪。
- **+ Epic** 跟 **+ Category** 用來新增。epic 或 category 旁邊的 **⋯** 可以改名或刪除。category 名字左邊也有把手，拖到別的 category 上就能換順序，跟拖 epic 一樣。接 Jira 的版子 epic 是 Jira 的，新增、改名、刪除都會改到 Jira。
- 按 **Cmd/Ctrl+Z** 還原、**Shift+Cmd/Ctrl+Z** 重做，對象是打開這頁之後改過的東西：phase、tag、移動 epic 或 category，還有改名。新增或刪除 epic、category 不能還原。

手機上這頁主要是拿來看的。打開會停在今天，手指滑就是捲時間軸。tag、完成張數、把手跟 **⋯** 選單都收起來，把位置留給時間軸。點一下色塊，可以在上面的工具列改種類跟日期。其他的到寬一點的螢幕上改，或請助理幫忙。

也可以透過[使用者 MCP](/zh/reference/user-mcp-tools#roadmap)，請你的 AI 工具或[看板上的助理](/zh/guide/ai/assistant)幫忙排，例如「幫 SMS 加一段 Dev，從 1/5 到 1/23」。

## 展開 epic

點 epic 旁邊的箭頭，會列出掛在它底下的 item 跟它們的 status，點一張就會打開那張卡。item 不畫色塊，這頁只看 epic 的排程。

## 完成幾張

Epic 跟 category 的名字旁邊會寫底下的 item 完成幾張，例如 **1/3** 是 3 張裡完成了 1 張。已經結束的 sprint 裡做完的也算，封存的不算。底下沒有 item 的不會寫，流程沒有設定完成的 status 時也不會寫。

## 匯出

右上角的 **Export** 可以把 roadmap 帶到別的地方，看得到這個版子的人都能用。

- **Download CSV**：一段 phase 一列，欄位是 category、epic 的 ref 跟標題、tag、phase 種類、開始日、結束日。沒有 phase 的 epic 也有一列，phase 那幾欄空白。用 Excel 打開，中文也不會變亂碼。
- **Copy as table**：同樣的內容，直接貼進 Google Sheets 或 Excel 就會自己分欄。
- **Export HTML**：照目前選的單位畫成一頁，category、色塊、這週、假日跟最下面那列都有。不用網路也打得開，可以直接傳給沒在用 Souzu 的人看。用手機打開會停在今天，左右滑的時候名稱不會跟著跑掉。

## 接 Jira 時

接 Jira 的版子，roadmap 跟 Jira 會互相更新，Jira Timeline 上 epic 的那條 bar 跟 roadmap 對得起來。

- epic 在 Jira 的 **Start date** 跟 **Due date**，是它所有 phase 的第一天跟最後一天。新增、拖動、刪掉 phase 都會寫過去，刪掉最後一段就清空。Jira 不收的話，phase 也不會改，訊息會說是哪個欄位。
- 在 Jira 改了 epic 的日期，下一次有人打開 roadmap 時 phase 就跟著動。開始跟結束移一樣的天數，全部 phase 一起移。只動開始，第一段 phase 的開始跟著動；只動結束，最後一段的結束跟著動。新日期越過的 phase 會切在那一天，整段被越過的就縮成那一天，所以 phase 一定從 Jira 的開始排到 Jira 的結束。兩頭移的天數不一樣，先全部移到開始對上，再改最後的結束。
- Jira 上有日期、但還沒有 phase 的 epic，會在那幾天畫一條虛線的 **No type**。點它選一種 phase，就變成一段 phase。
- tag 就是 Jira 上同名的 label。換 tag 會換掉那個 label，epic 上其他的 label 不動。
- category 也是 label，寫成 `cat:` 加上 category 的名字，空白換成 `-`：**CDP Fundation** 會是 `cat:CDP-Fundation`。Jira 上出現沒在 Souzu 建過的 `cat:` label，會自動多一個 category。想改前綴，或改用 Jira 的 component 放 category，請[助理](/zh/guide/ai/assistant)幫忙改，設定頁上沒有這一項。助理改之前會先等你確認，改的時候會把現有的 category 一起搬過去：component 會先建好，每個 epic 身上舊的 label 換成新的標記。
- 讀 roadmap 時 Jira 不收某個日期的話，roadmap 上方會有一個警告，列出是哪幾個 epic、為什麼。

這幾個欄位要在 Jira 的 epic 畫面上。`souzu doctor` 會說 Start date、Due date、Labels 哪個不在。Jira 站台根本沒有 Start date 欄位的話，就只寫 Due date。用 component 放 category 的話，新增 category 就會在 Jira 建一個 component，所以 Souzu 用的 Jira 帳號要有那個專案的 **Administer projects**，沒有的話會被拒絕。

## 設定

右上角的齒輪打開 roadmap 設定：phase 種類跟顏色、tag、**Bottom row counts**（最下面那列算哪一種 phase，例如每週同時有幾個 epic 在 Dev），還有假日。還有 phase 在用的種類刪不掉，要先把那些 phase 改掉或刪掉。

新的 roadmap 有三種 phase：**Research**、**Design**、**Dev**，tag 有 **MVP** 跟 **MMP**，沒有 category 也沒有假日。設定也可以用聊天改：請[看板上的助理](/zh/guide/ai/assistant)查明年的國定假日放進 roadmap，它會先列出來，你說好之後才寫進去。設定會跟著[設定匯出](/zh/guide/daily/backup)一起帶走。
