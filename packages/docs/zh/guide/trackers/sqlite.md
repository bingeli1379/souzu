# SQLite

SQLite 是內建的 tracker，卡片直接存在你這台機器的檔案裡。不用帳號、不用 token，`souzu init` 跑完就是用它。

## 什麼時候用

一個人在自己的電腦上用，或是還沒打算接 Jira，就用它。裝完什麼都不用設，直接開始建卡。

不過卡片是一個檔案，只在這台機器上。要好幾個人、好幾台機器看同一批卡，SQLite 就不夠了。這種情況可以接 [Jira Cloud](/zh/guide/trackers/jira)，或是把卡片放進大家都連得到的資料庫，Tracker 頁也能選 Postgres、MySQL、SQL Server 和 MongoDB。這些要另外裝 plugin，裝法跟[資料庫](/zh/guide/advanced/stores)那篇一樣。

SQLite 的卡片沒有指派人這個欄位。要照人分卡，得用 Jira，或是從 GitHub、GitLab 的 issue 拉卡。

## 資料放在哪

卡片在家目錄底下，每個看板一個資料夾。預設的家目錄是 `~/.souzu`，第一個看板叫 `main`，所以檔案在這裡：

```
~/.souzu/boards/main/
  tracker.db       卡片、task、留言和附件
  workspaces/      每張卡一個工作目錄，AI 在裡面做事
```

要備份或搬家，先 `souzu stop`，再把整個家目錄複製走。細節看[備份與搬家](/zh/guide/daily/backup)。

## 設定

打開齒輪選單的 **Tracker**，**Kind** 選 SQLite。只有一個欄位：

| 欄位           | 說明                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| **Ref prefix** | 卡片編號的前綴，空著就是 `TSK`，卡片會編成 `TSK-1`、`TSK-2`…。只能用大寫英文跟數字，而且要以英文開頭 |

SQLite 沒有 token 可以填，所以多半不用進這一頁。

## 換到別的 tracker

在 Tracker 頁改成別的 tracker，或是改了 **Ref prefix**，看板要是空的，而且沒有 AI 在跑，才存得下去。卡片不會跟著搬過去，Souzu 只是改去讀另一邊。所以要換之前，先把不要的卡刪掉，AI 還在跑的就先停掉。
