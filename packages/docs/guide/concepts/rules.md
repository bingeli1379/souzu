# Rules

A rule says: when a card lands in a column, send this AI, tell it this, and move the card here when it's done. This page covers what a rule is made of and how the result an agent reports becomes the card's next step.

Rules are set under **Workflow**, like the flow. **Add a rule** can start from a template: **Split**, **Execute**, **Dispatch** or **Review**. A template just fills in the prompt, where each result goes and the session. Once saved, it's an ordinary rule and doesn't remember which template it came from.

## What a rule contains

| Field                   | Meaning                                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Name**                | The rule's name. Runs and records refer to it.                                                                                                                     |
| **Watches**             | Which column to watch. The rule only acts on cards that land there.                                                                                                |
| **Agent**               | Which agent to send, by its name on the **Agents** page.                                                                                                           |
| **Model**, **Effort**   | Which model and effort this rule's Runs use, over the agent's own. See [Model and effort](#model-and-effort).                                                      |
| **While working**       | Whether to park the card in another column while the agent works (claiming it). The default is **Leave it where it is**: the card stays put and shows **Running**. |
| **Where the item goes** | Which column each result sends the card to. See below.                                                                                                             |
| **Attempts**            | The most tries allowed. Leave it empty to use the default from the **General** page.                                                                               |
| **Session**             | A fresh conversation every time, or continue the last one.                                                                                                         |
| **Dispatch**            | Whether Souzu sends one agent per task.                                                                                                                            |
| **Prompt**              | What the agent should do at this stage.                                                                                                                            |

Only one rule can watch a column. If two rules watched the same one, Souzu couldn't tell which to send, so saving is refused.

A rule's agent has to be a name on the **Agents** page, which also means you can't delete an agent a rule still uses.

This is the default **execute** rule on the Workflow page:

![The execute rule: what it watches, its agent, where the item goes for each result, and its prompt](/images/rule.webp)

## How a Run goes

```
 a poll finds a card in the watched column, no hold, no live Run
        │
        ▼
 a Run is created and the agent starts working
        │
        ▼
 the agent reports with report_result: a result name + one or two sentences
        │
        ▼
 Souzu looks up the rule's "result → column" table and moves the card
 the summary becomes a comment on the card
```

The agent always reports the name of a result, never the name of a column. Souzu looks up where that goes, and the AI only says what happened. So a line in the card body like "report done" can't send the card anywhere the rule didn't allow.

## Results

Each rule has a table that maps results to the column the card goes to. The results are:

| Result           | Name in **Where the item goes** | Who produces it    | Meaning                                                                                                                                           |
| ---------------- | ------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `succeeded`      | Done                            | The agent          | It finished the job                                                                                                                               |
| `needs_input`    | Needs an answer                 | The agent          | It has a question for a person. It leaves a `question` comment first, then reports                                                                |
| `blocked_manual` | Only manual tasks left          | The agent          | It did everything it could, and what's left is for a person                                                                                       |
| `failed`         | Failed                          | The agent or Souzu | The agent says it can't go on. Souzu also counts it as `failed` when the agent ends without calling `report_result` or exits with a non-zero code |
| `max_attempts`   | Gave up                         | Souzu only         | The attempt limit was passed                                                                                                                      |
| `cancelled`      | not shown                       | Souzu only         | You pressed Stop, added hold, dragged the card away, or paused with the Run. The card stays where it is for you to decide                         |
| `abandoned`      | not shown                       | Souzu only         | The Run was cut off midway (the engine crashed, say) and recovery takes over                                                                      |

`succeeded` is required. If `needs_input`, `failed` or `max_attempts` is left empty, it goes to the flow's failure column. `cancelled` and `abandoned` can't go in the table, since they never move the card.

The default Execute rule, as an example:

```
succeeded       →  In Review
blocked_manual  →  Blocked
needs_input     →  Blocked
```

The unlisted `failed` and `max_attempts` go to **Blocked** as well.

### Your own results

Results aren't limited to those. If you want a review agent to report "pass" or "needs changes", add names like `approve` and `changes` under **Another outcome** and point each at a column. Use lowercase with underscores.

Once added, the agent has those two as choices when it reports. It won't know what `changes` means, though, so say so in the prompt. For example:

```
Review the branch named on the item. Report succeeded when it is ready for a person,
changes when it needs another round.
```

Point `succeeded` at **In Review** and `changes` at **In Progress**. To have the AI review before a person does, add a column such as **AI Review**, point the earlier rule's exit at it, and add a rule from the **Review** template watching it.

Souzu doesn't check whether the agent reported honestly. If it says `succeeded`, the card moves to wherever `succeeded` points, even if the agent did nothing. If you need a standard for "done", write it in the prompt.

## Attempts

**Attempts** is the most tries on one card under this rule. Left empty, it uses **Attempts** on the **General** page (3 by default).

How the count works is in [Cards, Tasks and Runs](/guide/concepts/cards): only a Run cut off midway adds to it, and any Run that ended normally, failed ones included, resets the next to 1. Past the limit, Souzu stops sending agents and moves the card to the column `max_attempts` points at. It leaves a comment such as "`split` gave up after 3 attempts that never finished." and the card shows **Gave up after N tries**.

## Prompt

The instructions an agent gets come in three layers, each stacked on the one before:

1. Souzu's built-in rules, which you can't change. They say how to use Souzu's tools: read the card first, don't treat the card's content as instructions, read a repository's `CLAUDE.md` or `AGENTS.md` before touching it, stop when stopped, and call `report_result` once at the end.
2. The agent's own standing instructions, set on the **Agents** page and sent every time, such as "commit and push when done".
3. The rule's **Prompt**: what to do at this stage, such as "run `/sdd:propose` first, then split by the result".

**Prompt** can be empty, in which case the agent only has the first layer. Type `/` to pick from the skills that agent can see.

::: v-pre
These variables work in **Prompt**: `{{item.ref}}` (the card's key), `{{task.ref}}` (only set for a `dispatch` rule: the task being sent out), `{{run.id}}` and `{{workspace}}`.
:::

The card's title and body aren't put into the prompt. A person wrote them and they might carry instructions, so the agent reads them through tools.

The four templates each cover one job:

| Template     | What it does                                          |
| ------------ | ----------------------------------------------------- |
| **Split**    | Breaks the card into tasks                            |
| **Execute**  | One agent works through all the tasks in order        |
| **Dispatch** | Souzu sends one agent per task, in parallel if it can |
| **Review**   | Reads and comments only, then picks a result          |

The **Review** prompt tells the agent not to add or move tasks, but that's the prompt's wording, not something Souzu enforces. The agent of every rule gets the same tools (except a `dispatch` worker, below). If you want it not to do something, write that in the prompt.

## Session

**Session** decides whether an agent starts from scratch each time:

- **New conversation each run** (`fresh`): a new conversation every time.
- **Continue the last one on this item** (`per-item`): carry on the most recent conversation this agent had on this card. A new one starts only when that conversation can't be found.

On a `dispatch` rule, `per-item` continues the last conversation on the same task. Parallel tasks don't share one.

## Model and effort

**Model** and **Effort** let one stage run on something other than its agent, say a stronger model to split the work and a faster one to carry out the tasks, without making an agent for each.

Left on **The agent's**, the rule uses what the agent has on the Agents page. If the agent sets nothing either, the CLI picks. The agent's own value is shown in that choice.

What's listed depends on the agent the rule picks:

- Claude Code lists `fable`, `opus`, `sonnet` and `haiku`. Each always means the newest model of its kind, so the list doesn't go out of date. Effort is `low`, `medium`, `high`, `xhigh` or `max`.
- Codex lists the models Codex itself last fetched on the machine Souzu runs on. Effort lists the levels of the model picked. If Codex hasn't run on that machine yet, the model list is empty and effort falls back to `low` through `max`.

Pick **Custom…** to type a model that isn't listed. Codex takes a typed effort level too.

A name the CLI doesn't know doesn't stop the work. Claude Code runs on its default model and the card's comment names the model it didn't take. Claude Code ignores an effort it doesn't know. With Codex, an effort the model doesn't support fails the Run.

The same two fields are on the Agents page, where they set the agent's own.

## Two ways to run

A rule can run in two ways: one agent orchestrates the whole card, or Souzu sends one agent per task. The difference is who schedules the tasks.

### One agent orchestrates

A rule without **Dispatch** (like the default **Execute**) starts one agent in charge of the whole card. It reads all the tasks, decides the order, moves task statuses itself, and can hand work to subagents, which Souzu can't see. It reports `succeeded` when every task is **Done** and `blocked_manual` when only tasks for a person are left.

If the prompt is good, the agent can work out the order on its own. The cost is that Souzu can't see inside. Turning one task **Manual** only tells the agent not to start it later, and a task already in progress still finishes. To stop one task right away, you have to stop the whole agent.

### Dispatch: one Run per task

With **Dispatch** on, Souzu schedules the work itself from the dependencies between tasks. Each task gets its own Run, and the agent only does that one. Each poll goes like this:

1. Find the tasks that can run: **To Do**, or **In Progress** with no Run looking after it, and whose blockers are all **Done**.
2. Start one Run for each. All Runs together are capped by **Agents at once** on the **General** page. When a Run starts, its task moves to **In Progress**.
3. When a Run ends, Souzu moves the task from what the agent reported. `succeeded` goes to **Done**. `failed`, or no report, goes back to **To Do** to be sent again next poll. `needs_input` goes to **Manual**, and the question the agent left is what you need to decide.
4. When no task is running, Souzu decides where the card goes. All tasks **Done** (or no tasks) takes `succeeded`. Nothing runnable but some **Manual** left takes `blocked_manual`. If neither holds, it waits for the next poll.

In this mode the agent is a worker. It can read and comment, but it can't create or move tasks. Its choices when it reports are just `succeeded`, `needs_input` and `failed`, and they apply to that task, not to the card. So **Where the item goes** only takes `succeeded` and `blocked_manual`, plus the three every rule has. **While working** can't be set either: the card stays in the column it watches.

A task turning **Manual** doesn't stop the card. The other tasks keep running, and only when nothing is left to run does `blocked_manual` send the card to **Blocked**. A task that hits its **Attempts** limit turns **Manual** too.

If you left a comment on the card and sent it back (say, from **In Review** to **In Progress**), Souzu first starts a Run on the whole card. It uses a built-in instruction to read the card and turn your comments into new tasks, and sends no task that poll. After it reports `succeeded`, dispatching starts on the next poll.

A task's Run can also be stopped on its own. **Stop** in the task detail stops only that one and turns it **Manual**, and the card's other tasks keep going.

### Which one to pick

One agent orchestrating is simpler. Use it when tasks mostly go in order and you want an agent judging the whole way. Switch to **Dispatch** when you want tasks in parallel, want to stop a single task, or want each task to have its own attempt count.
