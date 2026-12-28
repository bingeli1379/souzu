import type { Ref, WorkUnit } from '../../domain/work-unit'
import { InvalidInput } from '../invalid-input'
import type { ItemPatch, TrackerPort } from '../ports/tracker'

export interface UpdateItemInput {
  ref: Ref
  // The version the person started editing from; a newer one means someone else saved.
  expectedVersion: string
  title?: string
  body?: string
  // Editable sections by their id (D232).
  sections?: Record<string, string>
}

export async function updateItem(tracker: TrackerPort, input: UpdateItemInput): Promise<WorkUnit> {
  const patch: ItemPatch = {}
  if (input.title !== undefined) {
    patch.title = input.title.trim()
    if (patch.title === '') throw new InvalidInput('title is required')
  }
  if (input.body !== undefined) patch.body = input.body
  if (input.sections !== undefined && Object.keys(input.sections).length > 0)
    patch.sections = input.sections
  if (patch.title === undefined && patch.body === undefined && patch.sections === undefined)
    throw new InvalidInput('nothing to update: give title, body or sections')
  return tracker.updateItem(input.ref, input.expectedVersion, patch)
}
