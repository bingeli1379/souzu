# Which Setup Fits

Souzu can keep its cards in different places, depending on where your team already keeps its work. This page matches each situation to a setup and links to the page with the details.

| Situation                           | What to connect                                                    | Where the cards live                         |
| ----------------------------------- | ------------------------------------------------------------------ | -------------------------------------------- |
| Just you, on your own machine       | [SQLite](/guide/trackers/sqlite)                                   | A file on this machine                       |
| Several people sharing one board    | One Souzu everyone can reach, with SQLite or a shared database     | That machine, or that database               |
| Your team already uses Jira         | [Jira Cloud](/guide/trackers/jira)                                 | Jira                                         |
| Your issues are on GitHub or GitLab | [GitHub](/guide/trackers/github), [GitLab](/guide/trackers/gitlab) | Souzu's own tracker. The issues are a source |

## Just you, on your own machine

After `souzu init` you're on SQLite. No account, no token. Start creating cards.

The cards are a file on this machine, and no other machine sees them. By default Souzu listens only on the local address, so only you can reach it.

## Several people sharing one board

Put Souzu on a machine everyone can reach, or [run it in a container](/guide/container). Turn on sign-in, and everyone opens the same board in a browser with their own account. Sign-in and permissions are covered in [Security](/guide/advanced/security).

The cards still live in SQLite on that machine by default. To keep them in a database everyone can reach, pick Postgres, MySQL, SQL Server or MongoDB on the Tracker page. Those need a plugin, installed the same way as in [Databases](/guide/advanced/stores).

Only one Souzu starts agents in this setup, so two of them never race for the same card.

## Your team already uses Jira

Once Jira is connected, the cards are the Jira issues. What you change on the board is written back to Jira, and what changes in Jira shows up on the board at the next poll.

Your Jira board can have fewer columns than Souzu's flow. Several Souzu statuses can share one Jira status.

If each person wants to run their own Souzu on the same project, everyone sets **Only items assigned to** to themselves. Each Souzu then takes only the cards assigned to its person, and they don't race. Without it, the second Souzu refuses to start. See [Jira Cloud](/guide/trackers/jira#two-souzu-instances-on-the-same-cards).

## Your issues are on GitHub or GitLab

These are sources, not where the cards live. Each poll, Souzu brings the open issues in as cards in its own tracker.

When you drag a card to Done, Souzu closes the issue, with a comment if you want one. When the issue is closed on GitHub or GitLab, the card moves to Done on its own.

Cards you create on the board stay in Souzu. They aren't created on GitHub or GitLab.

## Switching later

Change it on the Tracker page. It saves only while the board is empty and no AI is running. The cards don't move over: Souzu just starts reading the other side.
