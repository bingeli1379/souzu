import type { Ref, WorkUnit } from '../domain/work-unit'
import { NotFound } from './not-found'
import type { Clock } from './ports/clock'
import type { StorePort } from './ports/store'
import type { TrackerPort } from './ports/tracker'

// Entered again without having left is one stay, however many saw it.
async function note(store: StorePort, item: WorkUnit, at: string): Promise<void> {
  const last = (await store.statusHistory([item.ref]))[item.ref]?.at(-1)
  if (last?.status !== item.status)
    await store.addStatusChange(item.ref, { status: item.status, at })
}

// Records when an item enters each status (D219), whoever moves it through souzu: a person,
// a rule, a recovery. Outermost, so what is kept is the station the board shows, not the
// tracker status several may share. Tasks are left out.
export function withStatusHistory(
  tracker: TrackerPort,
  store: StorePort,
  clock: Clock,
): TrackerPort {
  const noted = async (unit: WorkUnit): Promise<WorkUnit> => {
    if (unit.kind === 'item') await note(store, unit, clock.now().toISOString())
    return unit
  }
  return Object.assign(Object.create(tracker) as TrackerPort, {
    createItem: async (...args: Parameters<TrackerPort['createItem']>) =>
      noted(await tracker.createItem(...args)),
    transition: async (...args: Parameters<TrackerPort['transition']>) =>
      noted(await tracker.transition(...args)),
    async deleteItem(ref: Ref) {
      await tracker.deleteItem(ref)
      await store.setStatusHistory(ref, [])
    },
  } satisfies Partial<TrackerPort>)
}

// Each takes a read or two of the tracker, so a board seen for the first time is taken in
// over a few rounds rather than all at once.
const AT_ONCE = 20

// Catches up with what souzu did not do itself: an item moved on the tracker, and one there
// before its history was kept. The list only hints, since a tracker's search can lag behind a
// move of ours (D54): the item itself is read before anything is written. When it moved comes
// from the tracker where that knows; else it is when souzu saw it.
export async function observeStatuses(
  deps: { tracker: TrackerPort; store: StorePort; clock: Clock },
  stations: readonly string[],
): Promise<void> {
  const { tracker, store, clock } = deps
  const items = await tracker.list('item', stations)
  const history = await store.statusHistory(items.map((i) => i.ref))
  const off = items.filter((i) => history[i.ref]?.at(-1)?.status !== i.status).slice(0, AT_ONCE)
  await Promise.all(
    off.map(async ({ ref }) => {
      const item = await tracker.get(ref).catch((e: unknown) => {
        if (e instanceof NotFound) return undefined
        throw e
      })
      const last = history[ref]?.at(-1)
      if (item === undefined || item.status === last?.status) return
      const changed = await tracker.lastStatusChange?.(ref)
      // A move inside a group of stations sharing a status is not one the tracker saw: its
      // time is then an older move's.
      const known =
        changed !== undefined && (last === undefined || Date.parse(changed) > Date.parse(last.at))
      await note(store, item, known ? changed : clock.now().toISOString())
    }),
  )
}
