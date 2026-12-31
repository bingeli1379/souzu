# GitHub Issues

Pull a GitHub repo's open issues into Souzu as cards, and have the issue closed once the work is done.

## How it works

Here GitHub is a source, not the place cards live. The cards sit in Souzu's own local tracker, and GitHub supplies the issues and receives the result. The default local tracker is [SQLite](/guide/trackers/database). If Souzu's data is in a database such as Postgres, the cards go in that database instead. See [Store](/guide/advanced/stores).

```
open issue on GitHub ───each poll round───▶ new card, in the backlog
card dragged to Done ──────────────────────▶ issue closed (with an optional comment)
issue closed on GitHub ────────────────────▶ card moves to Done
```

The sync runs at the start of every poll round. You never pull by hand.

- One repo feeds one board. Souzu refuses a second board on the same repo.
- Only open issues come in, and pull requests are skipped.
- Each issue becomes one card, with the same title. The issue's body and comments don't go into the card's description. They appear on the card as read-only sections, and the AI reads the whole thread when it starts. The card also gets a system comment saying "Brought in from #12."
- New cards wait in the backlog, in the column new cards start in. Drag the ones you want worked on onto the board on the [Backlog page](/guide/daily/sprints). Cards already on the board when the backlog arrived stay on the board.
- A card you create on the board exists only in Souzu. It's never created on GitHub. If you delete a card that came from an issue, it stays gone and the issue isn't touched.

### When the card is done

Drag the card to Done and a **Close #12** window opens, holding the comment that will be left on the issue. Press **Close issue** to confirm. The draft is a summary of each successful run on the card. You can edit it, rewrite it, or empty it, and an empty one closes the issue with no comment. The AI's words only reach the issue if you keep them.

Souzu then posts the comment and closes the issue on the next sync round.

The two sides follow each other:

- If the issue is closed on GitHub, the card moves to Done on its own and leaves a system comment saying why. A card still in the backlog goes to Done too, and drops off the backlog as done cards do.
- If the issue is reopened while the card is in Done, the card goes back to the column new cards start in.
- If you drag the card out of Done, the issue is reopened.

Closing issues needs a Done column in the flow. You set it on the **Workflow** page, in **Finished items are in**.

### Whose issues

Every open issue comes in, but the AI only works on cards on the board that are assigned to the person you pick in **Assignee**. Left empty, it works on everyone's. Each issue's assignee is refreshed every round.

### Changes on the card

What you change on a card goes to its issue right away, and a change on the issue reaches the card on the next round:

- **Assignee**. If several people have the issue, the one the card shows is replaced and the others stay.
- **Title**.

The issue's body and comments are only shown on the card. Your comments on the card stay in Souzu. GitHub issues have no due date, so Souzu keeps the card's. A card you made on the board has no issue, so nothing about it leaves Souzu.

### Epics

An epic is an issue with sub-issues, which every GitHub plan has.

- An open issue with sub-issues doesn't come in as a card. It shows up as an epic under its own title.
- An epic you create in Souzu opens an issue with that title on GitHub. Renaming it renames the issue, and deleting it closes the issue.
- Putting a card under an epic makes the card's issue a sub-issue of the epic's issue. Moving the sub-issue on GitHub moves the card to that epic on the next round.
- A card you created on the board has no issue, so its epic stays in Souzu only.
- An issue that already came in as a card stays a card, even if it gets sub-issues later.

## Set it up

Install the plugin first:

```sh
souzu plugin add @souzu/github
```

If it isn't installed when you pick GitHub Issues on the Tracker page, the page shows the exact command, with a copy button. Press **Check again** once it's installed, with no need to reopen the page. If you run in a container, run the command inside it with `docker exec`. See [Docker](/guide/container).

Open **Tracker** from the gear menu (admin only) and set **Kind** to GitHub Issues:

| Field        | What to enter                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| **Repo**     | `owner/name`                                                                                                                   |
| **Token**    | A GitHub token. A fine-grained token needs read and write access to issues on the repo. A classic token needs the `repo` scope |
| **Assignee** | Optional. Once **Repo** and **Token** are filled, the dropdown lists the people issues in this repo can be assigned to         |

After saving, the token is never shown again, only marked as set.

Switching to GitHub from another tracker only saves when the board is empty and no AI is running. The same goes for changing **Repo** later. Changing only **Token** or **Assignee** has no such limit. Existing cards don't turn into issues.
