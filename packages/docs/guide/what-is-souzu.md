# What is Souzu?

Souzu lets AI work right on your board. Drag a card into a column and Souzu has Claude Code or Codex work on it. When it's done, the result, its comments and the card's next column all come back to the board on their own.

## The problem

Plenty of people write code with an AI open next to them, but the tickets still live on a board like Jira. So every time you pick up a card, you go back to your machine, open the AI, paste the requirements in and wait for it to finish. Then you go back to the board, drag the card along and leave a comment. The AI did most of the work, yet the board knows nothing about it. All the back and forth is done by hand.

Some teams have tried wiring AI straight into their board. Usually it's built around that one team's flow, so the next team, with a different flow, has to start over.

## How Souzu helps

Souzu doesn't lock you into a flow. How many columns there are, which ones go to the AI and what instructions it gets are all set on the board, not in code, so every team can shape it the way they work.

Which AI to use, how it signs in and which rules run are set in Souzu too. Everyone works in the same setup instead of each person installing and tuning their own.

Souzu started out for Jira. It now also runs with no Jira at all, on built-in SQLite on your own machine, or pulls cards in from GitHub and GitLab issues.

Not every card belongs with the AI, of course. For complex work that needs you making calls all the way through, doing it yourself is usually still faster. Souzu takes the part the AI can handle, and stops to wait for you wherever a person has to decide.

## How it works

Souzu checks your board in the background on a timer. Each **rule** watches a column. When a card lands there, the rule sends an agent to work on it.

```
 you drag a card into a column
        │
        ▼
 Souzu checks the board and finds a rule watching that column
        │
        ▼
 Claude Code or Codex works on the card
        │
        ▼
 the result and comments go back on the card, and it moves on
```

When the agent finishes, it reports an outcome, such as "done", "I have a question for you" or "I'm stuck". The rule uses that outcome to decide which column the card goes to, so where a card sits always tells you whose turn it is.

![The board, with cards waiting for a person, being worked on and in review](/images/board.webp)

## Walk a card through the default flow

A new board comes with a default flow. The columns marked (AI) are handled by Souzu. The ones marked (you) wait for a person:

```
To Do ─▶ Refining ─▶ Ready to Split ─▶ Split Review ─▶ In Progress ─▶ In Review ─▶ Done
                        (AI)             (you)           (AI)          (you)
                          │                                 │
                          ├─ has a question ─▶ Needs Answers
                          └─ fails ──────────▶ Blocked ◀────┘
```

1. You write up the card in **Refining** and drag it to **Ready to Split**.
2. The AI reads it, splits it into tasks, and sends the card to **Split Review**.
3. You check the split. Send it back to **Refining** if it's off, or on to **In Progress** if it's fine.
4. The AI works through the tasks one by one and sends the card to **In Review**.
5. You look at the result. Leave a comment and send it back to **In Progress** to have the AI pick up your comment and keep going, or drag it to **Done**.

If the AI has a question while splitting, the card goes to **Needs Answers**. If a run fails, or the AI has a question while working or is left with only tasks for a person, it goes to **Blocked**. Either way, reply on the card and it goes back to the step that stopped.

That's just the default. Columns, rules and prompts can all be reshaped on the board to fit your team.

## What it supports

- AI: Claude Code and Codex.
- Where cards live: SQLite and Jira Cloud are built in. GitHub Issues and GitLab Issues are plugins you install.
- Where Souzu keeps its own data: SQLite by default. Postgres, MySQL, SQL Server and MongoDB work too, as plugins.

## Current status

Souzu is in beta. The config and data formats can change between versions, so back up what you want to keep before upgrading, and start a new instance afterwards.

## About the name

Souzu comes from the Japanese _sōzu_ (添水), better known as the _shishi-odoshi_ (鹿威し) found in Japanese gardens. A bamboo tube slowly fills with water. Once it's full, it tips over on its own, knocks against a stone with a clear "tok", and swings back to fill up again.

Souzu works much the same way. It quietly watches your board in the background. When a card is in place, it springs into action, hands the result back, and goes back to waiting for the next one.
