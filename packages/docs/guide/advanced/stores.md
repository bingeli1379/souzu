# Store

Souzu keeps its own data in SQLite by default. This page covers what that data is, and how to move it to Postgres, MySQL, SQL Server or MongoDB.

## What the store is

The data Souzu uses for itself is called the store. It holds:

- The run record of every AI execution
- The pause flag
- Accounts, sign-in sessions and personal API tokens
- Settings you've saved on the board, such as the Tracker, Agents, Workflow and General pages

Cards aren't here. They live in the tracker, which is Jira if you've connected Jira. Run logs aren't in the store either. Whichever database you use, they're files in the `logs/` folder on this machine.

The default store is `store.db` in the data folder (`~/.souzu` unless you chose another). If you work alone on your own machine, there's no reason to change it. Switch when you want to move machines by pointing at the same database, or when you'd rather back up with the database's own tools.

## Switch it

1. Open **Store** from the gear menu (admin only) and pick the database in **Kind**.
2. If the page says it isn't installed, run the command it shows. The [command for each database](#what-to-fill-in-for-each-database) is listed below. Press **Check again** afterwards, with no need to reopen the page. In a container, run the command inside it with `docker exec`. See [Run in a Container](/guide/container).
3. Fill in the connection details and press **Switch**.

Souzu first tries to open that database. It only switches if it opens, and otherwise it stays on the current one and shows the error. When the switch works, Souzu restarts inside the same process and the page waits for it to come back.

Stop the AI first. Souzu refuses to switch while a run is going, because a run belongs to the store it started in and nothing could finish it on the new one.

What you pick on the Store page is saved, encrypted, in `store.json` in the data folder. It wins over the `store` in the [config file](/reference/config).

## What to fill in for each database

| Database   | Install                            | **Connection string**                                                  |
| ---------- | ---------------------------------- | ---------------------------------------------------------------------- |
| Postgres   | `souzu plugin add @souzu/postgres` | `postgres://user:password@host:5432/souzu`                             |
| MySQL      | `souzu plugin add @souzu/mysql`    | `mysql://user:password@host:3306`                                      |
| SQL Server | `souzu plugin add @souzu/mssql`    | `Server=host,1433;Database=souzu;User Id=user;Password=…;Encrypt=true` |
| MongoDB    | `souzu plugin add @souzu/mongodb`  | `mongodb://user:password@host:27017/?replicaSet=rs0`                   |

**Connection string** is required. After saving it's never shown again, only marked as set.

Besides the connection, there's one optional field that decides where in the database Souzu's data goes. Left empty it's `souzu`, and it's created if it doesn't exist:

- On Postgres and SQL Server it's **Schema**.
- On MySQL and MongoDB it's **Database**. Souzu's data goes in the database this field names, not the one the connection string names.

If several Souzu instances share one database, give each a different value, or they'll share the same data.

MongoDB has to be a replica set, because the store needs transactions. A replica set with a single node is enough.

If MySQL is on another machine or in another container and doesn't use TLS, connecting can fail with an error about the server's RSA public key. Add `?allowPublicKeyRetrieval=true` to the end of the connection string to accept the key the server sends. Someone who can tamper with the network in between could swap that key and get the password, so do this only on a network you trust, and turn on TLS otherwise. A MySQL on the same machine, at `localhost`, needs nothing.

## What happens after switching

Nothing moves over. You land on a brand new store that behaves like a freshly run `souzu init`:

- Accounts, sessions, API tokens and run records are empty. If the board has sign-in on, the page takes you to a setup link to create a new first admin.
- The flow is the default flow, with its rules running on the same AI as the first rule had before you switched. Flow changes you made, and the Agents and General settings, didn't come with you.
- The new store starts paused. Press **Resume** before it handles any card.
- The Tracker setting lives in the store too, so it didn't come over either. If the new database has a tracker of its own (all four above do), the board starts on that one, with no cards. To go back to your SQLite or Jira, pick it again on the Tracker page. For Jira you enter the token again. Your cards are still in their original tracker, untouched.

To carry your settings over, use **Export settings** in the gear menu before switching, then **Import settings** afterwards. The export file has no tokens, accounts or cards, and the import lists the tokens you need to fill in again.

The old store isn't touched either. If you switch back, its accounts and settings are still there.

## The key, and moving machines

Secrets like tokens and connection strings are encrypted before they go into the store. The key comes from one of two places:

- The `SOUZU_SECRET_KEY` environment variable, if it's set.
- Otherwise a `secret.key` file in the data folder, which Souzu creates the first time you save a secret (permission 600).

Someone who gets only the database can't read your secrets. If the whole data folder is taken, `secret.key` goes with it, so use the environment variable in production.

The key isn't in the database. Backing up only the database isn't enough, because without the key every saved secret is unreadable. If the key changes, Souzu says so when it starts, and you can enter the secrets again on their pages.

To move to another machine when your data is in an external database:

1. Stop Souzu on the old machine with `souzu stop`. One Jira project can only have one Souzu on it.
2. Copy `secret.key` (or use the same `SOUZU_SECRET_KEY`), `store.json` and the config file into the new machine's data folder.
3. Run `souzu start` on the new machine. It connects to the same database.

Put the key in place before connecting. If you save on the Store page without it, Souzu makes a new key and the secrets already in the database can't be opened.

Back up the database itself with its own tools. For the whole picture, see [Backup and Moving](/guide/daily/backup).

## Cards in a database too

The Tracker page can also keep cards in one of these four databases, in the store's database or a different one. See [Databases](/guide/trackers/database#postgres-mysql-sql-server-and-mongodb).
