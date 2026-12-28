import type { StatusChange } from '../../domain/status-history'
import type { Ref, WorkUnit } from '../../domain/work-unit'
import { itemStatusNames, type Workflow } from '../../domain/workflow'
import { InvalidInput } from '../invalid-input'
import type { Clock } from '../ports/clock'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'
import { logAction } from './log-action'

export interface MoveItemInput {
  ref: Ref
  from: string
  to: string
}

const moveLine = (workflow: Workflow, from: string, to: string): string => {
  const named = itemStatusNames(workflow)
  return `Moved ${named(from)} → ${named(to)}.`
}

function assertMoves(workflow: Workflow, input: MoveItemInput): void {
  for (const status of [input.from, input.to])
    if (!workflow.statuses.some((s) => s.id === status))
      throw new InvalidInput(`status "${status}" is not on the board`)
  if (input.from === input.to) throw new InvalidInput(`${input.ref} is already in ${input.to}`)
}

// Moves the item and leaves the line that says so.
export async function moveAndLog(
  tracker: TrackerPort,
  workflow: Workflow,
  input: MoveItemInput,
): Promise<WorkUnit> {
  assertMoves(workflow, input)
  const moved = await tracker.transition(input.ref, input.from, input.to)
  await logAction(tracker, input.ref, moveLine(workflow, input.from, input.to))
  return moved
}

// Moved back this soon, a move was a slip (D222).
const SLIP_MS = 60_000

// The move `input` takes back, when it is a person's own from a moment ago and no agent has
// worked on the item since: its line among the comments, and the history from before it.
async function slip(
  { tracker, store, clock }: { tracker: TrackerPort; store: StorePort; clock: Clock },
  workflow: Workflow,
  input: MoveItemInput,
): Promise<{ line: string; history: StatusChange[] } | undefined> {
  const history = (await store.statusHistory([input.ref]))[input.ref] ?? []
  const left = history.at(-1)
  if (left?.status !== input.from || history.at(-2)?.status !== input.to) return undefined
  const since = Date.parse(left.at)
  if (clock.now().getTime() - since > SLIP_MS) return undefined
  const [own, live] = await Promise.all([store.runsFor(input.ref), store.liveRuns()])
  if (live.some((r) => r.item === input.ref) || own.some((r) => Date.parse(r.startedAt) >= since))
    return undefined
  // The engine's own moves say why, so only a person's reads exactly this. The tracker's clock
  // may be a little off from ours.
  const body = moveLine(workflow, input.to, input.from)
  const line = (await tracker.comments(input.ref)).findLast(
    (c) =>
      c.author === 'human' &&
      c.kind === 'system' &&
      c.body.trim() === body &&
      Date.parse(c.createdAt) >= since - SLIP_MS,
  )
  return line === undefined ? undefined : { line: line.id, history: history.slice(0, -1) }
}

// A person moves an item: any status to any status (state-machine.md), as long as the
// workflow lists the target. `from` is what the person saw, so a move made on stale data
// fails with StatusConflict instead of overwriting someone else's. Taking back a slip leaves
// no trace of either move: the item counts its time as if it had never left.
export async function moveItem(
  deps: { tracker: TrackerPort; store: StorePort; clock: Clock },
  workflow: Workflow,
  input: MoveItemInput,
): Promise<WorkUnit> {
  assertMoves(workflow, input)
  const taken = await slip(deps, workflow, input)
  if (taken === undefined) return moveAndLog(deps.tracker, workflow, input)
  const moved = await deps.tracker.transition(input.ref, input.from, input.to)
  await deps.store.setStatusHistory(input.ref, taken.history)
  await deps.tracker.deleteComment(input.ref, taken.line)
  return moved
}
