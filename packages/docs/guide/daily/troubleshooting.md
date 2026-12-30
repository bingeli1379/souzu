# Troubleshooting

What to check when an agent doesn't start on a card, a card ends up somewhere you didn't expect, or Souzu itself doesn't start. When in doubt, run [`souzu doctor`](/reference/doctor): it lists everything it finds wrong at once.

## An agent doesn't start on a card

Wait one round first. Souzu looks at the tracker every 5 seconds on a database and every 30 seconds on Jira, GitHub and GitLab, unless you changed **Poll every (seconds)** on the General page.

Then look at the top of the board. These notices stop every card, or every card of one agent:

| What you see                                                        | What to do                                                                                                                             |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **The engine is paused**                                            | Press **Resume**. A new instance starts paused                                                                                         |
| **No agent starts yet**                                             | Some statuses have no match in the tracker. Match them on the [Workflow page](/guide/trackers/jira#how-the-flow-maps-to-jira-statuses) |
| An agent **has a setup error**                                      | Open **Agents**. The error is at the top of that agent, often with a command that fixes it                                             |
| **No sprint is under way**, or the sprint is marked **Not started** | Start the sprint. Agents only work on the sprint under way                                                                             |

If there is no notice, look at the card:

- **The column has no radar icon.** No rule watches it, so nobody picks cards up there. In the default flow, agents start from **Ready to Split** and **In Progress**.
- **The card says On hold.** Open it and press **Release**. Pressing **Stop** puts a card on hold too.
- **The card isn't on the board.** Agents leave the backlog alone. Drag the card onto the board or into the sprint on the [Backlog page](/guide/daily/sprints).
- **The card is someone else's.** With **Only items assigned to** set for Jira, or **Assignee** for GitHub and GitLab, agents only take that person's cards.
- **Other agents are busy.** **Agents at once** on the General page is 2 by default, over all boards together. An agent waiting for your approval still counts, so answer the cards marked **Waiting for you**.
- **The issue type can't follow the rule.** On Jira, a type whose workflow lacks a status the rule uses is left alone. **Tracker check** on the Workflow page names it.

## A card went to Blocked

Open the card. The top entry in **Activity** says how the run ended, and the comments say why:

- **`failed`**: the agent couldn't go on, or its process ended without reporting. In the second case the end of its log is in the entry. The full log is in `logs/` in the data folder.
- **`blocked_manual`**: only tasks for a person are left. Finish the **Manual** ones and the card goes back on its own.
- **`needs_input`**: the agent has a question. Answer with **Answer and send to**.
- **Gave up after N tries**: runs kept being cut off, such as by the engine crashing. Move the card back to try again from 1.

If the log complains about signing in, set **Sign-in** for that agent on the **Agents** page.

## A card is missing

- On Jira with sprints, only the sprint under way is on the board. Look on the Backlog page.
- Someone may have filtered: check the people menu in the header and press **Clear filters**.
- In the finished column, **Clear** takes cards off the board for everyone. **Show** under the column brings them back.
- An archived card is at the bottom of the **History** page.

## Settings won't save

- **Tracker**: moving to another tracker or project needs an empty board and no agent running. On a board that keeps its own cards, the backlog and archived cards count too.
- **Workflow**: a status with cards on it can't be removed or matched to another tracker status. The message lists the cards, and the backlog and archived ones count too.
- **Someone else saved these settings meanwhile**: press **Reload** and make your change again.

## Souzu doesn't start

| Message                                         | What to do                                                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `... is taken by another program`               | Free the port, or set another one with `SOUZU_PORT` or `server.port`                                                           |
| `souzu is already running on ...`               | It's up already. Open the address, or run `souzu stop` first                                                                   |
| `another engine runs the rules on this project` | Another Souzu works on the same Jira project. Stop it. If it crashed, wait three poll rounds                                   |
| `a saved secret cannot be opened`               | Put the right `secret.key` or `SOUZU_SECRET_KEY` back. See [Backup](/guide/daily/backup)                                       |
| `plugin "...": resolve` or `check export`       | The plugin isn't installed here, or is for another version. Run `souzu plugin add` for it. See [Upgrade](/guide/daily/upgrade) |
| `config server.host is ... with no auth`        | The board would be open to the network with no sign-in. See [Security](/guide/advanced/security#who-can-reach-the-board)       |

[doctor](/reference/doctor) lists every message.

## Nothing here fits

Open an issue on [GitHub](https://github.com/bingeli1379/souzu/issues) with what `souzu doctor` prints and your version, which `npm ls --global @souzu/cli` shows. Take tokens and names out of any log you paste.
