# GitLab Issues

Pull a GitLab project's open issues into Souzu as cards, and have the issue closed once the work is done. It works with gitlab.com and with a GitLab you host yourself.

## How it works

Here GitLab is a source, not the place cards live. The cards sit in Souzu's own local tracker, and GitLab supplies the issues and receives the result. The default local tracker is [SQLite](/guide/trackers/database). If Souzu's data is in a database such as Postgres, the cards go in that database instead. See [Store](/guide/advanced/stores).

```
open issue on GitLab ───each poll round───▶ new card, in the backlog
card dragged to Done ──────────────────────▶ issue closed (with an optional comment)
issue closed on GitLab ────────────────────▶ card moves to Done
```

The sync runs at the start of every poll round. You never pull by hand.

- One project feeds one board. Souzu refuses a second board on the same project.
- Only open issues come in.
- Each issue becomes one card, with the same title. The issue's body and comments don't go into the card's description. They appear on the card as read-only sections, and the AI reads the whole thread when it starts. Notes GitLab writes itself, like "changed the description", are left out. The card also gets a system comment saying "Brought in from #12."
- New cards wait in the backlog, in the column new cards start in. Drag the ones you want worked on onto the board on the [Backlog page](/guide/daily/sprints). Cards already on the board when the backlog arrived stay on the board.
- A card you create on the board exists only in Souzu. It's never created on GitLab. If you delete a card that came from an issue, it stays gone and the issue isn't touched.

### When the card is done

Drag the card to Done and a **Close #12** window opens, holding the comment that will be left on the issue. Press **Close issue** to confirm. The draft is a summary of each successful run on the card. You can edit it, rewrite it, or empty it, and an empty one closes the issue with no comment. The AI's words only reach the issue if you keep them.

Souzu then posts the comment and closes the issue on the next sync round.

The two sides follow each other:

- If the issue is closed on GitLab, the card moves to Done on its own and leaves a system comment saying why. A card still in the backlog goes to Done too, and drops off the backlog as done cards do.
- If the issue is reopened while the card is in Done, the card goes back to the column new cards start in.
- If you drag the card out of Done, the issue is reopened.

Closing issues needs a Done column in the flow. You set it on the **Workflow** page, in **Finished items are in**.

### Whose issues

Every open issue comes in, but the AI only works on cards on the board that are assigned to the person you pick in **Assignee**. Left empty, it works on everyone's. Each issue's assignee is refreshed every round.

### Changes on the card

What you change on a card goes to its issue right away, and a change on the issue reaches the card on the next round:

- **Assignee**. If several people have the issue, the one the card shows is replaced and the others stay.
- **Title**.
- **Due date**.

The issue's body and comments are only shown on the card. Your comments on the card stay in Souzu. A card you made on the board has no issue, so nothing about it leaves Souzu.

### Epics

GitLab's epics need a paid plan, so Souzu keeps the epics of a GitLab board itself. You create them from the card detail, and nothing about them reaches GitLab.

## Set it up

Install the plugin first:

```sh
souzu plugin add @souzu/gitlab
```

If it isn't installed when you pick GitLab Issues on the Tracker page, the page shows the exact command, with a copy button. Press **Check again** once it's installed, with no need to reopen the page. If you run in a container, run the command inside it with `docker exec`. See [Docker](/guide/container).

Open **Tracker** from the gear menu (admin only) and set **Kind** to GitLab Issues:

| Field              | What to enter                                                                                            |
| ------------------ | -------------------------------------------------------------------------------------------------------- |
| **GitLab address** | Optional. The address of your GitLab, like `https://gitlab.example.com`. Left empty, it's gitlab.com     |
| **Project**        | The project's path, like `group/name`, or `group/subgroup/name` if it's in a subgroup                    |
| **Token**          | A personal or project access token with the `api` scope                                                  |
| **Assignee**       | Optional. Once the project and token are filled, the dropdown lists the people issues can be assigned to |

After saving, the token is never shown again, only marked as set.

Switching to GitLab from another tracker only saves when the board is empty and no AI is running. The same goes for changing **GitLab address** or **Project** later. Changing only **Token** or **Assignee** has no such limit. Existing cards don't turn into issues.

### A self-hosted GitLab

Put your GitLab's address in **GitLab address**. It starts with `http://` or `https://` and ends at the host name, with no path after it.
