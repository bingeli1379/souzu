# Contract Tests

`@souzu/testkit` ships the tests every plugin has to pass. Built-in and third-party plugins run the same suites. This page shows how to wire them into your plugin and how the repo checks the example from outside its workspace.

## What's in the testkit

| Role      | Function                               | The setup you give it returns                          |
| --------- | -------------------------------------- | ------------------------------------------------------ |
| `tracker` | `describeTrackerContract(name, setup)` | `{ tracker, tieRanks?, teardown? }`                    |
| `store`   | `describeStoreContract(name, setup)`   | `{ store, teardown? }`, and `setup` receives a `Clock` |
| `runner`  | `describeRunnerContract(name, setup)`  | `{ runner(behavior), missing() }`                      |
| `source`  | `describeSourceContract(name, setup)`  | `{ source, open, closeElsewhere, teardown? }`          |

There's no contract for `auth`. Test its `login` yourself.

Install the testkit and `vitest` as dev dependencies. The testkit takes `vitest` as a peer dependency and registers its tests with `describe` and `it` from it.

```sh
npm install --save-dev --save-exact @souzu/testkit vitest
```

Put the exact version of `@souzu/core` in `devDependencies` too, the same one the testkit depends on. [Publish a Plugin](/extend/publishing) covers versions.

## Tracker

The tracker contract needs a `PluginContext` whose status map knows these statuses: for items `refining`, `ready-to-split` and `in-progress`, and for tasks `to-do`, `in-progress` and `manual`. `@souzu/core` exports what you need to build one from the default flow. This is the example's whole contract test:

```ts
import {
  createStatusMap,
  DEFAULT_WORKFLOW,
  TASK_STATUS_DISPLAY,
  type PluginContext,
} from '@souzu/core'
import { describeTrackerContract } from '@souzu/testkit'
import { expect, it } from 'vitest'
import plugin from './index.js'

// The status keys the contract needs, mapped the way a config's `statuses` would.
const ctx: PluginContext = {
  clock: { now: () => new Date() },
  configDir: '',
  dataDir: '',
  statuses: createStatusMap({
    item: Object.fromEntries(DEFAULT_WORKFLOW.statuses.map((s) => [s.id, s.name])),
    task: TASK_STATUS_DISPLAY,
  }),
}

describeTrackerContract('memory', async () => ({ tracker: await plugin.tracker!(ctx, {}) }))

it('refuses a ref prefix that is not upper-case', () => {
  expect(() => plugin.tracker!(ctx, { refPrefix: 'mem' })).toThrow('options.refPrefix')
})
```

The fixture builds an instance by calling your own factory, so the contract exercises the same code path as the engine. `teardown`, if you return one, runs after the suite. A tracker that talks to a real service uses it to clean up. A tracker that keeps its own order can also return `tieRanks(first, second)`, which gives the second item the first one's rank. Without it, the test for two items on the same rank checks nothing.

The second test is the plugin's own: `options` validation isn't part of the contract.

A few things about how the contract behaves:

- It looks only at what it created itself. The tracker may already hold other items.
- `list` may trail a write by a few seconds, and the contract waits for it for up to 10 seconds. `get`, `children` and `dependencies` must see a write at once, and the contract doesn't wait for them.
- It checks `assign` with `people`, and `readHeartbeats` with `writeHeartbeat`, only when your tracker has them. A tracker without them skips those two tests.
- Each test has 30 seconds, because a remote tracker takes several round trips per test.

## Store

`setup` is called before every test, and has to return an empty store that stamps times from the `Clock` it is given. The contract moves that clock itself to test leases and timestamps. This is SQLite's:

```ts
import { describeStoreContract } from '@souzu/testkit'

describeStoreContract('sqlite', async (clock) => {
  const db = openDatabase(':memory:')
  migrate(db, STORE_MIGRATIONS)
  return { store: createSqliteStore(db, clock) }
})
```

`openDatabase`, `migrate` and the rest are SQLite's own helpers. Return `teardown` when the store needs to drop what it made, as the Postgres store does with the schema it creates for each test.

## Runner

A runner contract needs a stand-in for the AI CLI, because the contract can't run the real one. Your fixture provides it. The contract asks for a runner whose CLI does one of three things:

| `behavior`   | What the stand-in CLI does                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `succeed`    | Prints what a finished agent prints, and exits 0.                                                    |
| `hang`       | Starts a child process of its own and waits until it's ended.                                        |
| `no-session` | Refuses to resume any session, as a CLI does for one it never kept, and succeeds when started fresh. |

`missing()` returns a runner whose CLI isn't installed. The contract then checks that:

- A successful run exits with the CLI's code, leaves something in the log, reports activity and reports a session.
- When the session to resume is gone, the runner starts a new one and reports that one.
- `terminate('SIGTERM')` ends a hanging run.
- A missing CLI ends with `code: null`, which the engine records as not started.

What you pass the CLI, such as flags, the prompt and the MCP endpoint, isn't in the contract. Test that next to your runner. The `claude-cli` and `codex-cli` packages show both halves in their `src/index.test.ts`.

## Source

A source contract needs a fixture that can act like a person on the other side. Besides the `source`, it gives the contract two functions:

- `open(title, body, comments?)` opens an issue the way someone would, with comments after it in order, and returns its key.
- `closeElsewhere(key)` closes an issue behind Souzu's back.

The source's options must take every open issue, so leave `assignee` unset. The place may already hold other issues. `list` assertions wait up to 20 seconds for the list to catch up, and the suite closes the issues it opened when it's done.

## Run them

They're plain `vitest` tests, so `vitest run` is all it takes. The example's `package.json` has:

```json
"scripts": {
  "typecheck": "tsc --noEmit",
  "test": "vitest run"
}
```

## Check a plugin from outside the workspace

A plugin you publish is installed from npm, not from a workspace. The repo has a script, `scripts/verify-plugin-example.ts`, that checks the example the same way:

1. Builds every package, then packs `@souzu/core` and `@souzu/testkit` into tarballs.
2. Copies `examples/tracker-memory` to a temporary folder outside the workspace.
3. Points the copy's `@souzu/core` and `@souzu/testkit` at the tarballs. It also adds an `overrides` entry for `@souzu/core`, because the testkit asks for core by version, and that version isn't on the registry yet.
4. Runs `npm install`, `npm run typecheck`, `npm test` and `npm run build`.
5. Imports the built `dist/index.js` and checks that it exports a plugin named `souzu-plugin-memory`, with `apiVersion` 1 and a `tracker`.

You run it from the repo root with `pnpm verify:plugin-example`. It needs the network, to install `vitest` and `typescript`, so CI doesn't run it. Run it after changing the public types in `@souzu/core`, the contracts in the testkit, or the example.

For your own plugin, you don't need the script. A fresh `npm install` followed by `npm test` and `npm run build` in a clean checkout shows the same things. Check that the built `dist/index.js` imports with Node alone, because that's what the engine does.
