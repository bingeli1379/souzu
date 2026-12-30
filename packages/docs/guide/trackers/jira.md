# Jira Cloud

Point Souzu at one Jira Cloud project: fill in the Tracker page, map Souzu's flow to Jira statuses, and know what happens when two Souzu instances work the same project.

Jira ships with the CLI, so there's no plugin to install.

## Before you start

You need a Jira Cloud project and an API token from an Atlassian account. Souzu acts in Jira as that account, so the comments it writes and the tasks it creates show up under that name. Your own account works, and so does a separate bot account just for Souzu.

Comments Souzu writes start with a marker line such as "souzu · agent", so you can tell AI from people. When you comment from the board, the board shows the name you signed in with. On Jira's own website you'll still see the token's account.

## Fill in the Tracker page

Open **Tracker** from the gear menu (you need to be an admin) and set **Kind** to Jira.

![The Tracker page filled in for a Jira project](/images/tracker-jira.webp)

| Field                           | What to enter                                                                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Jira URL**                    | Your Jira address, like `https://<site>.atlassian.net`                                                                                                                                                 |
| **Email**                       | The email of the account the token belongs to                                                                                                                                                          |
| **API token**                   | The API token you created. After saving it's never shown again, only marked as set. Press Replace to change it                                                                                         |
| **Project key**                 | The project's key, like `KAN`                                                                                                                                                                          |
| **Issue types for items**       | Which issue types count as a card. New cards are created as the first type in the list                                                                                                                 |
| **Sub-task type for new tasks** | The sub-task type Souzu uses when it creates a task. Any sub-task under a card counts as one of its tasks, whatever its type                                                                           |
| **Link type that means blocks** | The link type that means "blocks". Task ordering depends on it. If Jira has `Blocks`, it's the only one listed                                                                                         |
| **Only items assigned to**      | Optional. Pick a person and the AI only takes cards assigned to them. Left empty, it takes everyone's                                                                                                  |
| **More text fields to read**    | Optional. Paragraph fields to read too. They show above the description and go to the AI along with it. Editing them on the card writes them back to Jira, which needs the field on the issue's screen |

You don't copy ids out of Jira. Once **Jira URL**, **Email**, **API token** and **Project key** are filled and you leave a field, Souzu looks things up in Jira and the dropdowns below list names. Required dropdowns are filled in for you after the lookup, so change them if the pick is wrong. One that has only a single choice isn't shown at all, which is common for the sub-task type and the link type. **Issue types for items** starts with every type selected. Types one level above a normal issue, like Epic, aren't listed.

**Only items assigned to** decides whose cards the AI takes. Whose cards you see on the board is a separate choice you make on the board itself.

Saving takes effect right away, with no restart.

### Changing the project or settings

If you change the project or similar settings, Souzu only saves when the board is empty and no AI is running. Cards don't move to the new project. Changing only the **API token** isn't limited this way, and neither is changing **Only items assigned to**.

**Issue types for items** can change with cards on the board. You can add a type at any time. Removing one is refused while cards of that type are on the board, and Souzu lists them.

## Which cards Souzu sees

Souzu looks at the project's first board:

- If the board uses sprints, Souzu sees only cards in a sprint that's under way. With no sprint under way, it sees none. Cards you create in Souzu go into the sprint that's under way.
- If the board has no sprints, Souzu sees every card.

So if a card is in Jira but missing from Souzu, check whether it's in an active sprint first.

You can also run the sprints from Souzu: plan cards on the Backlog page, create and start sprints there, and complete them on the board. Each of these is written back to Jira, and the Jira account needs the Manage sprints permission. See [Sprints and Backlog](/guide/daily/sprints).

A Jira board can have its backlog turned off too, and then Souzu has no Backlog page for it. An admin can turn it on from Souzu: open the **View** menu, pick **Turn on the backlog…**, and confirm. This turns the backlog on in Jira for everyone on the project. Every card stays on the board, and from then on you can keep cards off it in the backlog. The Jira account needs to be a project admin; if it isn't, Souzu says so, and a Jira admin can turn it on under the board's Features. Souzu does not turn sprints on, because Jira moves every card on the board to the backlog when they are.

## How the flow maps to Jira statuses

Souzu's flow is a list of statuses, and each one is a column on the board. Each status maps to a Jira status. You set that on the **Workflow** page in the gear menu, in the **Tracker status** dropdown under each status.

When you connect Jira, statuses of the same name are matched for you, so cards are in the right columns from the start. This works on a Jira site in another language too, because Souzu also looks at the name before translation.

- **To only follow cards**, you are done. A **No agent starts yet** notice stays above the board while some statuses are not matched, and you can leave it.
- **To let the AI work**, open the Workflow page and press **Match the rest for me**. It matches by name first, and puts a status with no match together with the one before it in the flow. Look it over, then save. Once saved, the AI starts on cards in the columns a rule watches.

If every status happens to match, Souzu pauses the engine, so the AI doesn't pick up cards people are working on the moment you connect. Look over the Workflow page, then press **Resume**.

```
Souzu status             Jira status
To Do          ───┐
                  ├───▶  To Do
Refining       ───┘
Ready to Split ──────▶  Ready to Split
In Progress    ──────▶  In Progress
```

Several Souzu statuses can map to the same Jira status. In the picture, To Do and Refining share Jira's To Do, so a Jira board with only a few columns can still run the whole flow. When statuses share one, Souzu itself remembers which one a card is in. A card with no such record counts as being in the first status of the shared group, the one listed earliest.

Moving a card between two statuses that share a Jira status doesn't touch Jira.

Two things to watch for:

- If you change which status comes first in a shared group, cards with no record jump to the new first one, all at once.
- When a status is re-mapped to another Jira status or removed, it can't still hold cards or tasks. Saving is refused and lists which ones.

If Jira has a status that none of Souzu's statuses map to, those cards show up in the column picked in **Cards in a status no station has show in**. The default is the column new cards start in. "Station" there means a status in the list above. When you drag a card out of that column, Souzu moves it from the status it's really in on Jira.

### Issue types with different workflows

The **Tracker status** dropdown lists the statuses of every issue type. One that only some types have says so, like **In Review (not on Bug)**.

When a type lacks a status a rule uses, the AI leaves cards of that type alone, since it could finish the work and then have nowhere to move the card. You can still move those cards yourself, and Souzu explains when a card can't go to a status. **Tracker check** at the top of the Workflow page names the type and what it lacks.

### Task statuses

Tasks (Jira sub-tasks) always go through five steps. Under **Task statuses in the tracker** on the same page, you pick which Jira status each step lives in. Steps can share one too, and Jira then shows the earliest of them. A step set to Not used never gets a task.

### Add a status for each unused one

When Jira has statuses none of your statuses use, the Workflow page shows **Add the tracker's other status**, or **Add the tracker's other N statuses** if there are several. Press it and each unused Jira status becomes a new status here, in the order of the Jira board's columns and with Jira's names. You can still edit them before you save.

### Push the statuses to Jira

The other direction: you've laid out your flow in Souzu and Jira doesn't have the matching statuses yet. Use **Push the statuses to the tracker**. The button sits under the status list on the Workflow page, and only an admin can push. If Souzu finds Jira missing a status or the board columns in a different order, the **Tracker check** warning at the top of the page carries the same button.

Pressing it doesn't change Jira straight away. You get a preview first, listing:

- Which statuses will be added. If Jira already has one with the same name, it's reused instead of created again. New statuses can be reached from any other status.
- Which Jira statuses stay because none of your statuses use them.

After you confirm (the button says **Add them and order the board**, or **Order the board** when there's nothing to add), Souzu adds the new statuses to Jira, orders the Jira board's columns to match your flow, and fills the new statuses into **Tracker status**. At that point the form is only filled in. Save to make it count.

A few things to know first:

- It changes the Jira project's workflow, for everyone who uses the project.
- It only works on team-managed projects. A company-managed workflow is shared by several projects, so a Jira admin has to change it, and Souzu says so.
- The types in **Issue types for items** must share one workflow. If they don't, Souzu can't tell which one to change and asks you to pick types that share one.
- Jira statuses that none of your statuses use are never deleted. Jira's public API can't delete a status, so remove them in Jira's own workflow editor.

## Two Souzu instances on the same cards

Only one Souzu should work a given set of cards. Otherwise both would send an AI to the same card. To prevent that, Souzu writes a heartbeat on the Jira project every round to show it's alive.

When a second Souzu starts, it looks for that heartbeat. If it's newer than three poll rounds and the two would compete for the same cards, the second one refuses to start and tells you which Souzu is running. They compete when either one has no **Only items assigned to** set, or when both are set to the same person. `souzu doctor` checks this too.

So to let two people each run their own Souzu on one project, set **Only items assigned to** to yourself on each.

A normal shutdown (`souzu stop` or Ctrl+C) clears the heartbeat, so the next Souzu can start at once. If Souzu is killed, the heartbeat stays and expires after three poll rounds.

If Souzu can't write the heartbeat, it keeps running without that protection and leaves a line in its log.

## How Jira content looks in Souzu

Jira stores descriptions and comments in its own format, and the board shows them as markdown. Most of it maps directly: headings, lists, code blocks, links, bold, italic and images.

What markdown can't express becomes an embed token. That covers @mentions, tables, panels, emoji, dates, status lozenges and smart links. A token looks like this:

```
[[embed:@Eli|eyJ0eXBlIjoibWVudGlvbiIs…]]
```

The part before the `|` is a label for people to read. The part after it is the original Jira content. On the board it shows as a small chip instead of that text. When the text is saved back to Jira, Souzu puts the original content back as it was, so editing the words around it won't break it.

Deleting the token deletes that content in Jira too. To change that content itself, edit it in Jira.

Underline, text colour, sub/superscript and alignment have no markdown form, so they're lost when you save from the board back to Jira. The text stays.

## The roadmap

An epic on the [roadmap](/guide/daily/roadmap#on-jira) keeps its Start date, Due date, tag and category in Jira. Put **Start date**, **Due date** and **Labels** on the epic's screen, and run `souzu doctor` to check they're there.

## Moving cards from Jira to a local board

If you would rather keep the cards in Souzu than connect Jira, bring them over with a file. An admin or a maintainer can do this on any board that keeps its own cards. A board connected to Jira has no such item in its menu, since its cards are already there.

1. In Jira, list the issues you want and export them as CSV with all fields. An export with only the current fields works too, but has no descriptions or comments.
2. In Souzu, open the gear menu, pick **Import from Jira**, and choose the file.
3. Look over what Souzu guessed: what each issue type becomes (a card, an epic, a task of a card, or left out), and which status each Jira status goes to. Custom fields can go under the description. If the board has **Acceptance criteria** turned on, those go into that field instead.

   ![What Souzu guessed from an export: issue types and statuses](/images/import-jira.webp)

4. Pick the board or the backlog, and press **Import**.

Cards keep their Jira refs, like `CDPP-12`. Titles, descriptions, epics, sub-tasks, labels, due dates, story points and comments come along. A card is assigned when exactly one person on the board has the same name. Attachments, sprints and priorities don't come along.

You can import the same file again: cards already on the board are left alone. After the import the two sides are separate, so a change in one doesn't show in the other.

If cards land in a status where an agent would start on them, Souzu pauses the engine first. Look over the board, then press **Resume**.

Jira names the columns in the language of the account that exports. Souzu reads English and Traditional Chinese.
