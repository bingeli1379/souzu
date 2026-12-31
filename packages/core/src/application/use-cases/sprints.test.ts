import { describe, expect, it } from 'vite-plus/test'
import type { Account } from '../../domain/account'
import type { Run } from '../../domain/run'
import type { Workflow } from '../../domain/workflow'
import type { Kind, WorkUnit } from '../../domain/work-unit'
import { sprintStore } from '../../testing/sprint-store'
import { storeStub } from '../../testing/store-stub'
import { trackerStub } from '../../testing/tracker-stub'
import { Forbidden } from '../forbidden'
import { InvalidInput } from '../invalid-input'
import { settleLocalSprints, withLocalSprints } from '../local-sprints'
import { createItem } from './create-item'
import { listBoard } from './list-board'
import {
  archiveItems,
  completedIn,
  completeSprint,
  createSprint,
  enableBacklog,
  listCompleted,
  listSprints,
  moveToSprint,
  restoreItems,
  startSprint,
} from './sprints'

const person = (access: Account['access']): Account => ({
  userId: access,
  username: access,
  displayName: access,
  access,
  disabled: false,
  createdAt: '2026-12-04T00:00:00Z',
})
const maintainer = person('maintainer')
const DATES = { startDate: '2026-12-24T00:00:00Z', endDate: '2027-01-07T00:00:00Z' }
const member = person('member')
// A Thursday.
const CLOCK = { now: () => new Date(2026, 11, 24, 16) }
const workflow: Workflow = {
  statuses: [
    { id: 'to-do', name: 'To Do', colour: 'red', outcomes: [] },
    { id: 'done', name: 'Done', colour: 'red', outcomes: [] },
  ],
  roles: { entry: 'to-do', failure: 'to-do', done: 'done' },
}
const unit = (ref: string, status: string): WorkUnit => ({
  ref,
  kind: 'item',
  title: ref,
  body: '',
  status,
  labels: [],
  version: '1',
})
const run = (id: string, item: string): Run => ({
  id,
  target: item,
  item,
  rule: 'execute',
  agent: 'claude',
  attempt: 1,
  workspace: '/w',
  state: 'running',
  produced: { questions: 0, tasks: 0 },
  leaseUntil: '2026-12-24T09:00:00Z',
  startedAt: '2026-12-24T08:00:00Z',
  lastActivityAt: '2026-12-24T08:00:00Z',
})

function board(units: WorkUnit[], live: Run[] = [], sprinting = true) {
  const kept = sprintStore()
  const cancelled: [string, string, string][] = []
  const store = storeStub({
    ...kept.methods,
    liveRuns: () => Promise.resolve(live),
    requestCancel: (id, mode, by) => {
      cancelled.push([id, mode, by])
      return Promise.resolve()
    },
    isPaused: () => Promise.resolve(false),
    latestRunsEndedIn: () => Promise.resolve([]),
    latestSettings: () => Promise.resolve(undefined),
  })
  const raw = trackerStub({
    list: (kind: Kind, statuses: readonly string[]) =>
      Promise.resolve(units.filter((u) => u.kind === kind && statuses.includes(u.status))),
    createItem: (i) => {
      const made = unit(`X-${units.length + 1}`, i.status)
      units.push(made)
      return Promise.resolve(made)
    },
  })
  const clock = CLOCK
  const tracker = withLocalSprints(raw, store, clock, sprinting, () => ['to-do', 'done'])
  const settle = (weeks: number | undefined) =>
    settleLocalSprints({ tracker: raw, store, clock }, ['to-do', 'done'], 'done', weeks)
  return { tracker, store, clock, cancelled, settle, ...kept }
}

describe('sprints (D201)', () => {
  it('leave making, starting and completing them to an admin or a maintainer; anyone moves items', async () => {
    const { tracker, store } = board([unit('X-1', 'to-do')])
    await expect(createSprint(tracker, member, {})).rejects.toBeInstanceOf(Forbidden)
    const s = await createSprint(tracker, maintainer, {})
    await expect(
      startSprint({ tracker, store, clock: CLOCK }, member, s.id, 2),
    ).rejects.toBeInstanceOf(Forbidden)
    await moveToSprint({ tracker, store }, ['X-1'], s.id)
    await expect(
      completeSprint({ tracker, store }, workflow, member, s.id, { to: 'backlog' }),
    ).rejects.toBeInstanceOf(Forbidden)
  })

  it('complete one: the unfinished go where the person says and their agents wind down; the done stay', async () => {
    const live: Run[] = []
    const { tracker, store, cancelled, placed, sprints } = board(
      [unit('X-1', 'done'), unit('X-2', 'to-do'), unit('X-3', 'to-do')],
      live,
    )
    const a = await createSprint(tracker, maintainer, {})
    const b = await createSprint(tracker, maintainer, {})
    await moveToSprint({ tracker, store }, ['X-1', 'X-2', 'X-3'], a.id)
    await startSprint({ tracker, store, clock: CLOCK }, maintainer, a.id, 2, DATES)
    live.push(run('r2', 'X-2'), run('r9', 'X-9'))
    expect(
      await completeSprint({ tracker, store }, workflow, maintainer, a.id, {
        to: 'sprint',
        sprint: b.id,
      }),
    ).toEqual({ moved: ['X-2', 'X-3'], stopped: ['X-2'], into: b.name })
    expect([placed.get('X-1'), placed.get('X-2'), placed.get('X-3')]).toEqual(['1', '2', '2'])
    expect(cancelled).toEqual([['r2', 'soft', 'moved']])
    expect(sprints[0]?.state).toBe('closed')
  })

  it('carries the unfinished to the backlog, or to a sprint made for them', async () => {
    const one = board([unit('X-1', 'to-do')])
    const a = await createSprint(one.tracker, maintainer, {})
    await moveToSprint(one, ['X-1'], a.id)
    await startSprint(one, maintainer, a.id, 2, DATES)
    await completeSprint(one, workflow, maintainer, a.id, { to: 'backlog' })
    expect(one.placed.has('X-1')).toBe(false)

    const two = board([unit('X-1', 'to-do')])
    const b = await createSprint(two.tracker, maintainer, {})
    await moveToSprint(two, ['X-1'], b.id)
    await startSprint(two, maintainer, b.id, 2, DATES)
    await completeSprint(two, workflow, maintainer, b.id, { to: 'new' })
    expect(two.placed.get('X-1')).toBe('2')
    expect(two.sprints.map((s) => [s.id, s.state])).toEqual([
      ['1', 'closed'],
      ['2', 'future'],
    ])
  })

  it('refuses to complete a sprint not under way, or to carry its items to itself', async () => {
    const { tracker, store } = board([])
    const a = await createSprint(tracker, maintainer, {})
    await expect(
      completeSprint({ tracker, store }, workflow, maintainer, a.id, { to: 'backlog' }),
    ).rejects.toBeInstanceOf(InvalidInput)
    await startSprint({ tracker, store, clock: CLOCK }, maintainer, a.id, 2, DATES)
    await expect(
      completeSprint({ tracker, store }, workflow, maintainer, a.id, {
        to: 'sprint',
        sprint: a.id,
      }),
    ).rejects.toBeInstanceOf(InvalidInput)
  })

  it('moves and archives an item named twice once, which some stores refuse otherwise', async () => {
    const { tracker, store } = board([unit('X-1', 'to-do')])
    const a = await createSprint(tracker, maintainer, {})
    const asked: (readonly string[])[] = []
    const counting = Object.assign(Object.create(tracker) as typeof tracker, {
      moveToSprint: async (refs: readonly string[]) => void asked.push(refs),
      archive: async (refs: readonly string[]) => void asked.push(refs),
      restore: async (refs: readonly string[]) => void asked.push(refs),
    })
    await moveToSprint({ tracker: counting, store }, ['X-1', 'X-1'], a.id)
    await archiveItems({ tracker: counting, store }, ['X-1', 'X-1'])
    await restoreItems(counting, ['X-1', 'X-1'])
    expect(asked).toEqual([['X-1'], ['X-1'], ['X-1']])
  })

  it('stops the agent of an item sent to the backlog, not of one moved into the sprint under way', async () => {
    const { tracker, store, cancelled } = board([unit('X-1', 'to-do')], [run('r1', 'X-1')])
    const a = await createSprint(tracker, maintainer, {})
    await startSprint({ tracker, store, clock: CLOCK }, maintainer, a.id, 2, DATES)
    expect(await moveToSprint({ tracker, store }, ['X-1'], a.id)).toEqual({ stopped: [] })
    expect(await moveToSprint({ tracker, store }, ['X-1'], undefined)).toEqual({
      stopped: ['X-1'],
    })
    expect(cancelled).toEqual([['r1', 'soft', 'moved']])
  })

  it('a board turned to sprints shows Sprint 1, the one under way', async () => {
    const { tracker, store, settle } = board([unit('X-1', 'to-do'), unit('X-2', 'done')])
    await settle(2)
    const view = await listBoard(tracker, store, workflow, [], [], 'hold', new Date())
    expect(view.planning).toBe('sprints')
    expect(view.sprints?.map((s) => s.id)).toEqual(['1'])
    expect(view.columns[0]?.items.map((i) => i.ref)).toEqual(['X-1'])
    expect((await listSprints(tracker, workflow)).groups.at(-1)?.items).toEqual([])
  })

  it('a board with a backlog alone moves items between the two, and starts no sprint', async () => {
    const { tracker, store, settle } = board([unit('X-1', 'to-do')], [run('r1', 'X-1')], false)
    await settle(undefined)
    const view = await listBoard(tracker, store, workflow, [], [], 'hold', new Date())
    expect(view.planning).toBe('backlog')
    expect(view.sprints).toBeUndefined()
    expect(await moveToSprint({ tracker, store }, ['X-1'], undefined)).toEqual({ stopped: ['X-1'] })
    expect((await listSprints(tracker, workflow)).groups.map((g) => g.items.length)).toEqual([0, 1])
    await expect(createSprint(tracker, maintainer, {})).rejects.toThrow('only a backlog')
    await expect(
      completeSprint({ tracker, store }, workflow, maintainer, 'board', { to: 'backlog' }),
    ).rejects.toThrow('only a backlog')
  })

  it('a start writes the dates it is given first', async () => {
    const { tracker, store } = board([])
    const a = await createSprint(tracker, maintainer, {})
    expect(
      await startSprint({ tracker, store, clock: CLOCK }, maintainer, a.id, 2, DATES),
    ).toMatchObject({
      state: 'active',
      startDate: '2026-12-24T00:00:00.000Z',
      endDate: '2027-01-07T00:00:00.000Z',
    })
  })

  it('makes an item into the backlog when asked, and refuses on a board without sprints', async () => {
    const { tracker, store, placed } = board([])
    const a = await createSprint(tracker, maintainer, {})
    await startSprint({ tracker, store, clock: CLOCK }, maintainer, a.id, 2, DATES)
    const made = await createItem(tracker, 'to-do', { title: 'later', body: '', backlog: true })
    expect(placed.has(made.ref)).toBe(false)
    await expect(
      createItem(trackerStub({}), 'to-do', { title: 'later', body: '', backlog: true }),
    ).rejects.toBeInstanceOf(InvalidInput)
  })

  it('looks back at closed sprints, the last completed first, each with what it finished (D203)', async () => {
    let now = Date.parse('2026-12-24T08:00:00Z')
    const units = [unit('X-1', 'done'), unit('X-2', 'to-do'), unit('X-3', 'done')]
    const kept = sprintStore()
    const store = storeStub({ ...kept.methods, liveRuns: () => Promise.resolve([]) })
    const tracker = withLocalSprints(
      trackerStub({ list: (kind: Kind) => Promise.resolve(units.filter((u) => u.kind === kind)) }),
      store,
      { now: () => new Date(now) },
      true,
      () => ['to-do', 'done'],
    )
    for (const refs of [['X-1', 'X-2'], ['X-3']]) {
      const s = await createSprint(tracker, maintainer, {})
      await moveToSprint({ tracker, store }, refs, s.id)
      await startSprint({ tracker, store, clock: CLOCK }, maintainer, s.id, 2, DATES)
      await completeSprint({ tracker, store }, workflow, maintainer, s.id, { to: 'backlog' })
      now += 86_400_000
    }
    const looked = await listCompleted(tracker, workflow)
    expect('sprints' in looked && looked.sprints.map((s) => s.name)).toEqual([
      'Sprint 2',
      'Sprint 1',
    ])
    expect((await completedIn(tracker, workflow, '1')).map((i) => i.ref)).toEqual(['X-1'])
    expect((await completedIn(tracker, workflow, '2')).map((i) => i.ref)).toEqual(['X-3'])
  })

  it('without sprints, looks back at every item in done', async () => {
    const { tracker, settle } = board([unit('X-1', 'done'), unit('X-2', 'to-do')], [], false)
    await settle(undefined)
    expect(await listCompleted(tracker, workflow)).toEqual({ items: [unit('X-1', 'done')] })
  })

  it('lists the sprint under way first, then those to come by when they start, the undated last', async () => {
    const { tracker, store } = board([])
    const late = await createSprint(tracker, maintainer, { startDate: '2027-02-01T00:00:00Z' })
    const undated = await createSprint(tracker, maintainer, {})
    const soon = await createSprint(tracker, maintainer, { startDate: '2027-01-10T00:00:00Z' })
    const now = await createSprint(tracker, maintainer, {})
    await startSprint({ tracker, store, clock: CLOCK }, maintainer, now.id, 2, DATES)
    expect((await listSprints(tracker, workflow)).nextName).toBe('Sprint 5')
    expect((await listSprints(tracker, workflow)).sprints.map((s) => s.id)).toEqual([
      now.id,
      soon.id,
      late.id,
      undated.id,
    ])
  })
})

describe('the next sprint while none is under way (D234)', () => {
  it('is on the board with its cards and takes new ones, while the engine sees nothing', async () => {
    const b = board([unit('X-1', 'to-do'), unit('X-2', 'to-do')])
    const { tracker, store } = b
    const read = () => listBoard(tracker, store, workflow, [], [], 'hold', CLOCK.now())
    expect((await read()).upcoming).toBeUndefined()
    const next = await createSprint(tracker, maintainer, {})
    await moveToSprint({ tracker, store }, ['X-1'], next.id)
    const made = await createItem(tracker, 'to-do', { title: 'New', body: '' })
    const shown = await read()
    expect(shown).toMatchObject({ planning: 'sprints', sprints: [], upcoming: { id: next.id } })
    expect(shown.columns[0]?.items.map((i) => i.ref)).toEqual(['X-1', made.ref])
    expect(await tracker.list('item', ['to-do'])).toEqual([])
    await startSprint(b, maintainer, next.id, 1)
    const under = await read()
    expect(under.upcoming).toBeUndefined()
    expect(under.columns[0]?.items.map((i) => i.ref)).toEqual(['X-1', made.ref])
  })

  it('starts today and ends that Friday whatever was planned, unless told other days', async () => {
    const b = board([])
    const planned = await createSprint(b.tracker, maintainer, DATES)
    expect(await startSprint(b, maintainer, planned.id, 1)).toMatchObject({
      startDate: new Date(2026, 11, 24).toISOString(),
      endDate: new Date(2026, 11, 25, 23, 59, 59).toISOString(),
    })
    const other = board([])
    const s = await createSprint(other.tracker, maintainer, {})
    const from = new Date(2026, 11, 28).toISOString()
    expect(await startSprint(other, maintainer, s.id, 1, { startDate: from })).toMatchObject({
      startDate: from,
      endDate: new Date(2027, 0, 1, 23, 59, 59).toISOString(),
    })
  })
})

describe("turning the tracker's backlog on (D214)", () => {
  it("is an admin's, only where the board has neither sprints nor a backlog", async () => {
    let turnedOn = 0
    let sprints: { id: string }[] | undefined
    const tracker = trackerStub({
      sprints: async () => sprints as never,
      enableBacklog: async () => {
        turnedOn++
      },
    })
    await expect(enableBacklog(tracker, maintainer)).rejects.toThrow(Forbidden)
    await enableBacklog(tracker, person('admin'))
    expect(turnedOn).toBe(1)
    sprints = [{ id: 'board' }]
    await expect(enableBacklog(tracker, person('admin'))).rejects.toThrow('a backlog already')
    await expect(enableBacklog(trackerStub({}), person('admin'))).rejects.toThrow(InvalidInput)
    expect(turnedOn).toBe(1)
  })
})
