import { describe, expect, it } from 'vite-plus/test'
import type { StatusChange } from '../domain/status-history'
import type { WorkUnit } from '../domain/work-unit'
import { storeStub } from '../testing/store-stub'
import { trackerStub } from '../testing/tracker-stub'
import { NotFound } from './not-found'
import type { TrackerPort } from './ports/tracker'
import { observeStatuses, withStatusHistory } from './status-history'

const unit = (ref: string, status: string, kind: 'item' | 'task' = 'item'): WorkUnit => ({
  ref,
  kind,
  title: ref,
  body: '',
  status,
  labels: [],
  version: '1',
})
const T = (minute: number) => `2026-12-28T04:${String(minute).padStart(2, '0')}:00.000Z`

function setup(units: WorkUnit[], extra: Partial<TrackerPort> = {}) {
  const history: Record<string, StatusChange[]> = {}
  let minute = 0
  const clock = { now: () => new Date(T(minute)) }
  const store = storeStub({
    statusHistory: async (refs) =>
      Object.fromEntries(refs.flatMap((r) => (history[r] ? [[r, [...history[r]]]] : []))),
    addStatusChange: async (ref, change) => {
      ;(history[ref] ??= []).push(change)
    },
    setStatusHistory: async (ref, changes) => {
      if (changes.length === 0) delete history[ref]
      else history[ref] = [...changes]
    },
  })
  const find = (ref: string): WorkUnit => {
    const u = units.find((x) => x.ref === ref)
    if (u === undefined) throw new NotFound(ref)
    return u
  }
  const tracker = trackerStub({
    list: async () => units.map((u) => ({ ...u })),
    get: async (ref) => ({ ...find(ref) }),
    createItem: async (item) => {
      const made = unit(`X-${units.length + 1}`, item.status)
      units.push(made)
      return { ...made }
    },
    transition: async (ref, _from, to) => {
      find(ref).status = to
      return { ...find(ref) }
    },
    deleteItem: async () => {},
    ...extra,
  })
  return {
    history,
    tracker: withStatusHistory(tracker, store, clock),
    observe: () => observeStatuses({ tracker, store, clock }, ['to-do', 'done']),
    at: (m: number) => (minute = m),
  }
}

describe('when an item entered each status (D219)', () => {
  it('records a new item and every move of it, never a task', async () => {
    const { tracker, history, at } = setup([unit('X-1', 'to-do', 'task')])
    const made = await tracker.createItem({ title: 'a', body: '', status: 'to-do' })
    at(5)
    await tracker.transition(made.ref, 'to-do', 'done')
    await tracker.transition('X-1', 'to-do', 'done')
    expect(history).toEqual({
      'X-2': [
        { status: 'to-do', at: T(0) },
        { status: 'done', at: T(5) },
      ],
    })
    await tracker.deleteItem(made.ref)
    expect(history).toEqual({})
  })

  it('takes in items there before it was kept, once', async () => {
    const { observe, history, at } = setup([unit('X-1', 'to-do')])
    await observe()
    at(9)
    await observe()
    expect(history).toEqual({ 'X-1': [{ status: 'to-do', at: T(0) }] })
  })

  it('takes the time of a move made on the tracker from the tracker, when it knows', async () => {
    const units = [unit('X-1', 'to-do')]
    let changed = T(3)
    const { observe, history, at } = setup(units, { lastStatusChange: async () => changed })
    at(10)
    await observe()
    units[0]!.status = 'done'
    changed = T(7)
    await observe()
    // Older than the last entry: a move the tracker did not see, so it is when souzu did.
    units[0]!.status = 'to-do'
    at(12)
    await observe()
    expect(history['X-1']).toEqual([
      { status: 'to-do', at: T(3) },
      { status: 'done', at: T(7) },
      { status: 'to-do', at: T(12) },
    ])
  })

  it('writes nothing for a list lagging behind, or an item gone since', async () => {
    const units = [unit('X-1', 'done')]
    const { observe, tracker, history } = setup(units, {
      list: async () => [unit('X-1', 'to-do'), unit('X-9', 'to-do')],
    })
    await tracker.transition('X-1', 'to-do', 'done')
    await observe()
    expect(history).toEqual({ 'X-1': [{ status: 'done', at: T(0) }] })
  })
})
