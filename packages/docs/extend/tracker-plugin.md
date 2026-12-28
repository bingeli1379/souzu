# Tracker Plugins

Build a tracker plugin by walking through [`examples/tracker-memory`](https://github.com/bingeli1379/souzu/tree/main/examples/tracker-memory), a tracker that keeps its cards in memory. Copy that folder as your starting point. Read [What Is a Plugin](/extend/plugins) first if you haven't.

## Package shape

The example has six files:

```
tracker-memory/
├── package.json
├── tsconfig.json
├── tsconfig.build.json
└── src/
    ├── index.ts          the plugin's export and options check
    ├── tracker.ts        the TrackerPort itself
    └── tracker.test.ts   the contract test
```

`package.json` is where most of the rules show up:

```json
{
  "name": "souzu-plugin-memory",
  "type": "module",
  "files": ["dist"],
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc -p tsconfig.build.json",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "devDependencies": {
    "@souzu/core": "1.0.0-beta.7",
    "@souzu/testkit": "1.0.0-beta.7",
    "typescript": "7.0.2",
    "vitest": "5.1.0"
  },
  "peerDependencies": {
    "@souzu/core": "1.0.0-beta.7"
  }
}
```

The package is ESM, and the engine loads it with `import()`, so what you ship has to be JavaScript that Node can run as is. The example compiles with `tsc` and `module: NodeNext`, which is why its relative imports end in `.js`. A bundler works too.

`@souzu/core` is a peer dependency, with a second copy in `devDependencies` for your own build and tests. [Publish a Plugin](/extend/publishing) explains why. Use the exact version, as the example does.

## The export

`src/index.ts` is short:

```ts
import { definePlugin, type Plugin } from '@souzu/core'
import { createMemoryTracker } from './tracker.js'

const plugin: Plugin = definePlugin({
  name: 'souzu-plugin-memory',
  apiVersion: 1,
  tracker: (ctx, options) => {
    // The engine hands options over untouched: checking them is the plugin's job.
    const { refPrefix = 'MEM' } = (options ?? {}) as { refPrefix?: unknown }
    if (typeof refPrefix !== 'string' || !/^[A-Z][A-Z0-9]*$/.test(refPrefix))
      throw new Error('options.refPrefix must be upper-case letters and digits, e.g. "MEM"')
    return createMemoryTracker(ctx, refPrefix)
  },
})

export default plugin
```

The factory checks `options.refPrefix` and throws if it's wrong. A bad value then shows up at start as `plugin "souzu-plugin-memory": create tracker: options.refPrefix must be ...`. The factory may also be `async` and return a promise, which is what you want when it has to open a connection first.

## Statuses are logical names

A tracker never sees `Ready to Split` or any other display name. Everything that goes in and out of the port uses Souzu's logical status names, like `refining` or `to-do`. Each tracker also has its own keys for the same statuses: a name for SQLite, an id for Jira. The flow settings map one to the other, and `ctx.statuses` hands you that map:

- `ctx.statuses.toTracker(kind, status)` turns a logical status into your own key. Call it before you store anything. It throws if the flow has no mapping for that status.
- `ctx.statuses.fromTracker(kind, key)` goes back, and gives `undefined` for a key no status maps to.

`kind` is `'item'` for a card or `'task'` for a task under it. They have separate sets of statuses.

The example keeps the tracker's key in `statusKey` and builds every `WorkUnit` it returns through one helper:

```ts
const view = (s: Stored): WorkUnit => ({
  ...s.unit,
  status: ctx.statuses.fromTracker(s.unit.kind, s.statusKey) ?? s.statusKey,
  labels: [...s.unit.labels],
})
```

If a key has no logical name, it falls back to the key itself, so a card in a status Souzu doesn't know still shows up.

If the tracker has its own page for a card, set `url` to it. The card detail then shows a button that opens it in a new tab. Leave it out when the card only lives in Souzu.

The same goes for time. Get it from `ctx.clock.now()`, never from `Date.now()`.

## The tracker contract

`TrackerPort` is the interface to implement. Every call takes effect on its own. There's no transaction across calls. The types in `@souzu/core` carry the full comments, so keep them open next to the example. What follows is the shape.

### Reading

| Method                                              | What it does                                                                                                  |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `list(kind, statuses)`                              | Every unit of that kind in any of those statuses, in one call. Items come back in rank order, a new one last. |
| `get(ref)`                                          | One unit as it is now.                                                                                        |
| `children(item)`                                    | The item's tasks, oldest first.                                                                               |
| `dependencies(item)`                                | Which task waits for which, between the item's tasks.                                                         |
| `comments(target)`                                  | A unit's comments, oldest first.                                                                              |
| `attachments(target)`, `readAttachment(target, id)` | The attachments of a unit, and one attachment's bytes.                                                        |

`list` may trail writes by a few seconds. Jira, for one, serves it from a search index. Callers that just wrote use what the write returned. `get`, `children` and `dependencies` have no such slack. The engine reads them right after a write, so they have to see it at once.

### Writing

| Method                                                         | What it does                                                                                |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `createItem({ title, body, status })`                          | Makes a card and returns it.                                                                |
| `createTask(item, { title, body, status, origin, blockedBy })` | Makes a task under an item. `blockedBy` lists tasks of the same item it waits for.          |
| `transition(ref, expectedFrom, to)`                            | Moves a unit to another status, only if it is still in `expectedFrom`.                      |
| `updateItem(ref, expectedVersion, patch)`                      | Changes `title` or `body`. A field left out of `patch` isn't written.                       |
| `rank(ref, { before } or { after })`                           | Puts an item just before or after another one in the list.                                  |
| `addLabel`, `removeLabel`                                      | Adds or removes one label and leaves any others alone.                                      |
| `addComment`, `addAttachment`                                  | Adds a comment or an attachment to a unit.                                                  |
| `deleteComment`, `deleteAttachment`                            | Removes one of them.                                                                        |
| `deleteTask`, `deleteItem`                                     | Removes the unit with its comments and attachments. Deleting an item deletes its tasks too. |

Several of these are compare-and-set, and that's where the errors from `@souzu/core` come in:

| Throw            | When                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------- |
| `NotFound`       | The ref doesn't exist, or isn't the kind the method needs.                                   |
| `StatusConflict` | `transition` finds the unit somewhere other than `expectedFrom`. Pass the unit as it is now. |
| `EditConflict`   | `updateItem` was given a version that someone has since replaced. Pass the current unit.     |
| `InvalidInput`   | `createTask` gets a `blockedBy` ref that isn't a task of that item.                          |

`NotFound` takes a second argument. When the tracker does have the unit but it isn't Souzu's (another project, a type Souzu doesn't take), throw `new NotFound(message, { foreign: true })`. The engine then doesn't treat it as deleted and keeps its workspace folder, since the type may get changed back.

The example's `transition` shows the compare-and-set:

```ts
async transition(ref, expectedFrom, to) {
  const s = find(ref)
  if (view(s).status !== expectedFrom) throw new StatusConflict(expectedFrom, view(s))
  s.statusKey = ctx.statuses.toTracker(s.unit.kind, to)
  s.unit.version = String(nextVersion++)
  return view(s)
},
```

`version` is an opaque string on every `WorkUnit`. It changes whenever the title, body or status does, and it doesn't change for comments, attachments or labels. `updateItem` compares against it, and the example just counts up.

A ref is also opaque to Souzu, and once a unit is deleted its ref must never be given out again. The example numbers refs `MEM-1`, `MEM-2` and so on from a counter that only goes up.

### Optional methods

Leave these out when your tracker has no use for them:

| Method                                   | Add it when                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `listStatuses(kind)`                     | The tracker has a fixed set of statuses. Without it, any key is accepted, as in SQLite. Stations are matched to them by `name` and `aliases` when the tracker is connected. When some kinds of item can't be in a status, name them in `missingOn`, and list the flow's statuses an item can't reach in its `lacks`: agents skip an item that lacks a status their rule uses. |
| `listUnkeyed()`                          | The set is fixed, and you can list items sitting in a status no station of the flow is keyed to.                                                                                                                                                                                                                                                                              |
| `pushStatuses(stations, preview)`        | Souzu can create the missing statuses and order the board for you.                                                                                                                                                                                                                                                                                                            |
| `lastStatusChange(ref)`                  | Units carry `updatedAt`, so the engine can tell that a person moved a card away and back.                                                                                                                                                                                                                                                                                     |
| `inScope(item)`                          | `list` shows only part of what `get` can reach. Jira, for example, lists only the sprints under way.                                                                                                                                                                                                                                                                          |
| `doctor(transitions)`                    | Something only the plugin can check, such as whether the tracker's own workflow allows a move the rules make. Returns findings with `level`, `message` and an optional `fix`.                                                                                                                                                                                                 |
| `assignee`, `assign`, `people`           | The tracker has assignees. Without `assign`, Souzu lets people assign cards to its own accounts and keeps that itself.                                                                                                                                                                                                                                                        |
| `setDueDate(ref, day)`                   | The tracker has due dates. Give each item its `dueDate` too. Without it, Souzu keeps them itself.                                                                                                                                                                                                                                                                             |
| `setEstimate(ref, points)`               | The tracker has estimates. Give each item its `estimate` too, a number of points. Without it, Souzu keeps them itself.                                                                                                                                                                                                                                                        |
| `estimates()`                            | Only when estimating is a setting of the board in your tracker: whether it is on now.                                                                                                                                                                                                                                                                                         |
| `keepsSections`                          | Set it to `true` when the tracker has text fields beside the body. Hand them out as an item's `sections`, each with an `id`, empty ones too, and write the `sections` of the patch `updateItem` gets. Make them count in `version`. Without it, Souzu can keep acceptance criteria itself.                                                                                    |
| `takesRefs`                              | Set it to `true` when a new item or task can bring its own `ref`. Cards can then be imported from a Jira export.                                                                                                                                                                                                                                                              |
| `epics`, `setEpic`                       | The tracker groups items under something like an epic.                                                                                                                                                                                                                                                                                                                        |
| `createEpic`, `renameEpic`, `deleteEpic` | Souzu can make epics in the tracker. Add all three or none.                                                                                                                                                                                                                                                                                                                   |
| `itemsUnder(epics, statuses)`            | The tracker has epics and can list every item under them, those in sprints that have ended included. Without it, the done counts on the roadmap miss those.                                                                                                                                                                                                                   |
| `readHeartbeats`, `writeHeartbeat`       | More than one process can open the same project, so a second engine can be refused. SQLite skips them because only one can.                                                                                                                                                                                                                                                   |

The example implements none of them, so it's the minimum a tracker has to do.

## Describe the board form

The Tracker page draws a form for your plugin's `options`. You describe it with `forms.tracker`. The example doesn't ship one, but this is what it would add, the same as the SQLite plugin's:

```ts
export default definePlugin({
  name: 'souzu-plugin-memory',
  apiVersion: 1,
  tracker: (ctx, options) => {
    /* as above */
  },
  forms: {
    tracker: {
      fields: [
        {
          key: 'refPrefix',
          label: 'Ref prefix',
          type: 'text',
          placeholder: 'MEM',
          description: 'Items are numbered after it: MEM-1, MEM-2…',
        },
      ],
    },
  },
})
```

Without `forms.tracker`, the page has no fields to fill and the plugin runs on empty options.

Each entry in `fields` has these properties:

| Property      | Meaning                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| `key`         | Where the value goes in `options`, as a dot path. `issueTypes.item` becomes `options.issueTypes.item`.   |
| `label`       | The text next to the field.                                                                              |
| `type`        | One of the types below.                                                                                  |
| `required`    | The form won't save without it.                                                                          |
| `description` | A line of help under the field.                                                                          |
| `placeholder` | The hint inside an empty field. On a select it's also the text of its clear option, see `narrows` below. |

The types:

| `type`     | What the page draws, and what your plugin gets                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`     | A one-line input. A string.                                                                                                                                    |
| `textarea` | A multi-line input. A string.                                                                                                                                  |
| `secret`   | A hidden input. The engine encrypts the value, never shows it again, and gives your plugin the plain text. Leaving it blank on a later save keeps the old one. |
| `secrets`  | Named secrets: the person picks the names, and each name maps to a value. One row per entry.                                                                   |
| `select`   | A dropdown. A string, or an array with `multiple`.                                                                                                             |
| `list`     | An array of strings, one per line.                                                                                                                             |
| `json`     | Any JSON. The page checks and formats it when you leave the field.                                                                                             |
| `boolean`  | A checkbox. `true` when ticked, and left out of `options` when not.                                                                                            |

### Selects and lookups

A `select` gets its choices in one of two ways. When you know them up front, list them in the field:

```ts
{
  key: 'mode',
  label: 'Mode',
  type: 'select',
  required: true,
  choices: [
    { value: 'fast', label: 'Fast' },
    { value: 'safe', label: 'Safe' },
  ],
}
```

When they depend on what the person has filled in so far, like Jira's issue types, which depend on the address, token and project, leave `choices` off the field and give the form a `choices(options)` function instead. It gets the half-filled options and returns choices keyed by field key:

```ts
forms: {
  tracker: {
    fields: [ /* ... */ ],
    async choices(options) {
      const found = await listPeople(options)
      return { assignee: found.map((p) => ({ value: p.id, label: p.name })) }
    },
  },
},
```

Here `listPeople` stands for whatever call your tracker needs. This is how the GitHub plugin fills in its `assignee` select. If the lookup can't work, throw an `Error`. Its message is shown to the person filling in the form.

The page runs the lookup by itself once the required fields it reads are filled and the person leaves one of them. A select with nothing found shows **None found**. A required select that is still empty after a lookup gets its first choice, which the person can change. A required one with only one choice gets filled and hidden, since there's nothing to ask. When the form is saved, the engine calls `choices` again to check that the saved values can still be found.

### More field options

| Property   | What it does                                                                                                                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `multiple` | On a `select`: pick several, stored as an array. A required one has every choice ticked after a lookup, until the person changes it.                                                               |
| `showWhen` | `{ key, value }`: show the field, and require it, only while another field holds that value. A hidden field keeps what it had.                                                                     |
| `custom`   | On a `select`: add a **Custom…** choice that brings a box to type a value that isn't listed, like a model newer than the list.                                                                     |
| `add`      | On a `list`, or a `json` object of named entries: show one row per entry, with this text on the button that adds one, like `Add plugin`.                                                           |
| `narrows`  | The field only narrows which items the engine takes, like Jira's `assignee`. Changing it doesn't need an empty board. It also gives an optional select a clear option, shown as its `placeholder`. |
| `scopes`   | The field picks which of the tracker's items are on the board, like Jira's issue types. It can change with items on the board, as long as each of them stays.                                      |

Use an optional select only when empty means something of its own. An `assignee` left empty means everyone's cards. When empty really means one of the choices, make the select required and put that choice in `defaults`.

`defaults` is a form-level property. It's an object of starting values for a form that was just opened:

```ts
forms: {
  tracker: {
    defaults: { refPrefix: 'MEM' },
    fields: [ /* ... */ ],
  },
},
```

## Hook it up to an engine

Build the plugin, then give the engine something to load. While you're developing, you don't need npm at all. On the Tracker page, choose **Another plugin** and enter the path to the plugin's folder, the one that holds `package.json` and `dist/`.

To install it by name, from npm or from a local folder, use:

```sh
souzu plugin add souzu-plugin-memory
```

On the Tracker page, choose **Another plugin**, enter the package name, and fill in the form that appears. When you save, the engine runs your factory with the new options, and a factory that throws rejects the save with your message. The engine also refuses the switch while Runs are active, while the old tracker still has items on the board, or when another engine is already working on the new tracker. Switch on an empty board.

Then run:

```sh
souzu doctor
```

A missing package, a wrong export, a different `apiVersion` and a factory that throws are all listed there. [Run the Contract Tests](/extend/contract-tests) covers what to check before you get this far.
