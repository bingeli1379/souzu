---
layout: home

hero:
  name: Souzu
  text: A board that does the work
  tagline: Drag a card into the right column and Claude Code or Codex takes it from there, writing the result back to the card when it's done.
  actions:
    - theme: brand
      text: Quick Start
      link: /guide/quick-start
    - theme: alt
      text: What is Souzu?
      link: /guide/what-is-souzu

picture:
  src: /images/board.webp
  alt: The board, with cards waiting for a person, being worked on and in review

features:
  - title: Fits every team
    details: Columns, rules and the prompts the AI gets are all set on the board, not in code. Every team uses the same tool and shapes it their own way.
  - title: Jira is optional
    details: Built for Jira first. It also runs with no Jira at all, on built-in SQLite on your own machine, or pulls cards in from GitHub and GitLab issues.
  - title: People make the important calls
    details: The AI splits the work into tasks and waits for you to look before it starts. When it's done, the card waits in review for you instead of going straight to Done.
  - title: Drive it from your own AI
    details: Connect your own Claude Code or Codex over MCP, and create, move and answer cards by just asking, without opening the board.
---

## One card, start to finish

1. Write what you want done and drag the card to **Ready to Split**.
2. The AI splits it into tasks, then stops in **Split Review**. You look them over and send the card on to **In Progress**.
3. The AI works through the tasks and stops in **In Review**. Leave a comment to have it changed, or move it to **Done**.

<div class="home-pictures">

![Split Review: the tasks the AI made, waiting for your go-ahead](/images/split-review.webp)

![In Review: every task is done, and the agent says what it changed](/images/card.webp)

</div>

## Install

You need Node.js 24 or later, and Claude Code or Codex on your machine.

```sh
npm install --global @souzu/cli@beta
souzu init
souzu start
```

[Quick Start](/guide/quick-start) takes you through your first card. If you'd rather not install Node, use [Docker](/guide/container).
