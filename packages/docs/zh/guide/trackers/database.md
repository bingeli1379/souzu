# 資料庫

這種接法是把卡片放在 Souzu 自己管的資料庫裡：內建的 SQLite，或是 Postgres、MySQL、SQL Server、MongoDB。這幾種在看板上用起來都一樣，差別只在資料放哪、誰連得到。

## 選哪一種

| 資料庫                               | 卡片放在哪                   | 什麼時候用                                           |
| ------------------------------------ | ---------------------------- | ---------------------------------------------------- |
| SQLite                               | 這台機器的一個檔案           | 一個人用，或是還不打算接別的東西                     |
| Postgres、MySQL、SQL Server、MongoDB | 你自己架的或本來就有的資料庫 | 好幾台機器要看同一批卡，或是想用資料庫自己的工具備份 |

SQLite 是內建的，不用帳號、不用 token，`souzu init` 跑完就是用它。另外四種是 plugin，要先裝。

開了登入的話，卡片可以指派給看得到這個看板的 Souzu 帳號。指派只用來標記誰負責，AI 不管卡片指派給誰都會接。想讓 AI 只接某個人的卡，得用 [Jira Cloud](/zh/guide/trackers/jira)，或是從 [GitHub](/zh/guide/trackers/github)、[GitLab](/zh/guide/trackers/gitlab) 的 issue 拉卡。沒開登入就沒有人可以選，看板上不會出現指派人。

## SQLite

卡片在家目錄底下，每個看板一個資料夾。預設的家目錄是 `~/.souzu`，第一個看板叫 `main`，所以檔案在這裡：

```
~/.souzu/boards/main/
  tracker.db       卡片、task、留言和附件
  workspaces/      每張卡一個工作目錄，AI 在裡面做事
```

要備份或搬家，先 `souzu stop`，再把整個家目錄複製走。細節看[備份與搬家](/zh/guide/daily/backup)。

打開齒輪選單的 **Tracker**，**Kind** 選 SQLite。只有一個欄位：

| 欄位           | 說明                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| **Ref prefix** | 卡片編號的前綴，空著就是 `TSK`，卡片會編成 `TSK-1`、`TSK-2`…。只能用大寫英文跟數字，而且要以英文開頭 |

## Postgres、MySQL、SQL Server、MongoDB

1. 打開齒輪選單的 **Tracker**，**Kind** 選要用的資料庫。
2. 頁面說還沒裝的話，照它給的指令裝，再按 **Check again**。指令跟 store 用的一樣，列在 [Store](/zh/guide/advanced/stores#各資料庫要填什麼)。
3. 填好欄位，存檔。

| 欄位                      | 說明                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Connection string**     | 資料庫在哪。空著就用 store 那一顆，前提是 store 也是同一種資料庫。存了之後不會再顯示，只會標成已設定                         |
| **Schema** / **Database** | 卡片放在資料庫的哪裡，不存在會自己建。Postgres 跟 SQL Server 叫 **Schema**，MySQL 跟 MongoDB 叫 **Database**。空著的話看下面 |
| **Ref prefix**            | 跟 SQLite 的一樣，空著就是 `TSK`                                                                                             |

**Schema** 或 **Database** 空著的時候：

- **Connection string** 也空著，就是 store 的名字後面接看板 id，例如 `souzu_main`。每個借用 store 資料庫的看板各有自己的表。
- **Connection string** 有自己填，就是 `souzu`。

MongoDB 要是 replica set，單一節點就夠。

要是把 [store](/zh/guide/advanced/stores) 換成這四種之一，看板會改用那顆資料庫自己的 tracker，裡面沒有卡片。

## 驗收條件

在 Planning 頁打開 **Acceptance criteria**，每張卡的描述上面就會多一欄專門寫驗收條件，AI 也會讀到。見[驗收條件](/zh/guide/daily/board#驗收條件)。

## Sprint

這幾種 tracker 一定有 backlog，看板只放你放上去的卡，其他的收在 backlog。想跑 sprint 的話，在 Planning 頁的 **Sprints** 選一到四週，看板就改成只放進行中的 sprint。怎麼用看 [Sprint 與 backlog](/zh/guide/daily/sprints)。

## Epic

這幾種 tracker 沒有自己的 epic，所以由 Souzu 來存。在卡片詳情裡新增，見 [Epic](/zh/guide/daily/board#epic)。

## 換到別的 tracker

在 Tracker 頁改成別的 tracker，或是改了 **Ref prefix**，看板要是空的，而且沒有 AI 在跑，才存得下去。卡片不會跟著搬過去，Souzu 只是改去讀另一邊。所以要換之前，先把不要的卡刪掉，AI 還在跑的就先停掉。
