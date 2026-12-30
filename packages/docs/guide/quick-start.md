# Quick Start

Get Souzu running on your machine and have the AI take one card all the way through. It uses built-in SQLite, so there's no Jira or database to set up first.

## Before you start

- Node.js 24 or later.
- At least one AI installed and working: [Claude Code](https://code.claude.com/docs/en/setup) or [Codex](https://learn.chatgpt.com/docs/cli).

## Install

```sh
npm install --global @souzu/cli@beta
```

## Create an instance

```sh
souzu init
```

It asks you a few things:

- Which folder to keep the config and data in. If you have no preference, take the default, `~/.souzu`.
- Whether the board needs a sign-in.
- Which port the board runs on.
- Whether the default flow goes to Claude Code or Codex.

It doesn't ask which tracker or database to use. Both start as built-in SQLite, and you can switch them on the board later.

## Check everything

```sh
souzu doctor
```

`doctor` goes over everything that has to be right: the config file, whether the plugins load, whether the flow matches the tracker, whether the AI can start, and whether another Souzu is already working on the same cards.

It doesn't stop at the first problem. It lists them all. It exits with code 1 if any finding is an error. Warnings alone leave the exit code at 0.

## Start

```sh
souzu start
```

Open `http://127.0.0.1:8787`, or the address `start` prints, and you'll see the board.

## Take your first card through

1. Open the gear menu, go to **Agents**, and set how the AI signs in.
2. Press **Resume**. Souzu doesn't touch any card until you do.
3. Create a card, write what you want done, and drag it to **Ready to Split**.
4. Wait a moment. The card moves to **Split Review** on its own, with the tasks the AI split it into.

   ![A card in Split Review with the tasks the AI made](/images/split-review.webp)

5. If the tasks look right, send the card on to **In Progress**.

From there the AI works through the tasks, and the card moves to **In Review** to wait for you when it's done.

::: tip Which sign-in to use
On your own machine, the AI can use the account you're already signed in with. For a setup shared by several people, or one running unattended on a server, use an API key.
:::

## Next

- [The Board](/guide/daily/board) covers what else you can do on the board.
- [From Your AI Client](/guide/ai/mcp) connects your own Claude Code or Codex, so you can create and move cards without opening the board.
- [Troubleshooting](/guide/daily/troubleshooting) is where to look when a card doesn't move.
