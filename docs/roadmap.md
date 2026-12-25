# Roadmap

狀態：草稿（D206）。方向與作者的問題都已確認，剩下「待驗證」是實作時要實測的事實。

## 為什麼要有

PO 要的是 sprint 再往上一層的計畫：接下來幾個月，每個 epic 什麼時候研究、設計、開發，同一段時間有幾個在開發，哪幾週放假。起點是作者同事（PO）給的一張 roadmap 截圖，那張是他自己做的工具，不是 Jira 的畫面（D206）。

souzu 要讓這件事在四種模式（本地資料庫、Jira、GitHub、GitLab）都能做，而且接 Jira 時，Jira 那邊有欄位放得下的就同步過去，讓在 Jira Timeline 上看到的跟 souzu 差不多。

## 場景

1. PO 打開 View 選單的 Roadmap。左邊一列一列是 epic，依大類別分組；右邊是時間軸，近的逐週，可以切成月、季。
2. 他在某個 epic 那列的空格點一下，新增一段 phase，選 Research，拖到兩週長。再接一段 Dev。
3. 他點 epic 旁的標籤，在 MVP、MMP 之間切換；拖 epic 的把手，換到另一個大類別底下。
4. 最下面一列「同期 Dev 數」跟著變。本週那欄有底色，年假那幾天是斜線。
5. 他按 Export，下載 CSV；或按 Copy，貼進 Google Sheets 自動分欄。
6. 接 Jira 的版子上，同事打開 Jira 的 Timeline，看到那個 epic 的 bar 從 Research 開始那天拉到 Dev 結束那天，epic 上多了 `MVP` 這個 label。

## 名詞

| 名詞 | 意思 |
|---|---|
| roadmap | 一個版子的時程頁。每個版子一份。 |
| category | epic 上面那一層的分組，例如 CDP Fundation、User Journey。只有一層。 |
| epic | 已有的概念（D172），item 掛在它底下。roadmap 一列就是一個 epic。 |
| phase | epic 裡的一段時間，有種類、開始日、結束日。一個 epic 可以有好幾段，可以不連續。 |
| phase type | phase 的種類，例如 Research、Design、Dev，每種一個顏色。每個版子自己設。 |
| tag | epic 的範圍標記，例如 MVP、MMP。每個版子一份清單，一個 epic 最多一個。 |
| holiday | 一段不上班的日子，有名字與起訖日。只畫在 roadmap 上，不影響其他東西。 |

## 資料放哪：Jira 有的放 Jira，放不下的存 souzu

```mermaid
flowchart LR
  subgraph souzu["souzu store（四種模式都有）"]
    P[phase 的分段]
    H[holiday]
    S[roadmap 設定：phase type、tag 清單、category 來源]
    O[列的順序]
  end
  subgraph jira["接 Jira 時放 Jira"]
    D[epic 的 Start date / Due date]
    L[tag → label]
    C[category → component 或 label]
  end
  P -- 外框同步 --> D
```

| 東西 | 接 Jira | 本地、GitHub、GitLab |
|---|---|---|
| epic 本身 | Jira 的 Epic | core 記在 store（見下方「本地的 epic」）；GitHub 同時是一張 issue |
| epic 的外框日期 | Start date（custom field，依名字找 ID）與 Due date（`duedate`） | 由 phase 算出來，不另存 |
| phase | store，以 epic 的 ref 為鍵 | store |
| tag | Jira 的 label，值就是 tag 的名字 | store |
| category | 版子設定選一種：帶固定前綴的 label（預設，例如 `cat:CDP`），或 component | store |
| 列的順序 | store | store |
| holiday | store（Jira 沒有這個概念） | store |
| 今天、同期 Dev 數 | 畫面上算，不存 | 一樣 |

## Jira 同步

```mermaid
sequenceDiagram
  participant R as Roadmap 頁
  participant S as souzu
  participant J as Jira
  R->>S: 改 phase（拖、拉長、新增、刪除）
  S->>S: 存 phase
  S->>J: epic 的 Start date = 最早的 phase 開始，Due date = 最晚的 phase 結束
  J-->>S: 下一次讀到 epic 的日期被人在 Jira 改了
  S->>S: 照「外框被改」的規則調整 phase
```

規則：

- souzu 改 phase 時，同一個動作裡把 epic 的 Start date、Due date 寫成全部 phase 的外框。沒有 phase 時兩個都清空。
- 有人在 Jira 改了 epic 的日期（讀到的外框跟 souzu 算的不同）：
  - 開始與結束平移同樣天數：全部 phase 一起平移。
  - 只動開始：第一段 phase 的開始跟著動，縮到比結束還晚時，那段縮成一天。
  - 只動結束：最後一段 phase 的結束跟著動，規則同上。
  - 兩邊都動、天數不同：先平移讓開始對上，再照「只動結束」處理。
  - 兩邊一律自動同步，不停下來問人（作者 2026-12-25）。
- epic 在 Jira 上有日期、souzu 卻沒有任何 phase：roadmap 上畫一段沒有種類的 phase，就是 Jira 的那條 bar。人給它選種類之後才變成真的 phase。
- tag：改 tag 時拿掉舊 tag 的 label、加上新的。清單以外的 label 不碰。
- category：照版子選的來源讀寫。讀到不在任何 category 裡的值，自動多一個 category。
  - label（預設）：任何能改 issue 的帳號都能寫，新增 category 就是用一個新的 label。
  - component：在 souzu 新增 category 時用 `POST /rest/api/3/component` 在 Jira 建一個。這要 souzu 的 Jira 帳號有那個專案的 Administer projects 權限（或 Administer Jira），讀 component 只要 Browse。帳號沒有權限時，Tracker 頁選 component 存檔與 `doctor` 都說要給哪個權限；改名、刪除 category 也照這個權限走。
- 讀取跟著看板的 poll 走，同一段路只讀一次（CLAUDE.md 的慣例，D143）。epic 的清單、日期、label、component 在讀 epic 時一次帶回來。
- Start date 的欄位 ID 從 `/rest/api/3/field` 依名字找，跟 D172 讀 Paragraph 欄位同一招。company-managed 專案的畫面上沒有這兩個欄位時，寫入會失敗，Tracker 頁與 `doctor` 要說出是哪個欄位不在畫面上。待驗證：team-managed 與 company-managed 的 Start date 欄位名稱是否一樣。

## 本地的 epic

本地 tracker、GitHub、GitLab 的版子原本沒有 epic（D172 只有 jira-cloud 有）。R1 照 D201 的本地 sprint 做（D207）：core 在 tracker 外面包一層 `withLocalEpics`，epic 與「哪張 item 掛哪個 epic」記在 store，五個資料庫 tracker plugin 都不用改。

- epic 有 ref 與標題。ref 是 `EPIC-<n>`，自己的流水號：item 的流水號在各 tracker plugin 自己的表裡，core 拿不到，要共用就得改五個 plugin（D207）。原本寫的「選填的說明」沒有畫面要用，沒做。不出現在看板上，不是 item，不跑流程。
- `epics()`、`setEpic()` 由這層提供，看板卡片、詳情、使用者 MCP 的 `list_epics`、`set_epic` 直接能用。
- 新增：R1 在卡片詳情的 epic 選單打名字新增（`admin` 與 `maintainer`），使用者 MCP 有 `create_epic`、`update_epic`、`delete_epic`。改名、刪除的畫面跟著 R3 的 Roadmap 頁。刪掉 epic 時，掛在底下的 item 變成沒有 epic；R2 之後 phase 也一起刪掉。
- GitHub：epic 是有 sub-issue 的 parent issue（GitHub 免費方案就有 sub-issue），item 掛 epic 就是變成它的 sub-issue，在 GitHub 上也看得到分組。底下有 sub-issue 的 open issue 不會被 D154 的同步拉成卡片，會變成 epic；已經拉成卡片的 issue 之後多了 sub-issue 還是卡片。在 GitHub 上換 parent，下一輪 souzu 跟著換。2026-12-25 在 `test-souzu-sdd` 實測：掛 parent 是 `POST /issues/{parent}/sub_issues`，帶子 issue 的 `id`（不是編號），換 parent 加 `replace_parent`；拿掉是 `DELETE /issues/{parent}/sub_issue`；清單與單張 issue 都帶 `parent_issue_url`（API 網址）與 `sub_issues_summary.total`，清單一樣落後幾秒。
- GitLab：epic 是付費版（Premium）才有，作者沒有付費版可以測，所以跟本地一樣存在 store。重新檢視：有人用 GitLab 付費版、能測的時候。

## 畫面

```
┌ Roadmap ────────────────────────────────────────────────────────────────────┐
│ [＋ Epic] [＋ Category]                    [Week|Month|Quarter] [Export ▾] ⚙ │
├───────────────────────┬──────┬──────┬──────┬──────┬──────┬──────┬──────────┤
│ Epic / Category       │Nov 23│Nov 30│Dec 7 │Dec 14│Dec 21│Dec 28│ ...      │
├───────────────────────┼──────┴──────┴──────┴──────┴──────┴──────┴──────────┤
│ ▾ CDP Fundation       │                                                     │
│   ⠿ Permission  [MVP] │[Dev ]                                               │
│   ⠿ Big Query   [MVP] │[Dev ]                                               │
│ ▾ User Journey        │                     ░今天░                          │
│   ⠿ SMS         [MVP] │            [Research][Dev────────]                  │
│   ⠿ A/B Testing [MMP] │            [Research────]          ...    [Dev]     │
├───────────────────────┼─────────────────────────────────────────────────────┤
│ Dev at once           │  4      2      1      1      4      3      ...      │
└───────────────────────┴─────────────────────────────────────────────────────┘
```

- View 選單多一個 Roadmap，網址是 `?view=roadmap`，重新整理留在同一頁（D201 的 Board、Backlog、History 同一套）。
- 時間軸單位：週、月、季，記在瀏覽器。週以週一為一欄。
- 今天所在的那欄有底色；holiday 那幾天畫斜線，滑上去看名字。
- 同期數那一列：每欄有幾個 epic 有這個種類的 phase 落在那欄裡。數哪個種類在 roadmap 設定選，預設是名字叫 Dev 的那種。
- epic 那列可以展開，在時間軸下面列出掛在底下的 item（ref、標題、status），點了開卡片詳情。item 不畫 bar，也沒有日期（作者 2026-12-25：畫了這頁會太亂；要的是看到 epic 排這麼久時，知道裡面有哪些 item）。
- 沒有 category 的 epic 放在最後一組「No category」。

編輯（誰能編輯見下方）：

- 在 epic 那列的空白處按住拖過幾天：拖的時候畫一個虛線框，放開就在那幾天新增一段第一種 phase type 的 phase。只點一下、沒拖動不新增（作者 2026-12-25：點一下就加太容易誤觸，D209）。
- 拖 phase 平移；拖左右邊緣改長短；點 phase 改種類或刪除。
- 點 tag 從下拉選清單裡的一個，或是沒有 tag（D209）。
- 拖 category 的把手換順序，跟拖 epic 一樣有一條線標出落點（D209）。
- 拖 epic 的把手改順序，拖到另一組就換 category。滑過一列的上半部放在它前面、下半部放在它後面，滑過 category 的名字放在那組第一個；拖的時候有一條線標出會放在哪（作者 2026-12-25 試用時看不出放開會去哪，D209）。
- 點名字改名（epic、category）。
- Undo、Redo 只有快捷鍵，沒有按鈕（D209），只記這一頁這一次打開之後做過的編輯，每一步就是送一次反向的修改，不另外存歷史。記的是 phase、tag、拖列、移 category、改名；新增與刪除 epic、category 不記，刪掉的 epic ref 回不來，GitHub 上的 issue 也已經關了（D209）。
- 點 phase 是選取：roadmap 上方出現一條工具列改種類、改日期、刪除（D209）；拖曳與下拉選單會搶同一個點擊，所以不在色塊上直接開選單。

## 匯出

- Export ▾ 有三個。Download CSV 與 Copy as table（tab 分隔，貼進 Google Sheets、Excel 會自動分欄）。
- 一列一段 phase：category、epic ref、epic 標題、tag、phase type、開始日、結束日。沒有 phase 的 epic 也有一列，phase 欄空白。
- 第三個是 Export HTML：一個不用網路就打得開的 HTML 檔，畫的跟畫面一樣（目前選的單位、category 分組、phase 的色塊、今天、holiday、同期數），給不用 souzu 的人看。截圖上的「匯出 HTML」應該就是這種（作者 2026-12-25）。

## 權限

- 看：看得到版子的人都看得到。
- 編輯：`admin` 與 `maintainer`，跟建立、開始、完成 sprint 一樣（D201 的 `assertPlansSprints`）。排時程跟排 sprint 一樣是在決定團隊接下來做什麼。PO 是 `member` 的話，請 `admin` 在 Accounts 頁把他改成 `maintainer`，不另開新的權限。
- roadmap 設定（phase type、tag 清單、category 來源、holiday）：`admin` 與 `maintainer`。

## 使用者 MCP（D57）

每個人的操作都有一支 tool，跟頁面呼叫同一個 use case：

- `list_roadmap`：category、epic、phase、tag、holiday，一次全部。
- `create_epic`、`update_epic`（標題、tag、category、順序）、`delete_epic`（本地的才有，Jira 的 epic 照舊在 Jira 建）。
- `add_phase`、`update_phase`、`delete_phase`。
- `create_category`、`update_category`、`delete_category`。

roadmap 設定與 holiday 不進使用者 MCP，跟 Agents、設定匯出這些設定頁一樣（D57 的例外，同 D167、D205）。

## 設定

存在版子自己的 `roadmap` 設定文件（每個版子一份，`roadmap@<版子 id>`），在 Roadmap 頁右上角的齒輪改（R3）。原本寫的 `board` 文件放的是 Done 欄清掉的卡，`clearDone` 每次都整份覆蓋，放不得（D208）：

- phase type：名字與顏色的清單，預設 Research（青）、Design（黃）、Dev（靛）。
- tag：名字的清單，預設 MVP、MMP。
- 同期數算哪個 phase type，預設 Dev。
- holiday：名字與起訖日的清單。
- 接 Jira 時：category 用 component 還是 label 前綴，前綴是什麼。

設定匯出（D167）帶不帶 `roadmap` 文件跟 R3 的設定頁一起做；`board` 文件本來就不在匯出裡。

## 資料表

store 多三張表，用到的切片才寫 migration：

- `epic`：本地的 epic（ref、標題，GitHub 的版子多記它的 issue）。Jira 的版子不用。R1 已建（D207）。
- `roadmap_phase`：id、版子、epic ref、phase type、開始日、結束日。
- `roadmap_epic`：版子、epic ref、tag、category、順序。Jira 的版子 tag 與 category 以 Jira 為準，這裡只存順序。

category 的清單與順序放在 `roadmap` 文件。item 掛哪個 epic，本地的照 D201 sprint 的做法另開 `epic_item`（item ref、epic ref），跟 `sprint_item` 同一個形狀，R1 已建，見 data-model.md。

## 切片

| # | 內容 | 驗收 |
|---|---|---|
| R1 | 本地的 epic：`withLocalEpics`、store 的表、使用者 MCP 的 `create_epic` 等；GitHub、GitLab 的版子一起有（已完成，D207） | 本地版子建 epic、把卡掛上去，卡片上看得到 epic；重新整理還在；MCP 建的也看得到 |
| R2 | Roadmap 頁唯讀：View 選單、category 分組、phase 的 bar、週月季、今天、holiday、同期數；phase、category、tag 先從使用者 MCP 與 API 寫（已完成，D208） | 用 API 塞好資料，頁面照樣畫出來；切單位格子跟著變；今天那欄有底色 |
| R3 | 編輯：新增、拖、拉長、改種類、刪 phase；切 tag；拖列換順序與 category；改名；Undo、Redo；roadmap 設定與它的設定匯出；展開 epic 列出 item（已完成，D209） | 每種操作重新整理後還在；Undo 一步回到上一步；`member` 看得到、改不了 |
| R4 | Jira 同步：外框寫回 Start date、Due date；tag 對 label；category 對 component 或 label；Jira 改日期時 phase 跟著調；`doctor` 檢查欄位在不在畫面上 | 在 souzu 排兩段 phase，Jira 的 Timeline 上 epic 的 bar 是外框；在 Jira 把 epic 往後拖一週，souzu 的兩段一起往後一週；tag 改成 MMP，Jira 的 label 跟著換 |
| R5 | 匯出：CSV、複製成表格、HTML（已完成，D210） | 下載的 CSV 用試算表打開欄位正確；貼進 Google Sheets 自動分欄 |

## 待驗證

1. 待驗證：team-managed 與 company-managed 專案的 Start date 欄位名稱是否一樣（做 R4 時對 KAN、SPK 實測）。
2. 待驗證：team-managed 專案能不能用 component（官方文件沒寫，做 R4 時實測）。

已定（作者 2026-12-25）：Jira 與 phase 的日期兩邊自動同步；編輯照 sprint 的權限；展開 epic 只列 item，不畫 bar；category 預設 label 前綴，可以改成 component；匯出多一個 HTML；GitHub 的 epic 對到 parent issue，GitLab 存 store。
