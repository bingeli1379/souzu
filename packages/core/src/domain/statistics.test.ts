import { describe, expect, it } from 'vite-plus/test'
import type { Run } from './run'
import { flowTimes, median, ruleRecords, weekStarts } from './statistics'
import type { StatusChange } from './status-history'
import type { Station, Workflow } from './workflow'

// Local times: weeks and days are the engine's own. 2026-12-28 is a Monday.
const at = (month: number, day: number, hour = 12): string =>
  new Date(2026, month - 1, day, hour).toISOString()
const NOW = new Date(2026, 11, 30, 12)
const station = (id: string): Station => ({ id, name: id, colour: 'sky', outcomes: [] })
const FLOW: Workflow = {
  statuses: ['to-do', 'doing', 'review', 'done'].map(station),
  roles: { entry: 'to-do', failure: 'doing', done: 'done' },
}
const went = (...steps: [string, string][]): StatusChange[] =>
  steps.map(([status, when]) => ({ status, at: when }))
const times = (history: Record<string, StatusChange[]>, dated = false) =>
  flowTimes(history, FLOW, [], NOW, dated)
const doneOf = (history: Record<string, StatusChange[]>, dated = false) =>
  Object.fromEntries(
    times(history, dated)
      .weeks.filter((w) => w.refs.length > 0)
      .map((w) => [w.week, w.refs]),
  )

describe('flowTimes (D231)', () => {
  it('has eight weeks from a Monday, this one last', () => {
    const starts = weekStarts(NOW)
    expect(starts).toHaveLength(8)
    expect(starts.at(-1)).toEqual(new Date(2026, 11, 28))
    expect(starts[0]).toEqual(new Date(2026, 10, 9))
    // A Sunday still belongs to the week that began the Monday before.
    expect(weekStarts(new Date(2026, 11, 27, 23)).at(-1)).toEqual(new Date(2026, 11, 21))
  })

  it('counts an item in the week it last got to done, and not once it is reopened', () => {
    expect(
      doneOf({
        A: went(['to-do', at(12, 1)], ['done', at(12, 28, 0)]),
        B: went(
          ['doing', at(12, 1)],
          ['done', at(12, 8)],
          ['doing', at(12, 9)],
          ['done', at(12, 22)],
        ),
        C: went(['doing', at(12, 1)], ['done', at(12, 22)], ['doing', at(12, 23)]),
        old: went(['doing', at(10, 1)], ['done', at(11, 8, 23)]),
      }),
    ).toEqual({ '2026-12-28': ['A'], '2026-12-21': ['B'] })
  })

  it('leaves out an item first seen in done, unless the tracker says when that was', () => {
    const found = { A: went(['done', at(12, 22)]) }
    expect(doneOf(found)).toEqual({})
    expect(doneOf(found, true)).toEqual({ '2026-12-21': ['A'] })
  })

  it('takes the median stay of each status, weekends out, but the first one and done', () => {
    const { stays, toDone } = times({
      // Friday noon to Monday noon is one working day.
      A: went(
        ['to-do', at(12, 17)],
        ['doing', at(12, 18)],
        ['review', at(12, 21)],
        ['done', at(12, 22)],
      ),
      B: went(
        ['to-do', at(12, 21)],
        ['doing', at(12, 22)],
        ['review', at(12, 25)],
        ['done', at(12, 28)],
      ),
      // Not picked up in to-do: when its work began is not known.
      C: went(['review', at(12, 28)], ['done', at(12, 30)]),
    })
    expect(stays).toEqual([
      { status: 'doing', stays: 2, days: 2 },
      { status: 'review', stays: 3, days: 1 },
    ])
    expect(toDone).toEqual({ items: 2, days: 3 })
  })

  it('says since when moves were kept, and nothing before the first', () => {
    expect(times({ A: went(['to-do', at(12, 1)]) }).since).toBeUndefined()
    expect(
      times({
        A: went(['to-do', at(12, 1)], ['doing', at(12, 9)]),
        B: went(['to-do', at(12, 1)], ['doing', at(12, 7)]),
      }).since,
    ).toBe(at(12, 7))
  })

  it('takes the middle, or halfway between the two in the middle', () => {
    expect(median([])).toBeUndefined()
    expect(median([9, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 90])).toBe(3)
  })
})

describe('ruleRecords (D231)', () => {
  const run = (rule: string, target: string, outcome?: string): Run => ({
    id: `${rule}-${target}-${outcome}`,
    target,
    item: target,
    rule,
    agent: 'a',
    attempt: 1,
    workspace: '',
    state: outcome === undefined ? 'running' : 'finished',
    ...(outcome === undefined ? {} : { outcome }),
    produced: { questions: 0, tasks: 0 },
    leaseUntil: '',
    startedAt: '',
    lastActivityAt: '',
  })

  it('counts a card once per rule, and only one Run that went through as the first time', () => {
    const runs = [
      run('work', 'one', 'succeeded'),
      // Sent back to the rule.
      run('work', 'two', 'succeeded'),
      run('work', 'two', 'succeeded'),
      run('work', 'asked', 'needs_input'),
      run('work', 'broke', 'failed'),
      run('work', 'died', 'abandoned'),
      // Stopped by a person, then let through.
      run('work', 'stopped', 'cancelled'),
      run('work', 'stopped', 'succeeded'),
      run('work', 'dropped', 'cancelled'),
      run('work', 'going'),
      run('gone', 'one', 'succeeded'),
    ]
    expect(ruleRecords(runs, [{ id: 'split' }, { id: 'work' }])).toEqual([
      { rule: 'work', cards: 6, firstTime: 2 },
      { rule: 'gone', cards: 1, firstTime: 1 },
    ])
  })
})
