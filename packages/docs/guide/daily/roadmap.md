# Roadmap

The Roadmap page plans above the sprints: each epic in a row, grouped by category, with the stretches of time it spends in research, design and development drawn on a week, month or quarter axis.

## Open it

Pick **Roadmap** in the **View** menu in the header, and **Board** to go back. The address carries `?view=roadmap`, so a reload stays on it. Every board has it; the rows are its epics. On Jira they are the project's epics, and on every other tracker the ones Souzu keeps (see [Epics](/guide/daily/board#epics)).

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
- This week's column (or month, or quarter) is shaded. Holidays are hatched, and listed under the roadmap with their days.
- The bottom row counts, for each column, how many epics have a phase of one type in it. It counts **Dev** unless the roadmap is set to count another type.
- The axis starts a little before today and reaches well after, and stretches to the first and last day planned.

## Plan it

The page only shows the roadmap for now. You plan it through the [user MCP](/reference/user-mcp-tools#roadmap), so ask your AI client, or the [board assistant](/guide/ai/assistant), for example "add a Dev phase to SMS from Jan 5 to Jan 23". Changing the roadmap takes an admin or a maintainer; everyone who sees the board sees it.

A new roadmap has three phase types, **Research**, **Design** and **Dev**, the tags **MVP** and **MMP**, and no categories or holidays.
