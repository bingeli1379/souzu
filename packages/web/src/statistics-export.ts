import type { SprintDetail, SprintSummary, Statistics } from '@souzu/core'

// The statistics as rows for a spreadsheet (D239), the header first. Points are left out on a
// board that never estimates, as they are on the page.

// The reader's own day, not UTC's.
const day = (iso: string | undefined): string => {
  if (iso === undefined) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const left = (s: SprintSummary): string => (s.state === 'active' ? 'Still open' : 'Not finished')

// One row per card. The sprint is on each, so several pasted under one another stay apart.
export function sprintCardRows(
  sprint: SprintDetail,
  names: Readonly<Record<string, string>>,
  points: boolean,
): string[][] {
  const outcome = { done: 'Done', unfinished: left(sprint), removed: 'Taken out' }
  return [
    [
      'Sprint',
      'Card',
      'Title',
      'Outcome',
      'Status now',
      ...(points ? ['Points'] : []),
      'Added mid-sprint',
      'Sprints so far',
    ],
    ...sprint.cards.map((c) => [
      sprint.name,
      c.ref,
      c.title,
      outcome[c.outcome],
      names[c.status] ?? c.status,
      ...(points ? [c.estimate === undefined ? '' : String(c.estimate)] : []),
      day(c.addedAt),
      String(c.carried + 1),
    ]),
  ]
}

// One row per sprint, oldest first.
export function sprintRows(sprints: readonly SprintSummary[], points: boolean): string[][] {
  const amounts = [
    ['Planned', 'planned'],
    ['Added mid-sprint', 'added'],
    ['Taken out', 'removed'],
    ['Done', 'done'],
    ['Not finished', 'unfinished'],
  ] as const
  return [
    [
      'Sprint',
      'State',
      'Start',
      'End',
      ...amounts.map(([name]) => name),
      ...(points ? [...amounts.map(([name]) => `${name} (points)`), 'Not estimated'] : []),
    ],
    ...sprints.map((s) => [
      s.name,
      s.state === 'active' ? 'Under way' : 'Completed',
      day(s.startDate),
      day(s.endDate),
      ...amounts.map(([, key]) => String(s[key].items)),
      ...(points
        ? [...amounts.map(([, key]) => String(s[key].points)), String(s.unestimated)]
        : []),
    ]),
  ]
}

// One row per week, oldest first.
export const weekRows = (weeks: Statistics['weeks']): string[][] => [
  ['Week of', 'Done', 'Cards'],
  ...weeks.map((w) => [w.week, String(w.refs.length), w.refs.join(', ')]),
]
