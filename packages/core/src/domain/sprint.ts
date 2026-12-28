import type { Holiday } from './roadmap'
import { dayOf, isWorking } from './status-history'
import type { WorkUnit } from './work-unit'

export type SprintState = 'future' | 'active' | 'closed'

// A stretch of work with a start and an end (D201). The board shows the active one; the
// backlog is every item in none that is not closed. Only future -> active -> closed.
export interface Sprint {
  id: string
  name: string
  goal: string
  state: SprintState
  // Both set before it can start. The end is a plan only: nothing closes the sprint when it
  // passes, a person does.
  startDate?: string
  endDate?: string
  // The moment it was started, on a local tracker: startDate is only the day (D235).
  startedAt?: string
  completedAt?: string
  // The board itself on a local board without sprints: what the board shows, against the
  // backlog that holds the rest (D201). Never started, completed or shown as a sprint.
  board?: true
}

// A field left out, or undefined, stays as it is.
export interface SprintPatch {
  name?: string | undefined
  goal?: string | undefined
  startDate?: string | undefined
  endDate?: string | undefined
}

// Items by where they are planned: one group per sprint not closed, in board order, then the
// backlog (sprint left out).
export interface SprintGroup {
  sprint?: string
  items: WorkUnit[]
}

// Where the unfinished items of a sprint being completed go.
export type CarryOver = { to: 'backlog' } | { to: 'sprint'; sprint: string } | { to: 'new' }

// The order sprints are planned in: the one under way first, then those to come by when they
// start, the undated last, each kept in its own order otherwise.
export function inPlanOrder<S extends Sprint>(sprints: readonly S[]): S[] {
  const rank = (s: Sprint): number => (s.state === 'active' ? 0 : s.startDate === undefined ? 2 : 1)
  return sprints
    .map((s, i) => ({ s, i }))
    .sort(
      (a, b) =>
        rank(a.s) - rank(b.s) ||
        (a.s.startDate ?? '').localeCompare(b.s.startDate ?? '') ||
        a.i - b.i,
    )
    .map(({ s }) => s)
}

// The sprint the board shows while none is under way: the next one planned, for people to look
// over (D234). Undefined while one is, and on a board that is its own sprint.
export const upcoming = <S extends Sprint>(sprints: readonly S[]): S | undefined =>
  sprints.some((s) => s.board === true || s.state === 'active')
    ? undefined
    : inPlanOrder(sprints.filter((s) => s.state === 'future'))[0]

const FRIDAY = 5
const onDay = (day: string, add = 0): Date => {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  return new Date(y, m - 1, d + add)
}

export interface SprintDays {
  // YYYY-MM-DD, both included.
  start: string
  end: string
}

// A sprint begun on a day ends on the Friday of its last week, or on the working day before when
// that is a holiday (D234). One begun on a Friday or a weekend counts from the week after, or it
// would be over at once.
export function sprintDays(start: string, weeks: number, holidays: readonly Holiday[]): SprintDays {
  const weekday = onDay(start).getDay() || 7
  const toFriday = FRIDAY - weekday + (weekday >= FRIDAY ? 7 : 0)
  let ahead = toFriday + (weeks - 1) * 7
  while (ahead > 0 && !isWorking(onDay(start, ahead), holidays)) ahead--
  return { start, end: dayOf(onDay(start, ahead)) }
}

// The one after a sprint that ends on a day: from the next working day.
export function sprintDaysAfter(
  last: string,
  weeks: number,
  holidays: readonly Holiday[],
): SprintDays {
  let ahead = 1
  while (!isWorking(onDay(last, ahead), holidays) && ahead < 60) ahead++
  return sprintDays(dayOf(onDay(last, ahead)), weeks, holidays)
}

// The days picked, as times: the start at the beginning of its day, the end at its close. A day
// left blank is left out, so the sprint keeps what it had.
export function sprintDates(start: string, end: string): { startDate?: string; endDate?: string } {
  const close = onDay(end === '' ? start : end)
  close.setHours(23, 59, 59)
  return {
    ...(start === '' ? {} : { startDate: onDay(start).toISOString() }),
    ...(end === '' ? {} : { endDate: close.toISOString() }),
  }
}
