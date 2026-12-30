import type { SprintGroup } from '../domain/sprint'
import type { Kind, Ref, WorkUnit } from '../domain/work-unit'
import { NotFound } from './not-found'
import type { Clock } from './ports/clock'
import type { StorePort } from './ports/store'
import type { TrackerPort } from './ports/tracker'

// Archived items (D203): off the board, the backlog and the history, kept to be restored. Core
// records which, so they can be listed again; a tracker that archives itself (Jira) is asked to
// as well and keeps them out of its searches, and for one that does not, they are left out here.
export function withArchive(tracker: TrackerPort, store: StorePort, clock: Clock): TrackerPort {
  const own = tracker.archive !== undefined
  const archivedRefs = async (): Promise<ReadonlySet<Ref>> =>
    new Set((await store.archivedItems()).map((a) => a.ref))
  const keep = async (units: WorkUnit[], kind: Kind = 'item'): Promise<WorkUnit[]> => {
    if (own || units.length === 0) return units
    const gone = await archivedRefs()
    return units.filter((u) => !gone.has(kind === 'item' ? u.ref : (u.parent ?? '')))
  }
  return Object.assign(Object.create(tracker) as TrackerPort, {
    async list(kind: Kind, statuses: readonly string[]) {
      return keep(await tracker.list(kind, statuses), kind)
    },
    ...(tracker.plan === undefined
      ? {}
      : {
          async plan(done: string | undefined): Promise<SprintGroup[]> {
            const groups = await (tracker.plan as NonNullable<TrackerPort['plan']>)(done)
            return Promise.all(groups.map(async (g) => ({ ...g, items: await keep(g.items) })))
          },
        }),
    ...(tracker.itemsUnder === undefined
      ? {}
      : {
          async itemsUnder(...args: Parameters<NonNullable<TrackerPort['itemsUnder']>>) {
            return keep(
              await (tracker.itemsUnder as NonNullable<TrackerPort['itemsUnder']>)(...args),
            )
          },
        }),
    ...(tracker.sprintItems === undefined
      ? {}
      : {
          async sprintItems(id: string) {
            return keep(await (tracker.sprintItems as NonNullable<TrackerPort['sprintItems']>)(id))
          },
        }),
    async archive(refs: readonly Ref[]) {
      await tracker.archive?.(refs)
      await store.setArchived(refs, clock.now().toISOString())
    },
    async restore(refs: readonly Ref[]) {
      await tracker.restore?.(refs)
      await store.setArchived(refs, undefined)
    },
    // Or a card brought in again under the same ref (D229) would come in archived.
    async deleteItem(ref: Ref) {
      await tracker.deleteItem(ref)
      await store.setArchived([ref], undefined)
    },
    // Read one by one: Jira's search leaves archived issues out, reading one still finds it.
    async archived() {
      const kept = await store.archivedItems()
      const read = await Promise.all(
        kept.map(async ({ ref, at }) => {
          try {
            return [{ item: await tracker.get(ref), at }]
          } catch (e) {
            // Deleted since: nothing left to restore.
            if (e instanceof NotFound) return []
            throw e
          }
        }),
      )
      return read.flat()
    },
  } satisfies Partial<TrackerPort>)
}
