# Statistics

The Statistics page shows how a board is doing: how much of a sprint got done, which cards are stuck, and how often an agent gets a card right the first time.

## Open the page

Pick **Statistics** in the **View** menu in the header, and **Board**, or the Souzu logo at the top left, to go back. The address carries `?view=statistics`, so a reload stays on it. Every board has it, whichever tracker it uses. The numbers are the whole board's. There are none per person.

## One sprint

On a board that runs [sprints](/guide/daily/sprints), the page opens on the sprint under way. Pick another one from the list at the top.

- **Planned**: cards in the sprint at the moment it started. On Jira, cards added any time on the first day count too, because Jira only tells which day it was.
- **Added mid-sprint**: cards that came in after the start.
- **Done**: how many of the cards still in it were done when it ended, or are done now.
- **Still open**, or **Not finished** once the sprint is over.
- **Cards**: every card by how it ended. **4th sprint** means the three before this one left it unfinished too, so it may be worth splitting. Hover **Added mid-sprint** to see the day.
- **Stuck the longest**: the five cards that sat still the longest while the sprint ran, in working days.

Once any card has an [estimate](/guide/daily/board#estimates), the points show beside the number of cards.

## The last sprints

- **Planned and done**: the last 8 sprints, in cards or points. Cards added mid-sprint sit on top of the planned ones. Click a sprint to see it above. The line over the chart says how much a sprint usually gets done, to plan the next one by.
- **Time in each status**: the big number is how long a card usually takes from leaving the first status to done. The bars are how long cards usually stay in each one, leaving out the first, where they only queue. The slowest status has the darker bar.
- **Done on the first try**: for each rule, the share of cards it got through in one run. A card doesn't count when the run failed or stopped to ask, or when the card was sent back to the rule. Runs a person stopped are left out.

Working days leave out weekends and the holidays set on the [roadmap](/guide/daily/roadmap).

## A board without sprints

The page counts the last 8 weeks instead, each starting on Monday:

- **Done this week** and last week.
- **Typical time to done**: from the moment a card leaves the first status until it's done. Half the cards took this long or less.
- **Stuck the longest**: the five cards that have sat still the longest. Click one to open it.
- **Done per week**: click a bar to list the cards of that week.

**Time in each status** and **Done on the first try** are the same.

## Why it looks empty at first

Souzu only knows about moves it has recorded. Until it has enough, a line at the top says when recording began. If work on a card started before anyone moved it, fix the time in the card's **Time in status**, and the numbers here follow.

On a board that keeps its own cards, sprints that ended before Souzu recorded what goes in and out of them aren't listed, and a card that was already done when recording began isn't counted in any week. On Jira, Souzu reads both from the issue's history, so past sprints are there from the start.

Your AI client can read the same numbers with [`get_statistics`](/reference/user-mcp-tools).
