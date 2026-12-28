import { runningStatus, type Rule } from '../../domain/rule'
import type { RoadmapSettings } from '../../domain/roadmap'
import { upcoming, type Sprint } from '../../domain/sprint'
import { workingDaysSince } from '../../domain/status-history'
import type { Roles, StationColour, Workflow } from '../../domain/workflow'
import type { Ref, WorkUnit } from '../../domain/work-unit'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'
import { clearedRefs } from './clear-done'

export interface BoardColumn {
  status: string
  displayName: string
  // Who handles it: engine when a rule watches the column, person when it waits for one.
  handledBy?: 'engine' | 'person'
  // What its status badge wears (D217).
  colour: StationColour
  // Where a person can send the item from here, the last the main choice.
  outcomes: readonly string[]
  items: WorkUnit[]
}

export interface BoardView {
  columns: BoardColumn[]
  // Items an agent is working on right now.
  running: Ref[]
  // Of those, the ones a person asked to stop: the agent is winding down.
  stopping: Ref[]
  // Items a Run sent off on failing or giving up, while they are still where it put them.
  // attempts is how many tries it took.
  failed: Record<Ref, { outcome: 'failed' | 'max_attempts'; rule: string; attempts: number }>
  // Per item that has tasks, how many are done.
  tasks: Record<Ref, { done: number; total: number }>
  // Items that have sat in their column for as many working days as it allows, or more, and how
  // many (D219). The roadmap's holidays are no working days.
  stale: Record<Ref, number>
  // An item with this among its labels is on hold.
  holdLabel: string
  // The engine starts no new Run while paused.
  paused: boolean
  roles: Roles
  // Cards a person cleared off the done column that are still there, left out of it (D150).
  cleared: number
  // Set when the engine takes only this person's items (D133). Whose cards the board lists
  // is the viewer's own filter (D144).
  assignee?: string
  // Whether the board keeps items off it to plan (D201): sprints, or a backlog alone on a local
  // board without sprints. Left out on a board with neither.
  planning?: 'sprints' | 'backlog'
  // With sprints, the ones under way: what the columns hold. Empty while none is.
  sprints?: Sprint[]
  // While none is, the next one planned, whose items the columns hold instead for people to look
  // over (D234). The engine works on none of them until it starts.
  upcoming?: Sprint
  // Neither, on a tracker that can turn its own backlog on (D214): an admin may.
  backlogOff?: true
}

// Whose items a board lists (D144): the given people's, and with `unassigned` the ones nobody
// has; both left out, everyone's. match narrows it further, by what is on the card (D220). It
// narrows what is shown, never what the engine takes.
export interface BoardFilter {
  people?: readonly string[]
  unassigned?: boolean
  match?: (item: WorkUnit) => boolean
}

async function staleItems(
  store: StorePort,
  workflow: Workflow,
  items: readonly WorkUnit[],
  now: Date,
): Promise<Record<Ref, number>> {
  const limits = new Map(
    workflow.statuses.flatMap((s) =>
      s.staleAfterDays === undefined ? [] : [[s.id, s.staleAfterDays] as const],
    ),
  )
  const timed = items.filter((i) => limits.has(i.status))
  if (timed.length === 0) return {}
  const [history, roadmap] = await Promise.all([
    store.statusHistory(timed.map((i) => i.ref)),
    store.latestSettings('roadmap'),
  ])
  const holidays = (roadmap?.value as RoadmapSettings | undefined)?.holidays ?? []
  const stale: Record<Ref, number> = {}
  for (const item of timed) {
    const last = history[item.ref]?.at(-1)
    // Moved on the tracker and not caught up with yet: the entry is about where it was.
    if (last?.status !== item.status) continue
    const days = workingDaysSince(new Date(last.at), now, holidays)
    if (days >= (limits.get(item.status) ?? Infinity)) stale[item.ref] = days
  }
  return stale
}

// One column per station, in the order the workflow lists them. Tasks come from one more
// list, not one read per item.
export async function listBoard(
  tracker: TrackerPort,
  store: StorePort,
  workflow: Workflow,
  taskStatuses: readonly string[],
  rules: readonly Rule[],
  holdLabel: string,
  now: Date,
  filter: BoardFilter = {},
): Promise<BoardView> {
  const { assignee } = tracker
  const [listed, tasks, sprints] = await Promise.all([
    tracker.list(
      'item',
      workflow.statuses.map((s) => s.id),
    ),
    tracker.list('task', taskStatuses),
    tracker.sprints?.(),
  ])
  const next = upcoming(sprints ?? [])
  const all = next === undefined ? listed : ((await tracker.sprintItems?.(next.id)) ?? [])
  const { people, unassigned, match } = filter
  const byPerson = people !== undefined || unassigned !== undefined
  const items = all.filter(
    (i) =>
      (!byPerson ||
        (i.assignee === undefined
          ? unassigned === true
          : (i.assignees ?? [i.assignee]).some((p) => people?.includes(p) === true))) &&
      (match === undefined || match(i)),
  )
  // After the tracker, which takes seconds on Jira: read alongside it, a Run that ended
  // meanwhile shows as Running on a card already in its outcome's column.
  const [live, paused, failedRuns, gaveUp, clearedOff, stale] = await Promise.all([
    store.liveRuns(),
    store.isPaused(),
    store.latestRunsEndedIn('failed'),
    store.latestRunsEndedIn('max_attempts'),
    clearedRefs(store),
    staleItems(store, workflow, items, now),
  ])
  const done = workflow.roles.done
  const hidden = (i: WorkUnit) => i.status === done && clearedOff.has(i.ref)
  const watched = new Set(rules.map((r) => r.watch))
  // A station a person waits on and a rule watches is the engine's (D68).
  const columns = workflow.statuses.map((station) => ({
    status: station.id,
    displayName: station.name,
    ...(watched.has(station.id)
      ? { handledBy: 'engine' as const }
      : station.handledBy !== undefined
        ? { handledBy: station.handledBy }
        : {}),
    colour: station.colour,
    outcomes: station.outcomes,
    items: items.filter((i) => i.status === station.id && !hidden(i)),
  }))
  const counts: BoardView['tasks'] = {}
  for (const t of tasks) {
    if (t.parent === undefined) continue
    const count = (counts[t.parent] ??= { done: 0, total: 0 })
    count.total++
    if (t.status === 'done') count.done++
  }
  const statusOf = new Map(items.map((i) => [i.ref, i.status]))
  // The engine moves the item before it finishes the Run, and claims it after starting one
  // (finish-run.ts, claim-items.ts): a live Run counts only while its item is still where
  // its rule works, or it would follow the card into another column.
  const ruleOf = new Map(rules.map((r) => [r.id, r]))
  const working = live.filter((r) => {
    const rule = ruleOf.get(r.rule)
    const at = statusOf.get(r.item)
    return rule === undefined || at === rule.watch || at === runningStatus(rule)
  })
  const failed: BoardView['failed'] = {}
  // A person moving it on, or the next Run, puts it behind them.
  for (const run of [...failedRuns, ...gaveUp])
    if (run.to !== undefined && statusOf.get(run.target) === run.to)
      failed[run.target] = {
        outcome: run.outcome === 'max_attempts' ? 'max_attempts' : 'failed',
        rule: run.rule,
        // The give-up is a Run of its own on top of the attempts that never finished (D38).
        attempts: run.outcome === 'max_attempts' ? run.attempt - 1 : run.attempt,
      }
  return {
    columns,
    running: [...new Set(working.map((r) => r.item))],
    failed,
    stopping: [
      ...new Set(working.filter((r) => r.cancelRequestedAt !== undefined).map((r) => r.item)),
    ],
    tasks: counts,
    stale,
    holdLabel,
    paused,
    roles: workflow.roles,
    cleared: items.filter(hidden).length,
    ...(assignee === undefined ? {} : { assignee }),
    ...(sprints === undefined
      ? tracker.enableBacklog === undefined
        ? {}
        : { backlogOff: true as const }
      : sprints.some((s) => s.board === true)
        ? { planning: 'backlog' as const }
        : { planning: 'sprints' as const, sprints: sprints.filter((s) => s.state === 'active') }),
    ...(next === undefined ? {} : { upcoming: next }),
  }
}
