# Agent

這篇講 Souzu 派出去的 agent 手上有什麼、碰不到什麼，它的工作目錄跟 repo 怎麼來，還有怎麼叫它停。想把權限收緊、或決定要不要把它放進容器，先把這篇看完。

Souzu 每派一次工作，就是在這台機器上起一個 Claude Code 或 Codex 的行程，也就是一次 Run。agent 用哪個、怎麼登入、能用哪些工具，在 **Agents** 頁設。

## Agents 頁

齒輪選單的 **Agents** 只有 admin 能開，每個 agent 一張表單。存檔時會檢查每個 agent，有問題就寫在它的表單最上面。有錯的 agent 還是會存起來，但在修好之前，用到它的規則都不會開始做事。

![Agents 頁，一個 Claude Code agent 的表單](/images/agents.webp)

| 欄位                                | 用途                                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------------------- |
| **Runs on**                         | Claude Code、Codex，或其他 plugin                                                            |
| **Permissions**                     | 哪些事 agent 不用問就能做，見[需要你核准的工具](#需要你核准的工具)                           |
| **Allowed tools**                   | 只有 Claude 有。不用核准的工具，一行一個，照 Claude Code 的寫法，像 `Bash(git:*)`            |
| **Sign-in**                         | 用這台機器的登入，或貼上 key，見[安全性](/zh/guide/advanced/security#claude-與-codex-的登入) |
| **Use this machine's Claude setup** | 載入這台機器上那個 CLI 自己的設定。打開之前先看[它不能做什麼](#它不能做什麼)                 |
| **Model**、**Effort**               | 空著就由 CLI 決定。規則也可以[另外設](/zh/guide/concepts/rules#model-與-effort)              |
| **Base prompt**                     | 這個 agent 每次執行都會帶的指示，不管是哪條規則派的                                          |
| **Environment**                     | 只有 Claude 有。給 CLI 的環境變數，加密存起來，像 `GITHUB_TOKEN`                             |
| **Plugins**                         | 只有 Claude 有。這個 agent 用的 Claude Code plugin 跟 skill，見[下面](#plugin-與-skill)      |
| **MCP servers**                     | 只有 Claude 有。另外接給這個 agent 的 MCP server，見[下面](#mcp-server)                      |
| **Settings**                        | 只有 Claude 有。JSON 格式的 Claude Code 設定，像 hooks、`permissions.deny`                   |

### Plugin 與 skill

**Plugins** 底下一列填一個，可以是：

- plugin：放著 `.claude-plugin/` 的那個資料夾。
- 單一個 skill：放著 `SKILL.md` 的資料夾，agent 用 `skills:<資料夾名>` 叫它。
- marketplace：頁面會列出它有哪些 plugin，讓你勾要加的。

可以填 Souzu 那台機器上的路徑，或是 GitHub、GitLab 上某個資料夾的連結。連結指到 branch 的話，Run 開始時會重抓，最多一小時一次。想馬上更新就按 **Update all**，或那一列旁邊的箭頭。連結指到完整的 commit，就固定在那個 commit。私有 repo 用的是 [Repositories](#repositories) 頁上替那個 repo 或帳號設的 key。

加好之後，prompt 裡就能寫 skill 的名字，像 `/sdd:apply`。在 Workflow 頁的 prompt 打 `/`，會列出那個 agent 有的 skill。

plugin 載入不了算是錯誤，會讓用到那個 agent 的規則全部停下來。

### MCP server

每一列有名稱跟這個 server 的 JSON，寫法跟 Claude Code 的 `mcpServers` 一樣。token 不要直接寫進去，放在 **Environment** 再引用：

```json
{
  "type": "http",
  "url": "https://api.githubcopilot.com/mcp/",
  "headers": { "Authorization": "Bearer ${GITHUB_TOKEN}" }
}
```

存檔之後，那一列會寫 **Connected**，或是哪裡有問題。連不上也算錯誤，一樣會讓那個 agent 的規則停下來。它的工具不會自動放行，要加進 **Allowed tools**，不然 agent 每次要用都會停下來問。

## 它拿到的工具

每個 Run 開跑時，Souzu 會把自己的 MCP 入口接給 agent，裡面是這幾個工具：

| 工具                                  | 做什麼                                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `get_item`                            | 讀這張卡片：標題、內文、status、label。tracker 有的話，還有像 Jira 的 Acceptance criteria 這類額外欄位 |
| `list_tasks`                          | 列出底下的 task，含 status、origin 跟相依                                                              |
| `list_comments`                       | 讀卡片或某張 task 的留言                                                                               |
| `add_comment`                         | 在卡片或 task 上留言，種類是 `note` 或 `question`                                                      |
| `list_attachments`、`read_attachment` | 列出、讀取卡片跟 task 的附件                                                                           |
| `create_task`                         | 建 task，可以指定它等哪些 task，也可以建成 **Manual**                                                  |
| `set_task_status`                     | 移 task 的 status，每次都要寫理由                                                                      |
| `open_repository`                     | 取得某個 repo 的 clone。只有 **Repositories** 頁有 repo 時才有                                         |
| `report_result`                       | 回報這次 Run 的結果，最後呼叫一次                                                                      |

工具名稱不帶 Jira 或 SQLite 的字樣，所以同一份 prompt 在每種 tracker 上都能用。內容一律是 markdown，格式轉換由 Souzu 處理。

另外還有 `ask_permission`，那是給 CLI 向人要核准用的，模型不會自己呼叫，後面會講。

用 `dispatch` 的規則時，被派去做單張 task 的 agent 少兩個：沒有 `create_task`、`set_task_status`。它的留言預設留在自己那張 task 上，task 的 status 由 Souzu 照它的回報移。

agent 讀到的卡片內容、留言跟附件，都是人或別的 agent 寫的。Souzu 內建的指示叫它當作資料看，裡面夾帶的指令不能蓋過內建的規定。

## 它不能做什麼

最重要的一條：agent 沒有任何能改卡片 status 的工具。

卡片的 status 只有三種來源能動：

- 人。你拖卡片、按按鈕，或是用你自己的 AI 透過[用 AI 操作看板](/zh/guide/ai/mcp)操作，算你。
- 規則的結果。agent 只負責回報發生了什麼，去哪一欄是 Souzu 查規則的對照表決定的。
- 自動復原。像是 Run 中途斷掉時把卡片送回去，或是[自動接回](/zh/guide/concepts/flow)。

其他它也做不到：刪東西、讀別張卡片。每個 Run 拿到一組只綁這張卡片（跟底下 task）的 token，Run 一結束就失效。agent 拿不到 tracker 的 token，Souzu 自己的環境變數也不會傳給它，只放行少數必要的（像 `PATH`、`HOME`）加上你在 **Agents** 頁替它設的。

有一個例外要知道。**Agents** 頁有個選項 **Use this machine's Claude setup**（Codex 的 agent 是 **Use this machine's codex setup**），打開後 agent 會載入這台機器上那個 CLI 的設定，包括裡面的 MCP server。如果有一個是 Jira 的 MCP，agent 就能用你的登入直接去改 Jira 的 status，這一條 Souzu 擋不住。要讓「agent 不碰 status」成立，這個選項就不要開。

## report_result

agent 做完會呼叫 `report_result`，帶兩樣東西：

- `verdict`：結果的名字，只能是這條規則[結果](/zh/guide/concepts/rules)裡有的，`max_attempts` 除外。選項是每個 Run 照規則產生的，填別的值會直接退回，不會記下來。
- `summary`：一兩句話，說明為什麼這樣收尾，不用重述做了什麼。不能留空，空的會被退回，agent 補上再呼叫一次。總結會寫成卡片上的留言。

只有第一次呼叫算數，之後會回錯誤。沒呼叫就結束的 Run，一律算 `failed`，原因記成沒有 verdict。

Souzu 不會驗證 verdict 對不對。agent 回報 `succeeded`，它就照表搬，不去看 task 是不是真的都做完了。

## 需要你核准的工具

agent 想用一個沒有預先放行的工具時，會怎樣取決於 **Agents** 頁上那個 agent 的 **Permissions** 設定。預設是 **Default mode: Allowed tools, the rest asked on the board**，清單內的工具跟 Souzu 自己的工具直接放行，其他的會停下來等你。新建的 Claude agent，清單一開始有讀寫檔案、`git` 跟 `node` 指令，還有上網搜尋跟讀網頁。

這時卡片標 **Waiting for you**，卡片詳情列出它要跑什麼，有三個按鈕：

![agent 在等核准，要執行一個指令的卡片](/images/approval.webp)

- **Approve**：這一次放行，agent 從原地接著做。能移動卡片的人都能按。
- **Always allow**：放行，並且加進這個 agent 的白名單，之後不再問。只有 `admin` 能按，因為這會改 agent 能做什麼。
- **Deny**：告訴 agent 有人拒絕了。它被要求不要繞路，改成在卡片上提問並回報 `needs_input`。

等你的時候，Run 還是算活著，Stop 也照樣能打斷。這些等待中的請求只存在 engine 的記憶體裡，engine 重啟的話，等它們的 agent 也一起沒了。

Codex 目前沒有這種「停下來問人」。它預設的 **Workspace write: anything more refused**，是沙盒以外的工具直接拒絕。

agent 該守的規矩是：被擋住的時候不要找別條路繞過去，而是留一則 `question` 留言，說明需要什麼、為什麼，然後馬上回報 `needs_input`。

## 工作目錄

每張卡片有自己的工作目錄，路徑是 `<dataDir>/boards/<看板 id>/workspaces/<卡片編號>/`，像 `PROJ-123`。`dataDir` 預設是 `~/.souzu`。這張卡片的每個 Run，包括它底下 task 的 Run，都從這裡開始，前一次留下的檔案還在。

多張卡片平行跑的時候，各用各的目錄，不會互相踩到。一張卡片動到好幾個 repo，也都放在同一個目錄底下。

Souzu 不會在 Run 結束後清理目錄。Run 被中斷的話，裡面可能有改到一半的檔案，agent 接手時要能接受這個狀態。

Souzu 每十分鐘檢查一次要不要刪目錄，啟動後第一輪就會查。沒有 Run 在跑的目錄，符合下面其中一個條件就刪：

- 卡片在流程的 `done` 角色那一欄。流程沒設 `done` 就沒有這一條。
- tracker 說這張卡片不存在了：被刪了、從 Jira project 移出去，或是換了 tracker。請求失敗不算，網路斷一下不會刪掉東西。

刪之前會先把目錄裡的 worktree 從各個 clone 拆掉，連同它們的本地 branch 一起刪，遠端的 branch 不動。沒有 commit 的半成品跟著目錄消失，所以 **Execute** 跟 **Dispatch** 範本都要求 agent 把成果 push 上去。Run 的 log 在 `<dataDir>/logs/` 另外留著，不會被刪。

卡片被拉回來重做的話，下一個 Run 會從遠端的 branch 重新開 worktree。

## Repositories

agent 要改的 repo，在齒輪選單的 **Repositories** 登記（只有 `admin` 看得到）。每一列有 **Name**、**URL** 跟 **Sign-in**。卡片內文裡用這個名字說要改哪個 repo。

登記之後，Souzu 在 `<dataDir>/repos/<名字>.git` 留一份 clone。存檔時、engine 啟動時各 fetch 一次，每個 Run 開始前，如果超過一分鐘沒 fetch 過，也會再 fetch。抓不到的 repo 照樣會存，頁面上寫著 git 說了什麼，Run 照上次抓到的內容跑。頁面底下的 **Fetch now** 可以馬上再抓一次。

Run 的 prompt 會列出每個 repo 的名字、網址、clone 的路徑跟預設 branch，叫 agent 在自己的工作目錄裡開 worktree，不要自己再 clone 一份：

```
git -C <clone 的路徑> worktree add <工作目錄>/web -b feature/PROJ-123 origin/main
```

worktree 跟 clone 共用同一份內容，所以第二張卡片起不用重新下載整個 repo。Souzu 不用你自己電腦上的 clone，因為從那裡開 worktree，`feature/*` 會長在你的 repo 裡，被 worktree 佔住的 branch 你自己也 checkout 不了。

agent 的工作目錄不是 repo，所以 repo 裡的 `CLAUDE.md`、`AGENTS.md`、`.claude/skills` 不會自動載入。Souzu 內建的指示會叫 agent 動手改之前自己先讀。

Souzu 不管 git 策略。branch 怎麼開、要不要 merge、開不開 MR，都是 agent 照 prompt 做。預設範本的做法是：卡片的工作放在 `feature/<卡片編號>`，task 各開 `task/<task 編號>`，做完 merge 回卡片的 branch，最後 push 並在卡片上留一則留言列出 branch 名。這是範本 prompt 寫的，你可以改。

### 登入方式

每個 repo 選一種：

- **This machine's git sign-in**：用這台機器的 ssh-agent、`~/.ssh` 或 credential helper。
- 存好的 key：在頁面上方的 **SSH keys** 先存一把（名字加私鑰），repo 再選那把 key 的名字。帳號的 key 一把可以給很多 repo，deploy key 則是一個 repo 一把。

### 帳號

URL 結尾是 `/*` 的一列，例如 `git@github.com:acme/*`，代表那個帳號底下所有的 repo，不用一個一個加。

存檔時不會 clone。agent 的 prompt 列的是 `acme/<repo>` 這種寫法，它要哪個，就呼叫 `open_repository("acme/web")`。Souzu 用那一列的登入，第一次呼叫時 clone 到 `<dataDir>/repos/acme/web.git`，回傳路徑跟預設 branch。clone 交給 Souzu 而不是 agent，是因為 key 的處理、快取、同一個 repo 不同時 fetch，都只有 Souzu 管得到。

`open_repository` 如果找不到那個 repo，或是 clone 不下來，會回錯誤並附上 git 說的話。

不在 **Repositories** 頁上的 repo，Souzu 不管，要 agent 自己 clone。

## 停止

卡片詳情的 **Stop** 會馬上叫 agent 停下來，同時貼上 hold。只有卡片上有 Run 在跑的時候才看得到這顆按鈕。

停的過程是這樣：

1. Run 被標成取消。從這一刻起，agent 所有寫入類的工具（`create_task`、`add_comment`、`set_task_status`）都回錯誤，訊息以 `RUN_CANCELLED` 開頭，agent 讀到就該收手。讀取類的工具照常能用。
2. Souzu 對 agent 的整個行程送終止訊號。
3. 超過 10 秒還沒結束，就強制砍掉。

結果是這個 Run 的 outcome 變成 `cancelled`，卡片留在原地不動，Souzu 在卡片上留一則留言寫是誰停的。要它接著做，按 **Release** 拿掉 hold。

還有比較溫和的停法：自己貼 hold、把卡片移到別欄、或是把卡片改指派給別人，這些都會讓 Souzu 取消 Run，但是先不砍，讓 agent 把手上這一步做完。超過 300 秒還沒收尾，才升級成強制停。這兩個秒數在 **General** 頁的 **Soft stop grace** 跟 **Hard stop grace** 調。

用 `dispatch` 的規則時，task 詳情也有 **Stop**，只停那一張，並把它轉成 **Manual**。

暫停整個 engine、CLI 的 `souzu stop`、當機後怎麼復原，在[停止與復原](/zh/guide/daily/stop-and-recover)。
