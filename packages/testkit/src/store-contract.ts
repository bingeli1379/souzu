import {
  InvalidInput,
  NotFound,
  RunConflict,
  SettingsConflict,
  type Clock,
  type NewRun,
  type StorePort,
} from '@souzu/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

export interface StoreFixture {
  store: StorePort
  teardown?: () => Promise<void>
}

const T0 = Date.parse('2026-11-20T12:00:00Z')
const at = (ms: number): string => new Date(ms).toISOString()

const newRun = (target: string, extra: Partial<NewRun> = {}): NewRun => ({
  target,
  item: target,
  rule: 'split',
  agent: 'fake',
  attempt: 1,
  from: 'ready-to-split',
  workspace: `/ws/${target}`,
  leaseSeconds: 120,
  ...extra,
})

// Every store plugin runs this suite. setup is called before each test and must return an
// empty store that stamps times from the clock it is given.
export function describeStoreContract(
  name: string,
  setup: (clock: Clock) => Promise<StoreFixture>,
): void {
  describe(`StorePort contract: ${name}`, () => {
    let fixture: StoreFixture
    let store: StorePort
    let now: number
    const clock: Clock = { now: () => new Date(now) }

    beforeEach(async () => {
      now = T0
      fixture = await setup(clock)
      store = fixture.store
    })
    afterEach(async () => {
      await fixture.teardown?.()
    })

    it('createRun returns a running Run stamped from the clock, and getRun reads it back', async () => {
      const run = await store.createRun(newRun('T-1', { attempt: 2 }))
      expect(run).toEqual({
        id: expect.any(String),
        target: 'T-1',
        item: 'T-1',
        rule: 'split',
        agent: 'fake',
        attempt: 2,
        from: 'ready-to-split',
        workspace: '/ws/T-1',
        state: 'running',
        produced: { questions: 0, tasks: 0 },
        leaseUntil: at(T0 + 120_000),
        startedAt: at(T0),
        lastActivityAt: at(T0),
      })
      expect(await store.getRun(run.id)).toEqual(run)
    })

    it('keeps the item a Run works for apart from its target: a dispatched task (D102)', async () => {
      const run = await store.createRun(newRun('T-2', { item: 'T-1' }))
      expect(run).toMatchObject({ target: 'T-2', item: 'T-1' })
      expect((await store.liveRuns())[0]).toMatchObject({ target: 'T-2', item: 'T-1' })
      expect(await store.runsFor('T-1')).toEqual([])
    })

    it('getRun throws NotFound for an unknown id', async () => {
      await expect(store.getRun('nope')).rejects.toThrow(NotFound)
    })

    it('one live Run per target: a second throws RunConflict until the first is finished', async () => {
      const first = await store.createRun(newRun('T-1'))
      await store.createRun(newRun('T-2'))
      await expect(store.createRun(newRun('T-1'))).rejects.toThrow(RunConflict)
      await store.finishRun(first.id, 'succeeded')
      const second = await store.createRun(newRun('T-1'))
      expect(second.id).not.toBe(first.id)
    })

    it('renewLease, touch and recordSession update a live Run', async () => {
      const run = await store.createRun(newRun('T-1'))
      now = T0 + 60_000
      await store.renewLease(run.id, 120)
      await store.touch(run.id)
      await store.recordSession(run.id, 'session-1')
      await store.recordProcess(run.id, 'box', 4242)
      await store.recordProcess(run.id, 'box', 4343)
      expect(await store.getRun(run.id)).toMatchObject({
        leaseUntil: at(T0 + 180_000),
        lastActivityAt: at(T0 + 60_000),
        sessionId: 'session-1',
        process: { host: 'box', pid: 4343 },
      })
    })

    it('recordDenials keeps what the CLI refused, also after the Run is over (D107)', async () => {
      const run = await store.createRun(newRun('T-1'))
      expect((await store.getRun(run.id)).denials).toBeUndefined()
      await store.finishRun(run.id, 'succeeded')
      const denials = [{ tool: 'Bash', input: { command: 'git push --force' } }]
      await store.recordDenials(run.id, denials)
      expect((await store.getRun(run.id)).denials).toEqual(denials)
    })

    it('renewLease and touch leave a finished Run alone', async () => {
      const run = await store.createRun(newRun('T-1'))
      await store.finishRun(run.id, 'succeeded')
      now = T0 + 60_000
      await store.renewLease(run.id, 120)
      await store.touch(run.id)
      expect(await store.getRun(run.id)).toMatchObject({
        leaseUntil: at(T0 + 120_000),
        lastActivityAt: at(T0),
      })
    })

    it('report keeps the first result and refuses a second, or one after the Run is over', async () => {
      const run = await store.createRun(newRun('T-1'))
      await store.report(run.id, 'succeeded', 'split into 2 tasks')
      await expect(store.report(run.id, 'failed', 'again')).rejects.toThrow(InvalidInput)
      expect(await store.getRun(run.id)).toMatchObject({
        verdict: 'succeeded',
        summary: 'split into 2 tasks',
      })
      const over = await store.createRun(newRun('T-2'))
      await store.finishRun(over.id, 'abandoned')
      await expect(store.report(over.id, 'succeeded', 'late')).rejects.toThrow(InvalidInput)
    })

    it('bumpProduced counts questions and tasks apart', async () => {
      const run = await store.createRun(newRun('T-1'))
      await store.bumpProduced(run.id, 'tasks')
      await store.bumpProduced(run.id, 'tasks')
      await store.bumpProduced(run.id, 'questions')
      expect((await store.getRun(run.id)).produced).toEqual({ questions: 1, tasks: 2 })
    })

    it('finishRun records the outcome, the time and where the item went, once', async () => {
      const run = await store.createRun(newRun('T-1'))
      now = T0 + 5_000
      // Outcomes are whatever a rule names (W2), not a fixed list.
      await store.finishRun(run.id, 'approve', 'in-review')
      now = T0 + 9_000
      await store.finishRun(run.id, 'abandoned')
      expect(await store.getRun(run.id)).toMatchObject({
        state: 'finished',
        outcome: 'approve',
        to: 'in-review',
        finishedAt: at(T0 + 5_000),
      })
      const cancelled = await store.createRun(newRun('T-2'))
      await store.finishRun(cancelled.id, 'cancelled')
      expect(await store.getRun(cancelled.id)).not.toHaveProperty('to')
    })

    it('requestCancel keeps the first time; hard overrides soft and its reason, never back', async () => {
      const run = await store.createRun(newRun('T-1'))
      await store.requestCancel(run.id, 'soft', 'hold')
      now = T0 + 1_000
      await store.requestCancel(run.id, 'soft', 'moved')
      expect(await store.getRun(run.id)).toMatchObject({
        cancelRequestedAt: at(T0),
        cancelMode: 'soft',
        cancelRequestedBy: 'hold',
      })
      await store.requestCancel(run.id, 'hard', 'stop')
      await store.requestCancel(run.id, 'soft', 'hold')
      expect(await store.getRun(run.id)).toMatchObject({
        cancelRequestedAt: at(T0),
        cancelMode: 'hard',
        cancelRequestedBy: 'stop',
      })
    })

    it('requestCancel leaves a finished Run alone', async () => {
      const run = await store.createRun(newRun('T-1'))
      await store.finishRun(run.id, 'succeeded')
      await store.requestCancel(run.id, 'hard', 'stop')
      expect(await store.getRun(run.id)).not.toHaveProperty('cancelMode')
    })

    it('liveRuns and runsFor list newest first, even within one millisecond', async () => {
      const a = await store.createRun(newRun('T-1'))
      await store.finishRun(a.id, 'failed')
      const b = await store.createRun(newRun('T-1'))
      const c = await store.createRun(newRun('T-2'))
      expect((await store.liveRuns()).map((r) => r.id)).toEqual([c.id, b.id])
      expect((await store.runsFor('T-1')).map((r) => r.id)).toEqual([b.id, a.id])
      expect(await store.runsFor('T-9')).toEqual([])
    })

    it('latestRunsEndedIn looks only at the newest Run of each target', async () => {
      const a1 = await store.createRun(newRun('T-1'))
      await store.finishRun(a1.id, 'blocked_manual')
      const b1 = await store.createRun(newRun('T-2'))
      await store.finishRun(b1.id, 'blocked_manual')
      const b2 = await store.createRun(newRun('T-2'))
      await store.finishRun(b2.id, 'succeeded')
      await store.createRun(newRun('T-3'))
      expect((await store.latestRunsEndedIn('blocked_manual')).map((r) => r.id)).toEqual([a1.id])
    })

    it('runsSince answers every Run started from then on, newest first (D231)', async () => {
      const early = await store.createRun(newRun('T-1'))
      await store.finishRun(early.id, 'succeeded')
      now += 1000
      const late = await store.createRun(newRun('T-1'))
      now += 1000
      const last = await store.createRun(newRun('T-2'))
      expect((await store.runsSince(early.startedAt)).map((r) => r.id)).toEqual([
        last.id,
        late.id,
        early.id,
      ])
      expect((await store.runsSince(late.startedAt)).map((r) => r.id)).toEqual([last.id, late.id])
      expect(await store.runsSince(at(now + 1000))).toEqual([])
    })

    it('the pause starts on and can be set and cleared any number of times (D114)', async () => {
      expect(await store.isPaused()).toBe(true)
      await store.setPaused(false)
      await store.setPaused(false)
      expect(await store.isPaused()).toBe(false)
      await store.setPaused(true)
      await store.setPaused(true)
      expect(await store.isPaused()).toBe(true)
      await store.setPaused(false)
      await store.setPaused(false)
      expect(await store.isPaused()).toBe(false)
    })

    it('a settings document is unset until saved; each save is a version up, stamped and kept as given', async () => {
      expect(await store.latestSettings('flow')).toBeUndefined()
      const flow = { workflow: { statuses: [{ id: 'refining' }] }, rules: [], note: null }
      expect(await store.saveSettings('flow', undefined, flow, 'Eli')).toEqual({
        version: 1,
        value: flow,
        savedBy: 'Eli',
        savedAt: at(T0),
      })
      now += 1000
      await store.saveSettings('flow', 1, { rules: [] }, '')
      expect(await store.latestSettings('flow')).toEqual({
        version: 2,
        value: { rules: [] },
        savedBy: '',
        savedAt: at(T0 + 1000),
      })
    })

    it('a save from a version that is no longer the latest is a SettingsConflict and writes nothing', async () => {
      await expect(store.saveSettings('flow', 1, {}, 'Eli')).rejects.toBeInstanceOf(
        SettingsConflict,
      )
      await store.saveSettings('flow', undefined, { a: 1 }, 'Eli')
      await store.saveSettings('flow', 1, { a: 2 }, 'Eli')
      await expect(store.saveSettings('flow', 1, { a: 3 }, 'Kai')).rejects.toBeInstanceOf(
        SettingsConflict,
      )
      await expect(store.saveSettings('flow', undefined, { a: 3 }, 'Kai')).rejects.toBeInstanceOf(
        SettingsConflict,
      )
      expect(await store.latestSettings('flow')).toMatchObject({ version: 2, value: { a: 2 } })
    })

    it('the history holds every save, newest first, each as it was saved', async () => {
      expect(await store.settingsHistory('flow')).toEqual([])
      await store.saveSettings('flow', undefined, { a: 1 }, 'Eli')
      now += 1000
      await store.saveSettings('flow', 1, { a: 2 }, 'Kai')
      expect(await store.settingsHistory('flow')).toEqual([
        { version: 2, value: { a: 2 }, savedBy: 'Kai', savedAt: at(T0 + 1000) },
        { version: 1, value: { a: 1 }, savedBy: 'Eli', savedAt: at(T0) },
      ])
    })

    it('each settings document counts its own versions and keeps its own history (D105)', async () => {
      await store.saveSettings('flow', undefined, { a: 1 }, 'Eli')
      await store.saveSettings('flow', 1, { a: 2 }, 'Eli')
      expect(await store.latestSettings('instance')).toBeUndefined()
      expect(await store.saveSettings('instance', undefined, { b: 1 }, 'Kai')).toMatchObject({
        version: 1,
      })
      await expect(store.saveSettings('instance', 2, { b: 2 }, 'Kai')).rejects.toBeInstanceOf(
        SettingsConflict,
      )
      expect(await store.latestSettings('flow')).toMatchObject({ version: 2, value: { a: 2 } })
      expect(await store.settingsHistory('instance')).toMatchObject([
        { version: 1, value: { b: 1 } },
      ])
    })

    it('unit statuses start empty and come back only for the refs that have one (D104)', async () => {
      expect(await store.unitStatuses([])).toEqual({})
      expect(await store.unitStatuses(['TSK-1'])).toEqual({})
      expect(await store.setUnitStatus('TSK-1', undefined, { status: 'split-done' })).toBe(true)
      expect(
        await store.setUnitStatus('TSK-2', undefined, { status: 'manual', from: 'in-progress' }),
      ).toBe(true)
      expect(await store.unitStatuses(['TSK-1', 'TSK-3'])).toEqual({
        'TSK-1': { status: 'split-done' },
      })
      expect(await store.unitStatuses(['TSK-1', 'TSK-2'])).toEqual({
        'TSK-1': { status: 'split-done' },
        'TSK-2': { status: 'manual', from: 'in-progress' },
      })
    })

    it('setUnitStatus is a compare-and-set on the whole entry, and undefined clears it', async () => {
      const done = { status: 'split-done' }
      const moving = { status: 'ready', from: 'split-done' }
      await store.setUnitStatus('TSK-1', undefined, done)
      expect(await store.setUnitStatus('TSK-1', undefined, { status: 'other' })).toBe(false)
      expect(await store.setUnitStatus('TSK-1', { status: 'refining' }, moving)).toBe(false)
      expect(await store.unitStatuses(['TSK-1'])).toEqual({ 'TSK-1': done })
      expect(await store.setUnitStatus('TSK-1', done, moving)).toBe(true)
      expect(await store.unitStatuses(['TSK-1'])).toEqual({ 'TSK-1': moving })
      // The status alone is not the entry while it is moving.
      expect(await store.setUnitStatus('TSK-1', { status: 'ready' }, undefined)).toBe(false)
      expect(await store.setUnitStatus('TSK-1', moving, { status: 'ready' })).toBe(true)
      expect(await store.unitStatuses(['TSK-1'])).toEqual({ 'TSK-1': { status: 'ready' } })
      // So is the time it was written at (D140).
      const stamped = { status: 'ready', at: '2026-12-04T07:20:01.123+0000' }
      expect(await store.setUnitStatus('TSK-1', { status: 'ready' }, stamped)).toBe(true)
      expect(await store.unitStatuses(['TSK-1'])).toEqual({ 'TSK-1': stamped })
      expect(await store.setUnitStatus('TSK-1', { status: 'ready' }, undefined)).toBe(false)
      expect(await store.setUnitStatus('TSK-1', stamped, { status: 'ready' })).toBe(true)
      expect(await store.setUnitStatus('TSK-1', { status: 'ready' }, undefined)).toBe(true)
      expect(await store.unitStatuses(['TSK-1'])).toEqual({})
      expect(await store.setUnitStatus('TSK-1', { status: 'ready' }, undefined)).toBe(false)
    })

    it('source links start empty, and saving one again replaces it (D154)', async () => {
      expect(await store.sourceLinks()).toEqual([])
      const a = 'https://github.com/o/r/issues/12'
      const b = 'https://github.com/o/r/issues/13'
      await store.saveSourceLink({ issue: a, ref: 'TSK-1', closed: false, assignees: [] })
      await store.saveSourceLink({ issue: b, ref: 'TSK-2', closed: true, assignees: ['eli'] })
      await store.saveSourceLink({
        issue: a,
        ref: 'TSK-1',
        closed: true,
        assignees: ['eli', 'amy'],
        closing: 'Fixed.\n\nThanks!',
      })
      const byIssue = (l: { issue: string }, m: { issue: string }) => l.issue.localeCompare(m.issue)
      expect((await store.sourceLinks()).sort(byIssue)).toEqual([
        {
          issue: a,
          ref: 'TSK-1',
          closed: true,
          assignees: ['eli', 'amy'],
          closing: 'Fixed.\n\nThanks!',
        },
        { issue: b, ref: 'TSK-2', closed: true, assignees: ['eli'] },
      ])
      await store.saveSourceLink({ issue: a, ref: 'TSK-1', closed: false, assignees: [] })
      expect((await store.sourceLinks()).find((l) => l.issue === a)).toEqual({
        issue: a,
        ref: 'TSK-1',
        closed: false,
        assignees: [],
      })
    })

    it('sprints start empty, keep their first order, and saving one again replaces it (D201)', async () => {
      expect(await store.sprints()).toEqual([])
      await store.saveSprint({ id: 'b/1', name: 'Sprint 1', goal: '', state: 'future' })
      await store.saveSprint({
        id: 'a/1',
        name: 'Sprint 1',
        goal: 'Launch',
        state: 'future',
        startDate: '2026-12-24T08:00:00.000Z',
        endDate: '2027-01-07T08:00:00.000Z',
      })
      await store.saveSprint({
        id: 'b/1',
        name: 'Kick-off',
        goal: 'Get going',
        state: 'closed',
        startDate: '2026-12-10T08:00:00.000Z',
        endDate: '2026-12-24T08:00:00.000Z',
        startedAt: '2026-12-10T09:30:00.000Z',
        completedAt: '2026-12-24T09:00:00.000Z',
      })
      expect(await store.sprints()).toEqual([
        {
          id: 'b/1',
          name: 'Kick-off',
          goal: 'Get going',
          state: 'closed',
          startDate: '2026-12-10T08:00:00.000Z',
          endDate: '2026-12-24T08:00:00.000Z',
          startedAt: '2026-12-10T09:30:00.000Z',
          completedAt: '2026-12-24T09:00:00.000Z',
        },
        {
          id: 'a/1',
          name: 'Sprint 1',
          goal: 'Launch',
          state: 'future',
          startDate: '2026-12-24T08:00:00.000Z',
          endDate: '2027-01-07T08:00:00.000Z',
        },
      ])
    })

    it('an item is in the sprint last set, comes back only when in one, and leaves with undefined (D201)', async () => {
      const MOVED = [
        '2026-12-21T08:00:00.000Z',
        '2026-12-22T08:00:00.000Z',
        '2026-12-23T08:00:00.000Z',
      ] as const
      await store.saveSprint({ id: 'a/1', name: 'Sprint 1', goal: '', state: 'active' })
      await store.saveSprint({ id: 'a/2', name: 'Sprint 2', goal: '', state: 'future' })
      expect(await store.itemSprints([])).toEqual({})
      await store.setItemSprint(['a/TSK-1', 'a/TSK-2'], 'a/1', MOVED[0])
      await store.setItemSprint(['a/TSK-2', 'a/TSK-3'], 'a/2', MOVED[1])
      expect(await store.itemSprints(['a/TSK-1', 'a/TSK-2', 'a/TSK-3', 'a/TSK-4'])).toEqual({
        'a/TSK-1': 'a/1',
        'a/TSK-2': 'a/2',
        'a/TSK-3': 'a/2',
      })
      await store.setItemSprint(['a/TSK-2', 'a/TSK-4'], undefined, MOVED[2])
      await store.setItemSprint([], 'a/1', MOVED[2])
      expect(await store.itemSprints(['a/TSK-1', 'a/TSK-2', 'a/TSK-4'])).toEqual({
        'a/TSK-1': 'a/1',
      })
      // Where it already was is no move, nor is leaving a sprint it was never in (D235).
      await store.setItemSprint(['a/TSK-1'], 'a/1', MOVED[2])
      expect(await store.everySprintMove()).toEqual({
        'a/TSK-1': [{ at: MOVED[0], sprints: ['a/1'] }],
        'a/TSK-2': [
          { at: MOVED[0], sprints: ['a/1'] },
          { at: MOVED[1], sprints: ['a/2'] },
          { at: MOVED[2], sprints: [] },
        ],
        'a/TSK-3': [{ at: MOVED[1], sprints: ['a/2'] }],
      })
      await store.forgetItemSprint('a/TSK-1')
      await store.forgetItemSprint('a/TSK-2')
      expect(await store.itemSprints(['a/TSK-1', 'a/TSK-3'])).toEqual({ 'a/TSK-3': 'a/2' })
      expect(Object.keys(await store.everySprintMove())).toEqual(['a/TSK-3'])
    })

    it('an item is as big as it was last estimated, until it is not (D236)', async () => {
      expect(await store.itemEstimates([])).toEqual({})
      await store.setItemEstimate('a/TSK-1', 3)
      await store.setItemEstimate('a/TSK-1', 0.5)
      await store.setItemEstimate('a/TSK-2', 0)
      expect(await store.itemEstimates(['a/TSK-1', 'a/TSK-2', 'a/TSK-9'])).toEqual({
        'a/TSK-1': 0.5,
        'a/TSK-2': 0,
      })
      await store.setItemEstimate('a/TSK-1', undefined)
      await store.setItemEstimate('a/TSK-9', undefined)
      expect(await store.itemEstimates(['a/TSK-1', 'a/TSK-2'])).toEqual({ 'a/TSK-2': 0 })
    })

    it('epics keep their first order, an item is under the epic last set, and deleting an epic empties it (D207)', async () => {
      expect(await store.epics()).toEqual([])
      expect(await store.itemEpics([])).toEqual({})
      await store.saveEpic({ ref: 'b/EPIC-1', title: 'Billing', issue: 'https://x.test/1' })
      await store.saveEpic({ ref: 'a/EPIC-1', title: 'Search', issue: 'https://x.test/2' })
      await store.saveEpic({ ref: 'b/EPIC-1', title: 'Payments' })
      expect(await store.epics()).toEqual([
        { ref: 'b/EPIC-1', title: 'Payments' },
        { ref: 'a/EPIC-1', title: 'Search', issue: 'https://x.test/2' },
      ])
      await store.setItemEpic(['a/TSK-1', 'a/TSK-2'], 'a/EPIC-1')
      await store.setItemEpic(['a/TSK-2', 'b/TSK-1'], 'b/EPIC-1')
      await store.setItemEpic([], 'a/EPIC-1')
      expect(await store.itemEpics(['a/TSK-1', 'a/TSK-2', 'b/TSK-1', 'a/TSK-9'])).toEqual({
        'a/TSK-1': 'a/EPIC-1',
        'a/TSK-2': 'b/EPIC-1',
        'b/TSK-1': 'b/EPIC-1',
      })
      await store.setItemEpic(['a/TSK-1'], undefined)
      await store.deleteEpic('b/EPIC-1')
      await store.deleteEpic('b/EPIC-9')
      expect(await store.epics()).toEqual([
        { ref: 'a/EPIC-1', title: 'Search', issue: 'https://x.test/2' },
      ])
      expect(await store.itemEpics(['a/TSK-1', 'a/TSK-2', 'b/TSK-1'])).toEqual({})
    })

    it('an item is assigned to whoever was set last, until nobody is (D218)', async () => {
      expect(await store.itemAssignees([])).toEqual({})
      await store.setItemAssignee('a/TSK-1', 'eli')
      await store.setItemAssignee('a/TSK-1', 'amy')
      await store.setItemAssignee('b/TSK-1', 'eli')
      expect(await store.itemAssignees(['a/TSK-1', 'b/TSK-1', 'a/TSK-9'])).toEqual({
        'a/TSK-1': 'amy',
        'b/TSK-1': 'eli',
      })
      await store.setItemAssignee('a/TSK-1', undefined)
      await store.setItemAssignee('a/TSK-9', undefined)
      expect(await store.itemAssignees(['a/TSK-1', 'b/TSK-1'])).toEqual({ 'b/TSK-1': 'eli' })
    })

    it('an item is due on the day set last, until on none (D228)', async () => {
      expect(await store.itemDueDates([])).toEqual({})
      await store.setItemDueDate('a/TSK-1', '2026-12-30')
      await store.setItemDueDate('a/TSK-1', '2026-12-31')
      expect(await store.itemDueDates(['a/TSK-1', 'b/TSK-1'])).toEqual({ 'a/TSK-1': '2026-12-31' })
      await store.setItemDueDate('a/TSK-1', undefined)
      await store.setItemDueDate('a/TSK-9', undefined)
      expect(await store.itemDueDates(['a/TSK-1'])).toEqual({})
    })

    it('keeps the acceptance criteria written last, until cleared (D232)', async () => {
      expect(await store.itemCriteria([])).toEqual({})
      const long = `- 驗收 ${'x'.repeat(70_000)}\n`
      await store.setItemCriteria('a/TSK-1', 'first')
      await store.setItemCriteria('a/TSK-1', long)
      expect(await store.itemCriteria(['a/TSK-1', 'b/TSK-1'])).toEqual({ 'a/TSK-1': long })
      await store.setItemCriteria('a/TSK-1', undefined)
      await store.setItemCriteria('a/TSK-9', undefined)
      expect(await store.itemCriteria(['a/TSK-1'])).toEqual({})
    })

    it("keeps each item's statuses in the order written, until cleared (D219)", async () => {
      const at = '2026-12-28T04:00:00.000Z'
      expect(await store.statusHistory([])).toEqual({})
      await store.addStatusChange('a/TSK-1', { status: 'to-do', at })
      await store.addStatusChange('b/TSK-1', { status: 'done', at })
      // The same moment: the order written still tells.
      await store.addStatusChange('a/TSK-1', { status: 'in-progress', at })
      await store.addStatusChange('a/TSK-1', { status: 'to-do', at })
      expect(await store.statusHistory(['a/TSK-1', 'b/TSK-1', 'a/TSK-9'])).toEqual({
        'a/TSK-1': [
          { status: 'to-do', at },
          { status: 'in-progress', at },
          { status: 'to-do', at },
        ],
        'b/TSK-1': [{ status: 'done', at }],
      })
      expect(Object.keys(await store.everyStatusHistory()).sort()).toEqual(['a/TSK-1', 'b/TSK-1'])
      expect((await store.everyStatusHistory())['a/TSK-1']).toHaveLength(3)
      const later = '2026-12-24T08:00:00.000Z'
      await store.setStatusHistory('a/TSK-1', [
        { status: 'to-do', at },
        { status: 'done', at: later },
      ])
      await store.addStatusChange('a/TSK-1', { status: 'to-do', at: later })
      expect(await store.statusHistory(['a/TSK-1'])).toEqual({
        'a/TSK-1': [
          { status: 'to-do', at },
          { status: 'done', at: later },
          { status: 'to-do', at: later },
        ],
      })
      await store.setStatusHistory('a/TSK-1', [])
      await store.setStatusHistory('a/TSK-9', [])
      expect(await store.statusHistory(['a/TSK-1', 'b/TSK-1'])).toEqual({
        'b/TSK-1': [{ status: 'done', at }],
      })
    })

    it("keeps the roadmap's phases in first order and each epic's placement, and forgets an epic whole (D208)", async () => {
      expect(await store.roadmapPhases()).toEqual([])
      expect(await store.epicPlacements()).toEqual([])
      const research = {
        id: 'a/p1',
        epic: 'a/EPIC-1',
        type: 'research',
        start: '2026-12-07',
        end: '2026-12-18',
      }
      const dev = {
        id: 'a/p2',
        epic: 'a/EPIC-1',
        type: 'dev',
        start: '2026-12-21',
        end: '2027-01-08',
      }
      const other = {
        id: 'a/p3',
        epic: 'a/EPIC-2',
        type: 'dev',
        start: '2026-12-01',
        end: '2026-12-02',
      }
      await store.savePhase(research)
      await store.savePhase(dev)
      await store.savePhase(other)
      await store.savePhase({ ...research, end: '2026-12-11' })
      await store.deletePhase('a/p9')
      expect(await store.roadmapPhases()).toEqual([{ ...research, end: '2026-12-11' }, dev, other])
      await store.deletePhase('a/p2')
      expect((await store.roadmapPhases()).map((p) => p.id)).toEqual(['a/p1', 'a/p3'])

      await store.savePlacement({ epic: 'a/EPIC-2', position: 0 })
      await store.savePlacement({ epic: 'a/EPIC-1', tag: 'MVP', category: 'c1', position: 3 })
      await store.savePlacement({ epic: 'a/EPIC-2', category: 'c1', position: 1 })
      expect(await store.epicPlacements()).toEqual([
        { epic: 'a/EPIC-1', tag: 'MVP', category: 'c1', position: 3 },
        { epic: 'a/EPIC-2', category: 'c1', position: 1 },
      ])
      await store.forgetEpic('a/EPIC-1')
      expect((await store.roadmapPhases()).map((p) => p.id)).toEqual(['a/p3'])
      expect(await store.epicPlacements()).toEqual([
        { epic: 'a/EPIC-2', category: 'c1', position: 1 },
      ])
    })

    it('archived items keep their first time, oldest first, and restoring takes them off (D203)', async () => {
      expect(await store.archivedItems()).toEqual([])
      await store.setArchived(['a/TSK-1'], '2026-12-24T08:00:00.000Z')
      await store.setArchived(['a/TSK-2', 'a/TSK-1'], '2026-12-24T09:00:00.000Z')
      await store.setArchived([], '2026-12-24T10:00:00.000Z')
      expect(await store.archivedItems()).toEqual([
        { ref: 'a/TSK-1', at: '2026-12-24T08:00:00.000Z' },
        { ref: 'a/TSK-2', at: '2026-12-24T09:00:00.000Z' },
      ])
      await store.setArchived(['a/TSK-1', 'a/TSK-3'], undefined)
      expect(await store.archivedItems()).toEqual([
        { ref: 'a/TSK-2', at: '2026-12-24T09:00:00.000Z' },
      ])
    })

    const newAccount = (userId: string, username = userId) => ({
      userId,
      username,
      displayName: `Name of ${userId}`,
      access: 'member' as const,
    })

    it('accounts start enabled, stamped from the clock, listed oldest first', async () => {
      await store.createAccount({ ...newAccount('u2'), access: 'admin' })
      now += 1000
      await store.createAccount(newAccount('u1'))
      expect(await store.getAccount('u2')).toEqual({
        userId: 'u2',
        username: 'u2',
        displayName: 'Name of u2',
        access: 'admin',
        disabled: false,
        createdAt: at(T0),
      })
      expect((await store.findAccount('u1'))?.userId).toBe('u1')
      expect(await store.findAccount('nobody')).toBeUndefined()
      expect(await store.getAccount('nobody')).toBeUndefined()
      expect((await store.listAccounts()).map((a) => a.userId)).toEqual(['u2', 'u1'])
    })

    it('a taken userId or username is InvalidInput', async () => {
      await store.createAccount(newAccount('u1', 'eli'))
      await expect(store.createAccount(newAccount('u1', 'other'))).rejects.toThrow(InvalidInput)
      await expect(store.createAccount(newAccount('u2', 'eli'))).rejects.toThrow(InvalidInput)
    })

    it('updateAccount changes only what it is given, and NotFound for an unknown one', async () => {
      await store.createAccount(newAccount('u1'))
      expect(await store.updateAccount('u1', { access: 'viewer' })).toMatchObject({
        access: 'viewer',
      })
      expect(await store.updateAccount('u1', { access: 'maintainer' })).toMatchObject({
        access: 'maintainer',
        displayName: 'Name of u1',
        disabled: false,
      })
      expect(await store.updateAccount('u1', { disabled: true, displayName: 'New' })).toMatchObject(
        {
          access: 'maintainer',
          displayName: 'New',
          disabled: true,
        },
      )
      expect((await store.updateAccount('u1', { disabled: false })).disabled).toBe(false)
      await expect(store.updateAccount('nobody', { access: 'admin' })).rejects.toThrow(NotFound)
    })

    it('keeps a password hash only when one is given or set', async () => {
      await store.createAccount(newAccount('u1'))
      await store.createAccount({ ...newAccount('u2'), passwordHash: 'h2' })
      expect(await store.passwordHash('u1')).toBeUndefined()
      expect(await store.passwordHash('u2')).toBe('h2')
      await store.setPasswordHash('u1', 'h1')
      expect(await store.passwordHash('u1')).toBe('h1')
      expect(await store.getAccount('u1')).not.toHaveProperty('passwordHash')
    })

    it('sessions are found by their hash and gone once deleted', async () => {
      await store.createAccount(newAccount('u1'))
      await store.createSession('s1', { userId: 'u1', ttl: '7d', expiresAt: at(T0 + 5000) })
      await store.createSession('s2', { userId: 'u1', ttl: 'never' })
      expect(await store.getSession('s1')).toEqual({
        userId: 'u1',
        ttl: '7d',
        expiresAt: at(T0 + 5000),
        createdAt: at(T0),
      })
      expect(await store.getSession('s2')).toEqual({
        userId: 'u1',
        ttl: 'never',
        createdAt: at(T0),
      })
      await store.deleteSession('s1')
      expect(await store.getSession('s1')).toBeUndefined()
      expect(await store.getSession('s2')).toBeDefined()
    })

    it('API tokens are found by their hash, listed per person oldest first, and deleted by id', async () => {
      await store.createAccount(newAccount('u1'))
      await store.createAccount(newAccount('u2'))
      const a = await store.createApiToken('ha', { userId: 'u1', name: 'laptop' })
      const b = await store.createApiToken('hb', {
        userId: 'u1',
        name: 'ci',
        expiresAt: at(T0 + 9000),
      })
      await store.createApiToken('hc', { userId: 'u2', name: 'other' })
      expect(a).toEqual({ id: expect.any(String), userId: 'u1', name: 'laptop', createdAt: at(T0) })
      expect(await store.apiTokenByHash('hb')).toEqual(b)
      expect((await store.apiTokensOf('u1')).map((t) => t.name)).toEqual(['laptop', 'ci'])
      await store.deleteApiToken(a.id)
      expect(await store.apiTokenByHash('ha')).toBeUndefined()
      expect((await store.apiTokensOf('u1')).map((t) => t.name)).toEqual(['ci'])
    })

    it('makes a userId when given none, and binds an externalId only one account holds', async () => {
      const added = await store.createAccount({
        username: 'eli',
        displayName: 'eli',
        access: 'member',
      })
      expect(added.userId).not.toBe('')
      expect(added).not.toHaveProperty('externalId')
      expect(await store.findAccountByExternalId('emp-1')).toBeUndefined()
      expect((await store.updateAccount(added.userId, { externalId: 'emp-1' })).externalId).toBe(
        'emp-1',
      )
      expect((await store.findAccountByExternalId('emp-1'))?.userId).toBe(added.userId)
      const other = await store.createAccount({
        username: 'amy',
        displayName: 'amy',
        access: 'member',
        externalId: 'emp-2',
      })
      expect(other.externalId).toBe('emp-2')
      await expect(store.updateAccount(other.userId, { externalId: 'emp-1' })).rejects.toThrow(
        InvalidInput,
      )
    })

    it('deleting an account takes its sessions and API tokens with it, and nobody else’s', async () => {
      await store.createAccount(newAccount('u1'))
      await store.createAccount(newAccount('u2'))
      await store.createSession('s1', { userId: 'u1', ttl: 'never' })
      await store.createSession('s2', { userId: 'u2', ttl: 'never' })
      await store.createApiToken('h1', { userId: 'u1', name: 'laptop' })
      await store.deleteAccount('u1')
      expect(await store.getAccount('u1')).toBeUndefined()
      expect(await store.getSession('s1')).toBeUndefined()
      expect(await store.apiTokenByHash('h1')).toBeUndefined()
      expect(await store.getSession('s2')).toBeDefined()
      // The username is free again.
      await store.createAccount(newAccount('u3', 'u1'))
    })
  })
}
