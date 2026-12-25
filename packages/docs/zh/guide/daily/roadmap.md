# Roadmap

Roadmap 頁排的是 sprint 再往上一層的計畫：一個 epic 一列，依 category 分組，把它研究、設計、開發各花多久，畫在以週、月或季為單位的時間軸上。

## 打開

從 header 的 **View** 選單選 **Roadmap**，選 **Board** 回看板。網址會帶 `?view=roadmap`，重新整理還是停在同一頁。每個版子都有這頁，一列就是一個 epic。接 Jira 的版子是專案裡的 epic，其他 tracker 是 Souzu 自己存的 epic，見 [Epic](/zh/guide/daily/board#epic)。

## 上面有什麼

```
┌ Roadmap ─────────────────────────────────────── [Week|Month|Quarter] ┐
│ Epic / Category       │Dec 7 │Dec 14│Dec 21│Dec 28│Jan 4 │ ...      │
│ User Journey          │      │      │░░░░░░│      │      │          │
│   SMS           [MVP] │[Research───][Dev─────────]      │          │
│ No category           │      │      │░░░░░░│      │      │          │
│   Permission          │             │░[Dev]│      │      │          │
│ Dev at once           │  0      0      2      1      0              │
└──────────────────────────────────────────────────────────────────────┘
```

- 每一列是一個 epic，放在它的 category 底下。沒有 category 的放在最後的 **No category**。像 **MVP** 這種 tag 會標在名字旁邊。
- 每一段色塊是一個 phase，也就是 epic 裡的一段時間，有種類、開始日跟結束日。滑鼠移上去看得到日期。一個 epic 可以有好幾段，中間可以空著。
- **Week**、**Month**、**Quarter** 切換每一欄的單位。一週從星期一開始。選了哪個記在這個瀏覽器。
- 這週（或這個月、這一季）的那欄有底色。假日畫斜線，日期列在 roadmap 下面。
- 最下面那列算每一欄有幾個 epic 有某種 phase 落在裡面。預設算 **Dev**，roadmap 的設定可以改成算別種。
- 時間軸從今天往前一點開始、往後延伸一段，有排到更早或更晚的，就延伸到那天。

## 怎麼排

這頁目前只能看。排程要透過[使用者 MCP](/zh/reference/user-mcp-tools#roadmap)，請你的 AI 工具或[看板上的助理](/zh/guide/ai/assistant)幫忙，例如「幫 SMS 加一段 Dev，從 1/5 到 1/23」。要 admin 或 maintainer 才能改，看得到這個版子的人都看得到。

新的 roadmap 有三種 phase：**Research**、**Design**、**Dev**，tag 有 **MVP** 跟 **MMP**，沒有 category 也沒有假日。
