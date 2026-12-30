# 疑難排解

AI 沒有接手卡片、卡片跑到意外的地方，或是 Souzu 啟動不了的時候，照這篇一項一項看。不確定問題在哪就先跑 [`souzu doctor`](/zh/reference/doctor)，它會一次列出所有找到的問題。

## 卡片放好了，AI 沒有動

先等一輪。Souzu 預設每 5 秒看一次資料庫，接 Jira、GitHub、GitLab 是每 30 秒，在 General 頁的 **Poll every (seconds)** 可以改。

再看看板最上面有沒有提示。這幾種會讓所有的卡，或某個 agent 的卡全部停下來：

| 看到什麼                                                   | 怎麼處理                                                                                                          |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **The engine is paused**                                   | 按 **Resume**。全新的 instance 一開始就是暫停的                                                                   |
| **No agent starts yet**                                    | 有 status 還沒對到 tracker 上的 status，到 [Workflow 頁](/zh/guide/trackers/jira#流程怎麼對到-jira-的-status)對好 |
| 某個 agent **has a setup error**                           | 打開 **Agents**，錯誤寫在那個 agent 的最上面，多半會附上修好它的指令                                              |
| **No sprint is under way**，或 sprint 標著 **Not started** | 開始 sprint。AI 只做進行中 sprint 的卡                                                                            |

沒有提示的話，看那張卡：

- 那一欄的標題前面有沒有雷達圖示。沒有的話，就是沒有規則在看這一欄，卡片放著不會有人撿。預設流程裡，AI 從 **Ready to Split** 跟 **In Progress** 開始做。
- 卡片有沒有標著 **On hold**。有的話打開卡片按 **Release**。按過 **Stop** 的卡也會變成 hold。
- 卡片是不是還在 backlog，AI 不碰那裡的卡。到 [Backlog 頁](/zh/guide/daily/sprints)把它拖上看板，或拖進 sprint。
- 卡片是不是別人的。Jira 設了 **Only items assigned to**，或 GitHub、GitLab 設了 **Assignee** 的話，AI 只做那個人的卡。
- 其他 agent 是不是還在忙。General 頁的 **Agents at once** 預設是 2，所有版子加起來算。在等你核准的 agent 也佔一個，所以先處理標著 **Waiting for you** 的卡。
- 接 Jira 的話，這張卡的 issue type 走不走得完規則。某種 type 的 workflow 少了規則會用到的 status，AI 就不碰那種卡。Workflow 頁的 **Tracker check** 會寫是哪一種。

## 卡片跑到 Blocked

打開卡片，**Activity** 最上面那筆會寫這次怎麼結束的，原因在留言裡：

- `failed`：agent 做不下去，或是行程沒回報就結束了。後面這種，紀錄裡會附上 log 的最後一段，完整的在資料夾的 `logs/`。
- `blocked_manual`：只剩要人做的 task。把 **Manual** 的做完，卡片會自己回去。
- `needs_input`：agent 有問題要問，用 **Answer and send to** 回覆它。
- 卡片標著 **Gave up after N tries**：執行一直被中斷，例如 engine 當掉。把卡片移回去，次數會從 1 重新算。

log 裡是登入的錯誤的話，到 **Agents** 頁改那個 agent 的 **Sign-in**。

## 找不到某張卡

- 接 Jira 而且有用 sprint 的話，看板只放進行中 sprint 的卡，其他的到 Backlog 頁找。
- 可能是開了篩選：看一下 header 的人選單，再按 **Clear filters**。
- 完成那一欄按過 **Clear**，卡片會從所有人的看板上收起來，按欄位底下的 **Show** 叫回來。
- 封存的卡在 **History** 頁的最下面。

## 設定存不下去

- Tracker 頁：換成別的 tracker 或 project，看板要是空的，而且沒有 AI 在跑。卡片存在 Souzu 的版子，backlog 跟封存的卡也算。
- Workflow 頁：上面還有卡的 status 不能拿掉，也不能改對到別的 tracker status，訊息會列出是哪幾張，backlog 跟封存的也算。
- 跳出 **Someone else saved these settings meanwhile**，是有人在你改的時候先存了。按 **Reload**，再改一次。

## Souzu 啟動不了

| 訊息                                            | 怎麼處理                                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `... is taken by another program`               | port 被別的程式佔走了。把它關掉，或用 `SOUZU_PORT`、`server.port` 換一個                         |
| `souzu is already running on ...`               | 已經在跑了。直接打開那個網址，或先 `souzu stop`                                                  |
| `another engine runs the rules on this project` | 有另一個 Souzu 接著同一個 Jira project，把它停掉。它如果是當掉的，等三輪 poll                    |
| `a saved secret cannot be opened`               | 把對的 `secret.key` 或 `SOUZU_SECRET_KEY` 放回去，見[備份與搬家](/zh/guide/daily/backup)         |
| `plugin "...": resolve` 或 `check export`       | 這裡沒裝這個 plugin，或是版本不合。用 `souzu plugin add` 重裝，見[升級](/zh/guide/daily/upgrade) |
| `config server.host is ... with no auth`        | 看板會對整個網路開放，又沒有登入，見[安全性](/zh/guide/advanced/security#誰碰得到看板)           |

所有的訊息列在 [doctor](/zh/reference/doctor)。

## 都不是的話

到 [GitHub](https://github.com/bingeli1379/souzu/issues) 開一張 issue，附上 `souzu doctor` 印出來的內容跟版本，版本用 `npm ls --global @souzu/cli` 看。貼 log 之前，先把 token 跟名字拿掉。
