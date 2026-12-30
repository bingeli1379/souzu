import type { Ref } from '../domain/work-unit'

// Told of the item, task or issue a round could not get through, and why.
export type Failed = (ref: Ref, error: unknown) => void

// One card's part of a round, apart from the others': one the tracker refuses must not keep the
// round from the rest, nor lose what it already did for them (D242).
export async function apart(ref: Ref, failed: Failed, work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch (e) {
    failed(ref, e)
  }
}
