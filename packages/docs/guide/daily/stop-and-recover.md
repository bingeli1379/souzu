# Stop and Recover

This page covers the ways to stop an agent or the whole engine, and what Souzu does by itself after a crash.

## Stop one card

Open the card and click **Stop**. The button only shows while an agent is working on it.

Stop ends the agent right away and puts the hold label on the card (`hold` by default, set under Hold on the Workflow page). The board shows it as an **On hold** badge. The hold is the important part. If the agent were killed alone, the card would still sit in the status the rule watches, and the next poll would start a new run on it.

The card stays in its status. The engine adds a comment saying the run was `cancelled` because a person pressed Stop, plus whatever the agent had reported. The run ends as `cancelled`.

When you're ready, click **Release**. A card in a status a rule watches gets picked up again from the next poll. If the rule moves cards into a "while working" status first, the engine moves the card back to the watched status before it starts.

**Hold** on its own is the gentler version. The agent isn't killed, but every call it makes to Souzu is refused with a message to stop working, and nothing new starts. If the agent is still alive after the **Soft stop grace** (300 seconds by default, set on the General page), Souzu stops it hard.

The engine also stops an agent when it sees you took over the card:

- you moved the card to another status
- you assigned it to someone else, on a board where the tracker's assignee is set
- the card left what the board can see, for example it was moved out of the active Jira sprint
- the card was deleted in the tracker

Those checks run on every poll, so they also catch changes made directly in the tracker, including a hold label put on there. All of them are soft stops except the deleted card, which is stopped hard.

### Stop one task

If a rule has **Dispatch** turned on, each task runs on its own. Open the task and click **Stop**. Only that task's agent stops, the task moves to **Manual**, and the other tasks keep running. The card isn't put on hold.

Without Dispatch, one agent works through all the tasks of a card. Moving a task to **Manual** only keeps new work from starting on it, and the one already running finishes. To stop right now, stop the card.

## Pause and resume

**Pause** in the header stops the engine from starting new runs, on every board. It has two choices:

- **Pause** lets the agents that are running now finish.
- **Pause and stop all agents** stops them right away. It doesn't put any card on hold, so when you resume, they all carry on by themselves.

A banner says the engine is paused until you click **Resume**.

Pause only blocks new runs. Crash recovery, hold detection and auto-resume of blocked cards keep running. The paused state is saved, so it survives a restart.

A fresh instance starts paused. That is why the quick start has you click **Resume** first. It also means that when you connect Souzu to a project that already has cards, nothing moves before you've looked at the rules.

The same two actions work from a terminal:

```sh
souzu pause
souzu pause --kill
souzu resume
```

These open the engine's data directly, so they work whether or not the engine is running. Add `--config` if your config isn't in the default folder. Your AI client can do it too, with `pause_engine` and `resume_engine`.

## Shut down the engine

```sh
souzu stop
```

This asks the engine to quit, the same as pressing Ctrl+C in its terminal. It waits up to 10 seconds, then kills the process if it's still there. Whatever was running at that moment is cut off, and the next start recovers it, as described below.

To stop the agents but keep the engine up, use `souzu pause --kill`.

`souzu start -d` starts the engine in the background and writes its output to `souzu.log` in the data folder. `souzu status` tells you whether it's running: exit code 0 means yes, 3 means no.

## After a crash

Every run holds a lease: a timer that the running engine keeps renewing. The default is 120 seconds, renewed every 40 seconds. You can change it as **Lease (seconds)** on the General page. If the engine dies or the machine loses power, nobody renews it. The lease runs out, and the next recovery pass marks the run `abandoned`.

On start, before the pass, the engine looks for agents the previous engine left running on this machine and kills them. It matches each by process id and start time, so it won't hit an unrelated program that got the same id.

What happens to the card depends on where it was:

| Where the card was                                                | What happens                                                                                                     |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| In a "while working" status the rule sets                         | Moved back to the status the rule watches, and the attempt count goes up by one                                  |
| In the watched status itself, which is how the default rules work | Left where it is. The engine adds a comment, and the next poll starts a new run with the attempt count up by one |
| Deleted in the tracker                                            | The run is marked `abandoned`, nothing else                                                                      |
| Tasks left in **In Progress**                                     | Moved back to **To Do**, each with a comment saying why                                                          |

The attempt count is per card and per rule. It goes up only when the previous run was abandoned. After any other result it starts again from 1. When the count reaches the limit (**Attempts** on the General page, or the rule's own), the card goes to the status the rule has for **Gave up**, which is **Blocked** by default, and shows **Gave up after N tries**.

For a rule with **Dispatch**, the count is per task and failed runs count too. At the limit the task moves to **Manual**.

A half-finished workspace stays as the agent left it. Souzu doesn't clean up after an interrupted run, so the agent has to cope with finding files that are half done. The workspace is deleted when the card reaches the status picked as **Finished items are in**, or the card no longer exists in the tracker, and no run is alive on it. Souzu looks for these every 10 minutes.

## Blocked cards that come back

When a run ends with **Only manual tasks left**, the card goes to a person's status, **Blocked** in the default flow, because tasks are waiting for you. Once you've finished them, you don't need to move the card. The engine moves it back to where the agent works, by itself, when all of these hold:

- the last run ended with **Only manual tasks left**
- no task is still **Manual**. Handing one back to **To Do** counts too, and the next run does it
- the card isn't on hold

The engine checks this on every poll and leaves a comment when it moves the card. It applies to a card sitting in the status that its rule sends **Only manual tasks left** to, and the card goes back to the status that rule watches.

## You and the engine at the same time

You win. Every status move carries the status the mover thought the card was in. When the card was somewhere else, nobody's move goes through. If the engine's finish loses that way, it assumes you just touched the card, ends the run as `cancelled` and writes nothing else.
