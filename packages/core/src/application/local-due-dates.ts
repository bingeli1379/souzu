import type { Ref, WorkUnit } from '../domain/work-unit'
import { decoratedItems } from './decorated-items'
import { NotFound } from './not-found'
import type { SourcePort } from './ports/source'
import type { StorePort } from './ports/store'
import type { TrackerPort } from './ports/tracker'

// The day an item is due on a tracker without due dates of its own (D228), kept in the store
// as its assignee is (D218). An item brought in from a source whose issues have one is due when
// its issue is: written there first, and followed by the sync (D233).
export function withLocalDueDates(
  tracker: TrackerPort,
  store: StorePort,
  source?: SourcePort,
): TrackerPort {
  const { one, ...items } = decoratedItems(
    tracker,
    async (units) => {
      const refs = units.filter((u) => u.kind === 'item').map((u) => u.ref)
      if (refs.length === 0) return units
      const due = await store.itemDueDates(refs)
      return units.map((u): WorkUnit => {
        const dueDate = due[u.ref]
        return dueDate === undefined ? u : { ...u, dueDate }
      })
    },
    (ref) => store.setItemDueDate(ref, undefined),
  )
  return Object.assign(Object.create(tracker) as TrackerPort, items, {
    ...(tracker.assign === undefined
      ? {}
      : {
          assign: async (ref: Ref, to: string | undefined) =>
            one((await tracker.assign?.(ref, to)) as WorkUnit),
        }),
    async setDueDate(ref: Ref, day: string | undefined) {
      const item = await tracker.get(ref)
      if (item.kind !== 'item') throw new NotFound(`${ref} is not an item`)
      if (source?.setDueDate !== undefined) {
        const link = (await store.sourceLinks()).find((l) => l.ref === ref)
        if (link !== undefined) await source.setDueDate(link.issue, day)
      }
      await store.setItemDueDate(ref, day)
      return one(item)
    },
  } satisfies Partial<TrackerPort>)
}
