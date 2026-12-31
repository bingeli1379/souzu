# Changelog

## [1.0.0-beta.17] - 2026-12-31

### Changed

- One GitHub repo or GitLab project feeds one board. A second board on the same one is refused, since both kept adding a new card for every issue. If you have two like that now, their sync stops until you change one.
- Importing settings checks that every agent can start before it writes anything. An API key left blank used to be saved, and Souzu could not start again.
- On MySQL without TLS on another machine, add `?allowPublicKeyRetrieval=true` to the connection string, or Souzu may fail to sign in after the MySQL server restarts.

### Fixed

- Keep your text when two people edit a card: saving shows what the other person wrote first, instead of replacing it unseen.
- Keep work going when Jira, GitHub or the database has a bad moment. One failing card no longer holds up the others, an agent's finished work is no longer done over, its report is written once the tracker answers, and a dropped Postgres connection no longer stops Souzu.
- Start Souzu a second time by mistake without killing the agents already at work, and stop an agent whose CLI left something running.
- Stop losing cards that are off the board: removing a column or importing settings now looks in the backlog, in planned sprints and in the archive too. Cards also stay single when a repo is renamed, and stay with whoever you just assigned them to.
- See Jira text the way it was written, with bold and italic next to punctuation and in Chinese text, and code blocks whole. Boards with many images load with far fewer requests to Jira.
- Use the roadmap without surprises: Backspace in an open card no longer deletes a phase, undo puts an epic back where it was, Reload in its settings brings in what someone else saved, and changing an epic's tag no longer moves it to the top.
- Get an answer instead of a page that hangs when git over SSH does not know the host, and fetch agent plugins again after a fetch that timed out.
- Minor bug fixes and stability improvements.

## [1.0.0-beta.16] - 2026-12-30

### Added

- Clear everyone you picked in the people menu at once with its new × button. The Epic, Category and Tag filters, **Who sees it** on the Boards page and **Buttons** on the Workflow page have it too. On a phone, the people menu has **Clear** at the bottom.

### Changed

- Activity on a card shows its latest five entries, with a button for the earlier ones, so a busy card no longer runs far down the page.

### Fixed

- Setting a due date or an estimate no longer makes a card look as if it lost its epic.
- A card stays in its column when you change its assignee, epic, due date or estimate on a board where several columns share one Jira status. It could jump to another column for a moment.
- Changing a card's epic, due date or estimate shows in its Activity right away, and changes made elsewhere show up while the card is open.
- An item you put under another epic from the roadmap moves to that epic's list, and the done counts follow.
- Statistics leaves more room for titles under Stuck the longest, and draws its bars at one thickness.

## [1.0.0-beta.15] - 2026-12-29

### Added

- Take the statistics to a spreadsheet with the new Export button: the cards of the sprint you picked, and the last 8 sprints, or the last 8 weeks on a board without sprints. Download them as CSV, or copy them as a table and paste it into Google Sheets or Excel.
- Click the Souzu logo to go back to the board from any page.

### Changed

- The roadmap gives most of a phone's screen to the timeline and opens at today. Tags, counts and the menus for renaming are left to wider screens.
- Every row on the Backlog, History and Statistics pages is the same height on a phone, with the epic always beside the card's ref.

### Fixed

- Swiping across the roadmap on a phone no longer moves the phase under your finger, which could change its dates on Jira too.
- An exported roadmap page draws each phase up to its last day instead of running into the next one, and is readable on a phone.
- See the whole card ref, such as SCRUM-346, under Stuck the longest.

## [1.0.0-beta.14] - 2026-12-28

### Added

- See how your team's sprints go on the new Statistics page: what was planned, added mid-sprint, done and left over, which cards keep getting carried along, where cards get stuck, and how often an agent gets one done on the first try. Boards without sprints get the same by week. On Jira your past sprints are there from the start.
- Estimate cards from the card or right on the Backlog page, in points, in sizes from XS to XL, or on a scale of your own. Each sprint adds its points up, and on Jira they are the estimates of your Jira board.
- See how long a card has been in each status. One that sits too long gets a snail on the board, after as many working days as you set for that status, and you can correct the times afterwards.
- Assign cards and set due dates on every board. Cards past their due date turn red. Assignees and titles stay in step with GitHub and GitLab issues, and due dates with GitLab and Jira.
- Give cards acceptance criteria of their own, shown above the description and read by the agents. On Jira you can now edit its text fields from the card.
- Bring cards in from a Jira export, with their refs, epics, comments, due dates and story points.
- Find cards on the board by words, epic, category or tag, and take back a move, a reorder or an assignment with Cmd/Ctrl+Z.
- Let people look without touching: the new viewer access level sees everything and changes nothing.
- Make, rename and delete Jira epics from Souzu, and see on the roadmap how many cards of each epic are done.

### Changed

- Sprint length moved from the Tracker page to the new Planning page in the gear menu, with estimates and acceptance criteria. In the user MCP it is now `update_planning` instead of `update_tracker`.
- While no sprint is under way, the board shows the next one planned. Starting it offers today up to that week's Friday, or the working day before a holiday.
- Connecting a tracker matches its statuses to your columns by name, and pauses the engine once all match, so agents don't start before you have had a look.
- On GitHub and GitLab boards the issue's title now wins. A card you renamed only in Souzu goes back to its issue's title at the first sync.
- If you wrote your own store plugin, it needs the new methods of the store interface before it works with this version.

### Fixed

- Open a card by clicking its row on the Backlog and History pages.
- Use the board on a phone without card titles disappearing on the Backlog page or the workflow's Save button running off the screen.
- Work with Jira issue types that have workflows of their own: cards no longer land in the wrong column.
- Minor bug fixes and stability improvements.

## [1.0.0-beta.13] - 2026-12-25

### Added

- Give each status its own color, so you can tell them apart at a glance on the Backlog page, the roadmap and a card's detail. Pick a status's color in the workflow settings; a new status starts with one no other status has. The user MCP reads and sets it too.
- See each card's epic on the Backlog and History pages, next to its title.

### Changed

- Epics show as outlined tags, so they stand apart from the status beside them, and everything that wears a color draws from one wider set, so fewer epics share one.
- A sprint past its end date turns its whole strip on the board red.

### Fixed

- A sprint that ended yesterday no longer reads "Ended today" for the whole of the next day.

## [1.0.0-beta.12] - 2026-12-25

### Added

- Plan with sprints and a backlog. Start, finish and carry over sprints from the board, keep cards you are not focused on in the backlog, look back at finished sprints on the History page, and archive cards out of the way. Boards fed from GitHub or GitLab issues get a backlog too, and an admin can turn on a Jira board's own backlog from the View menu.
- Ask the board's assistant at the bottom right what waits for you or why something failed, and have it make changes as you. It can search and read the web, for example to put next year's public holidays on the roadmap. Settings changes, deletions and anything it does after reading a page wait for you to confirm them in the chat, and secrets never go through the conversation.
- Plan epics on the new Roadmap page: phases by category on a timeline by week, month or quarter, with tags, holidays and a line for today. Drag to add or move phases, reorder categories, and export it as CSV, a table to paste or a page to send. On Jira, an epic's Start date, Due date, tag and category stay in step with Jira both ways.
- Keep epics on boards whose tracker has none of its own.
- Do everything on the settings pages from your own AI client too, through new user MCP tools for the workflow, tracker, store, agents, repositories, assistant, boards and accounts.

### Changed

- New Claude agents can search and read the web by default, and Codex searches live.

### Fixed

- Only people who can see a board see and answer what its agents wait on.
- Move and edit a card opened from the roadmap while it is off the board, and see an archived card come back on the board as soon as you undo.
- Keep the comment chosen for a closing issue when the card is moved to done during a sync, and keep a card's place in the order however often it is moved.
- Minor bug fixes and stability improvements.

## [1.0.0-beta.11] - 2026-12-17

### Added

- Paste a screenshot or drop an image file straight into a card's or a task's body or comment box. It's uploaded as an attachment and shows up where you put it.
- Drag a corner of an image while you edit to make it smaller or larger. It keeps its proportions, and the size is saved with the text, so Jira shows it at that size too.
- Click an image in a body or a comment to see it full size over the board instead of in a new tab. Hold Cmd (Ctrl on Windows) or middle-click to open it in a tab.
- See people's faces next to their comments. A comment shows the board's picture of the person with that name, or their initials.

## [1.0.0-beta.10] - 2026-12-17

### Added

- Pick which parts go into Export settings. The dialog lists the General settings, the agents, the repository list, the board list, and each board's workflow and tracker, all ticked to begin with, and the file carries only the ones you leave ticked.
- Put a board's workflow or tracker into another board when you import. Each board in the file has an Into menu beside its name, so you can use one board's workflow on a different board.

### Changed

- Export again any settings file you saved before this version. Older files no longer import.

## [1.0.0-beta.9] - 2026-12-16

### Added

- Pick a model and effort for each rule on the Workflow page, so one stage can run on a stronger model and another on a faster one without making an agent for each. Left as it is, a rule uses its agent's.
- Set an agent's effort on the Agents page. Claude Code lists the opus, sonnet, haiku and fable aliases, which always mean the newest model of their kind; Codex lists the models it last fetched on this machine, with the effort levels each one takes. Pick Custom to type a model that isn't listed.
- Find every database tracker on one Databases page of the docs, and a new page on connecting a tracker plugin of your own.

### Fixed

- Show Back to the form on the Workflow page only away from the form. With a single board it showed on the form itself.

## [1.0.0-beta.8] - 2026-12-16

### Added

- Open an item or task on its tracker straight from its detail. A link button next to the ref takes you to the Jira issue, or the GitHub or GitLab issue it came from, in a new tab. Trackers with no page of their own show no button.
- Read the new user docs site, in English and Traditional Chinese: a guide to follow in order, a reference to look things up in, a page matching common use cases to a setup, and a section for plugin authors.
- Tracker plugins can give each card a `url`, and the board shows the link button for it.

## [1.0.0-beta.7] - 2026-12-15

### Fixed

- Show only the people you picked on the board as soon as it opens, instead of everyone's cards for the first few seconds.
- Show an item's epic and assignee as soon as you open it, and a task's title and status while the rest loads, instead of an empty space.
- Keep images in descriptions and comments to a readable size. Screenshots from high-resolution screens no longer fill the whole dialog; click one to open it full size.

## [1.0.0-beta.6] - 2026-12-15

### Changed

- Name an agent's duplicate in its own small dialog, instead of a field that appeared under the agent's settings.

### Fixed

- Publish the Docker image for arm64 machines again. Its build crashed on the release machine, so no arm64 image came out.

## [1.0.0-beta.5] - 2026-12-15

### Added

- Duplicate an agent on the Agents page to start a new one from its settings, secrets included. To rename an agent, duplicate it, point the rules at the copy, then delete the old one.

### Fixed

- Keep picking up and running cards on a Jira project where your account cannot change the project's settings. Before, the engine stopped every round there and nothing ever ran.

## [1.0.0-beta.4] - 2026-12-15

### Added

- Add tasks to an item by hand from its detail or the user MCP, starting in To Do or Manual.
- Move a Jira item to another epic, or out of one, from its detail. The epic shows as the same coloured tag the card wears, and each epic keeps one colour across the board.
- Reassign a card by clicking its face. Every people picker can search by name.

### Changed

- Show only the assignee's face on a card, with the name on hover, and put the epic before the person in the detail.
- Bold the people, tasks, epics and files named in a card's activity.
- Name repositories with capital letters too; a pasted URL fills in the name.

### Fixed

- Show images in Jira descriptions that appeared as a `mediaSingle` tag on some sites.
- Point out the workflow page fields whose status the tracker does not have, and open the page on the first one.
- Keep every icon visible on networks without internet access.
- Never connect a new board to the data of a removed board with the same name.

## [1.0.0-beta.3] - 2026-12-15

### Added

- See each person's tracker avatar on a card's name tag. Cards assigned to Souzu's own account are tagged too, so they no longer look unassigned.
- See the Jira epic a card belongs to as a tag on the card, in place of the first lines of its description.

### Changed

- Run the container with one `docker run` and no config file. Plugins added with `docker exec <container> souzu plugin add` stay in the data volume when the container is recreated.
- Let the Tracker page look up project choices by itself once the fields it needs are filled. A list with nothing to pick says so instead of opening empty.
- Scroll each board column on its own, keeping the page and the column titles in place.

### Removed

- Remove the import offer on a new instance's first page. Import settings from the settings menu instead.

## [1.0.0-beta.2] - 2026-12-14

### Added

- Export your settings to a file and import them on another instance from the settings menu. Tokens and keys stay out of the file; the import asks for the ones it needs.
- Start a fresh instance or container from exported settings with `souzu start --import <file>` or `SOUZU_IMPORT`. Write a token as `${VAR}` in the file to read it from the environment.
- See an offer to import settings on the first page of a new instance.

### Changed

- Show the new Souzu logo, a tipping bamboo tube, in the header and the browser tab.

## [1.0.0-beta.1] - 2026-12-11

### Added

- Run a self-hosted kanban board that hands work to Claude Code or Codex CLI, with review gates, run logs, and stop controls.
- Keep multiple boards in one instance and connect each to SQLite, Jira Cloud, GitHub Issues, or GitLab Issues.
- Store engine and board data in SQLite, PostgreSQL, MySQL, SQL Server, or MongoDB.
- Let users work on the board from their own MCP clients with revocable personal tokens.
- Install Souzu with npm or Docker and add official plugins only where you need them.
