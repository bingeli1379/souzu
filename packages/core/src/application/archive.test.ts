import { describe, expect, it } from 'vite-plus/test'
import type { Kind, WorkUnit } from '../domain/work-unit'
import { sprintStore } from '../testing/sprint-store'
import { storeStub } from '../testing/store-stub'
import { trackerStub } from '../testing/tracker-stub'
import { withArchive } from './archive'
import { NotFound } from './not-found'
import type { TrackerPort } from './ports/tracker'
import { archiveItems, listArchived, restoreItems } from './use-cases/sprints'

const unit = (ref: string, parent?: string): WorkUnit => ({
  ref,
  kind: parent === undefined ? 'item' : 'task',
  ...(parent === undefined ? {} : { parent }),
  title: ref,
  body: '',
  status: 'done',
  labels: [],
  version: '1',
})
const clock = { now: () => new Date('2026-12-24T08:00:00.000Z') }

function setup(extra: Partial<TrackerPort> = {}) {
  const units = [unit('X-1'), unit('X-2'), unit('X-3', 'X-1')]
  const kept = sprintStore()
  const cancelled: string[] = []
  const store = storeStub({
    ...kept.methods,
    liveRuns: () =>
      Promise.resolve([{ id: 'r1', item: 'X-1' } as Awaited<ReturnType<typeof store.liveRuns>>[0]]),
    requestCancel: (id) => {
      cancelled.push(id)
      return Promise.resolve()
    },
  })
  const tracker = withArchive(
    trackerStub({
      list: (kind: Kind) => Promise.resolve(units.filter((u) => u.kind === kind)),
      get: (ref) => {
        const found = units.find((u) => u.ref === ref)
        return found ? Promise.resolve(found) : Promise.reject(new NotFound(ref))
      },
      ...extra,
    }),
    store,
    clock,
  )
  return { tracker, store, kept, units, cancelled }
}

describe('archived items (D203)', () => {
  it('leave every list, tasks with their item, until restored; their agents stop', async () => {
    const { tracker, store, cancelled } = setup()
    expect(await archiveItems({ tracker, store }, ['X-1'])).toEqual({ stopped: ['X-1'] })
    expect(cancelled).toEqual(['r1'])
    expect((await tracker.list('item', ['done'])).map((u) => u.ref)).toEqual(['X-2'])
    expect(await tracker.list('task', ['done'])).toEqual([])
    expect(await listArchived(tracker)).toEqual([
      { item: unit('X-1'), at: '2026-12-24T08:00:00.000Z' },
    ])
    await restoreItems(tracker, ['X-1'])
    expect((await tracker.list('item', ['done'])).map((u) => u.ref)).toEqual(['X-1', 'X-2'])
    expect(await listArchived(tracker)).toEqual([])
  })

  it('asks a tracker that archives itself, and leaves its searches to it', async () => {
    const asked: string[] = []
    const { tracker, store } = setup({
      archive: (refs) => {
        asked.push(`archive ${refs.join()}`)
        return Promise.resolve()
      },
      restore: (refs) => {
        asked.push(`restore ${refs.join()}`)
        return Promise.resolve()
      },
    })
    await archiveItems({ tracker, store }, ['X-2'])
    // Its search would leave X-2 out; this stub does not, and nothing here does it instead.
    expect((await tracker.list('item', ['done'])).map((u) => u.ref)).toEqual(['X-1', 'X-2'])
    await restoreItems(tracker, ['X-2'])
    expect(asked).toEqual(['archive X-2', 'restore X-2'])
  })

  it('lists nothing for an item deleted since it was archived', async () => {
    const { tracker, store, units } = setup()
    await archiveItems({ tracker, store }, ['X-2'])
    units.splice(1, 1)
    expect(await listArchived(tracker)).toEqual([])
  })

  // An import brings a card in under the ref it had (D229).
  it('are forgotten when deleted, so one under the same ref is not archived from the start', async () => {
    const { tracker, store, units } = setup({ deleteItem: async (ref) => void drop(ref) })
    const drop = (ref: string) =>
      units.splice(
        units.findIndex((u) => u.ref === ref),
        1,
      )
    await archiveItems({ tracker, store }, ['X-2'])
    await tracker.deleteItem('X-2')
    units.push(unit('X-2'))
    expect((await tracker.list('item', ['done'])).map((u) => u.ref)).toEqual(['X-1', 'X-2'])
  })
})
