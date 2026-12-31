import type { SourceLink } from '../../domain/source-link'
import type { WorkUnit } from '../../domain/work-unit'
import type { Roles } from '../../domain/workflow'
import { apart, type Failed } from '../apart'
import { EditConflict } from '../edit-conflict'
import { nextEpicRef } from '../local-epics'
import type { SourceIssue, SourcePort } from '../ports/source'
import type { KeptEpic, StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'
import { StatusConflict } from '../status-conflict'

export interface SyncSourceDeps {
  tracker: TrackerPort
  store: StorePort
  source: SourcePort
  // A station's display name, for the line a move leaves.
  named: (status: string) => string
  failed: Failed
}

// One round of keeping a source's issues and the board in step (D154): open issues come in at
// the entry station, and who each is assigned to follows it (D158); an item reaching done closes
// its issue, leaving what a person chose to leave, nothing else (D158); an issue closed or
// reopened over there moves its item; an item taken out of done reopens its issue. The link's
// closed flag is how the two sides stood after the last sync, so whichever changed since is
// the one that moved, and the issue wins a round where both did.
export async function syncSource(
  deps: SyncSourceDeps,
  roles: Roles,
  stations: readonly string[],
): Promise<void> {
  const { tracker, store, source, failed } = deps
  const listedNow = await source.list()
  // The items before the links: a person moving one into done saves what goes on its issue
  // first, so links read after the items never lag them. The other way round, a move landing
  // in between closed the issue without the person's words.
  const items = new Map((await tracker.list('item', stations)).map((i) => [i.ref, i]))
  const links = await store.sourceLinks()
  const linked = new Set(links.map((l) => l.issue))
  const epics = new Map(
    (await store.epics()).flatMap((e) => (e.issue === undefined ? [] : [[e.issue, e] as const])),
  )
  // Known by the key it is kept under, from here on.
  const open = listedNow.map((issue) => {
    const kept = [issue.key, ...(issue.formerKeys ?? [])].find((k) => linked.has(k) || epics.has(k))
    return kept === undefined || kept === issue.key ? issue : { ...issue, key: kept }
  })
  const nesting = source.setParent !== undefined
  for (const issue of open) {
    await apart(issue.key, failed, async () => {
      if (linked.has(issue.key)) return
      if (nesting && (epics.has(issue.key) || issue.nests === true)) {
        await keepEpic(deps, issue, epics)
        return
      }
      const item = await tracker.createItem({ title: issue.title, body: '', status: roles.entry })
      try {
        await store.saveSourceLink({
          issue: issue.key,
          ref: item.ref,
          closed: false,
          assignees: issue.assignees,
        })
      } catch (e) {
        // Without its link the next round brings the issue in again: take this card back first.
        await tracker.deleteItem(item.ref).catch(() => {})
        throw e
      }
      await tracker.addComment({
        target: item.ref,
        author: 'engine',
        kind: 'system',
        body: `Brought in from ${issue.name}.`,
      })
    })
  }
  const openKeys = new Set(open.map((i) => i.key))
  const listed = new Map(open.map((i) => [i.key, i.assignees]))
  for (const known of links) {
    await apart(known.ref, failed, async () => {
      const link = await followAssignees(deps, known, listed.get(known.issue))
      // Deleted on the board: it stays gone, and the issue is left alone.
      const item = items.get(link.ref)
      if (item === undefined) return
      await step(deps, roles, link, item, openKeys).catch((e: unknown) => {
        // Someone moved it in the meantime: next round sees where it is now.
        if (!(e instanceof StatusConflict)) throw e
      })
    })
  }
  await followIssues(deps, open, links, items)
  if (nesting) await followParents(deps, open, links, items, epics)
}

// Who a card is assigned to follows its issue (D158). Assigning it here was written there first,
// so a list still showing who had it before is behind, and believing it would hand the card back
// to them, and to their agent: the issue read again tells. A closed issue is out of the list and
// keeps whoever it had.
async function followAssignees(
  { store, source }: SyncSourceDeps,
  known: SourceLink,
  listed: readonly string[] | undefined,
): Promise<SourceLink> {
  const same = (who: readonly string[]) => who.join('\n') === known.assignees.join('\n')
  if (listed === undefined || same(listed)) return known
  const assignees = (await source.get(known.issue))?.issue.assignees
  if (assignees === undefined || same(assignees)) return known
  // The person may have chosen what to leave on the issue while it was read.
  const now = (await store.sourceLinks()).find((l) => l.issue === known.issue) ?? known
  const link = { ...now, assignees }
  await store.saveSourceLink(link)
  return link
}

// A card is called what its issue is, and due when it is where issues have a day (D233). A
// change made here was written there first, so a list still showing the old one is behind, which
// the issue read again tells.
async function followIssues(
  deps: SyncSourceDeps,
  open: readonly SourceIssue[],
  links: readonly SourceLink[],
  items: ReadonlyMap<string, WorkUnit>,
): Promise<void> {
  const { tracker, store, source, failed } = deps
  const byIssue = new Map(links.map((l) => [l.issue, l.ref]))
  const listed = open.flatMap((issue) => {
    const item = items.get(byIssue.get(issue.key) ?? '')
    return item === undefined ? [] : [{ issue, item }]
  })
  const dated = source.setDueDate !== undefined
  const due = dated ? await store.itemDueDates(listed.map((l) => l.item.ref)) : {}
  for (const { issue, item } of listed) {
    await apart(item.ref, failed, async () => {
      const renamed = source.retitle !== undefined && issue.title !== item.title
      if (!renamed && !(dated && issue.dueDate !== due[item.ref])) return
      const found = await source.get(issue.key)
      if (found === undefined) return
      const { title, dueDate } = found.issue
      if (dated && dueDate !== due[item.ref]) await store.setItemDueDate(item.ref, dueDate)
      if (!renamed) return
      // Moved or edited since it was listed, or renamed here meanwhile: read afresh.
      const now = await tracker.get(item.ref)
      if (now.title === title) return
      await tracker.updateItem(item.ref, now.version, { title }).catch((e: unknown) => {
        if (!(e instanceof EditConflict)) throw e
      })
    })
  }
}

// An issue others sit under is an epic, not an item (D207). One souzu keeps follows its title
// over there; one it does not know yet becomes one. The list lags writes, so either change is
// read off the issue itself first: a rename or a delete made here a moment ago is not undone.
async function keepEpic(
  deps: SyncSourceDeps,
  issue: SourceIssue,
  epics: Map<string, KeptEpic>,
): Promise<void> {
  const { store, source } = deps
  const kept = epics.get(issue.key)
  if (kept?.title === issue.title) return
  const found = await source.get(issue.key)
  if (found === undefined || found.issue.closed) return
  const title = found.issue.title
  if (kept !== undefined) {
    if (kept.title !== title) await store.saveEpic({ ...kept, title })
    return
  }
  const epic: KeptEpic = { ref: nextEpicRef(await store.epics()), title, issue: issue.key }
  await store.saveEpic(epic)
  epics.set(issue.key, epic)
}

// Which epic an item is under follows which issue its own sits under over there (D207). A
// change made here was written there first, so a list still showing the old parent is behind,
// which the issue read again tells. An item under an epic souzu keeps alone sits under no
// issue over there, and stays.
async function followParents(
  deps: SyncSourceDeps,
  open: readonly SourceIssue[],
  links: readonly SourceLink[],
  items: ReadonlyMap<string, WorkUnit>,
  epics: ReadonlyMap<string, KeptEpic>,
): Promise<void> {
  const { tracker, store, source, failed } = deps
  const byIssue = new Map(links.map((l) => [l.issue, l.ref]))
  const listed = open.flatMap((issue) => {
    const ref = byIssue.get(issue.key)
    return ref === undefined || !items.has(ref) ? [] : [{ issue, ref }]
  })
  if (listed.length === 0) return
  const [under, all] = await Promise.all([store.itemEpics(listed.map((l) => l.ref)), store.epics()])
  const byRef = new Map(all.map((e) => [e.ref, e]))
  const epicUnder = (parent: string | undefined) =>
    parent === undefined ? undefined : epics.get(parent)
  for (const { issue, ref } of listed) {
    await apart(ref, failed, async () => {
      const have = under[ref]
      if (epicUnder(issue.parent)?.ref === have) return
      const found = await source.get(issue.key)
      if (found === undefined) return
      const want = epicUnder(found.issue.parent)
      if (want?.ref === have) return
      if (want === undefined && have !== undefined && byRef.get(have)?.issue === undefined) return
      await store.setItemEpic([ref], want?.ref)
      await tracker.addComment({
        target: ref,
        author: 'engine',
        kind: 'system',
        body:
          want === undefined
            ? `Taken out of its epic on ${issue.name}.`
            : `Put under the epic **${want.title}** on ${issue.name}.`,
      })
    })
  }
}

async function step(
  deps: SyncSourceDeps,
  roles: Roles,
  link: SourceLink,
  item: WorkUnit,
  openKeys: ReadonlySet<string>,
): Promise<void> {
  const { tracker, store, source, named } = deps
  // The list lags writes by a few seconds (GitHub's, 2026-12-05: about 5 to show a new issue,
  // 3 to drop a closed one), so it only says where to look: a change it suggests is read off
  // the issue itself before anything moves. Listed while last seen open, or unlisted while
  // last seen closed, agrees with the link and is left at that.
  let closed = link.closed
  if (openKeys.has(link.issue) === link.closed) {
    const found = await source.get(link.issue)
    // Gone altogether: nothing is known.
    if (found === undefined) return
    // Unlisted but open is only out of the list's reach, as an issue assigned to someone else.
    closed = found.issue.closed
  }
  const done = roles.done
  const inDone = done !== undefined && item.status === done
  // What was chosen to leave goes with the close it was for, or with the item leaving done.
  const save = async (next: boolean): Promise<void> => {
    const { closing: _, ...rest } = link
    await store.saveSourceLink({ ...rest, closed: next })
  }
  const move = async (to: string, why: string) => {
    const from = item.status
    await tracker.transition(item.ref, from, to)
    await tracker.addComment({
      target: item.ref,
      author: 'engine',
      kind: 'system',
      body: `Moved ${named(from)} → ${named(to)}: ${why}.`,
    })
  }
  if (closed !== link.closed) {
    if (closed) {
      if (done !== undefined && !inDone) await move(done, 'the issue was closed')
    } else if (inDone) await move(roles.entry, 'the issue was reopened')
    await save(closed)
    return
  }
  if (inDone && !closed) {
    if (link.closing !== undefined && link.closing !== '') {
      await source.comment(link.issue, link.closing)
      // Said: a close that fails is tried again next round, without saying it again (D242).
      await save(false)
    }
    await source.close(link.issue)
    await save(true)
  } else if (!inDone && closed) {
    await source.reopen(link.issue)
    await save(false)
  }
}
