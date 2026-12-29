# Roadmap

The Roadmap page plans above the sprints: each epic in a row, grouped by category, with the stretches of time it spends in research, design and development drawn on a week, month or quarter axis.

## Open it

Pick **Roadmap** in the **View** menu in the header, and **Board**, or the Souzu logo at the top left, to go back. The address carries `?view=roadmap`, so a reload stays on it. Every board has it; the rows are its epics. On Jira they are the project's epics, and on every other tracker the ones Souzu keeps (see [Epics](/guide/daily/board#epics)).

## What it shows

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

- Each row is an epic, under its category. Epics in none come last, under **No category**. A tag such as **MVP** sits next to the name.
- Each colored bar is a phase: a stretch of the epic with a type, a first day and a last day. Hover it to see the days. An epic can have several, with gaps between them.
- **Week**, **Month** and **Quarter** change the width of a column. A week starts on Monday. Your choice is kept in this browser.
- A line marked Today runs down today's own day, on every unit. This week's column (or month, or quarter) is named in bold.
- Holidays are grey, under the column names. Each shows its name centred on its days, wider than them when the days are few. A name never runs past where the next holiday starts: it slides aside or is cut short, and only one with no room left at all is a dot. Holidays too close together to name each, such as a run of single days, show as one mark that says how many, like **4 holidays**, and hovering it lists them one a line. Hover either to see the name and days. Their days are hatched down the rows. They are listed under the roadmap too.
- The bottom row counts, for each column, how many epics have a phase of one type in it. It counts **Dev** unless the roadmap is set to count another type.
- The axis starts a little before today and reaches well after, and stretches to the first and last day planned.

## Plan it

An admin or a maintainer changes the roadmap right on the page; everyone else who sees the board sees it.

- Press on an empty stretch of an epic's row and drag across the days you want: a dashed box shows them, and letting go adds a phase of the first type there. A click without dragging adds nothing.
- Drag a phase to move it. Drag its left or right edge to change the day it starts or ends.
- Click a phase to pick it. A bar above the roadmap changes its type or its days, or deletes it. **Delete** or **Backspace** deletes it too, and **Esc** lets it go.
- Click the tag beside an epic to pick another from the list, or **No tag**.
- Drag an epic by its handle onto another epic: over the upper half of a row it goes before that one, over the lower half after it, and it joins that row's category. Over a category's name it goes first in that category. A line shows where it will land.
- **+ Epic** and **+ Category** add one. The **⋯** beside an epic or a category renames or deletes it. Drag a category by its handle onto another one to put it before or after that one, the same way as an epic. On Jira the epics are Jira's: adding, renaming or deleting one does the same in Jira.
- **Cmd/Ctrl+Z** undoes and **Shift+Cmd/Ctrl+Z** redoes what you changed since the page opened: phases, tags, moving epics or categories, and renames. Adding or deleting an epic or a category isn't undone.

On a phone the page is mostly for looking: it opens at today, a swipe scrolls the timeline, and the tags, the counts, the handles and the **⋯** menus are left out to give the timeline room. Tap a phase to change its type or days in the bar above. The rest is done on a wider screen, or by the assistant.

You can also ask your AI client or the [board assistant](/guide/ai/assistant) through the [user MCP](/reference/user-mcp-tools#roadmap), for example "add a Dev phase to SMS from Jan 5 to Jan 23".

## Open an epic

The arrow beside an epic lists the items under it, with their status. Click one to open its card. Items get no bars, so the roadmap stays about the epics.

## How much is done

Next to each epic and category is how many of its items are done. **1/3** means 1 out of 3. Items finished in a sprint that has ended count too, and archived ones don't. Nothing shows for an epic without items, or when the flow has no status for finished items.

## Export

**Export** at the top right takes the roadmap elsewhere. Anyone who sees the board can use it.

- **Download CSV**: one row per phase, with the category, the epic's ref and title, its tag, the phase type, and the first and last day. An epic without phases gets one row with the phase blank. It opens in Excel with names in any language intact.
- **Copy as table**: the same rows, ready to paste into Google Sheets or Excel, where they split into columns.
- **Export HTML**: a page drawn as the roadmap is on the unit you picked, with its categories, bars, this week, holidays and the bottom row. It needs nothing else to open, so you can send it to someone without Souzu. On a phone it opens at today and scrolls sideways, the names staying in place.

## On Jira

On a Jira board the roadmap and Jira keep each other up to date, so the epic's bar on Jira's Timeline matches the roadmap.

- An epic's **Start date** and **Due date** in Jira are the first and last day of its phases. Adding, moving or deleting a phase writes them, and deleting the last one clears them. If Jira refuses, the phase isn't changed either, and the message names the field.
- Move an epic's dates in Jira and its phases follow the next time someone opens the roadmap. Both dates moved by the same number of days moves every phase. Only the start moved changes the first phase's start, and only the end the last phase's end. A phase the new date passes is cut there, and one it passes completely becomes that one day, so the phases always run from Jira's start to Jira's end. Both moved by different amounts moves every phase so the starts meet, then changes the last end.
- An epic with dates in Jira but no phases shows a dashed **No type** bar over those days. Click it and pick a phase type to make it a phase.
- The tag is a Jira label of the same name. Picking another tag swaps the label and leaves the epic's other labels alone.
- The category is a label too, `cat:` followed by the category's name with spaces as `-`: **CDP Fundation** is `cat:CDP-Fundation`. A `cat:` label nobody made in Souzu becomes a new category. To change the prefix, or keep categories as Jira components instead, ask the [assistant](/guide/ai/assistant); the settings page leaves this alone. The change waits for you to confirm it, and it moves the existing categories over: their components are made, and each epic's old label becomes the new mark.
- If Jira refuses a date while the roadmap is read, a warning at the top of the roadmap lists the epics and why.

Jira has to show those fields on the epic's screen. `souzu doctor` says which of Start date, Due date and Labels are missing there. A Jira site without a Start date field keeps only the Due date. Keeping categories as components needs Souzu's Jira account to have **Administer projects** on the project, since adding a category makes a component; the change is refused without it.

## Settings

The gear at the top right opens the roadmap settings: the phase types with their colors, the tags, **Bottom row counts** (which phase type the bottom row counts, such as how many epics are in Dev each week), and the holidays. A phase type some phase still is can't be removed: change or delete those phases first.

A new roadmap has three phase types, **Research**, **Design** and **Dev**, the tags **MVP** and **MMP**, and no categories or holidays. The settings can be changed by chat too: ask the [board assistant](/guide/ai/assistant) to look up next year's public holidays and put them on the roadmap. It lists them first, and writes them once you say so. The settings go with the [settings export](/guide/daily/backup).
