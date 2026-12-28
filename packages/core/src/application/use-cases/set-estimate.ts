import { estimateLabel, MOST_POINTS, pointsFrom, type EstimateStep } from '../../domain/estimate'
import type { Ref, WorkUnit } from '../../domain/work-unit'
import { InvalidInput } from '../invalid-input'
import type { TrackerPort } from '../ports/tracker'
import { logAction } from './log-action'

// Whether items on this board can be estimated (D236).
export const takesEstimates = async (tracker: TrackerPort): Promise<boolean> =>
  tracker.setEstimate !== undefined && ((await tracker.estimates?.()) ?? true)

// How big the item is, as points or as a name on the board's scale, or undefined for not
// estimated (D236).
export async function setEstimate(
  tracker: TrackerPort,
  steps: readonly EstimateStep[],
  ref: Ref,
  given: string | number | undefined,
): Promise<WorkUnit> {
  if (tracker.setEstimate === undefined || steps.length === 0 || !(await takesEstimates(tracker)))
    throw new InvalidInput('this board does not estimate: turn it on in its tracker first')
  const points = given === undefined ? undefined : pointsFrom(given, steps)
  if (given !== undefined && points === undefined)
    throw new InvalidInput(
      `"${given}" is no estimate: give one of ${steps.map((s) => s.label).join(', ')}, or a number from 0 to ${MOST_POINTS}`,
    )
  const item = await tracker.setEstimate(ref, points)
  await logAction(
    tracker,
    ref,
    points === undefined
      ? 'No longer estimated.'
      : `Estimated at **${estimateLabel(points, steps)}**.`,
  )
  return item
}
