# Cards

Cards, the tasks under a card, and the Runs an agent leaves behind each time it works are the three things you meet most on the board. By the end of this page you'll know where the marks and records on a card come from.

## Cards

A card is one work ticket in your tracker. With built-in SQLite it's a record Souzu keeps itself. With Jira it's an issue. With GitHub or GitLab issues it's a record Souzu keeps, tied to the issue it came from. A few places in the UI say "item"; it means the same thing.

A card has a title, a body (markdown), comments, attachments and the column it sits in. The column is the card's status, and Souzu reads it to know whose turn it is. How columns are laid out and who handles each one is in [Flow](/guide/concepts/flow).

## Tasks

A task is a sub-ticket under a card. In Jira it's a Sub-task. Tasks go one level deep: a task can't have tasks of its own. The card is what you want delivered, and the tasks are the steps to get it done.

Unlike a card's columns, a task's status is fixed. There are five, and you can't add, remove or rename them:

| Status          | Meaning                            |
| --------------- | ---------------------------------- |
| **To Do**       | Not started                        |
| **In Progress** | Being worked on                    |
| **In Review**   | Finished, waiting for a check      |
| **Manual**      | A person has to do it or decide it |
| **Done**        | Finished                           |

Tasks can depend on each other. If a task waits for others, it can't start until all of them are **Done**. A task can only wait for tasks under the same card.

```
To Do ──▶ In Progress ──▶ In Review ──▶ Done
  │            │
  └────────────┴──────▶ Manual ──▶ Done    (a person finished it)
                           └─────▶ To Do    (a person handed it back)
```

Two more moves aren't drawn. A failed review sends **In Review** back to **In Progress**, and **In Progress** can go back to **To Do**.

Who moves a task depends on how the rule runs:

- When one agent orchestrates the whole card (see [Rules](/guide/concepts/rules)), the agent walks the diagram itself. Every move needs a one-line reason, which becomes a system comment on the task, so you can see why it moved. If the agent decides a step needs a person, it turns the task into **Manual**.
- With a `dispatch` rule, Souzu moves each task from the result the agent reports, and the agent can't move it. This mode skips **In Review**: when the agent reports it's done, the task goes straight to **Done**.
- You move a task with the buttons in its detail. **Take over** turns a **To Do** or **In Progress** one into **Manual**. On a **Manual** one, **Mark done** finishes it and **Hand back** returns it to **To Do**. If you marked one **Done** by mistake, **Reopen as To Do** or **Reopen as Manual** brings it back, but only while no agent is running on the card.

Neither the agent nor Souzu ever moves a **Manual** task out of **Manual** or reopens a **Done** task. Work that needs another pass always becomes a new task.

Adding, editing and deleting tasks follow the same rule: not while an agent is working on the card. You'll see "Stop the agent first". Press **Stop** and then make the change.

### Where a task came from

Each task in the card's **Tasks** list shows its origin, meaning who created it:

- `splitter`: an agent. Either the rule that splits a card into tasks, or an agent that added one midway.
- `human`: a person. Either you pressed **Add task** on the card, or someone created the Sub-task directly in Jira.

**Add task** lets you choose whether the new task starts in **To Do** or **Manual**.

### Manual tasks

A **Manual** task is a step for a person: flipping a setting in some admin console, or a call only you can make. When an agent splits a card and decides a step needs a person, it creates that task as **Manual**. You can add your own too.

When the agent has done everything it can and only **Manual** tasks are left, it reports `blocked_manual` and the card moves to the failure column (**Blocked** in the default flow). Once you finish all the **Manual** tasks, Souzu moves the card back to the column where the agent was working. You don't drag it yourself. The details are in [Flow](/guide/concepts/flow).

## Runs

A Run is the record of an agent working once on one card or one task. Each time a rule sends an agent out, one Run is created.

A Run records the rule that sent it, the agent used, which attempt it is, how it ended (its outcome) and the one or two sentences the agent gave as a summary. They show up in **Activity** on the right of the card detail, mixed with system records like moves and deleted attachments, newest first. The **Comments** area holds only what people and agents said.

A card or task has at most one live Run at a time. A card's own Run and the Runs of its tasks never overlap either: while any task Run is alive, Souzu won't claim the card.

### Attempts

Each Run has an attempt number: which try this is for the same card under the same rule.

It doesn't count failures. The number goes up only when the previous Run was cut off midway. That happens when the engine crashes or the agent disappears without finishing, the lease runs out and Souzu marks the Run `abandoned`. If the previous Run finished, failed or was stopped by you, the next one starts again at 1. So when you drag a failed card back to retry it, the count is cleared.

When the attempt number goes past the rule's limit, Souzu stops sending agents. It records a "gave up" Run and sends the card to the rule's exit for that case. The card shows **Gave up after N tries**. How to set the limit is in [Rules](/guide/concepts/rules).

A `dispatch` rule counts per task, and `failed` counts too, because a failed task goes back to **To Do** to be sent out again. At the limit the task turns **Manual** and Souzu leaves a comment saying why.

## Attachments

**Attach** on the card detail uploads a file, up to 10 MB each. For images, **Insert** puts them into the body. Deleting an attachment is permanent.

When an agent starts, it can list every attachment on the card and on each of its tasks, whether or not the body links to it, and read them. It sees images, reads text files as text, and gets other formats as the raw file. So you can attach a screenshot, a spec or a log and skip pasting it into the body.

## Hold vs. Blocked

They sound alike but they're different things.

**Hold** is you telling the AI to leave a card alone. A card with the hold label (named `hold` by default) isn't claimed by Souzu, and a Run already going is cancelled. **Hold** on the card detail adds it and **Release** removes it. Adding the label directly in Jira works too. You can rename the label in the Hold section of **Workflow**.

**Blocked** is a column, usually the flow's failure column. When Souzu finds the AI stuck (it failed, gave up, or only people's tasks are left), it moves the card there to wait for you.

**Stop** cancels the running Run and adds hold in one go. Without the hold, the card would still sit in a column the AI watches and the next poll would pick it up again. When you want it to carry on, press **Release**. More on stopping in [Stop and Recover](/guide/daily/stop-and-recover).
