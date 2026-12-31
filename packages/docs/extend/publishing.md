# Publishing

Once your plugin works, publish it to npm so other people can install it. Here's what to name it, what to put in `package.json`, and what to say about versions and licences.

## Name it

By convention, a third-party plugin is called `souzu-plugin-<name>`, or `@<your-scope>/souzu-plugin-<name>` if you publish under a scope. The `@souzu/` scope belongs to the official plugins, so don't publish there. The engine doesn't check the name. It loads whatever package name the settings give it, so the convention only helps people find your plugin.

## The package

Start from `examples/tracker-memory`'s `package.json` and change the name and version. The example is marked `"private": true` so it can't be published by accident, so remove that line from your copy. The rest of what matters:

- `"type": "module"`. The package is ESM.
- `exports` points at built JavaScript, not at TypeScript. The engine loads the package with `import()`, and Node has to be able to run what's in it.
- `files` lists `dist`, so only the build goes out.
- The default export is the result of `definePlugin(...)`, with `apiVersion: 1`.

`@souzu/core` goes in `peerDependencies`, with another copy in `devDependencies` for building and testing:

```json
{
  "devDependencies": {
    "@souzu/core": "1.0.0-beta.7",
    "@souzu/testkit": "1.0.0-beta.7",
    "vitest": "5.1.0"
  },
  "peerDependencies": {
    "@souzu/core": "1.0.0-beta.7"
  }
}
```

`@souzu/testkit` and `vitest` stay in `devDependencies`, since only your tests use them.

Why a peer dependency: npm installs the peer next to the config, beside your plugin, so the plugin is built against the same `@souzu/core` types as the engine. The official plugins are declared the same way. The error classes you throw, like `NotFound` and `StatusConflict`, carry a marker the engine checks, so `instanceof` still works when your plugin ends up with its own copy of core.

## Versions

Pin `@souzu/core` to an exact version, as the example does. The testkit depends on one exact version of core too, so keep the two on the same release and move them together. Souzu is in beta, and `@souzu/core` and `@souzu/testkit` are published under the `beta` tag, so a plugin written against `1.0.0-beta.7` names exactly that.

`apiVersion` is a separate number, `1` today. The engine requires it to be equal to its own and refuses to load the plugin otherwise. Bump your package's version whenever you move to a newer core, and say which Souzu versions it works with in your README.

## Licence

Which licence applies to what:

| Package                                     | Licence       |
| ------------------------------------------- | ------------- |
| `@souzu/core`, `@souzu/testkit`             | Apache-2.0    |
| The engine, CLI, board and official plugins | AGPL-3.0-only |

Your plugin imports only `@souzu/core`, and tests with `@souzu/testkit`. Both are Apache-2.0. Code you copy from an official plugin, such as `@souzu/sqlite`, is AGPL-3.0-only, and comes with those terms. Keep in mind that a plugin runs in the same process as the AGPL engine. If your plugin is closed source, or under a licence that isn't compatible with the AGPL, check with someone who knows licensing whether that matters for you. This page can't make that call. Put a `license` field and a `LICENSE` file in your package so users can see what you chose.

## Build and publish

```sh
npm run build
npm pack --dry-run
npm publish
```

`npm pack --dry-run` lists what would go in the tarball. You should see `package.json`, your `LICENSE` and the files in `dist/`, and no source or tests. A scoped package is private by default on npm, so add `--access public` to the first `npm publish` if yours should be public.

Before you publish, [run the contract tests](/extend/contract-tests) and check the built plugin from a clean install. A plugin that passes inside your own checkout can still fail when installed, for example when `dist` is missing from `files`.

## How people install it

Whoever runs Souzu installs your plugin with:

```sh
souzu plugin add souzu-plugin-memory
```

This runs `npm install --save-exact` in the config's folder. Add `--config` to install beside a specific config file. In the container, run the same thing inside it:

```sh
docker exec souzu souzu plugin add souzu-plugin-memory
```

Then they name the package where its role is chosen: **Another plugin** on the Tracker, Store or Agents page, or `auth` in the config file. [What Is a Plugin](/extend/plugins) lists where each role goes. After that, `souzu doctor` confirms it loads.

## Shared helpers

Three more public packages hold what Souzu's own plugins share, and yours can use them too. `@souzu/store-rows` reads rows of a SQL store back as core's types (Run, Account, Comment and the rest), for a store or tracker on a SQL database. `@souzu/rest-client` is a fetch with a timeout that keeps a body that isn't JSON as text and follows `Link` header pages, for an issue source behind a REST API. `@souzu/git-client` runs git with a timeout and without ever stopping to ask for a password, and fails with git's own error line, for a plugin that fetches from a repository. Keep them on the same release as core.
