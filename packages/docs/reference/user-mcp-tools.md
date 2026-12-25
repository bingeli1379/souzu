# MCP Tools

The user MCP lets your own AI client, such as Claude Code or Codex, work on the board as you. Every tool calls the same use case as the matching action on the board, so what you can do there, the client can do here. Agents that Souzu starts for a rule do not use this server and cannot change a card's status.

For how to connect a client and what to use it for, see [From Your AI Client](/guide/ai/mcp).

## Connecting

| Setting   | Value                                                                                                                                                                                                                |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Address   | `/mcp` on the board's address, for example `http://127.0.0.1:8787/mcp`                                                                                                                                               |
| Transport | Streamable HTTP with no session: every request stands on its own                                                                                                                                                     |
| Sign-in   | If the instance has `auth`, send `Authorization: Bearer <token>` with an API token you create under **API tokens** in the account menu. The board's cookie is not accepted here. Without `auth`, no token is needed. |
| Board     | `?board=<id>` picks a board. Without it, you get the first board you can see. Call `list_boards` for the ids.                                                                                                        |

Each board has its own tracker, flow and items, so connect to one board per address.

## Notation

In the tables, `?` after an input name means it is optional. A `ref` is an item or task ref such as `TSK-12`. Statuses are the logical names from the flow, not the tracker's display names.

## Boards

| Tool          | What it does                                                                                                                                                                                                                                                                                                              | Inputs                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `list_boards` | Lists the boards you can see and which one this address serves.                                                                                                                                                                                                                                                           | none                                                                                |
| `list_board`  | Reads the board: columns in order with their items, who handles each column (`handledBy`: `engine` or `person`), the `outcomes` a person can send an item to from there, the `roles` (entry, failure, done), the refs being worked on now (`running`), task progress, the hold label, and whether the engine is `paused`. | `people?`: only these people's items. `unassigned?`: also include items nobody has. |
| `clear_done`  | Takes the items in the done column off the board. They stay in the tracker. Returns how many it cleared.                                                                                                                                                                                                                  | `show?`: true brings every cleared item back.                                       |

## Sprints

On a board with a backlog; elsewhere they answer with an error. A board without sprints only lists and moves items. Creating, changing, starting and completing a sprint is for admins and maintainers. See [Sprints and Backlog](/guide/daily/sprints).

| Tool              | What it does                                                                                                                                                                                                                                    | Inputs                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `enable_backlog`  | On a Jira board with neither sprints nor a backlog (`backlogOff` in `list_board`), turns the backlog on in Jira for everyone on the project. Every item stays on the board. Only for an admin.                                                  | none                                                                                                   |
| `list_sprints`    | Lists the sprints not complete, and where each item is planned: one group per sprint, the backlog last. The backlog leaves out items in done. On a database tracker without sprints there is one group, marked `board`: the cards on the board. | none                                                                                                   |
| `create_sprint`   | Creates a sprint that has not started, and returns it.                                                                                                                                                                                          | `name?`: numbered when left out. `goal?`. `startDate?`, `endDate?`: ISO 8601 times.                    |
| `update_sprint`   | Changes a sprint's name, goal or dates. Fields left out stay as they are.                                                                                                                                                                       | `id`, and the inputs of `create_sprint`                                                                |
| `start_sprint`    | Starts a sprint: the board and the agents follow it from then on. It needs a start and an end date, given here or set before, and no other sprint under way.                                                                                    | `id`. `startDate?`, `endDate?`: written to the sprint before it starts.                                |
| `complete_sprint` | Completes the sprint under way. Items in done end with it; the rest move where `to` says first, and agents working on them stop. Returns the refs moved and the refs whose agent stopped.                                                       | `id`. `to`: `backlog`, `sprint` or `new`. `sprint?`: with `to` set to `sprint`, the id of that sprint. |
| `move_to_sprint`  | Moves items into a sprint (on a board without sprints, id `board` is the board), or into the backlog when `sprint` is left out. Agents working on items that leave the board stop. Returns the refs whose agent stopped.                        | `refs`: item refs. `sprint?`: a sprint id.                                                             |
| `list_completed`  | Done work to look back on. With sprints: without `sprint`, the closed sprints, the last completed first; with it, the items that sprint finished. Without sprints: every item in the done station.                                              | `sprint?`: a closed sprint id.                                                                         |
| `archive_items`   | Archives items: they leave the board, the backlog and the history until restored, and agents working on them stop. On Jira they are archived there too. Returns the refs whose agent stopped.                                                   | `refs`: item refs.                                                                                     |
| `restore_items`   | Restores archived items.                                                                                                                                                                                                                        | `refs`: item refs.                                                                                     |
| `list_archived`   | The items archived from Souzu, each with when, the first archived first. Items archived straight in Jira are not among them.                                                                                                                    | none                                                                                                   |

## Items

| Tool           | What it does                                                                                                                                                                                                      | Inputs                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `create_item`  | Creates an item in the entry status. On a board with sprints it goes into the sprint under way, or into the backlog with `backlog` true.                                                                          | `title`, `body?`, `backlog?`                      |
| `get_item`     | Reads one item: fields, comments, attachments, tasks, and Runs, newest first. Returns the `version` that `update_item` needs.                                                                                     | `ref`                                             |
| `update_item`  | Changes the title or body. Fails if someone changed the item since your `version`, and returns it as it is now.                                                                                                   | `ref`, `version`, `title?`, `body?`               |
| `move_item`    | Moves an item to another status. Fails if the item is no longer in `from`. Moving into a status a rule watches starts an agent.                                                                                   | `ref`, `from`, `to`, `closing_comment?`           |
| `rank_item`    | Orders cards within a column. Give exactly one of `before` and `after`.                                                                                                                                           | `ref`, `before?`, `after?`                        |
| `answer_item`  | Answers what a Run stopped on: leaves your answer as a comment and moves the item to the status its rule watches. Fails unless the last Run ended in `needs_input`, `blocked_manual`, `failed` or `max_attempts`. | `ref`, `from`, `answer`                           |
| `hold_item`    | Puts an item on hold. No agent starts on it, and one working on it is told to wind down.                                                                                                                          | `ref`                                             |
| `release_item` | Takes an item off hold.                                                                                                                                                                                           | `ref`                                             |
| `stop_run`     | Stops the agents working on an item now and puts it on hold. Given a task that a dispatch rule runs, it stops that task's agent and makes the task manual. Fails when no agent is running.                        | `ref` (item or task)                              |
| `assign_item`  | Assigns an item to a person from `list_people`. Leave `assignee` out to unassign. Fails when the tracker has no assignees.                                                                                        | `ref`, `assignee?`                                |
| `set_epic`     | Puts an item under an epic from `list_epics`. Leave `epic` out to take it out. Fails when the tracker has no epics.                                                                                               | `ref`, `epic?`                                    |
| `delete_item`  | Deletes an item with its tasks, comments and attachments. It cannot be undone, and it fails while an agent works on the item.                                                                                     | `ref`                                             |
| `list_people`  | Lists who items can be assigned to as `{ id, name }`. Empty when the tracker has no assignees.                                                                                                                    | none                                              |
| `list_epics`   | Lists the open epics as `{ ref, title }`. Empty when the tracker has none.                                                                                                                                        | none                                              |
| `create_epic`  | Creates an epic. Only where Souzu keeps the epics, which is every tracker but Jira, and only for an admin or a maintainer. On GitHub it opens an issue too.                                                       | `title`                                           |
| `update_epic`  | Renames an epic made with `create_epic`, or sets its roadmap tag, category or place among the epics of its category. `null` takes a tag or a category off. Only an admin or a maintainer.                         | `ref`, `title?`, `tag?`, `category?`, `position?` |
| `delete_epic`  | Deletes an epic made with `create_epic`, leaving its items under no epic. On GitHub it closes the epic's issue. Only an admin or a maintainer.                                                                    | `ref`                                             |

`closing_comment` on `move_item` only exists on a board whose items come from issues (GitHub or GitLab). Moving to the done status closes the issue, and this is the comment left on it as it closes. Left out, the issue closes without a comment.

`from` on `move_item` and `answer_item` is the status you last saw the item in. If someone moved it since, the call fails and says where the item is now. Read the board and decide again.

## Roadmap

Changing the [roadmap](/guide/daily/roadmap) takes an admin or a maintainer. Days are `YYYY-MM-DD`, and a phase covers both its first and its last day.

| Tool                      | What it does                                                                                                                                                                                                                                                                           | Inputs                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `list_roadmap`            | Reads the roadmap: its phase types, tags, the type counted at once, holidays and categories in order, then every epic in roadmap order with its tag, category and phases. On Jira, an epic with dates there and no phases comes with those dates, to make a phase of with `add_phase`. | none                                                               |
| `update_roadmap_settings` | Changes the roadmap settings: `phaseTypes`, `tags`, `counted` (the phase type the bottom row counts), `holidays`, and on Jira `categoriesIn`. Each one given replaces that list whole, and the rest stay. A phase type some phase still is can't be removed. Returns the settings.     | any of `phaseTypes`, `tags`, `counted`, `holidays`, `categoriesIn` |
| `add_phase`               | Adds a phase to an epic.                                                                                                                                                                                                                                                               | `epic`, `type`: a phase type id, `start`, `end`                    |
| `update_phase`            | Changes a phase's type or days. Fields left out stay.                                                                                                                                                                                                                                  | `id`, `type?`, `start?`, `end?`                                    |
| `delete_phase`            | Removes a phase.                                                                                                                                                                                                                                                                       | `id`                                                               |
| `create_category`         | Adds a category after the others and returns its id.                                                                                                                                                                                                                                   | `name`                                                             |
| `update_category`         | Renames a category, or moves it among the categories (`position` 0 is first). Fields left out stay.                                                                                                                                                                                    | `id`, `name?`, `position?`                                         |
| `delete_category`         | Removes a category. Its epics are left in none.                                                                                                                                                                                                                                        | `id`                                                               |

Tags, categories and order are set on each epic with `update_epic`.

## Tasks

| Tool          | What it does                                                                                                                                                                               | Inputs                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| `get_task`    | Reads one task: fields, `blockedBy`, comments, and the Runs a dispatch rule started on it. Returns the `version` that `update_task` needs.                                                 | `ref`                                                    |
| `create_task` | Adds a task to an item. `to-do` is for an agent, `manual` for a person. Only while no agent works on the item.                                                                             | `item`, `title`, `body?`, `status` (`to-do` or `manual`) |
| `update_task` | Changes the title or body. Same `version` check as `update_item`. Only while no agent works on the item.                                                                                   | `ref`, `version`, `title?`, `body?`                      |
| `move_task`   | Moves a task as a person: take it over (`to-do` or `in-progress` to `manual`), hand it back (`manual` to `to-do`), finish it by hand (`manual` to `done`), or undo a `done`. Nothing else. | `ref`, `from`, `to` (`manual`, `to-do` or `done`)        |
| `delete_task` | Deletes a task and its comments. Tasks that waited for it stop waiting. It cannot be undone. Only while no agent works on the item.                                                        | `ref`                                                    |

Call `stop_run` first when a tool says an agent is working on the item.

## Comments and attachments

| Tool                | What it does                                                                                                                          | Inputs                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `add_comment`       | Comments on an item or a task as you, in Markdown.                                                                                    | `ref`, `body`                           |
| `delete_comment`    | Deletes one of your own comments. An agent's or the engine's comments cannot be deleted. A line is left saying a comment was deleted. | `ref`, `id`                             |
| `add_attachment`    | Attaches a file to an item, 10 MB at most. To show an image in the body, put `![name](attachment:<id>)` in it with `update_item`.     | `ref`, `filename`, `mimeType`, `base64` |
| `get_attachment`    | Reads an attachment. Images come back as images, other files as base64.                                                               | `ref`, `id`                             |
| `delete_attachment` | Deletes an attachment. It fails while the body still shows it, so take the `![...](attachment:<id>)` out first.                       | `ref`, `id`                             |

## Settings

The settings pages have tools too, each with the same rights as its page. The `get_` tools read what the page shows with its `version`, and the `update_` tools take the whole thing back with your changes and that `version`. If someone saved in between, the update is refused rather than written over theirs.

| Tool                                | What it does                                                                                                                                                                      | Inputs                                           |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `get_flow`                          | Reads this board's flow as its settings page shows it: the stations in board order with their outcomes, the roles, the rules, and the version. Only for an admin or a maintainer. | none                                             |
| `update_flow`                       | Replaces this board's flow with the one given. Only for an admin or a maintainer.                                                                                                 | `flow`                                           |
| `push_statuses`                     | Makes the tracker's own statuses match the stations. Without `apply` it only says what would change. Only for an admin.                                                           | `stations`, `tasks?`, `entry`, `done?`, `apply?` |
| `get_general`, `update_general`     | The General page: how often the engine polls and its limits. Only for an admin.                                                                                                   | `value`                                          |
| `get_tracker`, `update_tracker`     | This board's tracker: its plugin, options and form fields. Only for an admin.                                                                                                     | `plugin`, `options`, `sprintWeeks?`              |
| `get_store`, `update_store`         | The store the engine runs on. Moving to another one brings nothing over, and the engine starts again on it. Only for an admin.                                                    | `plugin`, `options`                              |
| `get_agents`, `update_agents`       | The agents rules pick from, each with its runner plugin and options. Saving answers what the check of each agent found. Only for an admin.                                        | `agents`                                         |
| `get_repos`, `update_repos`         | The repositories agents work in, and the names of their SSH keys. Only for an admin.                                                                                              | `keys`, `repos`                                  |
| `get_assistant`, `update_assistant` | Which agent holds the board's assistant, and its prompt. Only for an admin.                                                                                                       | `agent?`, `prompt?`                              |
| `update_boards`                     | Replaces the list of boards. An admin sees each board's `people` in `list_boards`. A board without an id is new, and one left out is removed. Only for an admin.                  | `boards`                                         |
| `list_accounts`                     | Lists everyone who can sign in. Only for an admin.                                                                                                                                | none                                             |
| `add_accounts`                      | Lets people from the outside system that signs people in onto the board, by username. Only for an admin.                                                                          | `usernames`, `access?`                           |
| `update_account`                    | Changes someone's access, or disables or enables them. Only for an admin.                                                                                                         | `userId`, `access?`, `disabled?`                 |
| `delete_account`                    | Deletes an account. Only for an admin.                                                                                                                                            | `userId`                                         |
| `export_settings`                   | Reads the settings as a file another instance can import, without any secret. Only for an admin.                                                                                  | `picks?`                                         |
| `import_settings`                   | Writes the parts picked from a settings file over this instance, which then starts again on them. Only for an admin.                                                              | `file`, `picks`, `into?`                         |

Secrets never go through these tools, since a value given to an AI stays in its conversation log. Reading shows only which secrets are set, under `secretsSet`. Writing refuses any secret filled in: send it empty to keep the one set, and fill a new one in on the settings page. The same goes for SSH keys, passwords and API tokens, so accounts with a password of Souzu's own, password resets and API tokens are made on the board. An import refuses a secret written out in the file: leave it empty to keep this instance's, or write it as `${VAR}` to read it from this instance's environment. One it has none of is filled in on the settings page afterwards.

## Engine

| Tool            | What it does                                                                                                   | Inputs  |
| --------------- | -------------------------------------------------------------------------------------------------------------- | ------- |
| `pause_engine`  | Pauses the engine: no agent starts on any item. Agents working now finish on their own, unless `kill` is true. | `kill?` |
| `resume_engine` | Resumes a paused engine.                                                                                       | none    |

## Approvals

When an agent wants to make a call its settings do not allow, it waits for a person. These tools answer it.

| Tool                 | What it does                                                                                                                    | Inputs          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `list_approvals`     | Lists the calls agents are waiting on: the Run and item, the tool, and what it would run.                                       | none            |
| `approve_permission` | Lets the agent make the call. With `always` it is also added to the agent so it is not asked again, which only an admin can do. | `id`, `always?` |
| `deny_permission`    | Refuses the call. The agent is told not to try another way and to ask on the item instead.                                      | `id`            |
