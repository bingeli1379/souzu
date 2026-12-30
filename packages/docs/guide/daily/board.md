# The Board

A tour of the board you work in every day: the columns, the cards, the card detail, and the gear menu where everything else is set.

## Boards

One Souzu engine can run several boards at the same time. Each board has its own tracker (or issue source), its own flow and its own cards. Agents, repositories, the store and the limits on the General page are shared by all of them.

When you can see more than one board, a board name shows up next to the Souzu logo in the header. Click it to switch. With a single board the name is hidden.

An admin adds, renames and removes boards on the **Boards** page. If sign-in is on, that page also has a **Who sees it** field for each board. Leave it empty and everyone sees the board. Admins always see all of them. A board you can't see doesn't show up in the menu, and its address answers as if it didn't exist.

## Columns and cards

Each column is one status of the flow, in the order the flow lists them. The number on the right of a column title is how many cards are in it. Each status has its own color, set in the flow settings: its badge on the Backlog page, the roadmap and a card's detail wears it.

![The board with a sprint under way](/images/board.webp)

A small icon in front of the title tells you who moves cards out of that column. A radar means an agent picks cards up from there on its own. An eye means the card is waiting for a person. Columns with neither icon are quiet: nobody is waiting on them. Hover the icon to read the same thing as a tooltip.

Each card shows its ref, its title, and a few badges when they apply:

| Badge                                   | What it means                                                                                                                                                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Waiting for you**                     | An agent asked to run a tool and needs your approval                                                                                                                                                            |
| **Running**                             | An agent is working on it right now. The card also gets a moving blue outline. **Stopping** replaces it once someone pressed Stop                                                                               |
| **Failed** or **Gave up after N tries** | The last run ended badly and sent the card here. The outline turns red until you move it or the next run starts. Hover the badge to see which rule did it                                                       |
| **On hold**                             | The hold label is on the card, so no agent touches it                                                                                                                                                           |
| **4d** with a snail, top right          | The card has sat in this column for 4 working days, which is as long as the flow allows there or longer. Weekends and the roadmap's holidays don't count. The open card has it too, after the status at the top |
| A date with a calendar, top right       | The day the card is due. It turns red once the day has passed, until the card is done                                                                                                                           |
| **2/5 tasks**                           | How many of its tasks are done                                                                                                                                                                                  |

A card under an epic also shows its epic. If the board knows people, the avatar at the bottom right is the assignee, and you can click it to change who the card is assigned to.

To move a card, drag it to another column. Drop it between two cards to put it at that spot. Dragging inside a column reorders it. If someone else moved the card a moment before you did, you get a notice saying so and the card shows where it really is.

You can also move a card without dragging: open it, click the **⋯** button, and pick **Move to**.

Dragged one to the wrong place? Press **Cmd/Ctrl+Z** on the board to undo, and **Shift+Cmd/Ctrl+Z** to redo. It covers moving, reordering and assigning cards since you opened the page. Deleting a card, a comment, and a move that closed a GitHub or GitLab issue can't be undone this way.

A card you move back within a minute, by dragging or by undo, leaves nothing in Activity, and its time in the status goes on as if it never left. If an agent worked on it in between, both moves stay on record.

When the board knows people, the header has a person picker (the placeholder says **Everyone**). It only changes which people's cards you see. It doesn't change what the engine picks up. The **×** in the picker clears everyone you picked at once; on a phone, it's **Clear** at the bottom of the menu. The choice is remembered in your browser.

A row of filters sits above the columns. The search box looks in titles and refs, and next to it you can pick an **Epic**, a **Category** or a **Tag**, the last two as set on the roadmap. Pick several in one menu and a card shows if it matches any of them. The **×** in a menu clears what you picked there. Different filters all have to match. While a filter is on, a column's count reads like **1 of 7**. This too only changes what you see, and **Clear filters** or a reload brings everything back.

The column that holds finished items has a small eraser button. **Clear** takes the finished cards off the board for everyone. They stay in the tracker. A line under the column says how many are cleared, and **Show** brings them back.

When the engine is paused, a banner at the top says so. [Pause, Stop and Recover](/guide/daily/stop-and-recover) covers that.

## Create a card

Click **New item** at the top of the column new cards start in, which is **To Do** in the default flow (**New items start in** in the flow settings picks another). It stays in view however far you scroll that column. Give it a **Title** and, if you want, a **Body** written in Markdown, then click **Create**. The card lands in that column.

With Jira as the tracker, a new card can take a few seconds to appear on the board.

If the board's cards come from GitHub or GitLab issues, moving a card to the finished column opens a dialog titled **Close** with the issue's name. It offers the agents' summary as a comment on the issue. Edit it, replace it, or empty it, then click **Close issue**. An empty comment closes the issue without one.

## Card detail

Click a card to open its detail. The header shows the ref and the current status. The epic, the assignee, the estimate and the due date are on the right, or under the description on a phone. When the card lives on Jira, or came in from a GitHub or GitLab issue, an arrow icon next to the ref opens the original in a new tab. Below it are the title, the body, and the buttons in the table under the picture.

![A card in review, with its tasks, comments and activity](/images/card.webp)

| Button                 | What it does                                                                                                                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stop**               | Only shows while an agent is working on the card. Stops the agent right away and puts the card on hold                                                                                   |
| **Hold** / **Release** | Puts the hold label on the card, or takes it off. While it's on, no agent starts on the card. A running agent is told to stop, and Souzu kills it if it hasn't after the soft stop grace |
| **Edit**               | Edits the title and body                                                                                                                                                                 |
| **⋯**                  | **Move to** another status, **Archive** it out of the way, or **Delete item**                                                                                                            |

Deleting asks you to confirm, and it removes the card with its tasks, comments and attachments for good.

### Due date

Click the day next to **Due** in the detail and pick one on the calendar. Click it again to change or clear it. On Jira and GitLab it is the issue's own due date, so both sides show the same day. On other boards Souzu keeps it.

### Estimates

Pick how big a card is under **Estimate** in its right column, or click the estimate in its row on the Backlog page. The card shows it on the board, and each section of the backlog adds its points up.

Choose the scale under **Estimates** on the **Planning** page in the gear menu:

- **1, 2, 3, 5, 8, 13**, the default.
- **XS, S, M, L, XL**, worth 1, 2, 3, 5 and 8 points.
- **A scale of your own**, such as `1, 2, 4` or `S=1, M=3, L=8`.
- **No estimates**, which hides them.

![The Planning page](/images/planning.webp)

Souzu always keeps points, so you can switch scales later without estimating anything again.

On Jira, it's the field your Jira board estimates in, such as Story points, and you can change it on either side. When estimation is off for that Jira board, or counts hours, Souzu shows no estimates. On other trackers Souzu keeps them, and doesn't write them to GitHub or GitLab issues.

### Acceptance criteria

A card can have texts of its own beside the description, such as **Acceptance criteria**. They show in a frame above the description, you change them with **Edit** like the rest, and the AI reads them too. An empty one shows an **Add** button.

- On Jira they are the issue's paragraph fields. Pick them in **More text fields to read** on the Tracker page. What you write goes to Jira.
- On every other tracker, turn on **Acceptance criteria** on the Planning page. Souzu keeps them. Turning it off hides them without deleting what was written.

### Epics

Click the epic in the detail to put the card under another one, or under none. An admin or a maintainer types a new name in the picker and picks **Create "…"**, and the card goes under the new epic. Rename or delete one on the [roadmap](/guide/daily/roadmap); deleting leaves its cards under no epic. On a Jira board the epics are Jira's, so all of this happens in Jira too. On every other tracker Souzu keeps them.

On GitHub each epic is also an issue, and a card that came from an issue becomes its sub-issue. See [GitHub Issues](/guide/trackers/github#epics).

### Edit conflicts

When you click **Save**, Souzu checks that nobody changed the card since you started editing. If someone did, you see a notice that the card was changed by someone else. Your edit stays in the editor and their version appears underneath. Read it, then save again if you still want yours. Saving again replaces theirs.

### Decision buttons

Some statuses have buttons next to the **Tasks** heading, one for each place you can send the card from there. Each is labelled with an arrow and the target, like **→ In Progress**. The last one is the solid button, the way forward. Clicking one moves the card, the same as dragging it.

In the default flow, **Split Review** has **→ Refining** and **→ In Progress**, and **In Review** has **→ In Progress** and **→ Done**. Which statuses have buttons, and where they lead, is up to the flow ([Customize the Flow](/guide/advanced/custom-flow)).

### Tasks

The **Tasks** section lists the card's tasks with their status. Click one to open it. When a task is a Jira sub-task, the arrow icon next to its ref opens it in a new tab too. **Add task** creates one, with **Starts in** set to **To Do** or **Manual**. You can't add or edit tasks while an agent is working on the card. Press **Stop** first.

### Comments and Activity

The two sections are different on purpose.

**Comments** holds what people and agents said to each other: your notes, the agent's questions, a review. The box for a new comment is at the top. Below it a line like **3 comments · Show** opens the list, newest first. Each comment shows who wrote it. A person's comment wears their face from the tracker when their name matches someone the board lists, and their initials otherwise. An agent's comment has a robot icon, and the engine's a gear. A comment that isn't a plain note carries a small label such as `question`. You can delete a comment with the bin icon, after a confirmation.

**Activity** is the log of what happened, newest first. It shows the latest five; the button under them brings up the earlier ones. It mixes the agent runs (which rule ran, which attempt, how it ended, which status it moved the card from and to) with records of your own actions and the engine's, such as moving the card, deleting an attachment or resuming a blocked card automatically.

When an agent stopped and asked you something, the comment box changes to **Answer the agent**. **Comment** just adds your answer. **Answer and send to** a status adds it and moves the card back to where the agent's rule watches, so the agent picks it up again.

To send work back from review, leave a comment saying what to change and drag the card back to the status the agent watches, or use a decision button. The agent reads the notes written since its last run.

**Time in status**, above Activity, lists how long the card has been in each status in total, with the current one still counting. It's plain elapsed time, weekends included. Time from before Souzu started keeping this isn't filled in, except that a Jira card counts from its last status change.

Work often starts before anyone moves the card. Click the pencil next to **Time in status** to correct when the card entered each status, then **Save**. The order can't change, so a time has to stay between the ones around it, and it can't be in the future. Activity gets a line saying the time was corrected.

### Attachments

The right side of the detail lists the attachments. Click **Attach** to upload a file, up to 10 MB. Images show a thumbnail and open in a preview. Every other type downloads instead of opening in the browser. While you edit the body, **Insert** puts an image attachment into the text.

You can also paste an image, such as a screenshot, or drop an image file straight into the body or a comment box. It's uploaded as an attachment and shows up where you pasted it. This works in a task's body and comments too, and the image belongs to the task. It doesn't work in the box for a new card or a new task, because there's nothing to attach it to yet. The attachment stays even if you cancel the edit or never send the comment. Delete it from the list if you don't want it.

While you edit, drag a corner of an image to make it smaller or larger. It keeps its proportions, and the width you chose is saved with the text, so it shows at that size on the card and, for a Jira card, in Jira too.

Clicking an image in the body or a comment shows it full size on the same page, over a dimmed board. Click the dimmed part or press Esc to close it. To open it in a new tab instead, hold Cmd (Ctrl on Windows) while you click, or middle-click it.

### Approvals

When an agent wants to use a tool it isn't allowed to use on its own, the card gets a **Waiting for you** section with the tool and its input. **Approve** lets that one call through. **Deny** refuses it. **Always allow**, which only admins see, also adds the tool to that agent's allowed list.

## The gear menu

The gear button in the header holds what belongs to the whole engine. You only see the entries you may use.

| Group  | Page                                     | Who can open it   | What it's for                                                                                             |
| ------ | ---------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------- |
| Work   | **Workflow**                             | admin, maintainer | Statuses, rules and prompts of this board. See [Customize the Flow](/guide/advanced/custom-flow)          |
| Work   | **Planning**                             | admin             | How long sprints run, how cards are estimated, and whether cards have acceptance criteria                 |
| Work   | **Repositories**                         | admin             | Git repositories agents work in, and the SSH keys for them                                                |
| AI     | **Agents**                               | admin             | The agents rules run on, and how each signs in                                                            |
| AI     | **Assistant**                            | admin             | Which agent holds the board's [assistant](/guide/ai/assistant), and its prompt                            |
| Data   | **Tracker**                              | admin             | Where this board's cards live. See the pages under Trackers                                               |
| Data   | **Store**                                | admin             | Where the engine keeps its own data. See [Store](/guide/advanced/stores)                                  |
| Data   | **Import from Jira**                     | admin, maintainer | Bring in cards exported from Jira. See [Jira](/guide/trackers/jira). Not there on a board that is on Jira |
| Engine | **Boards**                               | admin             | Add boards and choose who sees each                                                                       |
| Engine | **General**                              | admin             | How often the engine polls, and the limits on runs                                                        |
| People | **Accounts**                             | admin             | Accounts and their access level. Only when sign-in is on                                                  |
| System | **Export settings**, **Import settings** | admin             | Move settings between instances                                                                           |

If sign-in is off, everyone counts as an admin and sees all of it. A `member` doesn't see the gear at all.

Settings are saved per page. The engine uses a changed Workflow from its next poll, and a changed General, Planning or Tracker page straight away. A change to an agent applies from the next run. A run already going keeps what it started with.

### General

The **General** page has the poll interval and these limits:

| Setting                       | What it does                                                     | Default                                      |
| ----------------------------- | ---------------------------------------------------------------- | -------------------------------------------- |
| **Poll every (seconds)**      | How often the engine looks at the tracker                        | 5 for SQLite, 30 for Jira, GitHub and GitLab |
| **Agents at once**            | How many runs go at the same time                                | 2                                            |
| **Attempts**                  | Tries per item for a rule that sets none                         | 3                                            |
| **Lease (seconds)**           | How long a run nobody renews lives before it's given up          | 120                                          |
| **Soft stop grace (seconds)** | How long an agent asked to wrap up gets before it's stopped hard | 300                                          |
| **Hard stop grace (seconds)** | How long a stopped agent gets before it's killed                 | 10                                           |

### Agents, Repositories, Tracker and Store

On **Agents** you click **Add agent** and give it a name and what it **Runs on** (Claude Code, Codex, or another plugin). An agent's name can't be changed, because rules refer to it by name. To rename one, use **Duplicate**, which copies it with its secrets, point the rules at the copy, and remove the old one. You can't remove an agent while a rule still uses it. [Agents](/guide/ai/agents#the-agents-page) explains what to put in them.

On **Repositories** you list the git repositories agents work in, by name and URL. Souzu keeps a clone of each and fetches it before a run. A URL like `acme/*` stands for a whole account, and each repository under it is cloned the first time an agent asks for it. SSH keys are pasted once and stored encrypted. Each repository can say which key it uses.

On **Tracker** you pick where the cards live: [a database](/guide/trackers/database), [Jira](/guide/trackers/jira), [GitHub](/guide/trackers/github), [GitLab](/guide/trackers/gitlab) or [a plugin of your own](/guide/trackers/custom). Changing to another tracker needs an empty board and no agent running.

On **Store** you pick the database for the engine's own data. Switching needs no agent running.

### Export and import settings

**Export settings** lists the parts of your settings: the General settings, the agents, the assistant, the repository list, the board list, and each board's workflow, roadmap settings and tracker. All of them start ticked. Untick the ones you don't want and click **Download** to save `souzu-settings.json` with the rest. It has no secrets, no accounts and no cards.

**Import settings** reads such a file and shows its parts, so you tick the ones you want. Every part you take replaces the one here as a whole, and the old one stays in its history. The page asks for the secrets those parts need, since the file carries none. Leave one blank to keep the value already set here. The engine starts again on the new settings. If the file needs a plugin this machine doesn't have, the page tells you what to install first.

Each board's workflow and tracker are listed under the board's name, with an **Into** menu beside it. It starts on the board with the same ID here. Pick another board to put that board's parts there instead, for example to use one board's workflow on another. The menu lists the boards here, or the boards in the file when **Boards** is ticked, since that list then replaces this one. Two boards in the file can't put the same part into one board.

[Backup and Moving](/guide/daily/backup) covers what the file leaves out.

## Your account menu

With sign-in on, your name in the top right opens a menu with **Change password** (for built-in accounts), **API tokens** and **Sign out**. API tokens are for connecting your own AI client, covered in [From Your AI Client](/guide/ai/mcp).

## Notifications and theme

The bell button, where your browser supports it, turns on desktop notifications. You get one when a card lands in a column that waits for a person, or when an agent asks to run a tool, but only while the board's tab is in the background. The moon and sun button switches between dark and light mode.
