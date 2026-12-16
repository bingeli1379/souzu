# Plugins

Souzu reaches everything outside itself through plugins: where the cards live, where its own state is kept, which AI runs the work. This page covers what a plugin is, the five jobs it can do, and how the engine finds and loads one.

## A plugin is an npm package

A plugin is a normal npm package. The engine loads it with `import()` into its own process, so there's no separate service to deploy and no protocol to learn. The flip side is that there's no sandbox either. A plugin runs with the same permissions as the engine, so install only plugins you trust. [Security](/guide/advanced/security) goes into it.

Built-in and third-party plugins load the same way. SQLite, Jira Cloud, Claude Code and Codex are packages too, and nothing they use is hidden from you. A plugin may only use what `@souzu/core` exports. It doesn't import the server or any other plugin. That export includes `definePlugin`, the types a plugin has to implement (`TrackerPort`, `StorePort`, `RunnerPort`, `AuthPort`, `SourcePort`), and the error classes the engine recognizes.

## Five roles

| Role      | What it does                                                                                                  | Examples                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `tracker` | Holds the cards, their tasks, comments and attachments.                                                       | `@souzu/sqlite`, `@souzu/jira-cloud`, `@souzu/postgres`, `@souzu/mysql`, `@souzu/mssql`, `@souzu/mongodb` |
| `store`   | Holds Souzu's own state: Runs, the pause flag, settings, accounts, sessions and API tokens.                   | `@souzu/sqlite`, `@souzu/postgres`, `@souzu/mysql`, `@souzu/mssql`, `@souzu/mongodb`                      |
| `runner`  | Starts an AI CLI for one Run and ends it when asked.                                                          | `@souzu/claude-cli`, `@souzu/codex-cli`, `@souzu/fake-runner`                                             |
| `auth`    | Answers who is signing in. It doesn't decide what they may do. That lives in the store.                       | `@souzu/auth-builtin`, `@souzu/auth-http`                                                                 |
| `source`  | Brings in issues from somewhere else and closes them when Souzu is done. The cards stay on the local tracker. | `@souzu/github`, `@souzu/gitlab`                                                                          |

One package can offer several roles. `@souzu/sqlite` is a tracker and a store, and so is `@souzu/postgres`. [Trackers](/guide/trackers/database) and [Store](/guide/advanced/stores) show them from the user's side.

## What a plugin exports

The package's default export is whatever `definePlugin` returns. Each role is a factory function the engine calls to create an instance. A plugin only writes the keys for the roles it provides:

```ts
import { definePlugin } from '@souzu/core'

export default definePlugin({
  name: 'souzu-plugin-memory',
  apiVersion: 1,
  tracker: (ctx, options) => {
    // return a TrackerPort
  },
})
```

`apiVersion` has to equal the version the engine expects, which is `1` today. If it doesn't, the engine refuses to load the plugin.

Every factory gets two arguments. `ctx` is what the engine injects:

- `clock`, the only source of the current time. A plugin never calls `Date.now()` itself.
- `configDir`, the folder the config file is in. Relative paths in `options` resolve against it.
- `dataDir`, an absolute path where the plugin keeps its files. A tracker or source gets the folder of the board it serves.
- `board`, the id of that board, when there is one.
- `statuses`, the two-way map between Souzu's status names and the tracker's own keys.
- `gitAccess`, optional. For a URL that falls under a repository with an SSH key, it returns the URL and the `ssh` command that offers that key.

The `auth` factory also gets `store` on its `ctx`, because `@souzu/auth-builtin` keeps its accounts there.

`options` is whatever was configured for the plugin, handed over as is. In the config file, `${VAR}` is already expanded to the environment variable. For a tracker or a runner, the values come from what was saved on the board, with secrets already decrypted. The engine doesn't validate them, so the factory should. If something's wrong, throw an `Error` whose message names the field, like `options.refPrefix must be ...`. The engine adds the plugin's name in front and refuses to start.

## Where you name a plugin

| Role      | Where                                                          |
| --------- | -------------------------------------------------------------- |
| `tracker` | The Tracker page. Pick an official one, or **Another plugin**. |
| `source`  | The Tracker page too. You pick it where you'd pick a tracker.  |
| `store`   | The Store page, or `store` in the config file.                 |
| `runner`  | The Agents page. Each agent names its own plugin.              |
| `auth`    | `auth` in the config file.                                     |

Whichever way, you give a package name. In the config file it looks like this:

```jsonc
"auth": {
  "plugin": "@souzu/auth-http",
  "options": { "url": "https://sso.example.com/verify" }
}
```

**Another plugin** takes an npm package name or the path to a built plugin folder. `~` stands for your home folder, and a relative path starts from the config's folder, so you can try a plugin before it's on npm.

The engine looks for the package the way a project looks for its own dependencies: first from the config's folder, then from where the engine itself is installed. That's why the built-in ones, which come with the CLI, are found without any setup.

Install a plugin next to the config with:

```sh
souzu plugin add souzu-plugin-memory
```

It runs `npm install --save-exact` in the config's folder and creates a `package.json` there if there isn't one. Without `--config`, that folder is the one named by `SOUZU_DATA_DIR`, or `~/.souzu`. For an instance started with `--config`, pass the same flag so the plugin lands beside that config:

```sh
souzu plugin add souzu-plugin-memory --config ./souzu.config.jsonc
```

For an official `@souzu/` plugin, the command pins the same version as the Souzu you're running.

## When a plugin fails to load

The engine refuses to start and says which plugin and which step went wrong:

| Step            | Typical cause                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `resolve`       | The package isn't installed where the engine looks.                                                                                                    |
| `import`        | The package is there but throws when loaded, or it isn't built JavaScript.                                                                             |
| `check export`  | The default export isn't a `definePlugin(...)` result, its `apiVersion` differs from the engine's, or it doesn't provide the role the config asks for. |
| `create <role>` | The factory threw, usually because `options` failed its own check.                                                                                     |

The engine doesn't skip a broken plugin and carry on. Without its tracker, store or runner it has nothing to do, and skipping would only make it look like it's running.

[`souzu doctor`](/reference/doctor) loads the store, the tracker, the runner of each agent a rule uses and the auth plugin, and lists every failure in one go, so run it before `start` when you've added a plugin.

## Next

- [Write a Tracker Plugin](/extend/tracker-plugin) walks through a full example.
- [Other Plugin Roles](/extend/other-roles) covers store, runner, auth and source.
- [Run the Contract Tests](/extend/contract-tests) and [Publish a Plugin](/extend/publishing) cover testing and shipping.
