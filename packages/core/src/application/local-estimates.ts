import type { Ref, WorkUnit } from '../domain/work-unit'
import { decoratedItems } from './decorated-items'
import { NotFound } from './not-found'
import type { StorePort } from './ports/store'
import type { TrackerPort } from './ports/tracker'

// How big an item is on a tracker without estimates of its own (D236), kept in the store as its
// due date is (D228).
export function withLocalEstimates(tracker: TrackerPort, store: StorePort): TrackerPort {
  const { one, ...items } = decoratedItems(
    tracker,
    async (units) => {
      const refs = units.filter((u) => u.kind === 'item').map((u) => u.ref)
      if (refs.length === 0) return units
      const kept = await store.itemEstimates(refs)
      return units.map((u): WorkUnit => {
        const estimate = kept[u.ref]
        return estimate === undefined ? u : { ...u, estimate }
      })
    },
    (ref) => store.setItemEstimate(ref, undefined),
  )
  return Object.assign(Object.create(tracker) as TrackerPort, items, {
    async setEstimate(ref: Ref, points: number | undefined) {
      const item = await tracker.get(ref)
      if (item.kind !== 'item') throw new NotFound(`${ref} is not an item`)
      await store.setItemEstimate(ref, points)
      return one(item)
    },
  } satisfies Partial<TrackerPort>)
}
