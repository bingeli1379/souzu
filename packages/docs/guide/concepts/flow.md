# Flow

The flow decides which columns the board has, who handles each one, and how a card moves between them. This page explains how to read a flow. How to change one is in [Custom Flow](/guide/advanced/custom-flow).

You edit the flow under **Workflow** in the gear menu at the top right of the board. Only `admin` and `maintainer` accounts see it, or everyone if you haven't turned on sign-in. Saving checks the flow first, and if something's wrong it refuses to save and tells you where. Once saved, the next poll uses the new flow. A Run already going keeps the rule it started with.

## Columns and names

A flow is a list of columns. The order is the order on the board, and a status that isn't in the list isn't shown. Each column has two names:

- The logical name (**ID**) is what settings and rules use. It's lowercase with hyphens, like `ready-to-split`.
- The display name (**Name**) is what you see on screen, like **Ready to Split**. If you leave it empty, it's the logical name in Title Case.

Rules refer to the logical name. So to call a column something else, change only its display name. Rules and cards stay as they are.

With Jira, each column also points at a Jira status (**Tracker status**). Several columns can share one Jira status, and Souzu then remembers which column each card is in. See [Jira](/guide/trackers/jira).

### The default columns

A new board comes with these:

| Column             | Mark  | Who acts                          |
| ------------------ | ----- | --------------------------------- |
| **To Do**          | none  | Nobody yet. New cards start here  |
| **Refining**       | none  | You write the requirements up     |
| **Ready to Split** | radar | The AI splits the card into tasks |
| **Needs Answers**  | eye   | The AI has a question for you     |
| **Split Review**   | eye   | You check the split               |
| **In Progress**    | radar | The AI works the tasks            |
| **In Review**      | eye   | You check the result              |
| **Blocked**        | eye   | Failed or stuck, waiting for you  |
| **Done**           | none  | Finished                          |

## Roles

Three columns have a special job in the flow. Souzu goes by the role, not the name, so you can rename or reorder the columns freely as long as you tell it which column plays which role:

| Role      | Option on **Workflow**                    | What it's for                                                                                       | Default     |
| --------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------- |
| `entry`   | **New items start in**                    | Where new cards start                                                                               | **To Do**   |
| `failure` | **When an agent fails, the item goes to** | Where a card goes when a rule fails, gives up or needs an answer and doesn't say otherwise          | **Blocked** |
| `done`    | **Finished items are in**                 | Where finished cards go. When a card is here and has no Run going, its working directory is deleted | **Done**    |

`entry` and `failure` are required. `done` is optional. Without it, a finished card's working directory stays. Working directories are explained in [Agents](/guide/ai/agents).

## Who handles a column

Next to a column's title there may be a small icon. It tells you who has to act once a card gets there:

- Radar: a rule watches this column, so the AI picks cards up from here on its own.
- Eye: this column waits for a person.
- No icon: nobody is waiting. **To Do** has nobody yet, **Refining** is you writing, and **Done** is over.

You don't set the radar. It comes from the rules: if a rule `watch`es a column, that column gets it. You turn on the eye yourself, with **Waits for a person** on the column (`handledBy` in the flow settings). If a column has both, it shows the radar, because the AI really will pick cards up there.

Hover either icon for a hint. The radar says "An agent picks items up from here on its own" and the eye says "Waiting for a person".

## Decision buttons on a column

Some columns are where you make a call, like checking the tasks the AI split or checking the result. For these you can set **Buttons**, a list of the columns you can send a card to from here.

Open a card and the buttons appear at the right of the **Tasks** heading. There's one per destination, labelled "→ the destination's display name", and the last one is the solid main button. The default flow sets them on two columns:

| Column           | Buttons                           |
| ---------------- | --------------------------------- |
| **Split Review** | **→ Refining**, **→ In Progress** |
| **In Review**    | **→ In Progress**, **→ Done**     |

Pressing one moves the card, just like dragging it there. The buttons don't say "approve" or "reject", because teams word that differently. They only say where the card goes.

Every action a person takes on the board (moving a card, adding hold, pressing Stop) leaves a system comment on the card, such as "Moved **In Review** → **In Progress**."

## Marks on a card

A card can show these marks:

- **Running**, with a spinning blue outline: an agent is working on the card. It only shows while the card is still in the column the rule watches (or the column it parks cards in while working).
- **Waiting for you**: the agent wants to use a tool that isn't pre-approved and is waiting for you to allow it. See [Agents](/guide/ai/agents).
- **Failed** or **Gave up after N tries**, with a red outline: the latest Run ended in failure or gave up, and that Run is what sent the card to this column. The mark goes away when you move the card or the next Run starts. Hover it to see which rule sent the card.
- **On hold**: the card has the hold label, so the AI leaves it alone.
- **N/M tasks**: how many of its tasks are done.

## Sending a card back

To have the AI try again, or redo something your way, do the same thing every time: leave a comment on the card and move it back to the column a rule watches. When the AI starts, it reads the whole card, and the comments you left since the last Run are what you want now.

In the default flow, leave a comment on a card in **In Review** and send it back with **→ In Progress**, and the AI changes things to match. Anything no task covers gets a new task first, and **Done** tasks aren't touched.

If you drag a card out of the column the AI is working in, Souzu takes it as you taking over and stops the Run.

## Reply and continue

When the AI stops and waits for you, it usually asked a question, left only tasks for a person, failed or gave up. You can reply right on the card and have the AI carry on.

On the card detail, the comment box heading changes to **Answer the agent**, with "its run goes on from" and a column name next to it. An extra button, **Answer and send to ...**, saves your reply as a comment and moves the card back to the column that Run's rule watches. The rule picks the card up again, and the AI reads your reply and continues.

![A card whose agent asked two questions, with the button that answers and sends it back](/images/answer.webp)

To comment without sending it back, press **Comment** next to it.

The button only appears when two things are true: the latest Run ended one of those ways, and the card is still in the column that Run sent it to. A card you dragged in yourself doesn't get it, because Souzu can't tell which rule to send it back to. Leave a comment and drag it back yourself. In the default flow, both **Needs Answers** and **Blocked** have this button.

## Auto-resume

When a card sits in **Blocked** because only tasks for a person were left, it goes back on its own once you've done them. Souzu moves the card back to the column where it was working when all three of these hold:

1. The latest Run's outcome is `blocked_manual`.
2. The card has no **Manual** tasks left. Handing a **Manual** task back to **To Do** counts too, and the next Run does it.
3. The card has no hold.

This is checked on every poll. After the move, the card gets a comment like "Moved **Blocked** → **In Progress**: no task is manual any more."

Souzu only resumes a card that sits in the rule's `blocked_manual` exit column, and it sends it back to the column the same rule watches. If you drag the card somewhere else, it leaves it alone.
