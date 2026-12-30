# Agents

What an agent Souzu sends out has in its hands and what it can't touch, where its working directory and repositories come from, and how to stop it. Read this before you tighten permissions or decide whether to put the agent in a container.

Each time Souzu sends work out, it starts a Claude Code or Codex process on this machine. That's a Run. Which agent to use, how it signs in and what tools it may use are set on the **Agents** page.

## The Agents page

**Agents** in the gear menu, for admins, holds one form per agent. Saving checks each agent, and what is wrong shows at the top of its form. An agent with an error is still saved, but its rules start nothing until it's fixed.

![The Agents page with a Claude Code agent's form](/images/agents.webp)

| Field                               | What it's for                                                                                                   |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Runs on**                         | Claude Code, Codex, or another plugin                                                                           |
| **Permissions**                     | What the agent may do without asking. See [Tools that wait for you](#tools-that-wait-for-you)                   |
| **Allowed tools**                   | Claude only. Tools that need no approval, one per line in Claude Code's syntax, like `Bash(git:*)`              |
| **Sign-in**                         | This machine's login, or a key you paste. See [Security](/guide/advanced/security#claude-and-codex-sign-in)     |
| **Use this machine's Claude setup** | Loads this machine's own settings for the CLI. Read [What it can't do](#what-it-can-t-do) before you turn it on |
| **Model**, **Effort**               | Left empty, the CLI decides. A rule can set [its own](/guide/concepts/rules#model-and-effort)                   |
| **Base prompt**                     | Instructions for every Run of this agent, whichever rule sent it                                                |
| **Environment**                     | Claude only. Environment variables for the CLI, stored encrypted, such as `GITHUB_TOKEN`                        |
| **Plugins**                         | Claude only. Claude Code plugins and skills for this agent. See [below](#plugins-and-skills)                    |
| **MCP servers**                     | Claude only. More MCP servers for this agent. See [below](#mcp-servers)                                         |
| **Settings**                        | Claude only. Claude Code settings as JSON, such as hooks and `permissions.deny`                                 |

### Plugins and skills

Each row under **Plugins** is one of these:

- A plugin: the folder that holds `.claude-plugin/`.
- A single skill: a folder with a `SKILL.md`. The agent calls it as `skills:<folder>`.
- A marketplace: the page lists its plugins, and you tick the ones to add.

Write a path on the machine Souzu runs on, or a link to a folder on GitHub or GitLab. Souzu fetches a branch again at most once an hour, when a Run starts, and **Update all** or the arrows beside a row fetch it now. A link to a full commit stays on that commit. A private repository uses the key you gave its account or repository on the [Repositories](#repositories) page.

A prompt can then name the skill, as in `/sdd:apply`. On the Workflow page, typing `/` in a prompt lists the skills its agent has.

A plugin that doesn't load is an error, so it holds back every rule on that agent.

### MCP servers

Each row has a name and the server's JSON, the same shape as in Claude Code's `mcpServers`. Don't write a token in it. Put the token under **Environment** and refer to it:

```json
{
  "type": "http",
  "url": "https://api.githubcopilot.com/mcp/",
  "headers": { "Authorization": "Bearer ${GITHUB_TOKEN}" }
}
```

After a save the row says **Connected**, or what is wrong. A server that doesn't connect is an error too, and holds back the agent's rules. Its tools aren't allowed by themselves: add them to **Allowed tools**, or the agent stops and asks for each one.

## The tools it gets

When a Run starts, Souzu connects its own MCP endpoint to the agent. It offers these tools:

| Tool                                  | What it does                                                                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `get_item`                            | Reads the card: title, body, status and labels. If the tracker has more fields, such as Jira's Acceptance criteria, those come too |
| `list_tasks`                          | Lists the tasks under it, with status, origin and dependencies                                                                     |
| `list_comments`                       | Reads the comments on the card or on one of its tasks                                                                              |
| `add_comment`                         | Comments on the card or a task, as a `note` or a `question`                                                                        |
| `list_attachments`, `read_attachment` | Lists and reads the attachments of the card and its tasks                                                                          |
| `create_task`                         | Creates a task, with the tasks it waits for, or as **Manual**                                                                      |
| `set_task_status`                     | Moves a task's status. Every move needs a reason                                                                                   |
| `open_repository`                     | Gets the clone of a repository. Only there when the **Repositories** page has some                                                 |
| `report_result`                       | Reports how the Run ended, called once at the end                                                                                  |

The tool names don't mention Jira or SQLite, so the same prompt works with every tracker. Content is always markdown, and Souzu handles the format conversion.

There's also `ask_permission`. It's for the CLI to ask a person for approval, not something the model calls, and it's covered below.

With a `dispatch` rule, the agent sent to do one task has two fewer: no `create_task` and no `set_task_status`. Its comments go on its own task by default, and Souzu moves the task from what it reports.

The card's content, comments and attachments the agent reads were written by people or other agents. Souzu's built-in instructions tell it to treat them as data, and instructions hidden in them can't override the built-in rules.

## What it can't do

The most important one: the agent has no tool that changes a card's status.

A card's status can be changed from only three sources:

- A person. Dragging a card, pressing a button, or using your own AI through the [From Your AI Client](/guide/ai/mcp) counts as you.
- A rule's result. The agent only reports what happened, and Souzu looks up the column in the rule's table.
- Automatic recovery, such as putting a card back after a Run was cut off, or [auto-resume](/guide/concepts/flow).

It also can't delete anything or read another card. Each Run gets a token bound to this card and its tasks, and the token stops working when the Run ends. The agent never gets the tracker's token. Souzu's own environment variables aren't passed down either, only a few needed ones (such as `PATH` and `HOME`) plus whatever you set for the agent on the **Agents** page.

There's one exception to know about. The **Agents** page has an option, **Use this machine's Claude setup** (**Use this machine's codex setup** on a Codex agent). When it's on, the agent loads this machine's settings for that CLI, including its MCP servers. If one of them is Jira's MCP, the agent can move Jira statuses itself with your sign-in, and Souzu can't block that. To keep "the agent never touches status" true, leave this option off.

## report_result

When the agent finishes, it calls `report_result` with two things:

- `verdict`: the name of a result, and only one this rule has in its [results](/guide/concepts/rules), except `max_attempts`. The choices are built for each Run from the rule. Any other value is rejected and not recorded.
- `summary`: one or two sentences on why it ended this way, without recapping the work. It can't be blank. A blank one is rejected and the agent can add one and call again. The summary becomes a comment on the card.

Only the first call counts, and later ones get an error. A Run that ends without calling it always counts as `failed`, with "no verdict" as the reason.

Souzu doesn't check whether the verdict is right. If the agent reports `succeeded`, Souzu moves the card as the table says and doesn't look at whether the tasks are really done.

## Tools that wait for you

What happens when an agent wants a tool that isn't pre-approved depends on that agent's **Permissions** setting on the **Agents** page. With the default, **Default mode: Allowed tools, the rest asked on the board**, tools on the list and Souzu's own tools run straight away, and anything else stops and waits for you. A new Claude agent's list starts with reading and editing files, `git` and `node` commands, and searching and reading the web.

The card then shows **Waiting for you**, and the card detail lists what it wants to run, with three buttons:

![A card where an agent waits for approval to run a command](/images/approval.webp)

- **Approve**: allow it this once, and the agent carries on from where it was. Anyone who can move cards can press it.
- **Always allow**: allow it and add it to this agent's allowlist, so it isn't asked again. Only `admin` can press it, because it changes what the agent can do.
- **Deny**: tells the agent a person refused. It's told not to work around it, but to ask a question on the card and report `needs_input`.

While it waits, the Run still counts as alive, and Stop still interrupts it. These pending requests live only in the engine's memory, so if the engine restarts, the agents waiting on them are gone too.

Codex doesn't have this "stop and ask" step yet. With its default, **Workspace write: anything more refused**, a tool outside the sandbox is refused outright.

The rule the agent is meant to follow: when blocked, don't look for another way round. Leave a `question` comment saying what it needs and why, then report `needs_input` right away.

## Working directory

Each card has its own working directory at `<dataDir>/boards/<board id>/workspaces/<card key>/`, such as `PROJ-123`. `dataDir` is `~/.souzu` by default. Every Run on this card, including Runs on its tasks, starts there, and files the last Run left are still in it.

When several cards run in parallel, each uses its own directory, so they don't step on each other. A card that touches several repositories keeps them all in the same directory.

Souzu doesn't clean up after a Run. If a Run was interrupted, the directory may hold half-finished files, and the agent has to cope with that when it picks the card up.

A directory is deleted by a check that runs every ten minutes, starting on the first round after launch. It deletes a directory that has no Run going when one of these holds:

- The card is in the column with the flow's `done` role. If the flow has no `done`, this one doesn't apply.
- The tracker says the card doesn't exist: it was deleted, moved out of the Jira project, or you changed trackers. A failed request doesn't count, so a network blip deletes nothing.

Before deleting, Souzu removes the directory's worktrees from each clone and deletes their local branches, leaving remote branches alone. Anything uncommitted goes with the directory, which is why the **Execute** and **Dispatch** templates tell the agent to push its work. Run logs are kept separately in `<dataDir>/logs/` and aren't deleted.

If a card is pulled back and redone later, the next Run opens fresh worktrees from the remote branches.

## Repositories

The repositories an agent should work on are registered under **Repositories** in the gear menu (only `admin` sees it). Each row has a **Name**, a **URL** and a **Sign-in**. A card's body names which repository to change by this name.

Once registered, Souzu keeps a clone at `<dataDir>/repos/<name>.git`. It fetches when you save and when the engine starts, and again before a Run if it hasn't fetched in over a minute. A repository it can't fetch is still saved, the page shows what git said, and Runs go on with what was fetched last. **Fetch now** at the bottom of the page tries again straight away.

The Run's prompt lists each repository's name, URL, clone path and default branch, and tells the agent to add a worktree in its own working directory rather than clone again:

```
git -C <clone path> worktree add <working directory>/web -b feature/PROJ-123 origin/main
```

A worktree shares its contents with the clone, so from the second card on there's no re-downloading the whole repository. Souzu doesn't use the clone on your own machine, because a worktree made from it would put `feature/*` branches in your repository, and a branch held by a worktree is one you can't check out yourself.

The agent's working directory isn't a repository, so a repository's `CLAUDE.md`, `AGENTS.md` and `.claude/skills` don't load by themselves. Souzu's built-in instructions tell the agent to read them before changing anything.

Souzu doesn't manage git strategy. How to branch, whether to merge and whether to open an MR is up to the agent and the prompt. The templates do this by default: the card's work goes on `feature/<card key>`, each task gets `task/<task key>`, finished tasks merge back into the card's branch, and at the end the agent pushes and leaves a comment on the card listing the branch names. That's what the template prompts say, and you can change it.

### Signing in

Each repository picks one:

- **This machine's git sign-in**: this machine's ssh-agent, `~/.ssh` or credential helper.
- A saved key: save one first under **SSH keys** at the top of the page (a name and a private key), then pick its name on the repository. One account key can serve many repositories, while a deploy key is one per repository.

### Accounts

A row whose URL ends in `/*`, such as `git@github.com:acme/*`, stands for every repository under that account, so you don't add them one by one.

Nothing is cloned when you save. The agent's prompt lists them as `acme/<repo>`, and when it wants one it calls `open_repository("acme/web")`. Souzu uses that row's sign-in, clones to `<dataDir>/repos/acme/web.git` the first time, and returns the path and default branch. The cloning is Souzu's job, not the agent's, because only Souzu can handle the keys, the caching and never fetching the same repository twice at once.

If `open_repository` can't find the repository or can't clone it, it returns an error with what git said.

A repository that isn't on the **Repositories** page is none of Souzu's business, and the agent has to clone it itself.

## Stopping

**Stop** on the card detail makes the agent stop right away and adds hold at the same time. You only see the button while a Run is going on the card.

Here's how the stop goes:

1. The Run is marked cancelled. From then on, every write tool (`create_task`, `add_comment`, `set_task_status`) returns an error starting with `RUN_CANCELLED`, and the agent should wind down when it reads that. Read tools still work.
2. Souzu sends a terminate signal to the agent's whole process tree.
3. If it's still running after 10 seconds, it's killed.

The Run's outcome becomes `cancelled`, the card stays where it is, and Souzu leaves a comment saying who stopped it. To let it carry on, press **Release** to remove the hold.

There are gentler ways to stop too: adding hold yourself, moving the card to another column, or reassigning the card to someone else. Each makes Souzu cancel the Run but let the agent finish the step it's on. If it hasn't wound down after 300 seconds, the stop becomes forced. Both times are set on the **General** page, as **Soft stop grace** and **Hard stop grace**.

With a `dispatch` rule, the task detail has a **Stop** too. It stops only that one task and turns it **Manual**.

Pausing the whole engine, `souzu stop` on the CLI and how recovery works after a crash are in [Stop and Recover](/guide/daily/stop-and-recover).
