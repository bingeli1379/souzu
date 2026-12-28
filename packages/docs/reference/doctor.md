# doctor

`souzu doctor` runs every check and lists all the findings, instead of stopping at the first one. `souzu start` runs the same checks, so what `doctor` reports is what start-up would hit.

```sh
souzu doctor [--config <file>]
```

## Reading the output

Each finding is one line:

```
error: tracker @souzu/jira-cloud on Main: ...
warning: agent claude-main: ...
```

The level comes first, then who the finding is about, then the message. The last line is the summary, `doctor: <n> errors, <m> warnings`.

| Level     | Meaning                                | Exit code                    |
| --------- | -------------------------------------- | ---------------------------- |
| `error`   | Something is broken.                   | 1 when there is at least one |
| `warning` | Something will not work as you expect. | no effect                    |

At start-up the same findings have different effects. An error in the config, the store, the saved settings or the auth plugin, or another engine on the same project, stops `start`. Tracker findings are printed and `start` carries on. An agent with an error is not used: its rules start nothing until it passes a check.

Where a finding names a board (`... on Main`), the check ran against that board's tracker and flow. Each board is checked on its own.

## The order of the checks

1. The config file.
2. The store.
3. The saved settings: agents, repositories, boards, trackers, the poll interval, and each board's flow.
4. For each board: the tracker, whether another engine is running on it, the flow against the tracker, and on Jira what the roadmap writes.
5. The agents that a rule uses.
6. The auth plugin, when `auth` is set.

If step 1, 2 or 3 fails, `doctor` reports that and stops there, because the later checks need what failed. Steps 4 to 6 report everything they find.

`doctor` does not write a `secret.key`. It only reads one.

## Config file

Reported as `config`. The message names the key, and the file is described in [Config File](/reference/config).

| Message                                                                                         | What to do                                                                                                           |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `config file not found: <path>`                                                                 | The path you gave to `--config` does not exist. Fix the path.                                                        |
| `config <key>: not a field of the config file (...)`                                            | A key is misspelled or does not belong in the file. The message lists the allowed top-level keys.                    |
| `config <key>: environment variable <NAME> is not set`                                          | A `${NAME}` in the file has no value. Set the variable, or put it in the `.env` next to the config file.             |
| `config server.host must be a string`                                                           | `server.host` is empty or not text.                                                                                  |
| `config server.port must be a port number`                                                      | `server.port` is not an integer from 1 to 65535.                                                                     |
| `SOUZU_PORT must be a port number`                                                              | The `SOUZU_PORT` variable is not a port number.                                                                      |
| `config server.publicUrl must be a URL`                                                         | `server.publicUrl` is not a valid URL.                                                                               |
| `config auth.plugin must be a package name or a folder`                                         | `auth` has no `plugin`, or it is not text. The same message exists for `store.plugin`.                               |
| `config auth.session.ttl must be a length such as 30m, 24h, 7d, or "never"`                     | Use a whole number with `m`, `h` or `d`, or `"never"`.                                                               |
| `config server.host is <host> with no auth: ...`                                                | The server listens beyond localhost and nobody signs in. Set `auth`, or set `server.allowInsecure` to `true`.        |
| `config server.publicUrl must be the https address people open when server.host is <host>, ...` | Set `server.publicUrl` to the https address of the proxy in front of Souzu, or set `server.allowInsecure` to `true`. |

A file that is not valid JSON (comments and trailing commas are fine) fails with the parser's own message.

## Store

Reported as `store <plugin>`, with `(picked on the Store page)` added when the board chose it. The store could not be opened. The message starts with `plugin "<name>":` and one of these steps:

| Step           | What it means                                                                                                                                                         |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resolve`      | The package is not installed where Souzu looks: the folder of the config file, then where Souzu is installed. Run `souzu plugin add <package>`.                       |
| `import`       | The package is there but fails to load. The rest of the message is the error.                                                                                         |
| `check export` | The package is not a Souzu plugin, its `apiVersion` differs from the one this Souzu expects, or it does not provide a store. Install a version that matches your CLI. |

After that comes the plugin's own error, for example a connection that is refused or a wrong password.

## Settings

Reported as `settings`. The saved settings in the store could not be read, or a saved plugin option is invalid. The message says which. A saved secret that does not open is the usual cause:

| Message                                                                                                            | What to do                                                                                               |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `a saved secret cannot be opened: the key in secret.key or SOUZU_SECRET_KEY is not the one it was saved with. ...` | Put the original key back in `secret.key` or `SOUZU_SECRET_KEY`, or enter the secret again on the board. |

## Tracker

Reported as `tracker <plugin> on <board>`.

| Message                                                               | Level   | What to do                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The plugin's own error, such as a bad token or an unreachable host    | error   | The tracker could not be opened. Check its settings on the board.                                                                                                                                                                           |
| `no agent starts yet: <status>, ... have no status in the tracker...` | warning | The flow uses statuses the tracker does not have. Cards still show, so you can leave this if you only follow them. To let agents work, match them on the Workflow page. On trackers that can create statuses, you can push them from there. |

Jira adds more checks when the flow's rules use transitions:

| Message                                                                       | Level   | What to do                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no workflow for <kind> issue type <ids>`                                     | error   | The Jira project has no workflow for that issue type.                                                                                                                                                               |
| `Jira does not let a <kind> go from <from> to <to>, which a rule does: ...`   | error   | A rule moves a card between two statuses and the Jira workflow does not allow it, so the card would get stuck after the agent's work. Add the transition in Jira, or change the rule.                               |
| `agents leave <type> cards alone: ...`                                        | warning | The workflow of this issue type lacks a status a rule uses, so agents skip its cards. Add the status in Jira, or take the type off **Issue types for items**. If agents never work on this type, you can ignore it. |
| `cards in <kind> status <status> do not show on the Jira board "<name>", ...` | warning | No column on the Jira board holds that status, so the cards are invisible there. Agents still work on them. If people follow that Jira board, add it to a column.                                                   |
| `the Jira board "<name>" has its columns in another order than here ...`      | warning | The first Jira board's columns are in a different order than the flow's stations. Nothing stops working. The Workflow page can push the order.                                                                      |
| `the Jira account cannot manage sprints in <project>: ...`                    | warning | The board has sprints but the account lacks Jira's Manage sprints permission. Cards still run; creating, starting and completing sprints from Souzu fails. Grant the permission in Jira.                            |

The GitHub, GitLab and SQLite trackers have no checks beyond opening and the unmatched statuses.

## Roadmap

Reported as `roadmap on <plugin> on <board>`, only on Jira, and only by `souzu doctor`: starting Souzu skips it, since the engine runs without the roadmap.

| Message                                                                              | Level   | What to do                                                                                                                                            |
| ------------------------------------------------------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `the epic's screen in <project> has no <field> (<id>): ...`                          | warning | The roadmap writes an epic's Start date, Due date and labels. Add the field to the epic's screen in Jira, or that part of the roadmap stays in Souzu. |
| `this Jira site has no Start date field: ...`                                        | warning | Only the Due date is written.                                                                                                                         |
| `project <project> has no epic issue type for the roadmap to plan`                   | warning | The project has no epics, so the roadmap has no rows.                                                                                                 |
| `souzu's Jira account needs Administer projects on <project> to make components ...` | error   | The roadmap settings keep categories as components. Grant the permission in Jira, or keep them as labels.                                             |

## Engine

Reported as `engine on <board>`.

| Message                                                                                  | What to do                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `another engine runs the rules on this project: <id>, seen <n>s ago. Stop it first; ...` | Another Souzu is polling the same project. Two engines would pick up the same card, so stop one of them. An engine counts as live while its last sign of life is newer than three poll intervals. If it crashed, wait that long. |

## Agents

Reported as `agent <name>`. Only agents that a rule uses are checked.

| Message                                                                                                  | Level   | What to do                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<command> does not run: ...`                                                                            | error   | The CLI is missing or its `--version` fails. Install Claude Code with `curl -fsSL https://claude.ai/install.sh \| bash`, or Codex with `npm install -g @openai/codex`. If you set a custom `command`, check that path. |
| `allowedTools is empty: the agent can call the souzu tools and nothing else, so it cannot change a file` | warning | A Claude agent with `permissions` set to `allowlist` has no allowed tools. Add the tools it needs on the Agents page.                                                                                                  |
| `plugins: <source> could not be fetched (...); running on <commit>`                                      | warning | A plugin source could not be fetched, so the agent runs on the last commit it had.                                                                                                                                     |
| `plugins: <source> did not load: ...`                                                                    | error   | Claude Code did not load that plugin folder. The message says why, for example that `.claude-plugin/plugin.json` is missing.                                                                                           |
| `plugins: <skill> did not load: its SKILL.md has to start with a name and a description`                 | error   | Add `name` and `description` to the top of that skill's `SKILL.md`.                                                                                                                                                    |
| `mcpServers: <name> needs a sign-in: ...`                                                                | error   | Give the MCP server a token in its headers or environment, or sign in once on this machine.                                                                                                                            |
| `mcpServers: <name> is <status>`                                                                         | error   | The MCP server did not connect. The status is what Claude Code reported, or `missing` when it did not list it.                                                                                                         |
| `<command> printed no init line within 60s`, or `<command> exited with <code> before its init line`      | error   | Claude Code did not get as far as listing its MCP servers and plugins. Run it by hand to see why.                                                                                                                      |

The first three rows are checked for every Claude agent (the first also for Codex agents). The rest only run when the agent has `mcpServers` or plugins, because they start Claude Code once to see what it loaded.

Errors in an agent's own options, such as `options.auth must be inherit-login, api-key or oauth-token` or `options.auth api-key needs options.env.ANTHROPIC_API_KEY`, are reported with the same `agent <name>` prefix.

## Auth

Reported as `auth <plugin>`. The auth plugin could not be loaded. The messages are the same `resolve`, `import` and `check export` steps as for the store.
