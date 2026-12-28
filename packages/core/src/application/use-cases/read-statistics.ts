import type { Holiday } from '../../domain/roadmap'
import type { Rule } from '../../domain/rule'
import type { Sprint } from '../../domain/sprint'
import {
  plannedAt,
  sprintReport,
  type SprintMove,
  type SprintReport,
} from '../../domain/sprint-report'
import {
  flowTimes,
  ruleRecords,
  STATISTICS_WEEKS,
  weekStarts,
  type FlowTimes,
  type RuleRecord,
} from '../../domain/statistics'
import {
  workingDaysBetween,
  workingDaysSince,
  type StatusChange,
} from '../../domain/status-history'
import type { Workflow } from '../../domain/workflow'
import type { Ref, WorkUnit } from '../../domain/work-unit'
import { InvalidInput } from '../invalid-input'
import { NotFound } from '../not-found'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'
import { holidaysOf } from './sprints'

// How many sprints the statistics look back over, the one under way included (D235).
export const STATISTICS_SPRINTS = 8

// Cards, and the points of those that have an estimate.
export interface Amount {
  items: number
  points: number
}

export interface SprintSummary {
  id: string
  name: string
  state: Sprint['state']
  startDate?: string
  endDate?: string
  completedAt?: string
  planned: Amount
  added: Amount
  removed: Amount
  done: Amount
  unfinished: Amount
  // How many of its cards have no estimate, so are missing from the points.
  unestimated: number
}

export interface Stuck {
  ref: Ref
  title: string
  status: string
  days: number
}

export interface Statistics extends FlowTimes {
  // Oldest first, the one under way last. Left out on a board that runs none, which is counted
  // by the week instead. One souzu knows nothing of, closed before it kept moves, is not here.
  sprints?: SprintSummary[]
  // The longest in one status now, most working days first.
  stuck: Stuck[]
  rules: RuleRecord[]
}

export interface SprintCard {
  ref: Ref
  title: string
  // Where it is now.
  status: string
  estimate?: number
  came: 'planned' | 'added'
  // When it came in, for one added after the start.
  addedAt?: string
  outcome: 'done' | 'unfinished' | 'removed'
  // How many of the sprints before it left it unfinished.
  carried: number
}

export interface SprintDetail extends SprintSummary {
  cards: SprintCard[]
  // Its cards' longest stays in one status while the sprint ran.
  stuck: Stuck[]
}

const STUCK = 5

interface Deps {
  tracker: TrackerPort
  store: StorePort
}
interface Reported {
  sprint: Sprint
  report: SprintReport
}
interface SprintsRead {
  reported: Reported[]
  items: Map<Ref, WorkUnit>
  history: Record<Ref, StatusChange[]>
  moves: Record<Ref, SprintMove[]>
}

const longest = (found: Stuck[]): Stuck[] => found.sort((a, b) => b.days - a.days).slice(0, STUCK)

async function read(tracker: TrackerPort, refs: readonly Ref[]): Promise<WorkUnit[]> {
  const items = await Promise.all(
    refs.map((ref) =>
      tracker.get(ref).catch((e: unknown) => {
        if (e instanceof NotFound) return undefined
        throw e
      }),
    ),
  )
  return items.filter((i) => i !== undefined)
}

// The last sprints with what became of their cards; undefined on a board that runs none.
async function readSprints(
  { tracker, store }: Deps,
  { roles }: Workflow,
  now: Date,
): Promise<SprintsRead | undefined> {
  const open = await tracker.sprints?.()
  if (
    open === undefined ||
    open.some((s) => s.board === true) ||
    tracker.closedSprints === undefined ||
    tracker.sprintMoves === undefined ||
    tracker.sprintItems === undefined
  )
    return undefined
  const sprints = [
    ...open.filter((s) => s.state === 'active'),
    ...(await tracker.closedSprints()),
  ].slice(0, STATISTICS_SPRINTS)
  const ids = sprints.map((s) => s.id)
  const started = sprints.flatMap((s) => s.startedAt ?? s.startDate ?? []).sort()
  const [moves, history, held] = await Promise.all([
    tracker.sprintMoves(ids, started[0] ?? now.toISOString()),
    store.everyStatusHistory(),
    Promise.all(ids.map(async (id) => (await tracker.sprintItems?.(id)) ?? [])),
  ])
  const items = new Map(held.flat().map((i) => [i.ref, i]))
  // Carried on to a sprint further on, back in the backlog, or archived since.
  for (const i of await read(
    tracker,
    Object.keys(moves).filter((ref) => !items.has(ref)),
  ))
    items.set(i.ref, i)
  const known: Record<Ref, SprintMove[]> = Object.fromEntries(
    Object.entries(moves).filter(([ref]) => items.has(ref)),
  )
  const reported = sprints.toReversed().flatMap((sprint): Reported[] => {
    const report = sprintReport(
      sprint,
      known,
      (ref, at) => {
        const kept = history[ref]
        // Finished before souzu kept statuses: in the last sprint it was in.
        if (kept === undefined)
          return (
            items.get(ref)?.status === roles.done &&
            known[ref]?.at(-1)?.sprints.at(-1) === sprint.id
          )
        return kept.findLast((c) => Date.parse(c.at) <= at.getTime())?.status === roles.done
      },
      now,
    )
    if (report === undefined) return []
    const none = report.planned.length + report.added.length === 0
    return none && sprint.state === 'closed' ? [] : [{ sprint, report }]
  })
  return { reported, items, history, moves: known }
}

function summary({ sprint, report }: Reported, items: SprintsRead['items']): SprintSummary {
  const amount = (refs: readonly Ref[]): Amount => ({
    items: refs.length,
    // Halves add up exactly; tenths would not.
    points:
      Math.round(refs.reduce((sum, ref) => sum + (items.get(ref)?.estimate ?? 0), 0) * 100) / 100,
  })
  const { id, name, state, startDate, endDate, completedAt } = sprint
  return {
    id,
    name,
    state,
    ...(startDate === undefined ? {} : { startDate }),
    ...(endDate === undefined ? {} : { endDate }),
    ...(completedAt === undefined ? {} : { completedAt }),
    planned: amount(report.planned),
    added: amount(report.added),
    removed: amount(report.removed),
    done: amount(report.done),
    unfinished: amount(report.unfinished),
    unestimated: [...report.planned, ...report.added].filter(
      (ref) => items.get(ref)?.estimate === undefined,
    ).length,
  }
}

// The whole board's numbers (D231), by the sprint where it runs them (D235), never one person's.
export async function readStatistics(
  deps: Deps,
  workflow: Workflow,
  rules: readonly Rule[],
  now: Date,
): Promise<Statistics> {
  const { tracker, store } = deps
  const { entry, done } = workflow.roles
  const moving = workflow.statuses.filter((s) => s.id !== entry && s.id !== done).map((s) => s.id)
  const [sprints, items, holidays] = await Promise.all([
    readSprints(deps, workflow, now),
    tracker.list('item', moving),
    holidaysOf(store),
  ])
  // The days of a sprint can be picked ahead of the start.
  const oldest = sprints?.reported[0]?.sprint
  const first = oldest?.startedAt ?? oldest?.startDate
  const from = first === undefined ? undefined : new Date(first)
  const [history, runs] = await Promise.all([
    sprints?.history ?? store.everyStatusHistory(),
    store.runsSince((from ?? (weekStarts(now)[0] as Date)).toISOString()),
  ])
  return {
    ...(sprints === undefined
      ? {}
      : { sprints: sprints.reported.map((r) => summary(r, sprints.items)) }),
    stuck: longest(
      items.flatMap(({ ref, title, status }) => {
        const last = history[ref]?.at(-1)
        // Moved on the tracker and not caught up with yet: the entry is about where it was.
        if (last?.status !== status) return []
        const days = workingDaysSince(new Date(last.at), now, holidays)
        return days === 0 ? [] : [{ ref, title, status, days }]
      }),
    ),
    ...flowTimes(history, workflow, holidays, now, tracker.lastStatusChange !== undefined, from),
    rules: ruleRecords(runs, rules),
  }
}

// The longest any of these cards stayed in one status between two moments, the first status and
// done left out as they are in the other times.
function longestStays(
  cards: readonly WorkUnit[],
  { history }: SprintsRead,
  { roles }: Workflow,
  from: Date,
  to: Date,
  holidays: readonly Holiday[],
): Stuck[] {
  return longest(
    cards.flatMap(({ ref, title }) => {
      const spent = new Map<string, number>()
      const changes = history[ref] ?? []
      changes.forEach(({ status, at }, i) => {
        if (status === roles.entry || status === roles.done) return
        const next = changes[i + 1]
        const start = Math.max(Date.parse(at), from.getTime())
        const end = Math.min(next === undefined ? Infinity : Date.parse(next.at), to.getTime())
        if (end > start)
          spent.set(
            status,
            (spent.get(status) ?? 0) + workingDaysBetween(new Date(start), new Date(end), holidays),
          )
      })
      const [most] = [...spent].sort((a, b) => b[1] - a[1])
      return most === undefined || most[1] === 0
        ? []
        : [{ ref, title, status: most[0], days: most[1] }]
    }),
  )
}

// One of those sprints, card by card (D235).
export async function readSprintStatistics(
  deps: Deps,
  workflow: Workflow,
  id: string,
  now: Date,
): Promise<SprintDetail> {
  const [found, holidays] = await Promise.all([
    readSprints(deps, workflow, now),
    holidaysOf(deps.store),
  ])
  if (found === undefined) throw new InvalidInput('this board runs no sprints')
  const at = found.reported.findIndex((r) => r.sprint.id === id)
  const reported = found.reported[at]
  if (reported === undefined)
    throw new NotFound(
      `there are no statistics of sprint ${id}: only of the last ${STATISTICS_SPRINTS} started`,
    )
  const { sprint, report } = reported
  const before = found.reported.slice(0, at)
  const refs = [...report.planned, ...report.added]
  const units = refs.flatMap((ref) => found.items.get(ref) ?? [])
  const start = sprint.startedAt ?? sprint.startDate
  // One taken out and brought back came in the last time.
  const addedAt = (ref: Ref): string | undefined =>
    report.planned.includes(ref)
      ? undefined
      : found.moves[ref]?.findLast(
          (m, i, all) => m.sprints.includes(id) && all[i - 1]?.sprints.includes(id) !== true,
        )?.at
  return {
    ...summary(reported, found.items),
    cards: units.map(({ ref, title, status, estimate }) => ({
      ref,
      title,
      status,
      ...(estimate === undefined ? {} : { estimate }),
      came: report.planned.includes(ref) ? 'planned' : 'added',
      ...(addedAt(ref) === undefined ? {} : { addedAt: addedAt(ref) as string }),
      outcome: report.done.includes(ref)
        ? 'done'
        : report.removed.includes(ref)
          ? 'removed'
          : 'unfinished',
      carried: before.filter((b) => b.report.unfinished.includes(ref)).length,
    })),
    stuck: longestStays(
      units,
      found,
      workflow,
      start === undefined ? (plannedAt(sprint) ?? now) : new Date(start),
      sprint.completedAt === undefined ? now : new Date(sprint.completedAt),
      holidays,
    ),
  }
}

// The items done in one of the last weeks, named by its Monday. One since deleted is left out.
export async function doneInWeek(
  { tracker, store }: Deps,
  workflow: Workflow,
  week: string,
  now: Date,
): Promise<WorkUnit[]> {
  const { weeks } = flowTimes(
    await store.everyStatusHistory(),
    workflow,
    [],
    now,
    tracker.lastStatusChange !== undefined,
  )
  const found = weeks.find((w) => w.week === week)
  if (found === undefined)
    throw new InvalidInput(
      `week is one of the last ${STATISTICS_WEEKS}: ${weeks.map((w) => w.week).join(', ')}`,
    )
  return read(tracker, found.refs)
}
