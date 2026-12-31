import type { Outcome } from '../../domain/run'
import { NotFound } from '../not-found'

export type Step = () => Promise<unknown>

// What is left to write on the tracker once a Run is over in the store. Each step is tried
// whatever became of the others, and calling it again tries only those the tracker refused, so
// none is written twice (D244).
export type WrapUp = () => Promise<void>

export function wrapUp(steps: readonly Step[]): WrapUp {
  let left = steps
  return async () => {
    const refused: { step: Step; error: unknown }[] = []
    for (const step of left)
      try {
        await step()
      } catch (error) {
        // The item or task is gone: there is nothing left to write on (D153).
        if (!(error instanceof NotFound)) refused.push({ step, error })
      }
    left = refused.map((r) => r.step)
    if (refused[0] !== undefined) throw refused[0].error
  }
}

export interface Ended {
  outcome: Outcome
  wrapUp: WrapUp
}
