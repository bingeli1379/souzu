# Other Roles

Besides tracking cards, a plugin can take four other roles: store, runner, auth and source. For each one this page says what the plugin has to provide and points to a built-in plugin worth reading. The tracker role is covered in detail in [Write a Tracker Plugin](/extend/tracker-plugin).

Every role is a factory in the plugin's `definePlugin` call, and every factory gets `(ctx, options)` as described in [What Is a Plugin](/extend/plugins). The type definitions in `@souzu/core` carry the full contract, with a comment on every method.

## Store

A store plugin keeps Souzu's own state. The engine opens it once at startup, before the tracker, since the tracker's settings live in it.

```ts
export default definePlugin({
  name: 'souzu-plugin-mystore',
  apiVersion: 1,
  store: async (ctx, options) => {
    // open the database, run your migrations, return a StorePort
  },
})
```

The plugin owns everything about where and how the data lives. The engine writes no SQL and runs no migrations for you. `@souzu/sqlite` opens `<dataDir>/store.db`. `@souzu/postgres` connects to `options.url` and creates its tables in the schema it lands in.

`StorePort` is long, but it falls into a few groups:

| Group            | Methods                                                                                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runs             | `createRun`, `getRun`, `renewLease`, `touch`, `recordSession`, `recordProcess`, `recordDenials`, `report`, `bumpProduced`, `finishRun`, `requestCancel`, `liveRuns`, `runsFor`, `latestRunsEndedIn` |
| Pause flag       | `isPaused`, `setPaused`                                                                                                                                                                             |
| Settings         | `latestSettings`, `saveSettings`, `settingsHistory`                                                                                                                                                 |
| Shared statuses  | `unitStatuses`, `setUnitStatus`                                                                                                                                                                     |
| Source links     | `sourceLinks`, `saveSourceLink`                                                                                                                                                                     |
| Accounts         | `createAccount`, `getAccount`, `findAccount`, `findAccountByExternalId`, `listAccounts`, `updateAccount`, `passwordHash`, `setPasswordHash`, `deleteAccount`                                        |
| Sessions, tokens | `createSession`, `getSession`, `deleteSession`, `createApiToken`, `apiTokenByHash`, `apiTokensOf`, `deleteApiToken`                                                                                 |

Some rules that are easy to miss:

- The store stamps every time from `ctx.clock`.
- At most one live Run per target. `createRun` throws `RunConflict` when the target already has one.
- A new store starts paused. `isPaused` is true until someone resumes the engine, and the flag survives a restart.
- `saveSettings` is a compare-and-set on the version `latestSettings` gave. It throws `SettingsConflict` when another save came in between. Each settings document counts its versions up from 1.
- `setUnitStatus` is a compare-and-set too. It returns `false` and writes nothing when the stored entry isn't the one expected.
- Sessions and API tokens are kept by their hash. The token itself is never stored.
- `report` keeps the first report of a Run. A second one, or one after the Run is over, throws `InvalidInput`.
- `createAccount` throws `InvalidInput` when the user id, username or external id is taken. `getRun` and `updateAccount` throw `NotFound` for an unknown id.

`StorePort` has no `close()`. A store can keep its connection open for as long as the process runs.

A store plugin can describe the form on the Store page with `forms.store`. The fields work as described for the tracker form. This is the Postgres one, trimmed:

```ts
forms: {
  store: {
    fields: [
      {
        key: 'url',
        label: 'Connection string',
        type: 'secret',
        required: true,
        placeholder: 'postgres://user:password@host:5432/souzu',
      },
      {
        key: 'schema',
        label: 'Schema',
        type: 'text',
        placeholder: 'souzu',
        description: 'Optional: souzu when left blank, made if missing.',
      },
    ],
  },
},
```

A store plugin can also provide a tracker, as `@souzu/sqlite` and `@souzu/postgres` do. That's how a person gets both from one choice. A tracker that borrows the store's database should put its tables beside the store's under a name of its own, using `ctx.board` so two boards never share tables.

For the contract, see [Run the Contract Tests](/extend/contract-tests). `@souzu/sqlite` is a real store to read alongside it.

## Runner

A runner plugin starts an AI CLI for one Run. The engine calls your factory once for each agent on the Agents page, and again when that agent is saved. `options` are the values of that agent's form.

```ts
runner: (ctx, options) => ({
  start(spec) {
    // spawn the CLI, return a RunHandle
  },
}),
```

`start(spec)` has to return a `RunHandle` right away: `exit`, a promise that settles with `{ code, signal }` when the CLI is over, and `terminate(signal)`. The `spec` it gets:

| Field             | What it's for                                                                                                                             |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `runId`, `target` | Which Run this is and which item or task it works on.                                                                                     |
| `workspace`       | The item's working folder, already created. The CLI runs with it as its working directory.                                                |
| `repos`           | Where Souzu keeps its git clones, when it keeps any. The agent adds worktrees from there, so it has to be able to write to it.            |
| `mcp`             | The URL and token of the engine's MCP endpoint for this Run. The token reaches only this Run's item, and stops working when the Run ends. |
| `prompt`          | The rule's prompt, with its variables filled in.                                                                                          |
| `model`, `effort` | The rule's model and effort, when it sets them. Use them over the agent's own options.                                                    |
| `resume`          | A session of this agent on this item to pick up again.                                                                                    |
| `logPath`         | Where to write what the agent prints. The folder exists.                                                                                  |
| `onActivity()`    | Call it whenever the agent prints something. It tells the engine the Run isn't stuck.                                                     |
| `onSession(id)`   | Call it with the session this Run ended up in, so a later Run can resume it.                                                              |
| `onSpawn(pid)`    | Call it each time the CLI starts as its own process group, led by `pid`.                                                                  |

The agent talks back to the engine through that MCP endpoint. `@souzu/fake-runner` is the smallest real runner and shows it: it connects over HTTP with `Authorization: Bearer <token>`, and calls the engine's tools from there. The CLI you wrap needs to be given that URL and token.

What the contract expects of you:

- Start the CLI as its own process group, so `terminate` reaches everything it launched. The engine sends `SIGTERM` first, then `SIGKILL` if the Run still hasn't ended when `hardGraceSeconds` runs out.
- When `resume` names a session the CLI can't find, start a new session instead of failing. Report the one you ended up in with `onSession`.
- Resolve `exit` with `{ code, signal }` of the CLI. When the CLI isn't installed, resolve it with `code: null` and `signal: null`, which the engine records as not started.
- Add `denials` to the exit when the CLI refused the agent something, or `stoppedFor` when the runner ended the agent itself. Both are fields of `RunExit`. Read `@souzu/claude-cli` for how they're used.

Optional methods:

| Method                         | Add it when                                                                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doctor()`                     | There's something to check before a Run: the CLI is installed, what the agent needs is there. Returns findings with `level`, `message` and an optional `fix`, a command for the person to run. |
| `plugins()`, `updatePlugins()` | The runner fetches things from git, so the Agents page can show what each is on and fetch again.                                                                                               |
| `connections()`                | You can report how each MCP server stood at the last `doctor`.                                                                                                                                 |
| `skills()`                     | The agent has skills a rule's prompt can call, and the Workflow page should complete them.                                                                                                     |

`forms.runner` describes the form on the Agents page, with the same fields as the tracker form. `@souzu/codex-cli` is a compact example. It starts the form with `defaults`, uses `showWhen` to show an API key only when the sign-in is an API key, and also has `permissions`, `boolean` and `textarea` fields. This is the form trimmed to the sign-in:

```ts
forms: {
  runner: {
    defaults: { permissions: 'allowlist', auth: 'inherit-login' },
    fields: [
      {
        key: 'auth',
        label: 'Sign-in',
        type: 'select',
        required: true,
        choices: [
          { value: 'inherit-login', label: "This machine's codex login" },
          { value: 'api-key', label: 'An OpenAI API key' },
        ],
      },
      {
        key: 'env.CODEX_API_KEY',
        label: 'API key',
        type: 'secret',
        showWhen: { key: 'auth', value: 'api-key' },
      },
    ],
  },
},
```

A form field keyed `model` or `effort` can also be set per rule. The Workflow page shows it on every rule that picks this agent, with the field's own choices or what `choices(options)` returns for the rule's model, and the rule's value comes in `spec.model` or `spec.effort`. Mark the field `custom: true` when a value that isn't listed should still be accepted.

A runner's form can use two more things. `allow(call)` says how "allow always", pressed on a call the agent was asked about, gets written into the options: it returns the list field and the entry to add, like `allowedTools` and `Bash(git push)` for Claude. Without it, a call can only be allowed once. `expand(key, value, ctx)` is for a `list` field whose row holds a whole group, like a Claude marketplace. It returns the choices the person can tick to replace that row, or `undefined` for an ordinary row.

## Auth

An auth plugin answers one question: who is this? What that person may do is kept in the store by Souzu itself.

```ts
auth: (ctx, options) => ({
  async login({ username, password }) {
    // return { userId, displayName }, or undefined when the credentials are wrong
  },
}),
```

`login` gets the username and password typed on the sign-in page. It returns an `Identity`, `{ userId, displayName }`, or `undefined` when the credentials are wrong. Don't say which half was wrong. Throw an `Error` instead when the system you ask is broken, so an outage doesn't look like a wrong password. `@souzu/auth-http` does this: a 4xx from the sign-in service means no, anything else but 200 is an error.

The factory's `ctx` also has `store`. `@souzu/auth-builtin` uses it to keep accounts and password hashes.

A plugin that keeps the passwords itself can add `accounts`, with `create` and `setPassword`. When it's there, the board offers to create accounts and set passwords. A plugin that only checks with something else leaves it out.

There's no `forms.auth`. An auth plugin is named in the config file's `auth` block, next to the session length:

```jsonc
"auth": {
  "plugin": "souzu-plugin-myauth",
  "options": { },
  "session": { "ttl": "7d" }
}
```

There's no contract test for auth yet. Write your own tests against `login`.

## Source

A source plugin brings issues in from somewhere else, such as GitHub or GitLab. The cards themselves live on the local tracker. An issue comes in when it's open and leaves when Souzu is done with it, and the link between an issue and its card is kept in the store.

```ts
source: (ctx, options) => ({
  async list() { /* every open issue */ },
  async get(key) { /* the issue and its comments, or undefined */ },
  async comment(key, body) {},
  async close(key) {},
  async reopen(key) {},
}),
```

Each issue is a `SourceIssue`: `key`, `name`, `url`, `title`, `body`, `closed` and `assignees`.

- `key` has to be unique across every repo or project the source could ever point at, like the issue's web URL. A link kept from another repo must never match one of this repo's issues.
- `name` is what people call it, like `#12`.
- `formerKeys` lists other keys the same issue had, for a service whose issue URLs changed. A card kept under one of them stays that issue's card.
- `assignees` are ids that `people()` lists, when the source has that method.

`list()` returns every open issue. It may trail writes by a few seconds, so callers check a change it suggests with `get`. `get(key)` reads the issue itself, never behind, and returns `undefined` when it's gone: deleted, moved away, or out of the token's reach. It returns the comments as well, as `{ issue, comments }`, each comment with `author`, `createdAt` and `body`.

Some members are optional:

- `assignee`: whose issues the agents work on. Unset means everyone's.
- `place`: where the issues live, as one text per repo or project no matter how the address was typed, such as `github.com/acme/web`. Souzu refuses a second board on the same place. Without it, two boards on one repo each keep adding a new card for every issue.
- `people()`: who an issue can be assigned to, for the board's filter and the assignee picker.
- `assign(key, assignees)`: assigns the issue to exactly these ids, and returns who the source took.
- `retitle(key, title)`: renames the issue when its card is renamed.
- `setDueDate(key, day)`: when issues have a due date. Give each issue its `dueDate` too.

A source has no board of its own, so its form is `forms.source`, and it's drawn on the Tracker page where a tracker would be picked. `@souzu/github` is a short real one. It has a required `repo` and `token`, and an `assignee` select that's filled by `choices` and marked `narrows`:

```ts
forms: {
  source: {
    fields: [
      { key: 'repo', label: 'Repo', type: 'text', required: true, placeholder: 'owner/name' },
      { key: 'token', label: 'Token', type: 'secret', required: true },
      {
        key: 'assignee',
        label: 'Assignee',
        type: 'select',
        narrows: true,
        placeholder: 'Everyone',
      },
    ],
    async choices(options) {
      // look up who can be assigned, return { assignee: [{ value, label }] }
    },
  },
},
```
