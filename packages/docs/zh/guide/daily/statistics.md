# 統計

統計頁用來看一個版子跑得順不順：一個 sprint 做完多少、哪些卡卡住了、agent 有多常一次就做對。

## 打開統計頁

從 header 的 **View** 選單選 **Statistics**，選 **Board** 或點左上角的 Souzu logo 回看板。網址會帶 `?view=statistics`，重新整理還是停在同一頁。不管接哪種 tracker，每個版子都有這頁。數字算的是整個版子，沒有每個人各自的數字。

## 單一 sprint

有跑 [sprint](/zh/guide/daily/sprints) 的版子，打開會先看到進行中的 sprint。要看別的，從最上面的選單選。

![進行中 sprint 的數字](/images/statistics.webp)

- **Planned**：sprint 開始那一刻就在裡面的卡。接 Jira 時，開始那天之內加進來的都算，因為 Jira 只說得出是哪一天。
- **Added mid-sprint**：開始之後才加進來的卡。
- **Done**：還在這個 sprint 裡的卡，結束時做完幾張。還在跑的就看現在。
- **Still open**：還沒做完的卡。sprint 結束之後叫 **Not finished**。
- **Cards**：每張卡最後怎麼了。**4th sprint** 是說這是它的第四個 sprint，前面三個都沒做完，可以考慮拆小。滑鼠移到 **Added mid-sprint** 上會顯示哪天加的。
- **Stuck the longest**：sprint 進行中停最久的五張卡，算工作天。

只要有卡片[估過點](/zh/guide/daily/board#估點)，張數旁邊就會顯示點數。

## 最近幾個 sprint

![最近 8 個 sprint、每個 status 停多久，還有每條規則一次就過的比例](/images/statistics-sprints.webp)

- **Planned and done**：最近 8 個 sprint，可以切成看張數或看點數。後來加的疊在原本排的上面。點一個 sprint，上面就換成它。圖上面那行字會說一個 sprint 通常做完多少，排下一個時可以參考。
- **Time in each status**：大的數字是一張卡從離開第一個 status 到做完通常要幾天，長條是在每個 status 停多久。第一個 status 只是在排隊，不列。最慢的那個長條顏色比較深。
- **Done on the first try**：每條規則有多少比例的卡只跑一次就過。跑失敗、停下來問問題、或是卡片又被退回給這條規則，都不算一次過。人按 Stop 停掉的不列入計算。

工作天不算週末，也不算 [Roadmap](/zh/guide/daily/roadmap) 上設定的假日。

## 沒有跑 sprint 的版子

改成看最近 8 週，一週從星期一開始算：

- **Done this week**：這週做完幾張，下面是上週的。
- **Typical time to done**：從離開第一個 status 到做完花多久。有一半的卡在這個時間之內做完。
- **Stuck the longest**：現在停最久的五張卡。點一下就會打開卡片。
- **Done per week**：點長條會列出那週做完的卡。

**Time in each status** 跟 **Done on the first try** 一樣有。

## 匯出

右上角的 **Export** 可以把數字帶到試算表，看得到這個版子的人都能用。每份都可以選 **Download CSV** 存成檔案，或選 **Copy as table** 複製，貼進 Google Sheets 或 Excel 會自己分欄。

- **Cards of** 選到的 sprint：一張卡一列，有最後怎麼了、現在的 status、點數、中途加進來的是哪天加的，還有到這個 sprint 為止待過幾個 sprint。
- **Last 8 sprints**：一個 sprint 一列，有起訖日，還有排了、中途加、拿掉、做完、沒做完各幾張，點數也有。

沒有跑 sprint 的版子匯出的是最近 8 週，一週一列，附上那週做完的卡。有卡片估過點，才會有點數那幾欄。

瀏覽器只讓 https 或 `localhost` 的網頁複製東西。從別台機器用 http 打開看板時，改用下載 CSV。

## 一開始會很空

Souzu 只知道它記錄過的移動。還沒記夠之前，頁面上方會寫從哪一天開始記的。工作比拖卡早開始的話，到卡片的 **Time in status** 把時間改對，這裡的數字也會跟著變。

自己存卡片的版子，在 Souzu 開始記錄卡片進出 sprint 之前就結束的 sprint 不會列出來。開始記錄的時候就已經做完的卡，也不會算進任何一週。接 Jira 的版子這兩樣都從 issue 的歷史讀，所以以前的 sprint 一開始就看得到。

AI client 用 [`get_statistics`](/zh/reference/user-mcp-tools) 讀得到同一份數字。
