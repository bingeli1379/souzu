# 停止與復原

這篇說明停掉 agent 或整台 engine 的幾種方式，還有當機之後 Souzu 會自己做什麼。

## 停一張卡

打開卡片按 **Stop**。這顆按鈕只有 agent 正在做這張卡的時候才會出現。

按下去，agent 會馬上被停掉，同時卡片會貼上 hold label（預設是 `hold`，在 Workflow 頁的 Hold 設定），看板上會顯示成 **On hold** 標記。重點在這個 hold。只殺掉 agent 的話，卡片還是停在規則盯著的 status，下一輪 poll 就會再開一次執行。

卡片會留在原來的 status。Engine 會加一則留言，寫這次執行因為有人按了 Stop 而 `cancelled`，還有 agent 當時回報的內容。這次執行的結果就是 `cancelled`。

準備好要繼續了，按 **Release**。卡片在規則盯著的 status 的話，下一輪 poll 就會被撿起來。如果規則會先把卡片搬到一個「處理中」的 status，engine 會先把卡片送回被盯的 status 再開始。

單獨按 **Hold** 是比較溫和的做法。Agent 不會被殺掉，不過它之後對 Souzu 的每個呼叫都會被拒絕，訊息會叫它停手，新的執行也不會開始。如果超過 General 頁的 **Soft stop grace**（預設 300 秒）agent 還沒停，Souzu 就會強制停掉。

另外，只要 engine 發現你接手了這張卡，也會停掉 agent：

- 你把卡片移到別的 status
- 你把卡片指派給別人，而且這個版子的 tracker 有設 assignee
- 卡片跑出看板看得到的範圍，像是被移出進行中的 Jira sprint
- 卡片在 tracker 被刪掉了

這些檢查每輪 poll 都會跑，所以直接在 tracker 上做的變動也抓得到，在 tracker 上貼 hold label 也一樣。除了卡片被刪掉是直接強制停掉，其他都是先請 agent 收尾（soft stop）。

### 停一張 task

規則打開 **Dispatch** 的話，每張 task 是各自一次執行。打開 task 按 **Stop**，只有那張 task 的 agent 會停，task 會移到 **Manual**，其他 task 照跑。卡片不會被設成 hold。

沒開 Dispatch 的話，一張卡是一個 agent 把所有 task 做完。把 task 移到 **Manual** 只是不再開始新的工作，已經在做的還是會做完。想馬上停，就停整張卡。

## 暫停與恢復

Header 的 **Pause** 會讓 engine 不再開新的執行，所有版子都一樣。它有兩個選項：

- **Pause**：正在跑的 agent 讓它們跑完。
- **Pause and stop all agents**：馬上全部停掉。它不會替卡片貼 hold，所以恢復之後，它們都會自己接著做。

暫停期間，畫面上會有一條提示，按 **Resume** 才會恢復。

暫停只擋新的執行。當機復原、hold 偵測、卡住的卡片自動接回，這些照樣在跑。暫停的狀態有存起來，重開 engine 也還是暫停。

全新的 instance 一開始就是暫停的，這就是為什麼快速開始要你先按 **Resume**。這樣接上一個已經有卡片的專案時，你還沒看過規則，卡片也不會被動到。

在終端機也能做一樣的事：

```sh
souzu pause
souzu pause --kill
souzu resume
```

這幾個指令是直接開 engine 的資料來做的，所以 engine 有沒有在跑都可以用。設定檔不在預設的資料夾，就加上 `--config`。你的 AI client 也能做，工具是 `pause_engine` 跟 `resume_engine`。

## 關掉 engine

```sh
souzu stop
```

這會請 engine 結束，跟在它的終端機按 Ctrl+C 一樣。最多等 10 秒，還沒結束就直接殺掉。當下正在跑的執行會被中斷，下次啟動時由復原機制接手，下面會說。

只想停 agent、不想關 engine 的話，用 `souzu pause --kill`。

`souzu start -d` 會在背景啟動 engine，輸出寫在資料夾裡的 `souzu.log`。`souzu status` 可以看有沒有在跑：exit code 是 0 表示有，3 表示沒有。

## 當機之後

每次執行都帶一個租約（lease），是一個計時，engine 活著就會一直續。預設是 120 秒，每 40 秒續一次，可以在 General 頁的 **Lease (seconds)** 改。Engine 掛了或機器斷電，就沒人續約，租約到期後，下一輪復原就會把這次執行標成 `abandoned`。

啟動的時候，在復原之前，engine 會先找上一個 engine 留在這台機器上、還在跑的 agent，把它們殺掉。它是用 process id 加上開始時間去比對的，所以不會誤殺剛好拿到同一個 id 的別的程式。

卡片怎麼處理，要看它當時在哪：

| 卡片當時在哪                        | 處理                                                            |
| ----------------------------------- | --------------------------------------------------------------- |
| 規則設的「處理中」status            | 送回規則盯著的 status，嘗試次數加 1                             |
| 就在被盯的 status（預設規則是這樣） | 不動，engine 留一則留言，下一輪 poll 會開新的執行，嘗試次數加 1 |
| 在 tracker 被刪掉了                 | 這次執行記成 `abandoned`，其他都不做                            |
| task 還停在 **In Progress**         | 送回 **To Do**，每張留一則原因                                  |

嘗試次數是以「卡片加規則」為單位算的。只有前一次執行是 `abandoned` 才會加，其他結果之後都從 1 重新算。次數到了上限（General 頁的 **Attempts**，或規則自己設的），卡片就會去規則為 **Gave up** 設的 status，預設是 **Blocked**，卡片上會顯示 **Gave up after N tries**。

規則有開 **Dispatch** 的話，次數是以 task 為單位，執行失敗也會算。到了上限，task 會移到 **Manual**。

做到一半的 workspace 會原樣留著。Souzu 不會替被中斷的執行清理，所以 agent 接手時要能處理檔案改到一半的狀況。卡片到了你設成 **Finished items are in** 的 status，或是在 tracker 裡已經不存在，而且沒有執行還活著的時候，整個 workspace 才會被刪掉。Souzu 每 10 分鐘找一次。

## 卡住的卡片自動回來

執行以 **Only manual tasks left** 結束時，卡片會到等人處理的 status，預設流程是 **Blocked**，因為有 task 在等你做。你把它們做完之後，不用自己移卡片，下面幾個條件都成立時，engine 會自己把它送回 agent 工作的地方：

- 最近一次執行是以 **Only manual tasks left** 結束的
- 沒有 task 還是 **Manual**。把它交回 **To Do** 也算，下一次執行會去做它
- 卡片沒有 hold

Engine 每輪 poll 都檢查，移動卡片時會留一則留言。適用的是停在規則把 **Only manual tasks left** 指去的那個 status 的卡片，會被送回那條規則盯著的 status。

## 你跟 engine 同時動手

以你為準。每次移動 status，都會帶著移動的人以為卡片現在在哪。如果卡片其實已經在別的地方，這次移動就不會成功。要是 engine 的收尾因此失敗，它會當作你剛剛動過這張卡，把這次執行記成 `cancelled`，其他什麼都不寫。
