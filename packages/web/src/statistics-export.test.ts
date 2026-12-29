import type { SprintDetail } from '@souzu/core'
import { describe, expect, it } from 'vite-plus/test'
import { sprintCardRows, sprintRows, weekRows } from './statistics-export'

const none = { items: 0, points: 0 }
const at = (month: number, date: number) => new Date(2026, month - 1, date, 9).toISOString()
const sprint: SprintDetail = {
  id: '8',
  name: 'Sprint 8',
  state: 'active',
  startDate: at(12, 24),
  endDate: at(12, 30),
  planned: { items: 1, points: 5 },
  added: { items: 1, points: 0 },
  removed: none,
  done: { items: 1, points: 0 },
  unfinished: { items: 1, points: 5 },
  unestimated: 1,
  cards: [
    {
      ref: 'TSK-1',
      title: 'Login',
      status: 'in-review',
      estimate: 5,
      came: 'planned',
      outcome: 'unfinished',
      carried: 2,
    },
    {
      ref: 'TSK-2',
      title: 'Urgent',
      status: 'done',
      came: 'added',
      addedAt: at(12, 26),
      outcome: 'done',
      carried: 0,
    },
  ],
  stuck: [],
}

describe('the statistics exports (D239)', () => {
  it('has a row per card of a sprint, as it stands on the page', () => {
    const names = { 'in-review': 'In Review', done: 'Done' }
    expect(sprintCardRows(sprint, names, true)).toEqual([
      [
        'Sprint',
        'Card',
        'Title',
        'Outcome',
        'Status now',
        'Points',
        'Added mid-sprint',
        'Sprints so far',
      ],
      ['Sprint 8', 'TSK-1', 'Login', 'Still open', 'In Review', '5', '', '3'],
      ['Sprint 8', 'TSK-2', 'Urgent', 'Done', 'Done', '', '2026-12-26', '1'],
    ])
    expect(sprintCardRows({ ...sprint, state: 'closed' }, names, false)[1]).toEqual([
      'Sprint 8',
      'TSK-1',
      'Login',
      'Not finished',
      'In Review',
      '',
      '3',
    ])
  })

  it('has a row per sprint, with points only on a board that estimates', () => {
    const [header, row] = sprintRows([sprint], true)
    expect(Object.fromEntries((header ?? []).map((h, i) => [h, row?.[i]]))).toEqual({
      Sprint: 'Sprint 8',
      State: 'Under way',
      Start: '2026-12-24',
      End: '2026-12-30',
      Planned: '1',
      'Added mid-sprint': '1',
      'Taken out': '0',
      Done: '1',
      'Not finished': '1',
      'Planned (points)': '5',
      'Added mid-sprint (points)': '0',
      'Taken out (points)': '0',
      'Done (points)': '0',
      'Not finished (points)': '5',
      'Not estimated': '1',
    })
    expect(sprintRows([sprint], false)[0]).not.toContain('Planned (points)')
  })

  it('has a row per week on a board without sprints', () => {
    expect(weekRows([{ week: '2026-12-21', refs: ['TSK-1', 'TSK-2'] }])).toEqual([
      ['Week of', 'Done', 'Cards'],
      ['2026-12-21', '2', 'TSK-1, TSK-2'],
    ])
  })
})
