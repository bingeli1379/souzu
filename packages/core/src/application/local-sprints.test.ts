import { describe, expect, it } from 'vite-plus/test'
import type { Kind, WorkUnit } from '../domain/work-unit'
import { sprintStore } from '../testing/sprint-store'
import { storeStub } from '../testing/store-stub'
import { trackerStub } from '../testing/tracker-stub'
import { InvalidInput } from './invalid-input'
import { BOARD_SPRINT, settleLocalSprints, withLocalSprints } from './local-sprints'
import { NotFound } from './not-found'

const unit = (ref: string, status: string, parent?: string): WorkUnit => ({
  ref,
  kind: parent === undefined ? 'item' : 'task',
  ...(parent === undefined ? {} : { parent }),
  title: ref,
  body: '',
  status,
  labels: [],
  version: '1',
})
const now = new Date('2026-12-24T08:00:00.000Z')
const clock = { now: () => now }
const STATIONS = ['to-do', 'done']

// A tracker holding units, and a store keeping sprints and which sprint each item is in.
function setup(units: WorkUnit[], sprinting = true) {
  const { methods, sprints, placed } = sprintStore()
  const store = storeStub(methods)
  const raw = trackerStub({
    list: (kind: Kind) => Promise.resolve(units.filter((u) => u.kind === kind)),
    createItem: (i) => {
      const made = unit(`X-${units.length + 1}`, i.status)
      units.push(made)
      return Promise.resolve(made)
    },
  })
  const tracker = withLocalSprints(raw, store, clock, sprinting, () => STATIONS)
  // As the board opening its tracker does, for weeks or for no sprints.
  const settle = (weeks: number | undefined) =>
    settleLocalSprints({ tracker: raw, store, clock }, STATIONS, 'done', weeks)
  return { tracker, sprints, placed, settle }
}
const refs = (units: WorkUnit[]) => units.map((u) => u.ref)

describe('a local board with sprints (D201)', () => {
  it('lists only the items of the active sprint, tasks going with their item, and none while no sprint runs', async () => {
    const { tracker, placed } = setup([
      unit('X-1', 'to-do'),
      unit('X-2', 'to-do'),
      unit('X-3', 'to-do', 'X-1'),
      unit('X-4', 'to-do', 'X-2'),
    ])
    const s = await tracker.createSprint!({ startDate: 'Dec 24 2026', endDate: 'Jan 7 2027' })
    placed.set('X-1', s.id)
    expect(await tracker.list('item', ['to-do'])).toEqual([])
    await tracker.startSprint!(s.id)
    expect(refs(await tracker.list('item', ['to-do']))).toEqual(['X-1'])
    expect(refs(await tracker.list('task', ['to-do']))).toEqual(['X-3'])
    expect(await tracker.inScope!('X-1')).toBe(true)
    expect(await tracker.inScope!('X-2')).toBe(false)
  })

  it('counts every item in scope while no sprint runs: a gap between two is no one taking it off', async () => {
    const { tracker } = setup([unit('X-1', 'to-do')])
    expect(await tracker.inScope!('X-1')).toBe(true)
  })

  it('puts an item made on the board into the sprint under way', async () => {
    const { tracker, placed, settle } = setup([])
    await settle(2)
    const made = await tracker.createItem({ title: 't', body: '', status: 'to-do' })
    expect(placed.get(made.ref)).toBe('1')
  })

  it('numbers new sprints, with no dates until a start asks for them, as Jira does', async () => {
    const { tracker } = setup([])
    expect(await tracker.createSprint!({})).toEqual({
      id: '1',
      name: 'Sprint 1',
      goal: '',
      state: 'future',
    })
    expect(await tracker.createSprint!({ name: '  ', goal: 'ship it' })).toEqual({
      id: '2',
      name: 'Sprint 2',
      goal: 'ship it',
      state: 'future',
    })
  })

  it('refuses a date that does not parse, an end before the start, or a start without dates', async () => {
    const { tracker } = setup([])
    const s = await tracker.createSprint!({})
    await expect(tracker.startSprint!(s.id)).rejects.toThrow('needs a start and an end')
    await expect(tracker.updateSprint!(s.id, { endDate: 'soon' })).rejects.toBeInstanceOf(
      InvalidInput,
    )
    await tracker.updateSprint!(s.id, { startDate: '2026-12-24T00:00:00.000Z' })
    await expect(
      tracker.updateSprint!(s.id, { endDate: '2026-12-01T00:00:00.000Z' }),
    ).rejects.toBeInstanceOf(InvalidInput)
    expect(await tracker.updateSprint!(s.id, { name: 'Launch' })).toMatchObject({ name: 'Launch' })
  })

  it('runs one sprint at a time, future to active to closed only', async () => {
    const { tracker, sprints } = setup([])
    const dated = { startDate: '2026-12-24T00:00:00Z', endDate: '2027-01-07T00:00:00Z' }
    const a = await tracker.createSprint!(dated)
    const b = await tracker.createSprint!(dated)
    await expect(tracker.completeSprint!(a.id)).rejects.toBeInstanceOf(InvalidInput)
    await tracker.startSprint!(a.id)
    await expect(tracker.startSprint!(a.id)).rejects.toBeInstanceOf(InvalidInput)
    await expect(tracker.startSprint!(b.id)).rejects.toThrow('Sprint 1 is under way')
    await tracker.completeSprint!(a.id)
    expect(sprints[0]).toMatchObject({ state: 'closed', completedAt: now.toISOString() })
    expect((await tracker.sprints!())?.map((s) => s.id)).toEqual([b.id])
    await expect(tracker.updateSprint!(a.id, { name: 'again' })).rejects.toBeInstanceOf(NotFound)
    await expect(tracker.moveToSprint!(['X-1'], a.id)).rejects.toBeInstanceOf(NotFound)
  })

  it('plans every item: by sprint not closed, then a backlog without what is done', async () => {
    const { tracker, placed } = setup([
      unit('X-1', 'to-do'),
      unit('X-2', 'done'),
      unit('X-3', 'to-do'),
      unit('X-4', 'done'),
      unit('X-5', 'to-do'),
    ])
    const a = await tracker.createSprint!({ startDate: '2026-12-24', endDate: '2027-01-07' })
    const b = await tracker.createSprint!({})
    await tracker.moveToSprint!(['X-1', 'X-2'], a.id)
    await tracker.moveToSprint!(['X-5'], b.id)
    await tracker.startSprint!(a.id)
    expect((await tracker.plan!('done')).map((g) => [g.sprint, refs(g.items)])).toEqual([
      ['1', ['X-1', 'X-2']],
      ['2', ['X-5']],
      [undefined, ['X-3']],
    ])
    await tracker.moveToSprint!(['X-1'], undefined)
    expect(placed.has('X-1')).toBe(false)
  })
})

describe('a local board with a backlog and no sprints (D201)', () => {
  it('starts with every item on the board, the done ones too', async () => {
    const { settle, placed, sprints } = setup([unit('X-1', 'to-do'), unit('X-2', 'done')], false)
    await settle(undefined)
    expect(sprints).toEqual([{ id: BOARD_SPRINT, name: 'Board', goal: '', state: 'active' }])
    expect([...placed]).toEqual([
      ['X-1', BOARD_SPRINT],
      ['X-2', BOARD_SPRINT],
    ])
  })

  it('shows the board, keeps the rest in the backlog, and runs no sprints', async () => {
    const { settle, tracker, placed } = setup([unit('X-1', 'to-do'), unit('X-2', 'to-do')], false)
    await settle(undefined)
    await tracker.moveToSprint!(['X-2'], undefined)
    expect(refs(await tracker.list('item', ['to-do']))).toEqual(['X-1'])
    expect(await tracker.sprints!()).toEqual([
      { id: BOARD_SPRINT, name: 'Board', goal: '', state: 'active', board: true },
    ])
    expect((await tracker.plan!('done')).map((g) => [g.sprint, refs(g.items)])).toEqual([
      [BOARD_SPRINT, ['X-1']],
      [undefined, ['X-2']],
    ])
    const made = await tracker.createItem({ title: 'n', body: '', status: 'to-do' })
    expect(placed.get(made.ref)).toBe(BOARD_SPRINT)
    await expect(tracker.createSprint!({})).rejects.toThrow('only a backlog')
    await tracker.moveToSprint!(['X-2'], BOARD_SPRINT)
    expect(refs(await tracker.list('item', ['to-do']))).toEqual(['X-1', 'X-2', made.ref])
  })
})

describe('a card made for the backlog (D201)', () => {
  it('is never on the board, not even for the moment it is made', async () => {
    const { tracker, settle } = setup([], false)
    await settle(undefined)
    await tracker.createItem({ title: 'Later', body: '', status: 'to-do', backlog: true })
    expect(await tracker.list('item', ['to-do'])).toEqual([])
    await tracker.createItem({ title: 'Now', body: '', status: 'to-do' })
    expect(refs(await tracker.list('item', ['to-do']))).toEqual(['X-2'])
  })
})

describe('switching a local board between sprints and none keeps its cards (D201)', () => {
  it('to sprints: the board becomes Sprint 1 without what is done, starting now for the weeks', async () => {
    const { settle, sprints, placed } = setup([
      unit('X-1', 'to-do'),
      unit('X-2', 'done'),
      unit('X-3', 'to-do'),
    ])
    await settle(undefined)
    placed.delete('X-3')
    await settle(2)
    expect(sprints.map((s) => [s.id, s.state])).toEqual([
      [BOARD_SPRINT, 'closed'],
      ['1', 'active'],
    ])
    expect(sprints[1]).toMatchObject({
      startDate: new Date(2026, 11, 24).toISOString(),
      endDate: new Date(2027, 0, 1, 23, 59, 59).toISOString(),
    })
    expect([placed.get('X-1'), placed.get('X-2'), placed.get('X-3')]).toEqual([
      '1',
      BOARD_SPRINT,
      undefined,
    ])
    // Opened again, nothing changes.
    await settle(2)
    expect(sprints).toHaveLength(2)
  })

  it("to sprints with one planned already: it starts now, for the board's weeks, with the board", async () => {
    const { settle, sprints, placed, tracker } = setup([unit('X-1', 'to-do'), unit('X-2', 'to-do')])
    await settle(undefined)
    placed.delete('X-2')
    const planned = await tracker.createSprint!({
      startDate: '2026-12-30T00:00:00.000Z',
      endDate: '2027-01-13T00:00:00.000Z',
    })
    await tracker.moveToSprint!(['X-2'], planned.id)
    await settle(1)
    expect(sprints.map((s) => [s.id, s.state])).toEqual([
      [BOARD_SPRINT, 'closed'],
      ['1', 'active'],
    ])
    expect(sprints[1]).toMatchObject({
      startDate: new Date(2026, 11, 24).toISOString(),
      endDate: new Date(2026, 11, 25, 23, 59, 59).toISOString(),
    })
    expect([placed.get('X-1'), placed.get('X-2')]).toEqual(['1', '1'])
  })

  it('a board that never had either starts Sprint 1 with every item not done', async () => {
    const { settle, sprints, placed } = setup([unit('X-1', 'to-do'), unit('X-2', 'done')])
    await settle(2)
    expect(sprints.map((s) => s.id)).toEqual(['1'])
    expect([...placed]).toEqual([['X-1', '1']])
  })

  it('back to none: the board holds what the sprint under way did; back again, that sprint goes on', async () => {
    const { settle, sprints, placed } = setup([unit('X-1', 'to-do'), unit('X-2', 'to-do')])
    await settle(2)
    placed.delete('X-2')
    await settle(undefined)
    expect([placed.get('X-1'), placed.get('X-2')]).toEqual([BOARD_SPRINT, undefined])
    await settle(2)
    expect(sprints.map((s) => [s.id, s.state])).toEqual([
      ['1', 'active'],
      [BOARD_SPRINT, 'closed'],
    ])
    expect(placed.get('X-1')).toBe('1')
  })
})
