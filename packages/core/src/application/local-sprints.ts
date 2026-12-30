import type { RoadmapSettings } from '../domain/roadmap'
import {
  inPlanOrder,
  sprintDates,
  sprintDays,
  type Sprint,
  type SprintGroup,
  type SprintPatch,
} from '../domain/sprint'
import { dayOf } from '../domain/status-history'
import type { Kind, Ref, WorkUnit } from '../domain/work-unit'
import { InvalidInput } from './invalid-input'
import { NotFound } from './not-found'
import type { Clock } from './ports/clock'
import type { StorePort } from './ports/store'
import type { TrackerPort } from './ports/tracker'

// On a local board without sprints, the board is kept as a sprint of its own that never ends,
// under this id, which no numbered sprint takes: the backlog is every item outside it (D201).
export const BOARD_SPRINT = 'board'

const isBoard = (s: Sprint): boolean => s.id === BOARD_SPRINT
const asBoard = (s: Sprint): Sprint => ({ ...s, board: true })

// The backlog and sprints of a tracker without its own (D201), kept in the store. The tracker's
// list is cut down to what the board shows: with sprints, the active sprint's items; without,
// the items on the board. stations are every item station, for the plan.
export function withLocalSprints(
  tracker: TrackerPort,
  store: StorePort,
  clock: Clock,
  sprinting: boolean,
  stations: () => readonly string[],
): TrackerPort {
  const noSprints = (): never => {
    throw new InvalidInput('this board runs no sprints, only a backlog: turn sprints on first')
  }
  // What the board shows now.
  const current = async (): Promise<Sprint | undefined> =>
    (await store.sprints()).find(
      (s) => s.state === 'active' && (sprinting ? !isBoard(s) : isBoard(s)),
    )
  // What an item can be planned into: the sprints not closed, or the board.
  const open = async (): Promise<Sprint[]> => {
    const all = await store.sprints()
    return sprinting
      ? all.filter((s) => !isBoard(s) && s.state !== 'closed')
      : all.filter((s) => isBoard(s) && s.state === 'active').map(asBoard)
  }
  const find = async (id: string): Promise<Sprint> => {
    if (!sprinting) noSprints()
    const sprint = (await open()).find((s) => s.id === id)
    if (sprint === undefined) throw new NotFound(`there is no sprint ${id} to plan in`)
    return sprint
  }
  const date = (value: string | undefined, name: string): string | undefined => {
    if (value === undefined) return undefined
    const at = Date.parse(value)
    if (Number.isNaN(at)) throw new InvalidInput(`${name} is not a date: ${value}`)
    return new Date(at).toISOString()
  }
  const patched = (sprint: Sprint, patch: SprintPatch): Sprint => {
    const name = patch.name?.trim()
    const next: Sprint = {
      ...sprint,
      ...(name === undefined || name === '' ? {} : { name }),
      ...(patch.goal === undefined ? {} : { goal: patch.goal }),
    }
    const startDate = date(patch.startDate, 'the start')
    const endDate = date(patch.endDate, 'the end')
    if (startDate !== undefined) next.startDate = startDate
    if (endDate !== undefined) next.endDate = endDate
    if (
      next.startDate !== undefined &&
      next.endDate !== undefined &&
      Date.parse(next.endDate) <= Date.parse(next.startDate)
    )
      throw new InvalidInput('a sprint ends after it starts')
    return next
  }
  const ownerOf = (kind: Kind, u: WorkUnit): Ref | undefined => (kind === 'item' ? u.ref : u.parent)

  return Object.assign(Object.create(tracker) as TrackerPort, {
    // Tasks follow their item.
    async list(kind: Kind, statuses: readonly string[]) {
      const shown = await current()
      if (shown === undefined) return []
      const units = await tracker.list(kind, statuses)
      const owners = [...new Set(units.flatMap((u) => ownerOf(kind, u) ?? []))]
      const of = await store.itemSprints(owners)
      return units.filter((u) => {
        const owner = ownerOf(kind, u)
        return owner !== undefined && of[owner] === shown.id
      })
    },
    // No sprint under way is a gap between two, not the item taken off (D153).
    async inScope(item: Ref) {
      const shown = await current()
      if (shown === undefined) return true
      return (await store.itemSprints([item]))[item] === shown.id
    },
    // Onto the board, as Jira puts one made there into the sprint under way.
    async createItem(item: Parameters<TrackerPort['createItem']>[0]) {
      const unit = await tracker.createItem(item)
      if (item.backlog === true) return unit
      const shown = await current()
      if (shown !== undefined)
        await store.setItemSprint([unit.ref], shown.id, clock.now().toISOString())
      return unit
    },
    async deleteItem(ref: Ref) {
      await tracker.deleteItem(ref)
      await store.forgetItemSprint(ref)
    },
    sprints: open,
    async plan(done: string | undefined): Promise<SprintGroup[]> {
      const [planned, items] = await Promise.all([open(), tracker.list('item', stations())])
      const of = await store.itemSprints(items.map((i) => i.ref))
      const ids = new Set(planned.map((s) => s.id))
      return [
        ...planned.map((s) => ({ sprint: s.id, items: items.filter((i) => of[i.ref] === s.id) })),
        {
          items: items.filter((i) => {
            const at = of[i.ref]
            return (at === undefined || !ids.has(at)) && i.status !== done
          }),
        },
      ]
    },
    async nextSprintName() {
      return `Sprint ${(await store.sprints()).filter((s) => !isBoard(s)).length + 1}`
    },
    // No dates until it starts, as in Jira: the start asks for them.
    async createSprint(patch: SprintPatch) {
      if (!sprinting) noSprints()
      const n = (await store.sprints()).filter((s) => !isBoard(s)).length + 1
      const sprint = patched(
        { id: String(n), name: `Sprint ${n}`, goal: '', state: 'future' },
        patch,
      )
      await store.saveSprint(sprint)
      return sprint
    },
    async updateSprint(id: string, patch: SprintPatch) {
      const sprint = patched(await find(id), patch)
      await store.saveSprint(sprint)
      return sprint
    },
    async startSprint(id: string) {
      const sprint = await find(id)
      if (sprint.state !== 'future') throw new InvalidInput(`${sprint.name} has already started`)
      const running = await current()
      if (running !== undefined)
        throw new InvalidInput(`${running.name} is under way: complete it first`)
      if (sprint.startDate === undefined || sprint.endDate === undefined)
        throw new InvalidInput(`${sprint.name} needs a start and an end`)
      const started: Sprint = { ...sprint, state: 'active', startedAt: clock.now().toISOString() }
      await store.saveSprint(started)
      return started
    },
    async completeSprint(id: string) {
      const sprint = await find(id)
      if (sprint.state !== 'active') throw new InvalidInput(`${sprint.name} is not under way`)
      await store.saveSprint({ ...sprint, state: 'closed', completedAt: clock.now().toISOString() })
    },
    async closedSprints() {
      return (await store.sprints())
        .filter((s) => !isBoard(s) && s.state === 'closed')
        .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    },
    async sprintItems(id: string) {
      if (!(await store.sprints()).some((s) => s.id === id && !isBoard(s)))
        throw new NotFound(`there is no sprint ${id}`)
      const items = await tracker.list('item', stations())
      const of = await store.itemSprints(items.map((i) => i.ref))
      return items.filter((i) => of[i.ref] === id)
    },
    async moveToSprint(refs: readonly Ref[], sprint: string | undefined) {
      if (sprint !== undefined && !(await open()).some((s) => s.id === sprint))
        throw new NotFound(`there is no sprint ${sprint} to plan in`)
      await store.setItemSprint(refs, sprint, clock.now().toISOString())
    },
    async sprintMoves(ids: readonly string[]) {
      return Object.fromEntries(
        Object.entries(await store.everySprintMove()).filter(([, moves]) =>
          moves.some((m) => m.sprints.some((s) => ids.includes(s))),
        ),
      )
    },
  } satisfies Partial<TrackerPort>)
}

// Brings the store in line with the board's setting, each time its tracker opens (D201). The
// board keeps its cards across a switch either way:
//   - without sprints: the board is made of what the sprint under way held, or of every item
//     the first time;
//   - with sprints: the board's items not done go into the sprint under way, else into the
//     first one planned, started now (D202), else into a new one that starts now for weeks;
//     the first time, every item not done does.
// Nothing changes once the store already matches.
export async function settleLocalSprints(
  deps: { tracker: TrackerPort; store: StorePort; clock: Clock },
  stations: readonly string[],
  done: string | undefined,
  weeks: number | undefined,
): Promise<void> {
  const { tracker, store, clock } = deps
  const at = clock.now().toISOString()
  const all = await store.sprints()
  const board = all.find(isBoard)
  const numbered = all.filter((s) => !isBoard(s))
  const running = numbered.find((s) => s.state === 'active')
  const items = await tracker.list('item', stations)
  const of = await store.itemSprints(items.map((i) => i.ref))
  const inside = (id: string) => items.filter((i) => of[i.ref] === id)

  if (weeks === undefined) {
    if (board?.state === 'active') return
    const refs = (running !== undefined ? inside(running.id) : all.length === 0 ? items : []).map(
      (i) => i.ref,
    )
    await store.saveSprint({ id: BOARD_SPRINT, name: 'Board', goal: '', state: 'active' })
    if (refs.length > 0) await store.setItemSprint(refs, BOARD_SPRINT, at)
    return
  }

  const wasBoard = board?.state === 'active'
  if (!wasBoard && all.length > 0) return
  if (board !== undefined && wasBoard) await store.saveSprint({ ...board, state: 'closed' })
  const carried = (wasBoard ? inside(BOARD_SPRINT) : items)
    .filter((i) => i.status !== done)
    .map((i) => i.ref)
  // A sprint already planned is the one to go on with; only with none is one made. Either starts
  // today, as any start does (D234).
  const planned = inPlanOrder(numbered.filter((s) => s.state === 'future'))[0]
  let target = running
  if (target === undefined) {
    const n = numbered.length + 1
    const roadmap = (await store.latestSettings('roadmap'))?.value as RoadmapSettings | undefined
    const days = sprintDays(dayOf(clock.now()), weeks, roadmap?.holidays ?? [])
    target = {
      ...(planned ?? { id: String(n), name: `Sprint ${n}`, goal: '' }),
      ...sprintDates(days.start, days.end),
      state: 'active',
      startedAt: at,
    }
    await store.saveSprint(target)
  }
  if (carried.length > 0) await store.setItemSprint(carried, target.id, at)
}
