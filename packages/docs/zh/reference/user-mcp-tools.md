# MCP tools

使用者 MCP 讓你自己的 AI 工具，像是 Claude Code 或 Codex，用你的身分在看板上做事。每個 tool 呼叫的都是看板上對應操作的同一個 use case，所以你在看板上做得到的事，AI 工具在這裡也做得到。Souzu 依規則派出去的 agent 不走這個 server，也沒辦法改卡片的 status。

怎麼連上、平常怎麼用，看[用 AI 操作看板](/zh/guide/ai/mcp)。

## 連線

| 項目     | 說明                                                                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 位址     | 看板位址加上 `/mcp`，例如 `http://127.0.0.1:8787/mcp`                                                                                                        |
| 傳輸方式 | Streamable HTTP，沒有 session，每個請求都是獨立的                                                                                                            |
| 登入     | instance 有設 `auth` 的話，帶上 `Authorization: Bearer <token>`，token 在帳號選單的 **API tokens** 建立。這裡不吃看板的 cookie。沒設 `auth` 就不需要 token。 |
| 看板     | `?board=<id>` 指定看板。沒帶的話，用你看得到的第一個看板。看板的 id 可以用 `list_boards` 查。                                                                |

每個看板的 tracker、流程跟 item 都是各自的，所以一個位址連一個看板。

## 寫法說明

表格裡，輸入名稱後面的 `?` 表示可以不填。`ref` 是 item 或 task 的編號，像是 `TSK-12`。status 用的是流程裡的邏輯名稱，不是 tracker 上的顯示名稱。

## 看板

| Tool          | 作用                                                                                                                                                                                                                                                                                                                                                              | 輸入                                                                                                                                                                                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_boards` | 列出你看得到的看板，並標出這個位址對應哪一個。                                                                                                                                                                                                                                                                                                                    | 無                                                                                                                                                                                                                                                                  |
| `list_board`  | 讀整個看板：依序列出每一欄跟欄裡的 item、每欄由誰處理（`handledBy`：`engine` 或 `person`）、status 標籤的顏色（`colour`）、人可以從那一欄把 item 送去哪些 status（`outcomes`）、`roles`（entry、failure、done）、現在有 agent 在做的 ref（`running`）、task 的完成進度、停太久的 item 跟停了幾個工作天（`stale`）、hold 用的 label，還有 engine 是不是 `paused`。 | `people?`：只看這些人的 item。`unassigned?`：連沒人負責的 item 也列出來。`text?`：標題或編號要有這些字。`epics?`、`categories?`、`tags?`：epic 的 ref（`none` 是沒有 epic 的）、roadmap 的 category id 跟 tag。不同的條件要同時符合，同一個條件符合其中一個值就算。 |
| `clear_done`  | 把 done 欄裡的 item 從看板上收起來，它們還留在 tracker 裡。回傳收了幾張。                                                                                                                                                                                                                                                                                         | `show?`：填 true 會把收起來的全部放回來。                                                                                                                                                                                                                           |

## Sprint

有 backlog 的版子都能用，其他版子會回錯誤；沒跑 sprint 的版子只能搬卡跟列出。建立、修改、開始、完成 sprint 只有 admin 跟 maintainer 能做。說明看 [Sprint 與 backlog](/zh/guide/daily/sprints)。

| Tool              | 作用                                                                                                                                                                                        | 輸入                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `enable_backlog`  | Jira 看板沒有 sprint 也沒有 backlog 時（`list_board` 回 `backlogOff`），在 Jira 上幫整個 project 打開 backlog，卡片全部留在看板上。只給 admin。                                             | 無                                                                                            |
| `list_sprints`    | 列出還沒完成的 sprint，以及每張 item 排在哪：每個 sprint 一組，backlog 在最後，backlog 不列在 done 的 item。資料庫 tracker 沒跑 sprint 時只有一組標著 `board` 的，代表看板上的卡。          | 無                                                                                            |
| `create_sprint`   | 建一個還沒開始的 sprint，回傳這個 sprint。                                                                                                                                                  | `name?`：留空會自動編號。`goal?`。`startDate?`、`endDate?`：ISO 8601 時間。                   |
| `update_sprint`   | 改 sprint 的名稱、目標或日期，沒填的欄位不變。                                                                                                                                              | `id`，其他同 `create_sprint`                                                                  |
| `start_sprint`    | 開始一個 sprint，看板跟 agent 從此看這個 sprint。沒給日期就是今天到最後一週的星期五，那天放假就提前到前一個工作天。不能有別的 sprint 在進行。                                               | `id`。`startDate?`、`endDate?`：先寫進 sprint 再開始。                                        |
| `complete_sprint` | 完成進行中的 sprint。在 done 的 item 跟著結束，其他的先搬到 `to` 指的地方，上面在做事的 agent 會停下來。結束的 sprint 不能再打開。回傳搬走的 ref、搬去的 sprint 名稱，跟停掉 agent 的 ref。 | `id`。`to`：`backlog`、`sprint` 或 `new`。`sprint?`：`to` 是 `sprint` 時填目標 sprint 的 id。 |
| `move_to_sprint`  | 把 item 搬進某個 sprint（沒跑 sprint 的版子，id `board` 是看板），沒填 `sprint` 就是搬進 backlog。離開看板的 item 上的 agent 會停下來。回傳停掉 agent 的 ref。                              | `refs`：item 的 ref 清單。`sprint?`：sprint 的 id。                                           |
| `list_completed`  | 回顧做完的工作。有 sprint 的版子：沒填 `sprint` 列出關掉的 sprint，最後完成的在前；填了就列那個 sprint 完成的 item。沒有 sprint 的版子：完成那站的所有 item。                               | `sprint?`：關掉的 sprint 的 id。                                                              |
| `archive_items`   | 封存 item：離開看板、backlog 跟 History，直到還原；上面在做事的 agent 會停下來。Jira 的版子同時在 Jira 封存。回傳停掉 agent 的 ref。                                                        | `refs`：item 的 ref 清單。                                                                    |
| `restore_items`   | 把封存的 item 還原。                                                                                                                                                                        | `refs`：item 的 ref 清單。                                                                    |
| `list_archived`   | 列出在 Souzu 封存的 item 跟封存時間，最早封存的在前。在 Jira 網頁上直接封存的不在裡面。                                                                                                     | 無                                                                                            |
| `get_statistics`  | 版子最近 8 週的數字：進行中跟等人的卡、停最久的卡、每週做完哪些、每個 status 通常停多久、多久做完，還有每條規則有幾張卡只跑一次就過。見[統計](/zh/guide/daily/statistics)。                 | 無                                                                                            |

## Item

| Tool                   | 作用                                                                                                                                                                                                                       | 輸入                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `create_item`          | 在 entry status 建立一個 item。有 sprint 的版子會放進進行中的 sprint，`backlog` 填 true 就放進 backlog。                                                                                                                   | `title`、`body?`、`backlog?`                                                             |
| `get_item`             | 讀一個 item：欄位、留言、附件、task、Run（新的在前），還有它什麼時候進到每個 status（`statusHistory`）。會回傳 `update_item` 要用的 `version`。                                                                            | `ref`                                                                                    |
| `update_item`          | 改標題、內文或 `sections`。`sections` 是描述以外的文字，像驗收條件，用 `get_item` 給的 `id` 指定。如果你拿到 `version` 之後有人改過，這次會失敗，並回傳現在的樣子。從 GitHub、GitLab issue 來的卡，標題也會改到 issue 上。 | `ref`、`version`、`title?`、`body?`、`sections?`                                         |
| `move_item`            | 把 item 移到另一個 status。item 已經不在 `from` 的話會失敗。移進有規則在看的 status，就會派 agent 去做。一分鐘內移回去，兩次移動都不留紀錄，除非有 agent 做過。                                                            | `ref`、`from`、`to`、`closing_comment?`                                                  |
| `correct_status_times` | 改 item 進到某個 status 的時間。只改時間，而且要在前後兩筆中間。回傳整份 `statusHistory`。                                                                                                                                 | `ref`、`edits`：一筆一筆的 `status`、`was`（現在記的時間，照 `statusHistory` 填）跟 `at` |
| `set_due_date`         | 設定 item 的到期日，不填 `due` 就是拿掉。接 Jira、GitLab 時就是 issue 自己的到期日。                                                                                                                                       | `ref`、`due?`：像 `2026-12-31`                                                           |
| `import_jira`          | 把 Jira 匯出的 CSV 搬進自己存卡片的版子。沒有 `apply` 時什麼都不改，只回傳打算怎麼搬。只給 admin 或 maintainer。                                                                                                           | `csv`、`types?`、`statuses?`、`fields?`、`to?`：`board` 或 `backlog`、`apply?`           |
| `rank_item`            | 排同一欄裡卡片的順序。`before` 跟 `after` 剛好要給一個。                                                                                                                                                                   | `ref`、`before?`、`after?`                                                               |
| `answer_item`          | 回答 Run 停下來的原因：把你的答案留成留言，再把 item 移到那條規則在看的 status。只有最後一個 Run 的結果是 `needs_input`、`blocked_manual`、`failed` 或 `max_attempts` 才能用，否則會失敗。                                 | `ref`、`from`、`answer`                                                                  |
| `hold_item`            | 把 item 設成 hold。不會再有 agent 開始做它，正在做的會被通知收尾。                                                                                                                                                         | `ref`                                                                                    |
| `release_item`         | 解除 hold。                                                                                                                                                                                                                | `ref`                                                                                    |
| `stop_run`             | 立刻停掉正在做這個 item 的 agent，並把 item 設成 hold。給的是由 dispatch 規則在跑的 task，就只停那個 task 的 agent，並把 task 改成 manual。沒有 agent 在跑的時候會失敗。                                                   | `ref`（item 或 task）                                                                    |
| `assign_item`          | 把 item 指派給 `list_people` 裡的人。不填 `assignee` 就是取消指派。卡片放在資料庫的看板，指派只標記誰負責，AI 照樣會接。從 GitHub、GitLab issue 來的卡會直接指派那張 issue。                                               | `ref`、`assignee?`                                                                       |
| `set_epic`             | 把 item 放進 `list_epics` 裡的某個 epic。不填 `epic` 就是移出來。tracker 沒有 epic 的話會失敗。                                                                                                                            | `ref`、`epic?`                                                                           |
| `delete_item`          | 刪掉 item，連同它的 task、留言跟附件。刪了就回不來，而且有 agent 正在做它的時候會失敗。                                                                                                                                    | `ref`                                                                                    |
| `list_people`          | 列出可以指派的人，格式是 `{ id, name }`。卡片放在資料庫的看板，列的是看得到這個看板的 Souzu 帳號，沒有帳號就是空的。                                                                                                       | 無                                                                                       |
| `list_epics`           | 列出還開著的 epic，格式是 `{ ref, title }`，roadmap 上有 tag 跟 category 的也會帶著。tracker 沒有的話是空的。                                                                                                              | 無                                                                                       |
| `list_epic_items`      | 列出 epic 底下的 item，跟在 roadmap 上展開 epic 看到的一樣：每張的編號、標題、status，做完的也列。                                                                                                                         | `epic`                                                                                   |
| `create_epic`          | 新增 epic。要 admin 或 maintainer。接 Jira 時會建在 Jira，接 GitHub 時也會開一張 issue。                                                                                                                                   | `title`                                                                                  |
| `update_epic`          | 幫 epic 改名（接 Jira 時也會改到 Jira），或是設定它在 roadmap 上的 tag、category、在同一個 category 裡的順序。填 `null` 就是拿掉 tag 或 category。要 admin 或 maintainer。                                                 | `ref`、`title?`、`tag?`、`category?`、`position?`                                        |
| `delete_epic`          | 刪掉 epic，底下的 item 就不在任何 epic 裡。接 Jira 時會刪掉 Jira 上的那個。接 GitHub 時會關掉那張 issue。要 admin 或 maintainer。                                                                                          | `ref`                                                                                    |

`move_item` 的 `closing_comment` 只有在 item 來自 issue 的看板（GitHub 或 GitLab）才有。移到 done status 會把 issue 關掉，這個欄位就是關掉時留在 issue 上的留言。不填的話，issue 會直接關掉，不留留言。

`move_item` 跟 `answer_item` 的 `from`，是你上次看到 item 所在的 status。這段時間有人移動過它，呼叫就會失敗，並告訴你現在在哪。這時請重新讀看板再決定。

## Roadmap

要 admin 或 maintainer 才能改 [roadmap](/zh/guide/daily/roadmap)。日期都是 `YYYY-MM-DD`，phase 的開始日跟結束日都算在裡面。

| Tool                      | 作用                                                                                                                                                                                                                                                                                                | 輸入                                                               |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `list_roadmap`            | 讀整份 roadmap：phase 種類、tag、同期數算哪種、假日、依順序的 category，再來是照 roadmap 順序排的每個 epic，帶它的 tag、category 跟 phase。`progress` 是每個 epic 底下的 item 完成幾張、共幾張。接 Jira 時，Jira 上有日期但還沒有 phase 的 epic 會帶著那段日期，可以用 `add_phase` 變成一段 phase。 | 無                                                                 |
| `update_roadmap_settings` | 改 roadmap 設定：`phaseTypes`、`tags`、`counted`（最下面那列算哪種 phase）、`holidays`，接 Jira 時還有 `categoriesIn`。給了的那項整份換掉，沒給的不動。還有 phase 在用的種類刪不掉。回傳設定。                                                                                                      | `phaseTypes`、`tags`、`counted`、`holidays`、`categoriesIn` 任幾個 |
| `add_phase`               | 幫 epic 加一段 phase。                                                                                                                                                                                                                                                                              | `epic`、`type`：phase 種類的 id、`start`、`end`                    |
| `update_phase`            | 改 phase 的種類或日期，沒填的不動。                                                                                                                                                                                                                                                                 | `id`、`type?`、`start?`、`end?`                                    |
| `delete_phase`            | 刪掉一段 phase。                                                                                                                                                                                                                                                                                    | `id`                                                               |
| `create_category`         | 在最後面加一個 category，回傳它的 id。                                                                                                                                                                                                                                                              | `name`                                                             |
| `update_category`         | 幫 category 改名，或是調整它在 category 之間的順序（`position` 0 是第一個），沒填的不動。                                                                                                                                                                                                           | `id`、`name?`、`position?`                                         |
| `delete_category`         | 刪掉 category，底下的 epic 就不在任何 category 裡。                                                                                                                                                                                                                                                 | `id`                                                               |

tag、category 跟順序用 `update_epic` 設在每個 epic 上。

## Task

| Tool          | 作用                                                                                                                                                                   | 輸入                                                      |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `get_task`    | 讀一個 task：欄位、`blockedBy`、留言，還有 dispatch 規則在它上面開的 Run。會回傳 `update_task` 要用的 `version`。                                                      | `ref`                                                     |
| `create_task` | 在 item 底下新增 task。`to-do` 給 agent 做，`manual` 給人做。只能在沒有 agent 做這個 item 的時候用。                                                                   | `item`、`title`、`body?`、`status`（`to-do` 或 `manual`） |
| `update_task` | 改標題、內文或 `sections`，`version` 的檢查跟 `update_item` 一樣。只能在沒有 agent 做這個 item 的時候用。                                                              | `ref`、`version`、`title?`、`body?`、`sections?`          |
| `move_task`   | 用人的身分移動 task：接手（`to-do` 或 `in-progress` 到 `manual`）、交還（`manual` 到 `to-do`）、手動做完（`manual` 到 `done`），或是把 `done` 退回去。其他移動都不行。 | `ref`、`from`、`to`（`manual`、`to-do` 或 `done`）        |
| `delete_task` | 刪掉 task 跟它的留言，原本在等它的 task 就不用等了。刪了就回不來。只能在沒有 agent 做這個 item 的時候用。                                                              | `ref`                                                     |

工具回報有 agent 正在做這個 item 的時候，先呼叫 `stop_run`。

## 留言跟附件

| Tool                | 作用                                                                                                      | 輸入                                    |
| ------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `add_comment`       | 用你的身分在 item 或 task 上留言，用 Markdown。                                                           | `ref`、`body`                           |
| `delete_comment`    | 刪掉你自己的留言。agent 或 engine 的留言刪不掉。刪完會留一行說有留言被刪掉。                              | `ref`、`id`                             |
| `add_attachment`    | 在 item 上加附件，上限 10 MB。想在內文顯示圖片，就用 `update_item` 把 `![name](attachment:<id>)` 放進去。 | `ref`、`filename`、`mimeType`、`base64` |
| `get_attachment`    | 讀附件。圖片會直接當圖片回來，其他檔案是 base64。                                                         | `ref`、`id`                             |
| `delete_attachment` | 刪附件。內文還在顯示它的時候會失敗，要先把 `![...](attachment:<id>)` 拿掉。                               | `ref`、`id`                             |

## 設定

設定頁也有對應的 tool，權限跟各自的頁面一樣。`get_` 開頭的讀頁面上看到的內容跟它的 `version`，`update_` 開頭的把整份改好、連同那個 `version` 送回去。中間有人存過的話會被拒絕，不會蓋掉別人的修改。

| Tool                                | 做什麼                                                                                                                                                                                                                                               | 參數                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `get_flow`                          | 讀這個看板的流程，跟流程設定頁看到的一樣：照看板順序的每一站跟它的顏色、去向、角色、規則，還有版本。tracker 有自己的 status 時，也會列出那些 status 跟它們的 key（`trackerStatuses`），還有哪幾站還沒對到（`unmatched`）。只給 admin 或 maintainer。 | 無                                                         |
| `update_flow`                       | 把這個看板的流程換成給的那份。回傳版本，跟還沒對到的 `unmatched`。只給 admin 或 maintainer。                                                                                                                                                         | `flow`                                                     |
| `check_flow`                        | 拿這個看板的流程去對 tracker，跟 Workflow 頁的檢查一樣：tracker 少了哪些 status、workflow 不允許哪些轉移、看板沒有欄位放哪些 status。只給 admin 或 maintainer。                                                                                      | 無                                                         |
| `get_flow_history`                  | 這個看板流程的每一個存檔版本，新的在前，含誰存的、什麼時候、改了什麼。只給 admin 或 maintainer。                                                                                                                                                     | 無                                                         |
| `push_statuses`                     | 讓 tracker 自己的 status 跟站對上。沒帶 `apply` 只回會改哪些。只給 admin。                                                                                                                                                                           | `stations`、`tasks?`、`entry`、`done?`、`apply?`           |
| `get_general`、`update_general`     | General 頁：engine 多久看一次、各種上限。只給 admin。                                                                                                                                                                                                | `value`                                                    |
| `get_tracker`、`update_tracker`     | 這個看板的 tracker：用哪個 plugin、選項、表單欄位。接上時會照名字對好 status，存檔後回傳還沒對到的 `unmatched`，跟 engine 是不是暫停（`paused`）。只給 admin。                                                                                       | `plugin`、`options`、`sprintWeeks?`、`acceptanceCriteria?` |
| `get_store`、`update_store`         | engine 用的 store。換到另一個時資料不會搬過去，engine 會在新的上面重新開始。只給 admin。                                                                                                                                                             | `plugin`、`options`                                        |
| `get_agents`、`update_agents`       | 規則挑的 agent，各自的 runner plugin 跟選項。存完會回每個 agent 檢查的結果。只給 admin。                                                                                                                                                             | `agents`                                                   |
| `check_agents`                      | 跟 Agents 頁一樣檢查每個 agent：CLI 在不在、有沒有登入、MCP server 連不連得上。只給 admin。                                                                                                                                                          | 無                                                         |
| `update_agent_plugins`              | 立刻重抓某個 agent 的 plugin，不等每小時那次。只給 admin。                                                                                                                                                                                           | `name`、`source?`                                          |
| `list_choices`                      | tracker 或 agent 表單裡下拉選單的選項，照已經填的內容去查，例如 Jira 的 project 清單。只給 admin。                                                                                                                                                   | `form`（`tracker` 或 `agent`）、`plugin`、`options`        |
| `get_repos`、`update_repos`         | agent 工作的 repo，跟 SSH key 的名字。只給 admin。                                                                                                                                                                                                   | `keys`、`repos`                                            |
| `fetch_repos`                       | 立刻 fetch 每個 repo，不等下一輪，並列出哪個連不上。只給 admin。                                                                                                                                                                                     | 無                                                         |
| `get_assistant`、`update_assistant` | 看板助理用哪個 agent、prompt 寫什麼。只給 admin。                                                                                                                                                                                                    | `agent?`、`prompt?`                                        |
| `update_boards`                     | 換掉整份看板清單。admin 呼叫 `list_boards` 會看到每個看板的 `people`。沒有 id 的是新看板，沒列到的會被刪掉。只給 admin。                                                                                                                             | `boards`                                                   |
| `list_accounts`                     | 列出所有能登入的人。只給 admin。                                                                                                                                                                                                                     | 無                                                         |
| `add_accounts`                      | 用帳號名稱把外部登入系統的人加進來。只給 admin。                                                                                                                                                                                                     | `usernames`、`access?`                                     |
| `update_account`                    | 改某人的權限，或停用、啟用。只給 admin。                                                                                                                                                                                                             | `userId`、`access?`、`disabled?`                           |
| `delete_account`                    | 刪掉帳號。只給 admin。                                                                                                                                                                                                                               | `userId`                                                   |
| `export_settings`                   | 把設定讀成另一台能匯入的檔案，不帶任何 secret。只給 admin。                                                                                                                                                                                          | `picks?`                                                   |
| `import_settings`                   | 把設定檔裡勾的部分寫進這台，寫完 engine 會重新開始。只給 admin。                                                                                                                                                                                     | `file`、`picks`、`into?`                                   |

secret 不會經過這些 tool，因為交給 AI 的值會留在它的對話紀錄裡。讀的時候只看得到哪些 secret 有設（`secretsSet`）。寫的時候填了值的 secret 會整個被拒絕，留空就沿用原本的，要換新的就到設定頁填。SSH key、密碼、API token 也一樣，所以 Souzu 自己管密碼的帳號、重設密碼、API token 都要在看板上做。匯入時檔案裡直接寫出值的 secret 會被拒絕：留空就沿用這台的，寫成 `${VAR}` 就讀這台的環境變數。這台沒有的，匯入後到設定頁填。

## Engine

| Tool            | 作用                                                                                          | 輸入    |
| --------------- | --------------------------------------------------------------------------------------------- | ------- |
| `pause_engine`  | 暫停 engine，不會再有 agent 開始做任何 item。正在跑的 agent 會自己做完，除非 `kill` 是 true。 | `kill?` |
| `resume_engine` | 恢復暫停的 engine。                                                                           | 無      |

## 核准

agent 想做的呼叫超出它的設定時，會停下來等人回答，這幾個 tool 就是用來回答的。

| Tool                 | 作用                                                                                                  | 輸入            |
| -------------------- | ----------------------------------------------------------------------------------------------------- | --------------- |
| `list_approvals`     | 列出 agent 正在等的呼叫：哪個 Run、哪個 item、用哪個 tool、要執行什麼。                               | 無              |
| `approve_permission` | 讓 agent 做這個呼叫。加上 `always` 的話，也會把它加進 agent 的設定，以後不再問，這只有 admin 做得到。 | `id`、`always?` |
| `deny_permission`    | 拒絕這個呼叫。agent 會被告知不要換別的方式再試，改在 item 上留言問。                                  | `id`            |
