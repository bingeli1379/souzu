import type { Ref, WorkUnit } from '../../domain/work-unit'
import { InvalidInput } from '../invalid-input'
import type { TrackerPort } from '../ports/tracker'
import { logAction } from './log-action'

// A day as the calendar has it, not only shaped like one: no 30 February.
export const isDay = (day: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) &&
  new Date(`${day}T00:00:00Z`).toISOString().startsWith(day)

// The day the item is due, or none (D228).
export async function setDueDate(
  tracker: TrackerPort,
  ref: Ref,
  day: string | undefined,
): Promise<WorkUnit> {
  if (tracker.setDueDate === undefined) throw new InvalidInput('this tracker has no due dates')
  if (day !== undefined && !isDay(day))
    throw new InvalidInput(`"${day}" is not a day such as 2026-12-31`)
  const item = await tracker.setDueDate(ref, day)
  await logAction(tracker, ref, day === undefined ? 'No longer due on a day.' : `Due **${day}**.`)
  return item
}
