import { describe, expect, it } from 'vite-plus/test'
import type { Sprint } from './sprint'
import { sprintReport, type SprintMove } from './sprint-report'

const S1: Sprint = {
  id: '1',
  name: 'Sprint 1',
  goal: '',
  state: 'closed',
  startDate: '2026-12-21T00:00:00.000Z',
  startedAt: '2026-12-21T02:00:00.000Z',
  completedAt: '2026-12-25T10:00:00.000Z',
}
const into = (at: string, ...sprints: string[]): SprintMove => ({ at, sprints })
const BEFORE = '2026-12-18T00:00:00.000Z'
const MIDWAY = '2026-12-23T00:00:00.000Z'
const now = new Date('2026-12-28T00:00:00.000Z')
const report = (moves: Record<string, SprintMove[]>, done: string[] = [], sprint = S1) =>
  sprintReport(sprint, moves, (ref) => done.includes(ref), now)

describe('sprintReport (D235)', () => {
  it('tells what was planned from what came in after the start', () => {
    expect(report({ A: [into(BEFORE, '1')], B: [into(MIDWAY, '1')] }, ['A', 'B'])).toEqual({
      planned: ['A'],
      added: ['B'],
      removed: [],
      done: ['A', 'B'],
      unfinished: [],
    })
  })

  it('counts an item moved on while the sprint was being completed as unfinished', () => {
    const found = report({ A: [into(BEFORE, '1'), into('2026-12-25T09:59:58.000Z', '2')] })
    expect(found).toMatchObject({ planned: ['A'], removed: [], unfinished: ['A'] })
  })

  it('counts an item taken out midway as removed, and forgets one that only passed through', () => {
    const found = report({
      A: [into(BEFORE, '1'), into(MIDWAY)],
      B: [into(MIDWAY, '1'), into('2026-12-23T05:00:00.000Z')],
    })
    expect(found).toEqual({ planned: ['A'], added: [], removed: ['A'], done: [], unfinished: [] })
  })

  it('leaves out what left before the start or came in after the end', () => {
    const found = report({
      A: [into(BEFORE, '1'), into('2026-12-20T00:00:00.000Z')],
      B: [into('2026-12-26T00:00:00.000Z', '1')],
    })
    expect(found).toMatchObject({ planned: [], added: [] })
  })

  it('takes an item Jira goes on naming the closed sprint of as one it held', () => {
    const found = report({ A: [into(BEFORE, '1'), into('2026-12-26T00:00:00.000Z', '1', '2')] })
    expect(found).toMatchObject({ planned: ['A'], unfinished: ['A'] })
  })

  it('takes the whole first day as planned where only the day is known', () => {
    const { startedAt: _, ...dayOnly } = S1
    const day = new Date(2026, 11, 21)
    const sprint = { ...dayOnly, startDate: day.toISOString() }
    const found = report(
      {
        A: [into(new Date(2026, 11, 21, 15).toISOString(), '1')],
        B: [into(new Date(2026, 11, 22, 9).toISOString(), '1')],
      },
      [],
      sprint,
    )
    expect(found).toMatchObject({ planned: ['A'], added: ['B'] })
  })

  it('finds what was carried over from a sprint closed on the day it began', () => {
    const { startedAt: _, ...dayOnly } = S1
    const hour = (h: number, m = 0) => new Date(2026, 11, 21, h, m).toISOString()
    const sprint = { ...dayOnly, startDate: hour(0), completedAt: hour(15) }
    const found = report(
      { A: [into(hour(9), '1'), into(new Date(Date.parse(hour(15)) - 2000).toISOString(), '2')] },
      [],
      sprint,
    )
    expect(found).toMatchObject({ planned: ['A'], unfinished: ['A'] })
  })

  it('reads a sprint under way as it stands now, and none of one not started', () => {
    const { completedAt: _, ...open } = S1
    const moves = { A: [into(BEFORE, '1')], B: [into(BEFORE, '1'), into(MIDWAY)] }
    expect(report(moves, ['A'], { ...open, state: 'active' })).toMatchObject({
      done: ['A'],
      removed: ['B'],
    })
    expect(report(moves, [], { ...open, state: 'future' })).toBeUndefined()
  })
})
