import { plansWork, type Account } from '../../domain/account'
import type { Holiday, RoadmapSettings } from '../../domain/roadmap'
import {
  inPlanOrder,
  sprintDates,
  sprintDays,
  type CarryOver,
  type Sprint,
  type SprintGroup,
  type SprintPatch,
} from '../../domain/sprint'
import { dayOf } from '../../domain/status-history'
import type { Workflow } from '../../domain/workflow'
import type { Ref, WorkUnit } from '../../domain/work-unit'
import { Forbidden } from '../forbidden'
import { InvalidInput } from '../invalid-input'
import type { Clock } from '../ports/clock'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'
import { assertEditsInstance } from './save-instance'

type Sprinting = Required<
  Pick<
    TrackerPort,
    'plan' | 'createSprint' | 'updateSprint' | 'startSprint' | 'completeSprint' | 'moveToSprint'
  >
> & { sprints(): Promise<Sprint[]> }

// The tracker's sprints, refused on a board with neither sprints nor a backlog.
async function planning(tracker: TrackerPort): Promise<{ t: Sprinting; sprints: Sprint[] }> {
  const sprints = await tracker.sprints?.()
  if (sprints === undefined) throw new InvalidInput('this board runs no sprints')
  return { t: tracker as unknown as Sprinting, sprints }
}

// The same, refused too on a local board keeping only a backlog (D201).
async function sprinting(tracker: TrackerPort): Promise<{ t: Sprinting; sprints: Sprint[] }> {
  const found = await planning(tracker)
  if (found.sprints.some((s) => s.board === true))
    throw new InvalidInput('this board runs no sprints, only a backlog: turn sprints on first')
  return found
}

// Moving items in and out of sprints is everyday work; making, starting and completing one
// decides what the engine works on, as the flow does (D201).
export function assertPlansSprints(actor: Account): void {
  if (!plansWork(actor))
    throw new Forbidden('only an admin or a maintainer creates, starts and completes sprints')
}

// Agents still at work on items leaving the active sprint wind down there and then, rather than
// at the next round's check (D153).
async function stopLeaving(store: StorePort, refs: readonly Ref[]): Promise<Ref[]> {
  const leaving = new Set(refs)
  const runs = (await store.liveRuns()).filter((r) => leaving.has(r.item))
  for (const run of runs) await store.requestCancel(run.id, 'soft', 'moved')
  return [...new Set(runs.map((r) => r.item))]
}

export interface SprintPlan {
  // Not closed, in board order.
  sprints: Sprint[]
  // What a new one is called unless named otherwise.
  nextName?: string
  // One per sprint, then the backlog.
  groups: SprintGroup[]
}

export async function listSprints(tracker: TrackerPort, workflow: Workflow): Promise<SprintPlan> {
  const { t, sprints } = await planning(tracker)
  const board = sprints.some((s) => s.board === true)
  const [groups, nextName] = await Promise.all([
    t.plan(workflow.roles.done),
    board ? undefined : tracker.nextSprintName?.(),
  ])
  return {
    sprints: inPlanOrder(sprints),
    groups,
    ...(nextName === undefined ? {} : { nextName }),
  }
}

export async function createSprint(
  tracker: TrackerPort,
  actor: Account,
  patch: SprintPatch,
): Promise<Sprint> {
  assertPlansSprints(actor)
  return (await sprinting(tracker)).t.createSprint(patch)
}

export async function updateSprint(
  tracker: TrackerPort,
  actor: Account,
  id: string,
  patch: SprintPatch,
): Promise<Sprint> {
  assertPlansSprints(actor)
  return (await sprinting(tracker)).t.updateSprint(id, patch)
}

// The board's holidays, which its roadmap keeps.
export async function holidaysOf(store: StorePort): Promise<readonly Holiday[]> {
  const roadmap = await store.latestSettings('roadmap')
  return (roadmap?.value as RoadmapSettings | undefined)?.holidays ?? []
}

// Starts today and ends on the Friday of its last week unless told other days (D234), whatever
// was planned: a plan made weeks ahead rarely fits the day it does start. The dates are written
// first, as the start asks for them in Jira.
export async function startSprint(
  { tracker, store, clock }: { tracker: TrackerPort; store: StorePort; clock: Clock },
  actor: Account,
  id: string,
  weeks: number,
  dates: Pick<SprintPatch, 'startDate' | 'endDate'> = {},
): Promise<Sprint> {
  assertPlansSprints(actor)
  const { t, sprints } = await sprinting(tracker)
  // Jira lets a second one start; one at a time is souzu's own rule (D201).
  const running = sprints.find((s) => s.state === 'active')
  if (running !== undefined)
    throw new InvalidInput(`${running.name} is under way: complete it first`)
  const from = dates.startDate === undefined ? clock.now() : new Date(dates.startDate)
  if (Number.isNaN(from.getTime()))
    throw new InvalidInput(`the start is not a date: ${dates.startDate}`)
  const days = sprintDays(dayOf(from), weeks, await holidaysOf(store))
  await t.updateSprint(id, {
    ...sprintDates(days.start, days.end),
    ...(dates.startDate === undefined ? {} : { startDate: dates.startDate }),
    ...(dates.endDate === undefined ? {} : { endDate: dates.endDate }),
  })
  return t.startSprint(id)
}

// What is not done leaves first, so the sprint closes holding only finished items: Jira closing
// one with unfinished items sends them to the backlog whatever comes next (D201).
export async function completeSprint(
  deps: { tracker: TrackerPort; store: StorePort },
  workflow: Workflow,
  actor: Account,
  id: string,
  carry: CarryOver,
): Promise<{ moved: Ref[]; stopped: Ref[]; into?: string }> {
  assertPlansSprints(actor)
  const { t, sprints } = await sprinting(deps.tracker)
  const groups = await t.plan(workflow.roles.done)
  const sprint = sprints.find((s) => s.id === id)
  if (sprint?.state !== 'active') throw new InvalidInput(`sprint ${id} is not under way`)
  if (carry.to === 'sprint') {
    const next = sprints.find((s) => s.id === carry.sprint)
    if (next === undefined || next.id === id || next.state !== 'future')
      throw new InvalidInput(`sprint ${carry.sprint} is not one to carry the items over to`)
  }
  const done = workflow.roles.done
  const moved = (groups.find((g) => g.sprint === id)?.items ?? [])
    .filter((i) => i.status !== done)
    .map((i) => i.ref)
  let stopped: Ref[] = []
  let to: Sprint | undefined
  if (moved.length > 0) {
    if (carry.to === 'sprint') to = sprints.find((s) => s.id === carry.sprint)
    if (carry.to === 'new') to = await t.createSprint({})
    await t.moveToSprint(moved, to?.id)
    stopped = await stopLeaving(deps.store, moved)
  }
  await t.completeSprint(id)
  return { moved, stopped, ...(to === undefined ? {} : { into: to.name }) }
}

// Into a sprint, or with sprint left out into the backlog. Leaving the active sprint stops the
// agents at work on them.
export async function moveToSprint(
  deps: { tracker: TrackerPort; store: StorePort },
  refs: readonly Ref[],
  sprint: string | undefined,
): Promise<{ stopped: Ref[] }> {
  if (refs.length === 0) throw new InvalidInput('name the items to move')
  const { t, sprints } = await planning(deps.tracker)
  // A ref given twice is refused by some stores.
  await t.moveToSprint([...new Set(refs)], sprint)
  const target = sprint === undefined ? undefined : sprints.find((s) => s.id === sprint)
  if (target?.state === 'active') return { stopped: [] }
  return { stopped: await stopLeaving(deps.store, refs) }
}

// Done work to look back on (D203): with sprints, the ones closed, last first, whose items are
// read one sprint at a time; without, every item in the done station, those cleared off the
// board's done column too (D150).
export type Completed = { sprints: Sprint[] } | { items: WorkUnit[] }

export async function listCompleted(tracker: TrackerPort, workflow: Workflow): Promise<Completed> {
  const sprints = await tracker.sprints?.()
  if (sprints !== undefined && !sprints.some((s) => s.board === true) && tracker.closedSprints)
    return { sprints: await tracker.closedSprints() }
  const { done } = workflow.roles
  return { items: done === undefined ? [] : await tracker.list('item', [done]) }
}

// What a closed sprint finished: its items in the done station. An item carried on from it
// and finished later is left to the sprint it finished in.
export async function completedIn(
  tracker: TrackerPort,
  workflow: Workflow,
  id: string,
): Promise<WorkUnit[]> {
  if (tracker.sprintItems === undefined) throw new InvalidInput('this board runs no sprints')
  const { done } = workflow.roles
  return (await tracker.sprintItems(id)).filter((i) => i.status === done)
}

// Off the board, the backlog and the history, until restored (D203). Agents at work on them stop.
export async function archiveItems(
  deps: { tracker: TrackerPort; store: StorePort },
  refs: readonly Ref[],
): Promise<{ stopped: Ref[] }> {
  if (refs.length === 0) throw new InvalidInput('name the items to archive')
  if (deps.tracker.archive === undefined) throw new InvalidInput('this board archives nothing')
  await deps.tracker.archive([...new Set(refs)])
  return { stopped: await stopLeaving(deps.store, refs) }
}

export async function restoreItems(tracker: TrackerPort, refs: readonly Ref[]): Promise<void> {
  if (refs.length === 0) throw new InvalidInput('name the items to restore')
  if (tracker.restore === undefined) throw new InvalidInput('this board archives nothing')
  await tracker.restore([...new Set(refs)])
}

export async function listArchived(
  tracker: TrackerPort,
): Promise<{ item: WorkUnit; at: string }[]> {
  return (await tracker.archived?.()) ?? []
}

// Turning the tracker's own backlog on changes its project for everyone on it, as pushing the
// statuses does, so it is an admin's (D214). The items stay on the board.
export async function enableBacklog(tracker: TrackerPort, actor: Account): Promise<void> {
  assertEditsInstance(actor)
  if (tracker.enableBacklog === undefined)
    throw new InvalidInput("this tracker's backlog is not turned on from souzu")
  if ((await tracker.sprints?.()) !== undefined)
    throw new InvalidInput('this board has a backlog already')
  await tracker.enableBacklog()
}
