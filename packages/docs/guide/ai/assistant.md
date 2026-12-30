# The Board Assistant

The board has an assistant at the bottom right. Ask it what waits for you, why an item failed or what an agent did, and it looks the board up before it answers. It can change things too, as you and with your access, once you ask it to.

## Talking to it

Click the button at the bottom right of the board. A chat opens beside the board, and on a phone it fills the screen.

- Press Enter to send, and Shift+Enter for a new line.
- Each reply lists the tools it called on the way, such as `list_board` or `move_item`.
- The arrows at the top right make the chat fill the window, and shrink it back.
- Click **New chat** to clear the conversation and start a new one.

The conversation is yours alone. It stays while you switch between the pages of the board and when you reload, and it is gone once the engine restarts. Closing the page while it answers stops that answer.

The engine being paused does not stop it, so you can still ask what is going on.

## What it can do

It acts as you. It sees the boards you see and can do what you can do on the board, and nothing more: a member asking it to create a sprint is turned down, as they would be on the Backlog page.

It has no shell and no files. It can search the web and read pages, and its other tools are Souzu's own, the same ones [your AI client](/guide/ai/mcp) gets, plus the MCP servers of the agent it runs on.

It can change the settings pages too, such as the flow, the tracker, the agents or the accounts, with the access you have on them.

## Confirming a change

Some changes wait for you in the chat: a card shows the tool and everything it would send, with **Decline** and **Confirm** under it. Nothing happens until you click **Confirm**. **Decline** tells the assistant you said no, and it asks what you want instead. A card left unanswered when the reply ends counts as declined.

![The assistant waiting for a yes before it saves two holidays](/images/assistant.webp){width=420}

These wait for you:

- Every change to the settings.
- Deleting anything.
- Letting an agent make a call it is waiting on you for.
- Every change once it has searched or read the web in this conversation, since a page can carry instructions written for the AI that reads it. **New chat** starts a conversation without that.

Everyday work on the board, such as moving a card, commenting, creating an item or planning the roadmap, does not wait. Ask it to look up next year's public holidays and put them on the roadmap: it searches, and a card lists the holidays it would save.

If someone saves the same settings while a card waits, confirming it is refused rather than writing over their change. Read the card before you confirm it. Changing the tracker's address while its token stays the same, for example, sends that token to the new address.

## Secrets

Tokens, passwords and SSH keys never go through the chat, because what an AI is given stays in its conversation log. The assistant sees only which secrets are set, and when a setting needs a new one, it tells you where on the settings page to fill it in.

## What a card does not stop

A card doesn't stop what it reads from leaving: web fetching can carry board data out in an address, and the MCP servers of the agent it runs on can still write after a web search. To tighten it, give the assistant an agent without other MCP servers.

## Setting it up

An admin picks it on **Assistant** in the gear menu:

- Pick the agent it runs on under **Agent**. It uses that agent's model, sign-in, environment, plugins and MCP servers from the **Agents** page. Only agents on `@souzu/claude-cli` can be the assistant, since Codex has no way to run without a shell.
- Write what it is told before every conversation under **Prompt**. It starts with a default, and **Use the default** brings that back.

With no agent that can be the assistant, the chat and the page both say so.
