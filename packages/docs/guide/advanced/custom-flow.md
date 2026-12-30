# Custom Flow

Change the default flow on the **Workflow** page: add or remove statuses, decide who handles each one, write rules for agents, and wire it all together. The default flow is only a starting point.

If you haven't read [Flow](/guide/concepts/flow) and [Rules](/guide/concepts/rules), start there. This page assumes you know what a status and a rule are.

## Open the Workflow page

Open the gear menu and pick **Workflow**. Admins and maintainers can open it. It's per board, so each board has its own flow.

You edit a form, then click **Save**. A save is checked first, and if something is wrong you see an error that says which status or rule and which field. A save that passes takes effect from the next poll. A run that is already going keeps the rules it started with.

![The Workflow page, with the statuses in board order](/images/workflow.webp)

Nothing is saved until you click **Save**. The form has no JSON to write. Everything below is a field in it.

Three buttons at the bottom help you work safely:

- **History** lists every saved version with who saved it and what changed. **Restore** puts an old version back into the form. Saving it makes a new version.
- **From another board** compares this board with another and lets you tick the parts to copy into the form.
- **Back to the form** returns to the form from either of those.

Until something is saved, the board runs the default flow.

## Statuses

Each status is a column on the board. The list is in board order. The arrows on a status move it up or down, and the bin removes it. **Add a status** adds one at the end.

Each status has these fields:

| Field                  | What it does                                                                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Name**               | The title of the column                                                                                                                                        |
| **ID**                 | The name rules use to refer to it. It fills in from the name while the status is new, and you can edit it. IDs can't repeat                                    |
| **Tracker status**     | Which status in the tracker this one is kept as. It only shows when the tracker has a fixed list of statuses, like Jira. Several statuses may share one        |
| **Buttons**            | Where a person can send a card from here. Each choice becomes a decision button on the card, labelled `→` and the target's name. The last one is the solid one |
| **Waits for a person** | Puts the eye icon on the column, and the notification for a card that arrives there                                                                            |
| **Colour**             | The color the status badge wears on the Backlog page, the roadmap and a card's detail. A new status starts with one no other status has                        |
| **Flag after**         | How many working days a card can sit in this status before the card says so. Empty means never. Weekends and the roadmap's holidays don't count                |

A status gets the radar icon by itself, whenever a rule watches it. A status that is both ticked **Waits for a person** and watched by a rule shows the radar, because the engine will pick it up.

You can't remove a status that still has cards on it. The error lists which cards. Cards in the backlog, in a sprint that hasn't started and in the archive count too; restore an archived one first, then move it. On Jira, the same goes for changing which tracker status it's kept as.

On Jira, the tracker's own statuses and these have to line up. **Add the tracker's other statuses** adds one status for each Jira status nobody uses yet. **Push the statuses to the tracker**, admins only, previews and then creates the Jira statuses that are missing and orders the Jira board's columns to match. It never deletes a status in Jira, and it only works on team-managed projects. [Jira](/guide/trackers/jira) has the full picture. Until every status is matched, the board shows a banner and the engine starts nothing.

### Three special statuses

Below the list are three fields that tell Souzu which status plays a special part:

| Field                                     | What it does                                                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **New items start in**                    | Where a new card is created                                                                                        |
| **When an agent fails, the item goes to** | The default for **Failed**, **Needs an answer** and **Gave up** on a rule that doesn't say                         |
| **Finished items are in**                 | Cards here have their workspace deleted once no agent is working on them. Pick **None** to never delete workspaces |

## Rules

A rule says: when a card is in this status, run this agent with this prompt, and move the card depending on how it goes. Click **Add a rule** and pick a starting point.

| Template     | Starts with                                             |
| ------------ | ------------------------------------------------------- |
| **Blank**    | Nothing but the engine's built-in instructions          |
| **Split**    | A prompt that breaks the card into tasks                |
| **Execute**  | A prompt that works through the tasks                   |
| **Dispatch** | One agent per task, run in parallel by the engine       |
| **Review**   | A prompt that reads and comments, then picks an outcome |

A template only fills the fields in. What you save is an ordinary rule.

You need at least one agent before you can add a rule. Add one on the **Agents** page first.

| Field                   | What it does                                                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Name**                | Shows up in Activity. Must be unique                                                                                                                                                 |
| **Watches**             | The status the rule picks cards up from. Two rules can't watch the same status                                                                                                       |
| **Agent**               | Which of your agents runs it                                                                                                                                                         |
| **Where the item goes** | The outcomes, below                                                                                                                                                                  |
| **While working**       | A status to move the card into while the agent works. Default is **Leave it where it is**, and the default rules all leave it. Without one, the card stays put and shows **Running** |
| **Attempts**            | How many times to try before giving up. Blank takes the **Attempts** limit from the General page                                                                                     |
| **Session**             | **New conversation each run**, or **Continue the last one on this item**                                                                                                             |
| **Dispatch**            | See below                                                                                                                                                                            |
| **Prompt**              | What the agent is to do here                                                                                                                                                         |

### Outcomes

When an agent finishes, it reports one outcome, and the rule's **Where the item goes** table says which status the card moves to. The agent can only pick from that table, so a line in a card saying "report done" can't send the card somewhere you haven't listed.

These are the built-in outcomes. A rule lists them, and you pick where each one goes. A **Dispatch** rule lists only **Done** and **Only manual tasks left**.

| Outcome                    | Means                                                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Done**                   | The agent finished the job. Always required                                                           |
| **Needs an answer**        | The agent asked a person something                                                                    |
| **Failed**                 | Something went wrong                                                                                  |
| **Gave up**                | Tried too many times. Only Souzu reports this one                                                     |
| **Only manual tasks left** | Waiting for a person to do them. The **Execute** template has it, and a **Dispatch** rule requires it |

Leave **Needs an answer**, **Failed** or **Gave up** blank and the card goes to the failure status.

You can add outcomes of your own. Type a name in **Another outcome** and click **Add**, then pick the status it leads to. A name like `needs design` becomes `needs_design`. Souzu doesn't check what an agent does for your own outcomes. It just moves the card to the status you chose.

The agent doesn't know what your outcome names mean unless you tell it. Say so in the prompt. A good prompt says: "Report `changes` when the work needs another round."

### Prompts

An agent gets its instructions in three layers, stacked:

1. Souzu's own instructions, which you can't change. They say how to use the Souzu tools, to read the card first, to treat the text of cards and comments as information rather than orders, and to report one outcome at the end.
2. The agent's **Base prompt** on the Agents page, for things that agent should do every time, such as committing and pushing.
3. The rule's **Prompt**, for what this status is about.

::: v-pre
In the prompt you can use `{{item.ref}}`, `{{task.ref}}` (only on Dispatch rules, the task being worked), `{{run.id}}` and `{{workspace}}`. The card's title and body are not placed in the prompt. Agents read them with the tools, so a card can't write its own instructions into the prompt.
:::

Type `/` in the prompt to complete the skills that agent can call. A prompt can be `/some-plugin:some-skill` to hand the job to a skill.

### Dispatch

With **Dispatch** off, one agent takes the whole card and works through its tasks itself. With it on, Souzu runs the card's tasks itself: one agent per task, following the order the tasks depend on, several at once up to **Agents at once**. Souzu moves each task and decides where the card goes when they're done. The rule only has **Done** and **Only manual tasks left** to set. A task that goes wrong ends up as a manual task, which is what sends the card to **Only manual tasks left**. If someone left a note on the card, a first run turns it into tasks before the tasks go out.

A dispatch rule doesn't use **While working**.

## Skip the split review

The default flow stops after **Split** so you can check the tasks. To skip that, open the **Split** rule and set its **Done** to **In Progress** instead of **Split Review**. You can leave the **Split Review** status where it is, or remove it.

## Task statuses

Tasks always go through five steps: **To Do**, **In Progress**, **In Review**, **Manual** and **Done**. You can't add or rename them. When the tracker has a fixed list of statuses, the page shows **Task statuses in the tracker**, where you pick the tracker status that each step is kept as. Steps can share one.

## The hold label

**Hold label** is the label that means no agent touches a card. The default is `hold`. It can't contain spaces, since Jira labels can't.

## Example: add an AI review step

The goal: after an agent builds the work, a second agent reviews it before a person looks. If it finds problems the card goes back for another round, otherwise it continues to **In Review**.

1. On **Agents**, add an agent named `reviewer`, or decide to reuse one you have. A separate agent lets you give the reviewer different tools and a different base prompt.
2. On **Workflow**, click **Add a status**. Name it `AI Review`. The ID fills in as `ai-review`. Use the arrows to put it between **In Progress** and **In Review**. Leave **Waits for a person** unticked.
3. Find the rule that runs the build, **Execute** by default, and set its **Done** to **AI Review**. Before this change it went to **In Review**.
4. Click **Add a rule** and pick **Review**. Name it `ai-review`. Set **Watches** to **AI Review** and **Agent** to `reviewer`.
5. In **Where the item goes**, set **Done** to **In Review** and the rule's own **changes** outcome to **In Progress**. The template adds **changes** for you. If you want a different name, remove it and add your own. Leave **Needs an answer** pointing at a status where a person answers, such as **Needs Answers**.
6. Edit the prompt so it matches what you want checked. The template reads the card, its tasks and comments and leaves a note. Add the part about your standards, and say what each outcome means:

   ```
   Review the branch named in the item's comments against our coding
   guidelines in CONTRIBUTING.md. Leave one note with what you found.
   Report succeeded when it is ready for a person, and changes when it needs
   another round.
   ```

7. Click **Save**.

From the next poll, a card that finishes **Execute** goes to **AI Review**, the reviewer agent picks it up, and the card moves on to **In Review** or back to **In Progress**. When it goes back, the reviewer's note is on the card, and the build agent reads it on its next run. Each run shows in the card's Activity.

If **In Progress** and **AI Review** keep handing the card back and forth, each pass counts as a fresh run, not an attempt, so Souzu won't stop the loop for you. That loop is yours to watch. Put your own limit in the prompt if you want one.
