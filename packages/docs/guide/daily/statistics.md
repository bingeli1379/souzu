# Statistics

The Statistics page shows how a board is doing: which cards are stuck, how fast work goes through, and how often an agent gets a card right the first time.

## Open the page

Pick **Statistics** in the **View** menu in the header, and **Board** to go back. The address carries `?view=statistics`, so a reload stays on it. Every board has it, whichever tracker it uses. The numbers are the whole board's. There are none per person.

## What it shows

- **Under way**: cards past the first status and not done yet, and how many of them an agent is working on.
- **Waiting for a person**: how many of those sit in a status marked as waiting for a person.
- **Done this week** and last week. A week starts on Monday.
- **Usual time to done**: from the moment a card leaves the first status until it's done. Half the cards took this long or less.
- **Longest in one status**: the five cards that have sat still the longest, in working days. Click one to open it.
- **Done per week**: the last 8 weeks. Click a bar to list the cards of that week.
- **Time in each status**: how long cards usually stay in each one, leaving out the first, where they only queue. The slowest status has the darker bar.
- **Agents, right the first time**: for each rule, the share of cards it got through in one run. A card doesn't count when the run failed or stopped to ask, or when the card was sent back to the rule. Runs a person stopped are left out.

Working days leave out weekends and the holidays set on the [roadmap](/guide/daily/roadmap).

## Why the first weeks look empty

Souzu only knows about moves it has recorded. Until there are 8 weeks of them, a line at the top says when recording began. If work on a card started before anyone moved it, fix the time in the card's **Time in status**, and the numbers here follow.

On a board that keeps its own cards, a card that was already done when recording began isn't counted in any week, because nobody knows when it was finished. On Jira, Souzu reads the time from the issue's history.

Your AI client can read the same numbers with [`get_statistics`](/reference/user-mcp-tools).
