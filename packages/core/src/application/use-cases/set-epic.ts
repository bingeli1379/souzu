import type { Ref, WorkUnit } from '../../domain/work-unit'
import { InvalidInput } from '../invalid-input'
import type { TrackerPort } from '../ports/tracker'
import { logAction } from './log-action'

// Puts the item under an epic, or under none (D184).
export async function setEpic(
  tracker: TrackerPort,
  ref: Ref,
  epic: Ref | undefined,
): Promise<WorkUnit> {
  if (tracker.setEpic === undefined) throw new InvalidInput('this tracker has no epics')
  const item = await tracker.setEpic(ref, epic)
  await logAction(
    tracker,
    ref,
    item.epic === undefined
      ? 'Taken out of its epic.'
      : `Put under the epic **${item.epic.title}**.`,
  )
  return item
}
