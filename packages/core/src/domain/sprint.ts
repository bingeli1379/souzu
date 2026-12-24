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
