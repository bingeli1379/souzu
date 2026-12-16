# 選哪種用法

Souzu 的卡片可以放在不同的地方，看你們平常把工作單放哪裡。這篇照情境列出該接哪一種，細節再連到各自的頁面。

| 情境                        | 接什麼                                                                   | 卡片在哪                             |
| --------------------------- | ------------------------------------------------------------------------ | ------------------------------------ |
| 一個人在自己的電腦上用      | [SQLite](/zh/guide/trackers/sqlite)                                      | 這台機器的檔案                       |
| 好幾個人共用一個看板        | 一台大家連得到的 Souzu，卡片放 SQLite 或共用的資料庫                     | 那台機器，或是那顆資料庫             |
| 團隊已經在用 Jira           | [Jira Cloud](/zh/guide/trackers/jira)                                    | Jira                                 |
| issue 開在 GitHub 或 GitLab | [GitHub](/zh/guide/trackers/github)、[GitLab](/zh/guide/trackers/gitlab) | Souzu 自己的 tracker，issue 只是來源 |

## 一個人在自己的電腦上用

`souzu init` 跑完就是用 SQLite，不用帳號也不用 token，直接開始建卡。

卡片是這台機器上的一個檔案，別的機器看不到。Souzu 預設只聽本機的位址，所以只有你自己連得到。

## 好幾個人共用一個看板

把 Souzu 放在大家都連得到的機器上，[用容器跑](/zh/guide/container)也可以。然後開登入，每個人用瀏覽器開同一個看板，各自登入自己的帳號。登入跟權限的設定看[安全性](/zh/guide/advanced/security)。

卡片預設還是存在那台機器的 SQLite。想把卡片放進大家連得到的資料庫，在 Tracker 頁選 Postgres、MySQL、SQL Server 或 MongoDB，這些要另外裝 plugin，裝法看[資料庫](/zh/guide/advanced/stores)。

這種用法只有一個 Souzu 在派 AI，所以不會有兩邊搶同一張卡的問題。

## 團隊已經在用 Jira

接上 Jira 之後，卡片就是 Jira 上的 issue。在看板上改的東西會寫回 Jira，在 Jira 上改的，下一輪 poll 看板也會跟著變。

Jira 看板的欄位比 Souzu 的流程少也沒關係，幾個 Souzu 的 status 可以共用同一個 Jira status。

想讓每個人在自己電腦上各跑一個 Souzu、接同一個 project，每個人都要把 **Only items assigned to** 設成自己。這樣每個 Souzu 只接指派給自己的卡，兩邊不會搶。沒設的話，第二個 Souzu 會拒絕啟動。細節看 [Jira Cloud](/zh/guide/trackers/jira#兩個-souzu-接同一批卡)。

## issue 開在 GitHub 或 GitLab

這兩種是「來源」，不是卡片住的地方。Souzu 每輪會把 open 的 issue 拉進來，變成自己 tracker 裡的卡片。

卡片拖到 Done，Souzu 會把 issue 關掉，要不要留言你可以決定。issue 在 GitHub 或 GitLab 上被關掉，卡片也會自己移到 Done。

在看板上自己建的卡只存在 Souzu，不會建到 GitHub 或 GitLab 去。

## 之後想換

在 Tracker 頁改就好，不過看板要是空的，而且沒有 AI 在跑，才存得下去。卡片不會跟著搬過去，Souzu 只是改去讀另一邊。
