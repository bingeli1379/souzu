# Sprints and Backlog

How to split the cards between the board and the backlog: the board holds what you are working on now, and the rest waits in the backlog. If you like, you can also plan the work in sprints.

## Which boards have them

- SQLite, Postgres, MySQL, SQL Server and MongoDB: always a backlog, with sprints turned on or off as you choose.
- Jira: sprints and a backlog when its board has sprints turned on. The sprints live in Jira, and creating, starting or completing one in Souzu writes it back to Jira. The Jira account needs the Manage sprints permission; [`souzu doctor`](/reference/doctor) warns you when it is missing. A Jira kanban board with its backlog turned on in Jira has a backlog too, and moving cards onto the board or back to the backlog in Souzu writes it to Jira. A Jira board with neither has no backlog.
- GitHub and GitLab Issues: the same as the databases, since their cards are kept in Souzu's own store. Issues brought in land in the backlog.

## The Backlog page

Pick **Backlog** in the **View** menu in the header to switch to it, and **Board**, or the Souzu logo at the top left, to go back. The address carries `?view=backlog`, so a reload stays on it. The backlog is at the bottom; above it is what shows on the board: a **Board** section on a board without sprints, or a section for each sprint that is not complete: the one under way on top, then the rest by start day, the undated last.

![The Backlog page, with the sprint under way, the next one and their cards](/images/backlog.webp)

- Each row shows the card's ref, its title, its epic if it has one, and its status. Click a row to open the card.
- The search field at the top finds cards by title or ref, leaving in each section only the ones that match.
- Drag a card to another section, or use the button at the end of its row to pick where it goes. Drag cards up and down to order them: dropped on the top half of another card, it goes just before it.
- Type a title in the field at the bottom to add a card straight into the backlog. These cards stay off the board.
- Cards already in the done station are not listed in the backlog.

Agents work only on the cards on the board. Move a card an agent is working on into the backlog and it leaves the board, and the agent stops.

## Turning sprints on or off for a database or issue tracker

Open **Planning** from the gear menu, pick one to four weeks under **Sprints**, and press **Save**. The weeks are the length a sprint is offered when it starts.

Switching keeps the cards on the board:

- From no sprints to sprints: the cards on the board that are not done go into the sprint under way. With none under way, the earliest sprint already planned starts now; with none planned, Souzu creates one starting now, as long as the weeks picked.
- From sprints back to **No sprints, a backlog only**: the board keeps the cards of the sprint under way. That sprint does not end, and switching back picks it up again.

Cards in the backlog stay in the backlog either way.

## The sprint on the board

With sprints, a line above the board shows the sprint's name, its goal and the days left. Past its end date it turns red, but the sprint does not end on its own: someone completes it.

The board holds only the cards of the sprint under way. With no sprint under way the board is empty and no agent starts anything. Cards you create on the board go into the sprint under way.

## Creating and starting sprints

Admins and maintainers can, on the Backlog page:

- Create a sprint with **New sprint**. The name comes filled in with the next number, such as Sprint 4, or "project key Sprint N" on Jira; change it if you like. The dates come filled in, from the working day after the last sprint to a Friday, as many weeks as the Planning page says, so you can lay out the next few sprints at once. Clear them to pick the dates when it starts.
- Change a sprint's name, goal and dates with **Edit**. To run the sprint under way longer, change its end date here.
- Start a sprint with **Start**, or with **Start sprint** above the board. The dialog offers today as the first day and the Friday of its last week as the last, whatever was planned. If that Friday is a holiday on the [roadmap](/guide/daily/roadmap), it ends on the working day before. A sprint started on a Friday or a weekend counts from the week after. To change the days, click them and pick the first, then the last, on the calendar. Only one sprint can be under way at a time.

To run two one-week sprints as one, pick the Friday two weeks out as the last day.

## Completing a sprint

Admins and maintainers press **Complete sprint** on the sprint's strip above the board, or in the sprint's section on the Backlog page.

Cards in the done station end with the sprint. For the others you pick where they go: the next sprint that has not started, a new sprint, or the backlog. When none is planned yet, a new one is picked for you, shown as **Sprint 4 (new)**. It is made when you complete, and you start it when you are ready. Agents working on those cards stop, and the dialog lists which cards they are first. A completed sprint can't be opened again.

![Completing a sprint: where the unfinished cards go, and whose agents stop](/images/complete-sprint.webp){width=520}

After that the board shows the next sprint planned, marked **Not started**, so you can look its cards over. Agents wait until you press **Start sprint**. Cards don't show how many of their tasks are done until then. With no sprint planned, the board is empty.

## History and archiving

Pick **History** in the **View** menu to look back at done work. Every board has it.

- With sprints: the closed sprints, the last completed first. Click a sprint's name to list the cards it finished, and a card to open it.
- Without sprints: every card in the done station, the ones cleared off the board too.

A card under an epic shows its epic next to its title.

![The History page with one sprint open](/images/history.webp)

The search field looks through every closed sprint and the archived cards at once.

Archive what you no longer need to see: with the archive button at the end of a card's row or **Archive all** on a section in History, or **Archive** in a card's **⋯** menu or in its row's menu on the Backlog page. **Undo** in the notice that follows puts it straight back. Archived cards leave the board, the backlog and the history, and no agent touches them. The **Archived** section at the bottom lists them; **Restore** puts one back where it was.

On a Jira board they are archived and restored in Jira as well. Cards archived straight in Jira are unknown to Souzu and do not show under Archived.

## From an AI client

The user MCP has the same actions: `list_sprints`, `create_sprint`, `update_sprint`, `start_sprint`, `complete_sprint` and `move_to_sprint`, with `list_completed`, `archive_items`, `restore_items` and `list_archived` to look back and archive, and `create_item` can put a card straight into the backlog. See [MCP tools](/reference/user-mcp-tools) for their inputs.
