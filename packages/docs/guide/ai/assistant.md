# The Board Assistant

The board has an assistant at the bottom right. Ask it what waits for you, why an item failed or what an agent did, and it looks the board up before it answers. It can change things too, as you and with your access, once you ask it to.

## Talking to it

Click the button at the bottom right of the board. A chat opens beside the board, and on a phone it fills the screen.

- Press Enter to send, and Shift+Enter for a new line.
- Each reply lists the tools it called on the way, such as `list_board` or `move_item`.
- The arrows at the top right make the chat fill the window, and shrink it back.
- Click **New chat** to clear the conversation and start a new one.

The conversation is yours alone. It stays while you switch between Board, Backlog and History and when you reload the page, and it is gone once the engine restarts. Closing the page while it answers stops that answer.

The engine being paused does not stop it, so you can still ask what is going on.

## What it can do

It acts as you. It sees the boards you see and can do what you can do on the board, and nothing more: a member asking it to create a sprint is turned down, as they would be on the Backlog page.

It has no shell and no files, and it does not browse the web. Its tools are Souzu's own, the same ones [your AI client](/guide/ai/mcp) gets, plus the MCP servers of the agent it runs on.

## Setting it up

An admin picks it on **Assistant** in the gear menu:

- Pick the agent it runs on under **Agent**. It uses that agent's model, sign-in, environment, plugins and MCP servers from the **Agents** page. Only agents on `@souzu/claude-cli` can be the assistant, since Codex has no way to run without a shell.
- Write what it is told before every conversation under **Prompt**. It starts with a default, and **Use the default** brings that back.

With no agent that can be the assistant, the chat and the page both say so.
