# Security

Who can use the board, how the first admin gets in, how Souzu keeps secrets, and what to think about when you choose how Claude and Codex sign in.

## Why it matters

Souzu's API can move cards into a status that starts an agent, and an agent has tools that act on the machine it runs on. Anyone who reaches the API can drive an agent. Card text is also written by people you may not control, so a card can try to give instructions to the agent that reads it. Souzu tells agents to treat card text as information only, but it can't make them obey.

For a board only you use on your own machine, the defaults are fine. For anything shared, turn sign-in on.

## Sign-in

With sign-in off, which is a choice in `souzu init`, nobody signs in and every request counts as an admin. The Accounts page isn't shown. Use this only on a machine that you alone can reach.

With sign-in on, you pick where accounts live. Either way, who someone is comes from that system, and what they may do is stored in Souzu and set on the Accounts page.

### Built-in accounts

Souzu keeps the accounts itself. An admin creates them on the **Accounts** page with **Add account**: username, access level and a password. There are no default accounts or passwords. Passwords are at least 8 characters. They're stored as hashes, and people can change their own from the account menu.

`souzu init` sets this up when you say the board needs a sign-in.

### External HTTP sign-in

Souzu hands the username and password typed on its sign-in page to an API you provide. It sends:

```
POST <your url>
{ "username": "...", "password": "..." }
```

Your API answers `200` with `{ "userId": "...", "displayName": "..." }` when the login is right, or a 4xx when it isn't. Without a `displayName`, the username is shown. A 5xx, a timeout or no answer counts as your service being down. The sign-in page then reports an error rather than a wrong password.

You set it in your config file, then restart:

```jsonc
{
  "auth": {
    "plugin": "@souzu/auth-http",
    "options": {
      "url": "https://sso.example.com/verify",
      "headers": { "X-Api-Key": "${COMPANY_AUTH_KEY}" },
      "timeoutSeconds": 10,
    },
    "session": { "ttl": "7d" },
  },
}
```

`headers` and `timeoutSeconds` are optional. [Config Reference](/reference/config) has the rest.

This isn't single sign-on. People still type their password on Souzu's page, and it passes through Souzu on the way to your API. Put Souzu behind HTTPS if it isn't only on your own machine. Souzu doesn't write passwords to its logs.

An external user has to be added by an admin before they can sign in, even if your API says their password is right. On the Accounts page, click **Add people**, paste usernames one per line, and pick an access level. People not on the list get the same error as a wrong password, so the list isn't revealed. The first time someone signs in, Souzu ties the account to the id your API returns, so a username that your company later gives to someone else can't get in.

### Sessions and failed logins

A sign-in lasts 7 days by default. `session.ttl` takes a duration like `"24h"` or `"7d"`, or `"never"`. `"never"` is allowed but not a good idea, since a leaked session then never expires. Changing the duration signs everyone out.

After 5 failed logins on one account in a row, each next try is delayed: 1 second, 2, 4, doubling up to 30 seconds. A correct login resets it. Souzu doesn't lock accounts, since that would let anyone lock out a colleague on purpose.

## Access levels

![The Accounts page, with one person at each level](/images/accounts.webp)

| Level        | Can do                                                                                                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `viewer`     | Looks at the board, the cards and the roadmap, and changes nothing. Their AI client only gets the tools that read. They can still change their own password and make API tokens              |
| `member`     | Use the board and your AI client: create, move and comment on cards, stop, hold, delete, approve or deny an agent's tool call                                                                |
| `maintainer` | Everything a member can, plus edit the **Workflow** page, run sprints, change epics and the roadmap, and import cards from Jira                                                              |
| `admin`      | Everything a maintainer can, plus manage accounts, change the tracker, agents, repositories, the store, boards and General settings, **Always allow** a tool, and export and import settings |

The level is one per person across the whole engine, not per board. What a board shows to whom is set by **Who sees it** on the Boards page.

A maintainer can change the flow and the prompts but not what an agent is allowed to do on the machine. That is set on the Agents page, which only admins reach.

Account tasks are admin-only:

- Resetting a password, disabling or deleting an account, and changing someone's access level are all done from the Accounts page.
- A disabled account can't sign in, and its sessions and API tokens stop working at once.
- Deleting an account removes its sessions and tokens. What that person wrote keeps their name.
- The last active admin can't be demoted, disabled or deleted.
- You can't delete yourself.

An admin's AI client can change access levels, disable or delete accounts, and add people from an external sign-in. Creating an account with a password, resetting a password and making API tokens are only on the board, because whatever an AI is given stays in its conversation log. A card with hostile text can try to talk an AI client into changing someone's access, so have your client ask you before it changes anything.

## The first admin

A new instance has no admin. Souzu handles that with a one-time setup token:

1. When Souzu starts and finds no active admin, it makes a setup token. It prints it in the start-up log and saves it to a `setup-token` file in the data folder. Whoever runs the engine can read it from either place.
2. Open the board. The sign-in page asks for the **Setup token**, a **Username** and a **Password**. With built-in accounts, this creates the first account. With an external API, your API checks the login, and the person becomes an admin.
3. The token stops working and the file is deleted as soon as there's an admin.

The log also prints a link with the token in it, built on `publicUrl` if you set one and on the local address otherwise. Opening it fills the token in.

If you restart and there still isn't an admin, you get a new token.

## Who can reach the board

Souzu listens on `127.0.0.1` by default, so only your own machine can open it.

It refuses to start when the host isn't a loopback address, sign-in is off, and `allowInsecure` isn't on. If sign-in is on and the host isn't a loopback address, `publicUrl` has to be set to an `https` address.

Souzu doesn't do HTTPS itself. Put it behind a reverse proxy that does, and set `publicUrl` to the address people open.

`souzu start --host` is the shortcut for trying it on your own network, like Vite's. It listens on every address and turns on `allowInsecure`, and prints the addresses. Without sign-in, anyone on the network can have your agents do things. With it, passwords travel unencrypted. Use it only where you trust the network. [Container](/guide/container) explains the same setup for Docker.

Souzu also checks the `Host` header and, for requests that change something, the `Origin` header. This keeps a web page that you happen to have open from sending requests to your local Souzu.

## Tokens

There are two kinds, and they aren't the same thing.

**Personal API tokens** are yours, for your AI client. You create them from the account menu, and they work only on the MCP address. See [From Your AI Client](/guide/ai/mcp). Souzu stores only a hash, so a lost token can't be shown again. Create a new one and revoke the old.

**Run tokens** are for agents. Each run gets its own, tied to that card and its tasks. The token stays in the engine's memory only and stops working the moment the run ends, is stopped or is abandoned. A restart voids them all. Agents never get your tracker's token. A Jira token only ever lives inside the engine.

## How secrets are stored

Tokens and keys you type into pages, such as the Jira token, an API key, a database connection string or an SSH key, are encrypted before they go into the store. The pages never show them again and only tell you whether one is set. They don't appear in logs, comments or API responses either.

The encryption key is the `SOUZU_SECRET_KEY` environment variable if you set it. Otherwise, Souzu creates a `secret.key` file in the data folder the first time it needs to save a secret. Someone who gets only your database can't read the secrets. Someone who gets the whole data folder, key included, can. For production, set `SOUZU_SECRET_KEY` and keep the key apart from the data. If the key is lost or replaced, saved secrets can't be opened and you need to type them again. [Backup and Moving](/guide/daily/backup) covers keeping it safe.

In your config file, use `${NAME}` and keep the value in the environment or in a `.env` file beside the config, kept out of git.

Settings export files carry no secrets.

An agent only gets what it needs to start: the environment variables the CLI and shell need, and whatever you gave that agent on its page. Souzu's own environment, which can hold your tracker token, is not passed on.

### SSH keys

SSH keys are stored encrypted, but git can only read a key from a file. So Souzu also writes each one, unencrypted, into `repos/keys/` in the data folder, readable only by its owner. The repositories that use a key are set to use only that key.

Agents run as the same operating system user as Souzu, so they can read those files. Give agents keys with as few rights as you can: a deploy key for one repository, or an account made for a bot.

## What agents are allowed to do

Each agent has a permission mode on the Agents page:

| Agent  | Mode               | What it does                                                                  |
| ------ | ------------------ | ----------------------------------------------------------------------------- |
| Claude | Default mode       | Tools you list are allowed, and the rest wait for you to approve on the board |
| Claude | Auto mode          | Claude Code decides what needs approval                                       |
| Claude | Bypass permissions | Nothing is checked                                                            |
| Codex  | Workspace write    | The agent writes in its workspace, and anything more is refused               |
| Codex  | Approve for me     | Codex decides what needs approval                                             |
| Codex  | YOLO mode          | No sandbox and no checks                                                      |

The bypass modes are only for agents running inside a container.

## Claude and Codex sign-in

Each agent picks how it signs in on the Agents page. The choice is yours, and so is making sure it fits the provider's terms. The notes below are a summary, and the terms change. Read the current ones before you decide.

### Claude

| Option                              | What it uses                                                              |
| ----------------------------------- | ------------------------------------------------------------------------- |
| **This machine's claude login**     | The account already signed in to Claude Code on the machine Souzu runs on |
| **An Anthropic API key**            | An API key you paste. It's stored encrypted                               |
| **A token from claude setup-token** | A subscription token you paste. It's stored encrypted                     |

What Anthropic's [legal and compliance page](https://code.claude.com/docs/en/legal-and-compliance) says, as of December 2026:

- Signing in with a Claude subscription is for individual, ordinary use of Claude Code. The limits on subscription plans assume that kind of use.
- People who build products or services on Claude, including with the Agent SDK, should use API keys.
- A third party may not offer Claude.ai login in its own application, or route requests through someone's subscription on behalf of other users, or collect and store Claude.ai credentials.

Here is how that lines up with Souzu:

- One person on their own machine, using **This machine's claude login**: Souzu runs the unmodified `claude` program with the login you did yourself, which is the closest to what the terms allow. Running it hard and around the clock may not fit "ordinary, individual use".
- A team sharing one Souzu that runs on someone's subscription for everyone else is what the terms rule out. Use **An Anthropic API key**.
- **A token from claude setup-token** means you paste a subscription token and Souzu stores it for the CLI to use. On a shared setup this runs into the point about collecting and storing credentials. It only fits your own use.

If you run Souzu on a server, or share it, use an API key.

### Codex

| Option                         | What it uses                                                                                                    |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| **This machine's codex login** | The login of the Codex CLI on the machine Souzu runs on, either a ChatGPT account or an OpenAI Platform API key |
| **An OpenAI API key**          | An OpenAI Platform key you paste. It's stored encrypted and handed to each Codex run                            |

OpenAI's [authentication guide](https://learn.chatgpt.com/docs/auth) lists what the CLI supports. Its [non-interactive mode guide](https://learn.chatgpt.com/docs/non-interactive-mode) suggests API keys for automation, with ChatGPT-managed login only for trusted, private CI. For a team or shared setup, use an API key.

OpenAI's [Terms of Use](https://openai.com/policies/terms-of-use/) limit sharing an account or credentials, extracting data or output in automated ways, and getting around usage limits. API use falls under the [Business Terms](https://openai.com/policies/business-terms/). Whether your use of Codex with a ChatGPT login is within the terms depends on your account and how you use it.

## Content and plugins

Everything someone can write into a card or attach is treated as untrusted. Attachments are capped at 10 MB. Only PNG, JPEG, GIF and WebP images open in the browser. Every other type, SVG included, downloads. Markdown is rendered with HTML turned off.

Plugins run inside the Souzu process with the same rights, and can read its environment and files. Install plugins only from sources you trust, as you would for any dependency.
