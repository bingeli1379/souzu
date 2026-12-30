---
layout: home

hero:
  name: Souzu
  text: 會自己做事的看板
  tagline: 卡片拖到對的欄位，Claude Code 或 Codex 就會接手處理，做完自動把結果寫回卡片。
  actions:
    - theme: brand
      text: 快速開始
      link: /zh/guide/quick-start
    - theme: alt
      text: Souzu 是什麼
      link: /zh/guide/what-is-souzu

picture:
  src: /images/board.webp
  alt: 看板，有的卡在等人，有的 AI 正在做，有的等檢查

features:
  - title: 每個團隊都能用
    details: 要分幾欄、哪幾欄交給 AI、AI 拿到什麼指示，都在看板上設定，不用改程式，照你們團隊的習慣調就好。
  - title: 不一定要接 Jira
    details: 可以接 Jira Cloud，也可以直接用內建的 SQLite 在自己電腦上跑，或是從 GitHub、GitLab 的 issue 把卡片拉進來。
  - title: 重要的決定還是人來
    details: AI 拆好 task 會先等你確認才開始做，做完也會停在 In Review 等你檢查，不會自己結案。
  - title: 用你自己的 AI 操作
    details: 把你的 Claude Code 或 Codex 透過 MCP 接上來，新增卡片、移動卡片、回覆 agent，用講的就好，不用開看板。
---

## 一張卡怎麼走完

1. 寫下想做的事，把卡片拖到 **Ready to Split**。
2. AI 把它拆成 task，停在 **Split Review**。你看過沒問題，再把卡片送到 **In Progress**。
3. AI 把 task 做完，停在 **In Review**。要改就留言讓它繼續改，沒問題就移到 **Done**。

<div class="home-pictures">

![Split Review：AI 拆好的 task，等你放行](/images/split-review.webp)

![In Review：task 都做完了，agent 說明改了什麼](/images/card.webp)

</div>

## 安裝

電腦上要有 Node.js 24 以上，還有 Claude Code 或 Codex。

```sh
npm install --global @souzu/cli@beta
souzu init
souzu start
```

第一張卡怎麼跑，看[快速開始](/zh/guide/quick-start)。不想裝 Node 的話，可以用 [Docker](/zh/guide/container)。
