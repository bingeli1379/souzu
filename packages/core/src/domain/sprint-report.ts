import type { Sprint } from './sprint'
import type { Ref } from './work-unit'

// The sprints an item is in from a moment on: none in the backlog, one on a local tracker. Jira
// goes on naming the closed ones an item was carried over from.
export interface SprintMove {
  at: string
  sprints: string[]
}

// What became of a sprint's items (D235). planned and added are how they came in; done and
// unfinished how the ones still in it stood at its end, or stand now. removed left on the way.
export interface SprintReport {
  planned: Ref[]
  added: Ref[]
  removed: Ref[]
  done: Ref[]
  unfinished: Ref[]
}

// Completing a sprint first moves out what is not done, a call per 50 on Jira: leaving this
// shortly before the end is being carried over, not taken out.
const CLOSING = 60_000

// When what is in the sprint counts as planned: the moment it was started, or, where only the
// day is known, the end of that day.
export function plannedAt(sprint: Sprint): Date | undefined {
  if (sprint.startedAt !== undefined) return new Date(sprint.startedAt)
  if (sprint.startDate === undefined) return undefined
  const day = new Date(sprint.startDate)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59, 999)
}

// undefined for a sprint not started.
export function sprintReport(
  sprint: Sprint,
  moves: Readonly<Record<Ref, readonly SprintMove[]>>,
  doneBy: (ref: Ref, at: Date) => boolean,
  now: Date,
): SprintReport | undefined {
  const start = plannedAt(sprint)?.getTime()
  if (sprint.state === 'future' || start === undefined) return undefined
  const closed = sprint.completedAt !== undefined
  const end = closed ? Date.parse(sprint.completedAt as string) : now.getTime()
  // A sprint closed on the day it began ends before that day does, and what is not done leaves
  // it just before the end.
  const planning = Math.min(start, closed && sprint.startedAt === undefined ? end - CLOSING : end)
  const closing = closed ? Math.max(planning, end - CLOSING) : end
  const report: SprintReport = { planned: [], added: [], removed: [], done: [], unfinished: [] }
  for (const [ref, of] of Object.entries(moves)) {
    const stays = of.flatMap((move, i) => {
      const from = Date.parse(move.at)
      const next = of[i + 1]
      const until = next === undefined ? Infinity : Date.parse(next.at)
      return move.sprints.includes(sprint.id) && from <= end && until > planning
        ? [{ from, until }]
        : []
    })
    if (stays.length === 0) continue
    const wasPlanned = stays.some((s) => s.from <= planning)
    const stayed = stays.some((s) => s.until > closing)
    // Brought in and taken out again: it never was part of the sprint.
    if (!wasPlanned && !stayed) continue
    report[wasPlanned ? 'planned' : 'added'].push(ref)
    if (!stayed) report.removed.push(ref)
    else report[doneBy(ref, new Date(end)) ? 'done' : 'unfinished'].push(ref)
  }
  return report
}

// A store's rows of moves, in the order written, by item. No sprint is the backlog.
export function movesByRef(
  rows: readonly { ref?: unknown; sprint?: unknown; at?: unknown }[],
): Record<Ref, SprintMove[]> {
  const found: Record<Ref, SprintMove[]> = {}
  for (const { ref, sprint, at } of rows)
    (found[String(ref)] ??= []).push({
      at: String(at),
      sprints: typeof sprint === 'string' ? [sprint] : [],
    })
  return found
}
