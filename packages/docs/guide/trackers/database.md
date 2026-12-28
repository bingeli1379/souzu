# Databases

Here the cards live in a database Souzu manages itself: built-in SQLite, or Postgres, MySQL, SQL Server or MongoDB. They all behave the same way on the board. What differs is where the data sits and who can reach it.

## Which one

| Database                               | Where the cards are                       | Use it when                                                                        |
| -------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------- |
| SQLite                                 | A file on this machine                    | You work alone, or you're not ready to connect anything else                       |
| Postgres, MySQL, SQL Server or MongoDB | A database server you run or already have | Several machines need the same cards, or you back up with the database's own tools |

SQLite is the built-in one. There's no account or token to set up, and `souzu init` leaves you on it. The other four are plugins you install first.

With sign-in on, you can assign a card to any Souzu account that sees the board. It only marks whose card it is, and the AI takes cards whoever they're assigned to. To have the AI take only one person's cards, use [Jira Cloud](/guide/trackers/jira), or pull cards in from [GitHub](/guide/trackers/github) or [GitLab](/guide/trackers/gitlab) issues. Without sign-in there is nobody to pick, so the board shows no assignee.

## SQLite

Cards sit under your home folder, one folder per board. The default home is `~/.souzu`, and the first board is called `main`, so the files are here:

```
~/.souzu/boards/main/
  tracker.db       cards, tasks, comments and attachments
  workspaces/      one working folder per card, where the AI does its work
```

To back up or move, run `souzu stop` first, then copy the whole home folder. See [Backup](/guide/daily/backup) for details.

Open **Tracker** from the gear menu and set **Kind** to SQLite. There's only one field:

| Field          | What it does                                                                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ref prefix** | The prefix of card numbers. Left empty it's `TSK`, so cards are numbered `TSK-1`, `TSK-2`… Use uppercase letters and digits only, starting with a letter |

## Postgres, MySQL, SQL Server and MongoDB

1. Open **Tracker** from the gear menu and pick the database in **Kind**.
2. If the page says it isn't installed, run the command it shows, then press **Check again**. The commands are the same as for the store, listed in [Store](/guide/advanced/stores#what-to-fill-in-for-each-database).
3. Fill in the fields and save.

| Field                     | What it does                                                                                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Connection string**     | Where the database is. Left empty, it uses the store's database, which only works when the store is the same kind of database. After saving it's never shown again, only marked as set     |
| **Schema** / **Database** | Where in the database the cards go, created if it doesn't exist. Postgres and SQL Server call it **Schema**, MySQL and MongoDB call it **Database**. See below for what an empty one means |
| **Ref prefix**            | Same as SQLite's. Left empty it's `TSK`                                                                                                                                                    |

When **Schema** or **Database** is left empty:

- With **Connection string** also empty, it's the store's name with the board's id after it, such as `souzu_main`. Each board that borrows the store's database gets its own tables.
- With a **Connection string** of its own, it's `souzu`.

MongoDB has to be a replica set. A single node is enough.

If you switch the [store](/guide/advanced/stores) to one of these four, the board starts on that database's own tracker, with no cards.

## Acceptance criteria

Turn on **Acceptance criteria** on the Planning page and every card gets a field for them above its description. The AI reads it too. See [Acceptance criteria](/guide/daily/board#acceptance-criteria).

## Sprints

Each of these trackers always has a backlog: the board holds the cards you put on it, and the rest wait in the backlog. To run sprints, pick one to four weeks under **Sprints** on the Planning page, and the board holds only the sprint under way. See [Sprints and Backlog](/guide/daily/sprints).

## Epics

These trackers have no epics of their own, so Souzu keeps them. You create one from the card detail. See [Epics](/guide/daily/board#epics).

## Switching to another tracker

If you pick another tracker on the Tracker page, or change **Ref prefix**, Souzu only saves it when the board is empty and no AI is running. Cards don't move over. Souzu just starts reading from the other side. So delete the cards you don't need first, and stop anything that's still running.
