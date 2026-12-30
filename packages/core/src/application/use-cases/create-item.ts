import { upcoming } from '../../domain/sprint'
import type { WorkUnit } from '../../domain/work-unit'
import { InvalidInput } from '../invalid-input'
import type { TrackerPort } from '../ports/tracker'

export interface CreateItemInput {
  title: string
  body: string
  // Made on the backlog page of a board with sprints: it goes to the backlog, not the sprint
  // under way (D201).
  backlog?: boolean
}

export async function createItem(
  tracker: TrackerPort,
  entry: string,
  input: CreateItemInput,
): Promise<WorkUnit> {
  const title = input.title.trim()
  if (title === '') throw new InvalidInput('title is required')
  if (input.backlog === true && (await tracker.sprints?.()) === undefined)
    throw new InvalidInput('this board runs no sprints, so it has no backlog')
  // Only humans create items, and every item starts at the entry station (state-machine.md).
  const item = await tracker.createItem({
    title,
    body: input.body,
    status: entry,
    ...(input.backlog === true ? { backlog: true } : {}),
  })
  if (input.backlog === true) await tracker.moveToSprint?.([item.ref], undefined)
  else {
    // Into the sprint the board shows, the next one while none is under way (D234).
    const next = upcoming((await tracker.sprints?.()) ?? [])
    if (next !== undefined) await tracker.moveToSprint?.([item.ref], next.id)
  }
  return item
}
