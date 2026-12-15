# CLI

Every `souzu` command, its flags, and the environment variables the CLI reads. Run `souzu` with no command and it runs `start`.

## Commands

| Command                      | What it does                                              |
| ---------------------------- | --------------------------------------------------------- |
| `souzu init`                 | Asks a few questions and writes the config file.          |
| `souzu start`                | Starts the engine and the board.                          |
| `souzu stop`                 | Stops the engine running on this instance.                |
| `souzu status`               | Tells you whether an engine is running.                   |
| `souzu doctor`               | Checks the setup. See [doctor Checks](/reference/doctor). |
| `souzu pause`                | Pauses the engine.                                        |
| `souzu resume`               | Resumes a paused engine.                                  |
| `souzu plugin add <package>` | Installs a plugin next to the config file.                |

An unknown command prints `unknown command <name>` with the list of commands, and exits with code 1.

## Flags

| Flag              | Used by                  | What it does                                                                                                                                                        |
| ----------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--config <file>` | everything except `init` | The config file to use. A relative path is read from the folder you run the command in. The file has to exist, except for `plugin add`, which only uses its folder. |
| `-d`, `--detach`  | `start`                  | Runs in the background.                                                                                                                                             |
| `--host`          | `start`                  | Listens on every network address.                                                                                                                                   |
| `--import <file>` | `start`                  | Takes in a settings export at the first start.                                                                                                                      |
| `--kill`          | `pause`                  | Also stops the Runs working right now.                                                                                                                              |

## Which instance a command works on

All commands except `init` find the config file the same way:

- With `--config <file>`, it is that file.
- Without it, the commands read `souzu.config.jsonc` in the folder named by `SOUZU_DATA_DIR`, or in `~/.souzu` when that is not set. The folder you run the command in does not matter, so a `souzu.config.jsonc` in your project folder is not picked up.
- If neither has a config file, the commands run on the defaults and the environment variables only.

The data folder is `SOUZU_DATA_DIR` when it is set, then `dataDir` from the config file, then `~/.souzu`. `stop`, `status` and `start -d` use it to find the running engine. See [Config File](/reference/config).

## init

```sh
souzu init
```

It asks:

1. The folder for the config and the data. The default is `SOUZU_DATA_DIR`, or `~/.souzu`.
2. Only when that folder already has a config: **Cancel**, **Rewrite the config** (the data stays), or **Clear this folder and start over**. Clearing deletes the items, Runs, board settings and clones in the folder, but keeps `.env` and `secret.key`. It does not touch a store that lives elsewhere. Stop a running engine on that folder first.
3. Sign-in: `none`, or `auth-builtin`, which keeps accounts in Souzu.
4. The port. The default is 8787.
5. The agent for the default rules: `claude` or `codex`.

It then writes `souzu.config.jsonc` with `server.host` set to `127.0.0.1` and the port you chose, plus `auth` when you picked sign-in. It also saves the default flow, split and execute on the agent you picked. The engine starts paused, so you press **Resume** on the board before it touches any card.

If you pick a folder that the other commands would not find by themselves, `init` ends by printing an `export SOUZU_DATA_DIR=...` line to add to your shell profile.

Pressing Ctrl+C at any question ends `init` without writing anything.

## start

```sh
souzu start [--config <file>] [-d] [--host] [--import <file>]
```

Starts the engine and serves the board. In the foreground, Ctrl+C (SIGINT) or SIGTERM stops it cleanly. When it is up, it prints the data folder, each board with its tracker and rules, the store, the auth plugin, and the board address.

With `-d` it starts the same engine in a background process and returns once it is up. Its output goes to `souzu.log` in the data folder. It waits up to 60 seconds, and it prints what the process said if it exits before then. If an engine is already running on the instance, it refuses and tells you to run `souzu stop` first.

`--host` makes the server listen on `0.0.0.0` and sets `server.allowInsecure` to true. That skips the check that requires sign-in and an https `publicUrl` when the server listens beyond loopback, so use it on a network you trust. Open the board at `http://localhost:<port>` on the same machine, or at the machine's IP from another one.

`--import <file>` takes in a settings export on the first start. It only happens while the instance is fresh, meaning nothing has been saved on the board yet apart from the default flow. Otherwise `start` prints `skipped importing <file>` and carries on. A secret in the export written as `${VAR}` is read from the environment during the import. The path is read from the folder you run the command in. `SOUZU_IMPORT` does the same thing, and `--import` wins when both are set.

If the port is taken, `start` says so. When the other process is a Souzu on the same data folder, the message names its pid.

## stop

```sh
souzu stop [--config <file>]
```

Sends SIGTERM to the engine of this instance and waits up to 10 seconds. If it is still there, it sends SIGKILL. It works on a foreground engine too, because every engine writes `souzu.pid` in the data folder. It exits with 0, also when nothing was running.

## status

```sh
souzu status [--config <file>]
```

Prints whether an engine is running on the instance. While it runs, the line also has its pid and the log file path. The exit code is 0 while it runs and 3 when it does not.

## doctor

```sh
souzu doctor [--config <file>]
```

Runs every check and lists all the findings. The exit code is 1 when any of them is an error, and 0 otherwise. Warnings do not change it. See [doctor Checks](/reference/doctor) for each check.

## pause and resume

```sh
souzu pause [--config <file>] [--kill]
souzu resume [--config <file>]
```

Both write the pause flag in the store. No engine has to be reachable, and a running engine reads the flag at its next round. While it is paused, no new Run starts.

By default, Runs working right now finish on their own. With `--kill`, each one is stopped at once and its card stays where it is, then carries on after `resume`. The command prints how many Runs it stopped and which.

## plugin add

```sh
souzu plugin add <package> [--config <file>]
```

Runs `npm install --save-exact <package>` in the folder of the config file. Without `--config`, that is the folder named by `SOUZU_DATA_DIR`, or `~/.souzu`. The file does not have to exist yet. The command creates the folder and a `package.json` in it when there is none. Souzu looks for plugins in that folder first, so each instance can have its own.

For an official `@souzu/*` plugin, the command installs the same version as your CLI. A package name is required, otherwise the command prints its usage line.

It needs `npm` on your PATH. The board's Store and Tracker pages show the exact command for each official plugin that is not installed yet.

## Environment variables

| Variable           | What it does                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `SOUZU_DATA_DIR`   | The folder of the config file and the data. Overrides `dataDir` in the config file. Default: `~/.souzu`.                                        |
| `SOUZU_HOST`       | Overrides `server.host`.                                                                                                                        |
| `SOUZU_PORT`       | Overrides `server.port`.                                                                                                                        |
| `SOUZU_PUBLIC_URL` | Overrides `server.publicUrl`.                                                                                                                   |
| `SOUZU_SECRET_KEY` | The key that seals secrets saved on the board. Without it, Souzu makes a key at the first save and keeps it in `secret.key` in the data folder. |
| `SOUZU_IMPORT`     | The settings export `start` takes in. Same as `--import`.                                                                                       |

An empty value counts as not set. Variables already in the environment win over the same name in the `.env` next to the config file. See [Config File](/reference/config).

Set `SOUZU_SECRET_KEY` to the same value every time. A secret saved with one key cannot be opened with another, and Souzu then tells you to put the key back or enter the secret again.
