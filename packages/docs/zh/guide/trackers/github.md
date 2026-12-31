# GitHub Issues

這篇說明怎麼把一個 GitHub repo 的 open issue 拉進 Souzu 當卡片，做完之後再把 issue 關掉。

## 運作方式

GitHub 在這裡是「來源」，不是卡片住的地方。卡片放在 Souzu 自己的本機 tracker，GitHub 只負責提供 issue、接收結果。預設的本機 tracker 是 [SQLite](/zh/guide/trackers/database)，要是 Souzu 的資料放在 Postgres 這類資料庫，卡片就跟著放在那顆資料庫裡，見 [Store](/zh/guide/advanced/stores)。

```
GitHub 的 open issue ───每輪 poll───▶ 新卡片，放在 backlog
卡片拖到 Done ───────────────────▶ 關掉 issue（可以附一則留言）
issue 在 GitHub 被關掉 ───────────▶ 卡片移到 Done
```

同步在每輪 poll 一開始就做。你不用手動拉。

- 一個 repo 只能接一個版子，第二個版子接同一個 repo 時會存不起來。
- 只拉 open 的 issue，pull request 不算。
- 每個 issue 變成一張卡，標題照抄。issue 的內文跟留言不會寫進卡片的描述，而是以唯讀的段落顯示在卡片上，AI 開工時也會讀到整串討論。卡片會多一則系統留言，寫著「Brought in from #12.」。
- 新卡片會先放在 backlog，status 是新卡進來的那一欄。要讓 AI 做的，到 [Backlog 頁](/zh/guide/daily/sprints)拖上看板。這個功能出現之前就在看板上的卡，會留在看板上。
- 看板上自己建的卡只存在 Souzu，不會建到 GitHub 去。看板上刪掉一張拉進來的卡，它不會再回來，GitHub 上的 issue 也不會被動到。

### 完成的時候

把卡片拖到 Done，會跳出 **Close #12** 的視窗，上面是準備要留在 issue 的留言，按 **Close issue** 確認。草稿是這張卡每次成功的 Run 的摘要，內容你可以改、整個重寫，或是清空，清空就是只關 issue、不留言。AI 寫的字只有你留下來才會出現在 issue 上。

接著 Souzu 會在下一輪同步時把留言貼上去，再關掉 issue。

兩邊互相跟著動：

- issue 在 GitHub 被關掉，卡片會自己移到 Done，並留一則系統留言說明。還在 backlog 的卡也一樣會移到 Done，然後跟其他做完的卡一樣，不再列在 backlog。
- 卡片在 Done 的時候，issue 被重新打開，卡片就回到新卡進來的那一欄。
- 卡片從 Done 拖走，issue 也會重新打開。

卡片要有 Done 這一欄才會跟著關 issue。這個設定在 **Workflow** 頁的 **Finished items are in**。

### 誰的 issue

所有 open issue 都會拉進來，但 AI 只做看板上、指派給你在 **Assignee** 選的那個人的卡。空著就是大家的 issue 都做。issue 的指派人每輪都會跟著更新。

### 在卡片上改東西

在卡片上改了下面這些，會馬上寫到 issue 上。在 GitHub 上改的，下一輪會回到卡片：

- **Assignee**：issue 指派給好幾個人的時候，換掉的是卡片上顯示的那個人，其他人不變。
- **標題**

issue 的內文跟留言在卡片上只能看。你在卡片上留的言只存在 Souzu。GitHub 的 issue 沒有到期日，所以卡片的到期日由 Souzu 自己存。在看板上自己建的卡沒有 issue，改了什麼都只存在 Souzu。

### Epic

epic 就是底下有 sub-issue 的 issue，GitHub 每種方案都有 sub-issue。

- 底下有 sub-issue 的 open issue 不會拉成卡片，會用它的標題變成一個 epic。
- 在 Souzu 新增 epic，會在 GitHub 開一張同名的 issue。改名就是改那張 issue 的標題，刪掉就是把它關掉。
- 把卡片放進 epic，卡片的 issue 就變成 epic 那張 issue 的 sub-issue。在 GitHub 上把 sub-issue 換到別的 parent，下一輪卡片也會跟著換 epic。
- 在看板上自己建的卡沒有 issue，所以它在哪個 epic 只記在 Souzu。
- 已經拉成卡片的 issue，之後就算多了 sub-issue，也還是卡片。

## 設定

先裝 plugin：

```sh
souzu plugin add @souzu/github
```

在 Tracker 頁選 GitHub Issues 時，如果還沒裝，頁面會直接給你要執行的指令（帶複製按鈕）。裝好按 **Check again** 就行，不用重開頁面。用容器跑的話，這行指令要用 `docker exec` 在容器裡執行，見 [Docker](/zh/guide/container)。

打開齒輪選單的 **Tracker**（要 admin 才看得到），**Kind** 選 GitHub Issues：

| 欄位         | 填什麼                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| **Repo**     | `owner/name`                                                                                                 |
| **Token**    | GitHub token。細粒度（fine-grained）token 要有這個 repo 的 issues 讀寫權限，經典（classic）token 要勾 `repo` |
| **Assignee** | 選填。填好 **Repo** 跟 **Token** 之後，選單會列出這個 repo 可以指派的人                                      |

Token 存檔後不會再顯示，只看得到「已設定」。

從別的 tracker 換成 GitHub，看板要是空的，而且沒有 AI 在跑，才存得下去。之後改 **Repo** 也一樣。只改 **Token** 或 **Assignee** 不受限。已經有的卡片不會變成 issue。
