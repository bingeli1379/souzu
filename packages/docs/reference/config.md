<script setup>
import { data as fields } from './config-schema.data'
</script>

# Config File

`souzu.config.jsonc` holds only what Souzu has to know before the store opens or anyone signs in: where the data is, which address and port to listen on, whether people sign in, and which store to use. Everything else is saved in the store and edited on the board. See [What is not in the file](#what-is-not-in-the-file).

`souzu init` writes the file for you. You can edit it afterwards, and you need to restart for a change to take effect.

## Where the file is found

- With `--config <file>`, that file. It has to exist.
- Without it, `souzu.config.jsonc` in the folder named by `SOUZU_DATA_DIR`, or in `~/.souzu`. The folder you run the command in is not searched.
- With no file at all, Souzu runs on the defaults and the environment variables.

See [CLI Commands](/reference/cli).

## Fields

The table is generated from the same schema Souzu validates the file against, so it always matches the version of the docs you are reading. Descriptions come from the schema and are in English.

<table>
  <thead>
    <tr>
      <th>Key</th>
      <th>Type</th>
      <th>Required</th>
      <th>Allowed values</th>
      <th>Description</th>
    </tr>
  </thead>
  <tbody>
    <tr v-for="field in fields" :key="field.key">
      <td><code>{{ field.key }}</code></td>
      <td><code>{{ field.type }}</code></td>
      <td>{{ field.required ? 'yes, when the parent is set' : '' }}</td>
      <td><code v-if="field.constraint">{{ field.constraint }}</code></td>
      <td>{{ field.description }}</td>
    </tr>
  </tbody>
</table>

A key that is not in the table is an error: Souzu refuses to start and names the key.

The file is JSON with comments and trailing commas. A `$schema` line is allowed, and `souzu init` writes one so your editor can validate and complete the file.

`plugin` is an npm package name, or the folder of a built plugin, relative to the config file. `options` is whatever that plugin takes, and is passed to it as is.

## An example

```jsonc
{
  "$schema": "https://unpkg.com/@souzu/cli@<version>/souzu.config.schema.json",
  "version": 1,
  "server": { "host": "127.0.0.1", "port": 8787 },
  "auth": { "plugin": "@souzu/auth-builtin", "session": { "ttl": "7d" } },
}
```

## Environment variables win over the file

| Variable           | Overrides          |
| ------------------ | ------------------ |
| `SOUZU_DATA_DIR`   | `dataDir`          |
| `SOUZU_HOST`       | `server.host`      |
| `SOUZU_PORT`       | `server.port`      |
| `SOUZU_PUBLIC_URL` | `server.publicUrl` |

An empty variable counts as not set. With these four you can run a container with no config file at all.

`dataDir` is relative to the config file. The data folder is `SOUZU_DATA_DIR` when it is set, then `dataDir`, then `~/.souzu`. A config file you point to with `--config` does not move the data folder by itself.

## Listening beyond localhost

When `server.host` is `localhost`, `::1` or a `127.x.x.x` address, there are no extra requirements. Any other address is refused unless one of these holds:

- `auth` is set, and `server.publicUrl` is an https address. This is for a server behind a proxy that does TLS.
- `server.allowInsecure` is `true`. That is meant for a container whose port is published only on the host's loopback.

`souzu start --host` listens on `0.0.0.0` and sets `allowInsecure` for you.

If `server.port` is left out, it is 8787. When `auth` is set and `session.ttl` is left out, a sign-in lasts 7 days. A length is a whole number with the unit `m`, `h` or `d`, or the word `never`.

## `${VAR}` and `.env`

A string value in the file can contain `${VAR}`. Souzu replaces it with the environment variable of that name before it reads the file. The name has letters, digits and `_`, and does not start with a digit. If the variable is not set, Souzu refuses to start and says which key and which variable.

```jsonc
{ "server": { "publicUrl": "${PUBLIC_URL}" } }
```

Souzu also reads a `.env` file in the same folder as the config file. A variable that is already in the environment wins over the same name in `.env`. `souzu init` keeps `.env` when you clear a folder.

`${VAR}` is how you keep a token out of the config file. Plugin `options` go through the same replacement.

## Where the store comes from

The Store page on the board can pick a store. When it did, that store wins over `store` in the file, and `souzu doctor` and `souzu start` say so: `(picked on the Store page)`. With neither, the store is `@souzu/sqlite` in the data folder.

## What is not in the file

The tracker, the flow and its rules, the status mapping, the agents, the repositories, the poll interval and the limits are saved in the store. You edit them on the board, under the gear menu. See [Stores](/guide/advanced/stores) and [Flow](/guide/concepts/flow).

Secrets you enter on the board are sealed with `SOUZU_SECRET_KEY` when it is set, or with the key in `secret.key` in the data folder otherwise. See [Security](/guide/advanced/security).
