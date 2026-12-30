# From Your AI Client

Souzu has an MCP endpoint at `/mcp` for your own Claude Code or Codex. This page shows how to connect them so you can create cards, move them and answer agents without opening the board.

## What it gives you

Your AI client signs in as you. It can do what you can do on the board: list cards, create and edit them, move them between statuses, comment, attach files, hold and release, stop a run, pause and resume the engine, and approve or deny an agent's tool calls. Moves, holds, stops and similar actions show up in Activity as yours, and it can't go beyond your access level.

It can change the settings pages too, such as the workflow, the tracker, the agents and people's access, if your access level lets you. Souzu doesn't ask you to confirm these the way the [board assistant](/guide/ai/assistant#confirming-a-change) does, so keep your client asking before it calls a tool that changes something. A card with hostile text in it could otherwise steer it.

Secrets stay on the board: tokens, passwords and SSH keys are never shown to the client and are refused when it sends one. Creating an account with a password, resetting a password and personal API tokens are only on the board for the same reason.

[User MCP Tools](/reference/user-mcp-tools) lists every tool.

## The address

The endpoint is the same address as the board, with `/mcp` on the end:

```
http://127.0.0.1:8787/mcp?board=main
```

`board` picks the board. Each board has its own cards and flow, so each one gets its own address. You can read the id in your browser's address bar as `board=...` when you have that board open. The first board you have access to has the id `main` unless someone changed it. Leave `board` off and you get the first board you can see.

A connected client can also call `list_boards` to see which boards exist.

## Get a token

If sign-in is off, skip this step. The endpoint needs no token.

With sign-in on, the AI client can't fill in a login form, so it uses a personal API token:

1. Open the account menu in the top right and pick **API tokens**.
2. Type a name that tells you where it will be used, like `Claude Code on my laptop`. Set an expiry date if you want one. The default is no expiry.
3. Click **Create** and copy the token. You see it only once.

A token belongs to you and works only on `/mcp`. It follows your access level, so if an admin lowers your access or disables your account, the token loses the same power at once. You can list your tokens on that page and **Revoke** one at any time. Revoking takes effect immediately.

Treat a token like a password. Anyone who has it can act as you.

## Claude Code

```sh
claude mcp add --transport http souzu "http://127.0.0.1:8787/mcp?board=main" \
  --header "Authorization: Bearer <your token>"
```

Without sign-in, drop the `--header` line. Run `/mcp` inside Claude Code to check that `souzu` shows as connected.

If you'd rather edit the config file, add this under `mcpServers` instead, in a project's `.mcp.json` or in `~/.claude.json`:

```json
"souzu": {
  "type": "http",
  "url": "http://127.0.0.1:8787/mcp?board=main",
  "headers": {
    "Authorization": "Bearer ${SOUZU_USER_MCP_TOKEN}"
  }
}
```

Claude Code reads `${SOUZU_USER_MCP_TOKEN}` from the environment when it starts, so the token stays out of the file. Without sign-in, drop the whole `headers` block.

## Codex

Add the server to your Codex `config.toml`:

```toml
[mcp_servers.souzu]
url = "http://127.0.0.1:8787/mcp?board=main"
bearer_token_env_var = "SOUZU_USER_MCP_TOKEN"
```

Codex reads the token from an environment variable, so set `SOUZU_USER_MCP_TOKEN` to your token in the shell that starts Codex. Without sign-in, leave out the `bearer_token_env_var` line.

Name the server `souzu`, not `souzu_run`. Souzu's own runner uses `souzu_run` for the agents it starts, and the two shouldn't share a name.

## Using a different address

If the engine runs on another machine, put its address in the URL instead of `127.0.0.1:8787`. Use the same address you open the board at. When the board sits behind HTTPS, use the `https://` address.

## What to ask it

Once it's connected, just tell your client what you want in plain words. It picks the tools. A few examples:

- "What's on the board? Which cards are waiting for me?" reads the board with `list_board`.
- "Create a card for adding CSV export to the report page, then send it to Ready to Split." uses `create_item`, then `move_item`, and the rule for that status starts an agent.
- "TSK-12 is asking which date format to use. Tell it ISO 8601." answers the agent with `answer_item`, and the card goes back to the step it stopped at.
- "Is any agent waiting for my approval?" lists them with `list_approvals`, and you can approve or deny each one.
- "Stop the agent on TSK-7, it's going the wrong way." uses `stop_run`, which also puts the card on hold.

## Things to know

The endpoint takes only the `Authorization: Bearer` header. The board's login cookie is ignored there.

Ask your AI client to do things the way you'd do them on the board. If an agent is working on a card, editing its tasks will fail until you stop the agent, the same as in the board. The `stop_run` tool does that.
