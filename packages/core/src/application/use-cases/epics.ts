import { plansWork, type Account } from '../../domain/account'
import type { Epic, Ref } from '../../domain/work-unit'
import { Forbidden } from '../forbidden'
import { InvalidInput } from '../invalid-input'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'

type Epics = Required<Pick<TrackerPort, 'createEpic' | 'renameEpic' | 'deleteEpic'>>

// Epics are the roadmap's rows: making, renaming and removing one plans what the team works
// on next, as sprints do, so it is an admin's or a maintainer's (D206, D207). Putting an item
// under one stays everyday work (setEpic).
function planning(tracker: TrackerPort, actor: Account): Epics {
  if (!plansWork(actor))
    throw new Forbidden('only an admin or a maintainer creates, renames and deletes epics')
  if (tracker.createEpic === undefined)
    throw new InvalidInput("this tracker's epics are made in the tracker itself")
  return tracker as Epics
}

export async function createEpic(
  tracker: TrackerPort,
  actor: Account,
  title: string,
): Promise<Epic> {
  return planning(tracker, actor).createEpic(title)
}

export async function renameEpic(
  tracker: TrackerPort,
  actor: Account,
  ref: Ref,
  title: string,
): Promise<Epic> {
  return planning(tracker, actor).renameEpic(ref, title)
}

// Off the roadmap too, phases and all (D208).
export async function deleteEpic(
  deps: { tracker: TrackerPort; store: StorePort },
  actor: Account,
  ref: Ref,
): Promise<void> {
  await planning(deps.tracker, actor).deleteEpic(ref)
  await deps.store.forgetEpic(ref)
}
