import type { SourceLink } from '../domain/source-link'
import type { Ref, WorkUnit } from '../domain/work-unit'
import { InvalidInput } from './invalid-input'
import { NotFound } from './not-found'
import type { SourcePort } from './ports/source'
import type { StorePort } from './ports/store'
import type { ItemPatch, TrackerPort } from './ports/tracker'

// An item brought in from a source carries its issue as it is now, body and comments each a
// section (D153), so the agent reads the whole thread the moment it starts (D154). Read on get
// only: list feeds the board every round and stays off the source.
//
// Whose it is comes from the issue as of the last sync, kept on its link, since the local
// tracker has no people of its own (D158). That is what the engine claims by, against the
// source's assignee, and what the board filters on. Assigning and renaming a card is written on
// its issue first, so a failed write leaves souzu as it was (D233). A card made on the board has
// no issue: who it is assigned to, one of the source's people too, is only kept here.
export function withSourcedItems(
  tracker: TrackerPort,
  source: SourcePort,
  store: StorePort,
): TrackerPort {
  const shownOf = (assignees: readonly string[]): string => {
    const mine = source.assignee
    return mine !== undefined && assignees.includes(mine) ? mine : (assignees[0] as string)
  }
  const whose = (unit: WorkUnit, assignees: readonly string[] = []): WorkUnit => {
    if (unit.kind !== 'item' || assignees.length === 0) return unit
    const assignee = shownOf(assignees)
    return { ...unit, assignee, assigneeName: assignee, assignees }
  }
  const kept = async (refs: readonly Ref[]): Promise<Record<Ref, string[]>> =>
    Object.fromEntries(
      Object.entries(await store.itemAssignees(refs)).map(([ref, who]) => [ref, [who]]),
    )
  const linkOf = async (ref: string): Promise<SourceLink | undefined> =>
    (await store.sourceLinks()).find((l) => l.ref === ref)
  const withIssue = async (unit: WorkUnit): Promise<WorkUnit> => {
    if (unit.kind !== 'item') return unit
    const link = await linkOf(unit.ref)
    if (link === undefined) return whose(unit, (await kept([unit.ref]))[unit.ref])
    const mapped = whose(unit, link.assignees)
    const found = await source.get(link.issue)
    if (found === undefined) return mapped
    const { issue, comments } = found
    return {
      ...mapped,
      url: issue.url,
      sections: [
        ...(unit.sections ?? []),
        { name: `${issue.name} · ${issue.url}`, body: issue.body },
        ...comments.map((c) => ({
          name: `${c.author} on ${issue.name}, ${c.createdAt}`,
          body: c.body,
        })),
      ],
    }
  }
  const people = source.people?.bind(source)
  const wrapped = Object.assign(Object.create(tracker) as TrackerPort, {
    get: async (ref: string) => withIssue(await tracker.get(ref)),
    list: async (...args: Parameters<TrackerPort['list']>) => {
      const [units, links] = await Promise.all([tracker.list(...args), store.sourceLinks()])
      const byRef = new Map(links.map((l) => [l.ref, l.assignees]))
      const own = units.filter((u) => u.kind === 'item' && !byRef.has(u.ref)).map((u) => u.ref)
      const here = own.length === 0 ? {} : await kept(own)
      return units.map((u) => whose(u, byRef.get(u.ref) ?? here[u.ref]))
    },
    async updateItem(ref: Ref, expectedVersion: string, patch: ItemPatch) {
      const { title } = patch
      if (title !== undefined && source.retitle !== undefined) {
        const [link, unit] = await Promise.all([linkOf(ref), tracker.get(ref)])
        // Not when the edit is about to be refused as late.
        if (link !== undefined && unit.version === expectedVersion && unit.title !== title)
          await source.retitle(link.issue, title)
      }
      return withIssue(await tracker.updateItem(ref, expectedVersion, patch))
    },
    async deleteItem(ref: Ref) {
      await tracker.deleteItem(ref)
      await store.setItemAssignee(ref, undefined)
    },
    ...(source.assign === undefined
      ? {}
      : {
          // An issue can be several people's: the one the card shows makes way, the rest stay.
          async assign(ref: Ref, assignee: string | undefined) {
            const unit = await tracker.get(ref)
            if (unit.kind !== 'item') throw new NotFound(`${ref} is not an item`)
            if (assignee !== undefined && !(await people?.())?.some((p) => p.id === assignee))
              throw new InvalidInput(`${assignee} is not someone issues can be assigned to`)
            const link = await linkOf(ref)
            if (link === undefined) await store.setItemAssignee(ref, assignee)
            else {
              const found = await source.get(link.issue)
              if (found === undefined) throw new InvalidInput(`the issue of ${ref} is gone`)
              const now = found.issue.assignees
              const rest = now.filter((a) => a !== assignee && a !== shownOf(now))
              const assignees =
                (await source.assign?.(link.issue, [
                  ...(assignee === undefined ? [] : [assignee]),
                  ...rest,
                ])) ?? []
              await store.saveSourceLink({ ...link, assignees })
            }
            return withIssue(unit)
          },
        }),
    ...(people === undefined ? {} : { people }),
  })
  // The engine works on the source's assignee's items, read on each use as a tracker's is.
  return Object.defineProperty(wrapped, 'assignee', { get: () => source.assignee })
}
