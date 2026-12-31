import type { Run } from '../../domain/run'
import type { WorkUnit } from '../../domain/work-unit'
import { taskStatusName as named } from '../../domain/workflow'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'
import { StatusConflict } from '../status-conflict'
import type { Step } from './wrap-up'

// Invariant 3: once the item has no live Run, nobody works on its in-progress tasks, so they
// go back to to-do and the next Run picks them up again. Tried again after that Run started,
// a task is its to keep.
export function releaseTasks(
  { tracker, store }: { tracker: TrackerPort; store: StorePort },
  run: Run,
  tasks: readonly WorkUnit[],
  why: string,
): Step[] {
  return tasks
    .filter((t) => t.status === 'in-progress')
    .map((task) => {
      let released = false
      return async () => {
        if (!released) {
          if ((await store.liveRuns()).some((r) => r.item === run.item && r.id !== run.id)) return
          try {
            await tracker.transition(task.ref, 'in-progress', 'to-do')
          } catch (e) {
            // A person moved it meanwhile; theirs wins.
            if (e instanceof StatusConflict) return
            throw e
          }
          released = true
        }
        await tracker.addComment({
          target: task.ref,
          author: 'engine',
          kind: 'system',
          body: `Moved ${named('in-progress')} → ${named('to-do')}: ${why}.`,
        })
      }
    })
}
