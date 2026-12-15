# SQLite

SQLite is the built-in tracker. Your cards live in files on this machine. There's no account or token to set up, and `souzu init` leaves you on it.

## When to use it

Use it when you're working alone on your own machine, or when you're not ready to connect Jira. There's nothing to configure. Just start creating cards.

The catch is that the cards are one file on one machine. If several people or several machines need to see the same cards, SQLite won't do. You can connect [Jira Cloud](/guide/trackers/jira) instead, or keep the cards in a database everyone can reach. The Tracker page also offers Postgres, MySQL, SQL Server and MongoDB for that. They're separate plugins, installed the same way as in [Databases](/guide/advanced/stores).

SQLite cards have no assignee field. To split cards by person, use Jira, or pull cards in from GitHub or GitLab issues.

## Where the data lives

Cards sit under your home folder, one folder per board. The default home is `~/.souzu`, and the first board is called `main`, so the files are here:

```
~/.souzu/boards/main/
  tracker.db       cards, tasks, comments and attachments
  workspaces/      one working folder per card, where the AI does its work
```

To back up or move, run `souzu stop` first, then copy the whole home folder. See [Backup](/guide/daily/backup) for details.

## Settings

Open **Tracker** from the gear menu and set **Kind** to SQLite. There's only one field:

| Field          | What it does                                                                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ref prefix** | The prefix of card numbers. Left empty it's `TSK`, so cards are numbered `TSK-1`, `TSK-2`… Use uppercase letters and digits only, starting with a letter |

SQLite has no token to enter, so you'll rarely need this page.

## Switching to another tracker

If you pick another tracker on the Tracker page, or change **Ref prefix**, Souzu only saves it when the board is empty and no AI is running. Cards don't move over. Souzu just starts reading from the other side. So delete the cards you don't need first, and stop anything that's still running.
