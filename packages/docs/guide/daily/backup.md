# Backup

What to copy to back Souzu up or move it to another machine, and what the settings export file does and doesn't carry. Souzu is still in beta, so back up before you upgrade.

## What lives where

One instance is one folder: `~/.souzu`, or the folder `SOUZU_DATA_DIR` points to.

```
~/.souzu/
  souzu.config.jsonc     written by souzu init, optional
  .env                   optional, holds tokens
  secret.key             created the first time a secret is saved
  store.json             the store picked on the Store page, encrypted
  store.db               runs, settings, accounts, if the store is SQLite
  logs/
  boards/<board id>/     one per board
    tracker.db           if this board's cards are kept in SQLite
    workspaces/          one working folder per card
```

Cards live in the tracker. On Jira they're Jira's issues, and you back them up there. On SQLite they're in `tracker.db`. On a board fed by GitHub or GitLab issues, the cards are Souzu's own too: they're in `tracker.db`, or in the store's database when the store isn't SQLite. Only the issues themselves are on GitHub or GitLab.

Settings, accounts and run history live in the store. That's `store.db` by default, or the database you picked on the Store page.

## SQLite store: copy the folder

1. Stop the engine with `souzu stop`, so no file is being written.
2. Copy the whole folder.

That's both a backup and a move. On the new machine, install Souzu, put the folder where it should live (or point `SOUZU_DATA_DIR` at it) and run `souzu start`. The folder holds the key to your secrets, `secret.key`, so it needs the same care as a password file.

`workspaces/` and `logs/` can be big. A backup of the settings and cards doesn't need them, but a workspace may hold work an agent hasn't pushed yet.

## Another database: back up the database and keep the key

When the store is Postgres, MySQL, SQL Server or MongoDB, settings, accounts and runs are in that database. Back it up with the database's own tools.

Secrets in it (tokens, API keys, SSH keys) are encrypted, and the key isn't in the database. It's in `secret.key` in the data folder, or in the `SOUZU_SECRET_KEY` environment variable if you set one. A database backup without the key can't give your secrets back. Back up `secret.key`, or keep the value of `SOUZU_SECRET_KEY` somewhere safe.

To move to a new machine:

1. Stop the engine on the old machine. Two engines on one tracker project would fight over the same cards.
2. On the new machine, install Souzu and put these three in the data folder: `secret.key` (or set the same `SOUZU_SECRET_KEY`), `store.json`, and your config file if you have one.
3. Start Souzu. It connects to the same database.

Put the key in place before you connect. If there's no key when you save the Store page, Souzu creates a new one, and the secrets already in the database can't be opened with it.

A SQLite tracker keeps its file in `boards/<board id>/` in the data folder, so copy that folder too.

If a secret can't be opened because the key is wrong, Souzu says so when it starts. Put the right key back, or type the secret in again.

## Settings export

**Export settings** in the gear menu downloads a JSON file of your setup. **Import settings** loads it into another instance.

It can carry:

- the General settings
- the agents
- the assistant's agent and prompt
- the repository list
- the board list
- each board's workflow and tracker settings
- each board's [roadmap](/guide/daily/roadmap) settings, once they were saved

Every part starts ticked, and the file has only the ones you leave ticked. The import then offers only the parts the file has. A file with one board's workflow but no board list leaves the target's boards as they are.

![The parts Export settings offers](/images/export-settings.webp)

It doesn't carry secrets, accounts, sessions, API tokens, SSH keys, cards, or the epics and phases on a roadmap.

On import, you tick the parts you want. Each one replaces what the target has, as a whole, and the old version stays in its history. Then the page asks for the secrets those parts need, with the same password boxes as the settings pages. Leave one blank to keep the value already set on the target, if it has the same plugin. A secret written as `${NAME}` in the file is read from the environment when you import, then encrypted and stored.

Everything is checked before anything is written. If an agent can't start with what the file gives it, such as an API key left blank or a plugin folder that isn't on this machine, the import is refused, says why, and changes nothing.

A board's workflow, roadmap and tracker go into the board with the same ID on the target, unless you pick another one in the **Into** menu beside the board's name.

This is the way to share a setup with a teammate, or to carry it over when you change what the store uses. It isn't a backup, since it leaves out the cards and the accounts.

To start a fresh instance from a file without opening the board, give the file to the first start:

```sh
souzu start --import souzu-settings.json
```

You can set `SOUZU_IMPORT` instead. The import happens only if the instance is new. On an instance that already has saved settings, the option is ignored.

Only admins can export and import. An admin's [AI client](/reference/user-mcp-tools#settings) can do both too.

## Related

- [Upgrade](/guide/daily/upgrade) for moving to a newer version
- [Store](/guide/advanced/stores) for switching the store to another database
- [Sign-in and Security](/guide/advanced/security) for how secrets are encrypted
