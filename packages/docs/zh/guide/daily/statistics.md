# 統計

統計頁用來看一個版子跑得順不順：哪些卡卡住了、工作多久做得完、agent 有多常一次就做對。

## 打開統計頁

從 header 的 **View** 選單選 **Statistics**，選 **Board** 回看板。網址會帶 `?view=statistics`，重新整理還是停在同一頁。不管接哪種 tracker，每個版子都有這頁。數字算的是整個版子，沒有每個人各自的數字。

## 看得到什麼

- **Under way**：離開第一個 status、還沒做完的卡有幾張，其中幾張有 agent 在做。
- **Waiting for a person**：這些卡裡，有幾張停在等人處理的 status。
- **Done this week**：這週做完幾張，下面是上週的。一週從星期一開始算。
- **Usual time to done**：從離開第一個 status 到做完花多久。有一半的卡在這個時間之內做完。
- **Longest in one status**：停最久的五張卡，算工作天。點一下就會打開卡片。
- **Done per week**：最近 8 週。點長條會列出那週做完的卡。
- **Time in each status**：卡片通常在每個 status 停多久。第一個 status 只是在排隊，不列。最慢的那個長條顏色比較深。
- **Agents, right the first time**：每條規則有多少比例的卡只跑一次就過。跑失敗、停下來問問題、或是卡片又被退回給這條規則，都不算一次過。人按 Stop 停掉的不列入計算。

工作天不算週末，也不算 [Roadmap](/zh/guide/daily/roadmap) 上設定的假日。

## 剛開始幾週會很空

Souzu 只知道它記錄過的移動。還沒記滿 8 週之前，頁面上方會寫從哪一天開始記的。工作比拖卡早開始的話，到卡片的 **Time in status** 把時間改對，這裡的數字也會跟著變。

自己存卡片的版子，開始記錄的時候就已經做完的卡不會算進任何一週，因為不知道它是哪天做完的。接 Jira 的版子會從 issue 的歷史讀出時間。

AI client 用 [`get_statistics`](/zh/reference/user-mcp-tools) 讀得到同一份數字。
