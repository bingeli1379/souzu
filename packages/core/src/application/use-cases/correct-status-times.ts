import type { StatusChange } from '../../domain/status-history'
import type { Ref } from '../../domain/work-unit'
import { itemStatusNames, type Workflow } from '../../domain/workflow'
import { InvalidInput } from '../invalid-input'
import type { Clock } from '../ports/clock'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'
import { logAction } from './log-action'

export interface StatusTimeEdit {
  status: string
  // When it entered it as the person saw it, which tells two stays in one status apart.
  was: string
  at: string
}

// A person says when an item really entered a status, e.g. work begun days before anyone moved
// the card (D223). Only the times: which statuses it went through, and in what order, stay.
export async function correctStatusTimes(
  { tracker, store, clock }: { tracker: TrackerPort; store: StorePort; clock: Clock },
  workflow: Workflow,
  ref: Ref,
  edits: readonly StatusTimeEdit[],
): Promise<StatusChange[]> {
  if (edits.length === 0) throw new InvalidInput('give at least one time to correct')
  await tracker.get(ref)
  const history = (await store.statusHistory([ref]))[ref] ?? []
  const next = history.map((h) => ({ ...h }))
  for (const edit of edits) {
    const i = history.findIndex((h) => h.status === edit.status && h.at === edit.was)
    const entry = next[i]
    if (entry === undefined)
      throw new InvalidInput(
        `${ref} has no record of entering ${edit.status} at ${edit.was}: read it again`,
      )
    const at = Date.parse(edit.at)
    if (Number.isNaN(at)) throw new InvalidInput(`"${edit.at}" is not a time`)
    entry.at = new Date(at).toISOString()
  }
  const named = itemStatusNames(workflow)
  next.forEach((h, i) => {
    const before = next[i - 1]
    if (before !== undefined && Date.parse(h.at) < Date.parse(before.at))
      throw new InvalidInput(
        `${ref} cannot enter ${named(h.status)} before ${named(before.status)}, which came first`,
      )
  })
  const last = next.at(-1)
  if (last !== undefined && Date.parse(last.at) > clock.now().getTime())
    throw new InvalidInput(`${ref} cannot enter ${named(last.status)} in the future`)
  await store.setStatusHistory(ref, next)
  const changed = [...new Set(edits.map((e) => named(e.status)))]
  await logAction(tracker, ref, `Corrected when it entered ${changed.join(', ')}.`)
  return next
}
