import { runReport } from '../../domain/run'
import type { Rule } from '../../domain/rule'
import type { StatusNames } from '../../domain/workflow'
import type { Clock } from '../ports/clock'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'
import { apart, type Failed } from '../apart'
import { NotFound } from '../not-found'
import { StatusConflict } from '../status-conflict'
import { recoverTaskRun } from './dispatch'
import { releaseTasks } from './release-tasks'
import { wrapUp, type Step, type WrapUp } from './wrap-up'

export interface RecoverDeps {
  tracker: TrackerPort
  store: StorePort
  clock: Clock
  named: StatusNames
  failed: Failed
}

// Runs whose lease ran out are abandoned. An item left in the claim status goes back to the
// watch status, where the next round picks it up as the next attempt (stop-and-recovery.md).
// Returns the Runs it abandoned, each with what the caller still has to write on the tracker.
export async function recoverRuns(
  { tracker, store, clock, named, failed }: RecoverDeps,
  rules: readonly Rule[],
): Promise<{ id: string; wrapUp: WrapUp }[]> {
  const now = clock.now().getTime()
  const expired = (await store.liveRuns()).filter((r) => Date.parse(r.leaseUntil) < now)
  const abandoned: { id: string; wrapUp: WrapUp }[] = []
  const over = (id: string, steps: WrapUp) => abandoned.push({ id, wrapUp: steps })
  for (const run of expired) {
    await apart(run.target, failed, async () => {
      const rule = rules.find((r) => r.id === run.rule)
      if (run.target !== run.item) {
        over(run.id, await recoverTaskRun({ tracker, store }, rule, run))
        return
      }
      // Deleted from the tracker while its Run was alive: nothing is left to send back, and
      // letting NotFound out would stop every round from here on.
      const item = await tracker.get(run.target).catch((e: unknown) => {
        if (e instanceof NotFound) return undefined
        throw e
      })
      if (item === undefined) {
        await store.finishRun(run.id, 'abandoned')
        over(run.id, wrapUp([]))
        return
      }
      // Without a claim status the item never left watch, unless a person moved it.
      const retried = rule !== undefined && rule.claim === undefined && item.status === rule.watch
      // Sent back first, for the same reason finishRun moves first.
      let back = false
      if (rule?.claim !== undefined) {
        try {
          await tracker.transition(run.target, rule.claim, rule.watch)
          back = true
        } catch (e) {
          // Already somewhere else: a person moved it, or this ran before and crashed.
          if (!(e instanceof StatusConflict)) throw e
        }
      }
      const tasks = await tracker.children(run.target)
      await store.finishRun(run.id, 'abandoned')
      const steps: Step[] = releaseTasks(
        { tracker, store },
        run,
        tasks,
        'the agent stopped answering',
      )
      if (rule !== undefined && (back || retried)) {
        const body = back
          ? `Moved ${named(rule.claim ?? rule.watch)} → ${named(rule.watch)}: the agent stopped answering on attempt ${run.attempt} of \`${rule.id}\`.`
          : `${runReport(rule.id, run.attempt)} the agent stopped answering. The next round tries again.`
        steps.push(() =>
          tracker.addComment({ target: run.target, author: 'engine', kind: 'system', body }),
        )
      }
      over(run.id, wrapUp(steps))
    })
  }
  return abandoned
}
