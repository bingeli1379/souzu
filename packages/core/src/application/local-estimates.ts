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
  const { assign, setDueDate } = tracker
  return Object.assign(Object.create(tracker) as TrackerPort, items, {
    ...(assign === undefined
      ? {}
      : {
          assign: async (ref: Ref, to: string | undefined) =>
            one(await assign.call(tracker, ref, to)),
        }),
    ...(setDueDate === undefined
      ? {}
      : {
          setDueDate: async (ref: Ref, day: string | undefined) =>
            one(await setDueDate.call(tracker, ref, day)),
        }),
    async setEstimate(ref: Ref, points: number | undefined) {
      const item = await tracker.get(ref)
      if (item.kind !== 'item') throw new NotFound(`${ref} is not an item`)
      await store.setItemEstimate(ref, points)
      return one(item)
    },
  } satisfies Partial<TrackerPort>)
}
