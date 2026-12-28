import type { RoadmapSettings } from '../../domain/roadmap'
import type { Rule } from '../../domain/rule'
import {
  flowTimes,
  ruleRecords,
  weekStarts,
  type FlowTimes,
  type RuleRecord,
} from '../../domain/statistics'
import { workingDaysSince } from '../../domain/status-history'
import type { Workflow } from '../../domain/workflow'
import type { Ref, WorkUnit } from '../../domain/work-unit'
import { InvalidInput } from '../invalid-input'
import { NotFound } from '../not-found'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'

export interface Statistics extends FlowTimes {
  // Items past the first station and not done, how many of them an agent works on, and how many
  // sit where a person is waited for.
  underWay: { items: number; withAgent: number; waiting: number }
  // Of those, the longest in one status, most working days first.
  stuck: { ref: Ref; title: string; status: string; days: number }[]
  rules: RuleRecord[]
}

const STUCK = 5

// The whole board's numbers (D231), never one person's.
export async function readStatistics(
  { tracker, store }: { tracker: TrackerPort; store: StorePort },
  workflow: Workflow,
  rules: readonly Rule[],
  now: Date,
): Promise<Statistics> {
  const { entry, done } = workflow.roles
  const moving = workflow.statuses.filter((s) => s.id !== entry && s.id !== done)
  const [items, history, runs, live, roadmap] = await Promise.all([
    tracker.list(
      'item',
      moving.map((s) => s.id),
    ),
    store.everyStatusHistory(),
    store.runsSince((weekStarts(now)[0] as Date).toISOString()),
    store.liveRuns(),
    store.latestSettings('roadmap'),
  ])
  const holidays = (roadmap?.value as RoadmapSettings | undefined)?.holidays ?? []
  const worked = new Set(live.map((r) => r.item))
  // As the board marks them: a station a rule watches is the engine's (D68).
  const watched = new Set(rules.map((r) => r.watch))
  const waits = new Set(
    moving.filter((s) => s.handledBy === 'person' && !watched.has(s.id)).map((s) => s.id),
  )
  return {
    underWay: {
      items: items.length,
      withAgent: items.filter((i) => worked.has(i.ref)).length,
      waiting: items.filter((i) => waits.has(i.status)).length,
    },
    stuck: items
      .flatMap(({ ref, title, status }) => {
        const last = history[ref]?.at(-1)
        // Moved on the tracker and not caught up with yet: the entry is about where it was.
        if (last?.status !== status) return []
        const days = workingDaysSince(new Date(last.at), now, holidays)
        return days === 0 ? [] : [{ ref, title, status, days }]
      })
      .sort((a, b) => b.days - a.days)
      .slice(0, STUCK),
    ...flowTimes(history, workflow, holidays, now, tracker.lastStatusChange !== undefined),
    rules: ruleRecords(runs, rules),
  }
}

// The items done in one of those weeks, named by its Monday. One since deleted is left out.
export async function doneInWeek(
  { tracker, store }: { tracker: TrackerPort; store: StorePort },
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
    throw new InvalidInput(`week is one of ${weeks.map((w) => w.week).join(', ')}`)
  const items = await Promise.all(
    found.refs.map((ref) =>
      tracker.get(ref).catch((e: unknown) => {
        if (e instanceof NotFound) return undefined
        throw e
      }),
    ),
  )
  return items.filter((i) => i !== undefined)
}
