# GitLab Issues

這篇說明怎麼把一個 GitLab project 的 open issue 拉進 Souzu 當卡片，做完之後再把 issue 關掉。gitlab.com 跟自己架的 GitLab 都能接。

## 運作方式

GitLab 在這裡是「來源」，不是卡片住的地方。卡片放在 Souzu 自己的本機 tracker，GitLab 只負責提供 issue、接收結果。預設的本機 tracker 是 [SQLite](/zh/guide/trackers/database)，要是 Souzu 的資料放在 Postgres 這類資料庫，卡片就跟著放在那顆資料庫裡，見 [Store](/zh/guide/advanced/stores)。

```
GitLab 的 open issue ───每輪 poll───▶ 新卡片，放在 backlog
卡片拖到 Done ───────────────────▶ 關掉 issue（可以附一則留言）
issue 在 GitLab 被關掉 ───────────▶ 卡片移到 Done
```

同步在每輪 poll 一開始就做。你不用手動拉。

- 一個 project 只能接一個版子，第二個版子接同一個 project 時會存不起來。
- 只拉 open 的 issue。
- 每個 issue 變成一張卡，標題照抄。issue 的內文跟留言不會寫進卡片的描述，而是以唯讀的段落顯示在卡片上，AI 開工時也會讀到整串討論。GitLab 自己產生的紀錄，像「changed the description」，不會算進去。卡片會多一則系統留言，寫著「Brought in from #12.」。
- 新卡片會先放在 backlog，status 是新卡進來的那一欄。要讓 AI 做的，到 [Backlog 頁](/zh/guide/daily/sprints)拖上看板。這個功能出現之前就在看板上的卡，會留在看板上。
- 看板上自己建的卡只存在 Souzu，不會建到 GitLab 去。看板上刪掉一張拉進來的卡，它不會再回來，GitLab 上的 issue 也不會被動到。

### 完成的時候

把卡片拖到 Done，會跳出 **Close #12** 的視窗，上面是準備要留在 issue 的留言，按 **Close issue** 確認。草稿是這張卡每次成功的 Run 的摘要，內容你可以改、整個重寫，或是清空，清空就是只關 issue、不留言。AI 寫的字只有你留下來才會出現在 issue 上。

接著 Souzu 會在下一輪同步時把留言貼上去，再關掉 issue。

兩邊互相跟著動：

- issue 在 GitLab 被關掉，卡片會自己移到 Done，並留一則系統留言說明。還在 backlog 的卡也一樣會移到 Done，然後跟其他做完的卡一樣，不再列在 backlog。
- 卡片在 Done 的時候，issue 被重新打開，卡片就回到新卡進來的那一欄。
- 卡片從 Done 拖走，issue 也會重新打開。

卡片要有 Done 這一欄才會跟著關 issue。這個設定在 **Workflow** 頁的 **Finished items are in**。

### 誰的 issue

所有 open issue 都會拉進來，但 AI 只做看板上、指派給你在 **Assignee** 選的那個人的卡。空著就是大家的 issue 都做。issue 的指派人每輪都會跟著更新。

### 在卡片上改東西

在卡片上改了下面這些，會馬上寫到 issue 上。在 GitLab 上改的，下一輪會回到卡片：

- **Assignee**：issue 指派給好幾個人的時候，換掉的是卡片上顯示的那個人，其他人不變。
- **標題**
- **到期日**

issue 的內文跟留言在卡片上只能看。你在卡片上留的言只存在 Souzu。在看板上自己建的卡沒有 issue，改了什麼都只存在 Souzu。

### Epic

GitLab 的 epic 要付費方案才有，所以接 GitLab 的版子，epic 由 Souzu 自己存。在卡片詳情裡新增，不會寫到 GitLab。

## 設定

先裝 plugin：

```sh
souzu plugin add @souzu/gitlab
```

在 Tracker 頁選 GitLab Issues 時，如果還沒裝，頁面會直接給你要執行的指令（帶複製按鈕）。裝好按 **Check again** 就行，不用重開頁面。用容器跑的話，這行指令要用 `docker exec` 在容器裡執行，見 [Docker](/zh/guide/container)。

打開齒輪選單的 **Tracker**（要 admin 才看得到），**Kind** 選 GitLab Issues：

| 欄位               | 填什麼                                                                    |
| ------------------ | ------------------------------------------------------------------------- |
| **GitLab address** | 選填。GitLab 的網址，像 `https://gitlab.example.com`，空著就是 gitlab.com |
| **Project**        | project 的路徑，像 `group/name`，有子群組的話是 `group/subgroup/name`     |
| **Token**          | 個人或 project 的 access token，要有 `api` scope                          |
| **Assignee**       | 選填。填好 project 跟 token 之後，選單會列出可以指派的人                  |

Token 存檔後不會再顯示，只看得到「已設定」。

從別的 tracker 換成 GitLab，看板要是空的，而且沒有 AI 在跑，才存得下去。之後改 **GitLab address** 或 **Project** 也一樣。只改 **Token** 或 **Assignee** 不受限。已經有的卡片不會變成 issue。

### 自己架的 GitLab

**GitLab address** 填你那台 GitLab 的網址，從 `http://` 或 `https://` 開始，後面接主機名稱就好，不要再加路徑。
