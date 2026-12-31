import { exitFor, outcomeOf, runningStatus, type Rule, type RunExit } from '../../domain/rule'
import type { StatusNames } from '../../domain/workflow'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'
import { StatusConflict } from '../status-conflict'
import { listTasks } from './list-tasks'
import { finishTaskRun } from './dispatch'
import { releaseTasks } from './release-tasks'
import { cancelledComment, endedComment } from './run-comment'
import { wrapUp, type Ended } from './wrap-up'

export interface FinishDeps {
  tracker: TrackerPort
  store: StorePort
  named: StatusNames
}

// The agent process is gone: turn what it reported into an outcome and move the item.
// logTail is the end of what the agent printed, shown when it died or never reported. The
// caller runs what is left to write on the tracker, again if the tracker refuses it.
export async function finishRun(
  { tracker, store, named }: FinishDeps,
  rule: Rule,
  runId: string,
  exit: RunExit,
  logTail = '',
): Promise<Ended> {
  const run = await store.getRun(runId)
  // Recovery already gave up on it, and the item may be on its next attempt by now.
  if (run.outcome !== undefined) return { outcome: run.outcome, wrapUp: wrapUp([]) }
  if (rule.dispatch && run.target !== run.item)
    return finishTaskRun({ tracker, store }, rule, run, exit, logTail)
  // A person asked it to stop: whatever it reported, nothing moves (invariant 6).
  if (run.cancelRequestedAt !== undefined) {
    await store.finishRun(run.id, 'cancelled')
    const body = cancelledComment(rule, run, exit)
    return {
      outcome: 'cancelled',
      wrapUp: wrapUp([
        () => tracker.addComment({ target: run.target, author: 'engine', kind: 'system', body }),
      ]),
    }
  }
  const tasks = await listTasks(tracker, run.target)
  let { outcome, reason } = outcomeOf(run.verdict, exit)
  // e.g. blocked_manual from a split agent: leaving the item in the claim status with no
  // Run would strand it there.
  if (exitFor(rule, outcome) === undefined) {
    reason = `rule \`${rule.id}\` has nowhere to go on \`${outcome}\``
    outcome = 'failed'
  }
  // A dispatch rule's agent on the item only made tasks from a note: the item stays for the
  // engine to run them (D123).
  const stays = rule.dispatch && outcome === 'succeeded'
  const to = stays ? undefined : exitFor(rule, outcome)
  if (!stays && to === undefined) throw new Error(`rule ${rule.id} has no exit on failed`)
  if (to !== undefined) {
    // Moved before the Run is finished: a crash in between leaves a live Run whose lease
    // expires, never an item stuck in the claim status with nothing to bring it back.
    try {
      await tracker.transition(run.target, runningStatus(rule), to)
    } catch (e) {
      // A person moved it while the agent worked; theirs wins and nothing more is written.
      if (!(e instanceof StatusConflict)) throw e
      // Where it belongs already, an earlier try got this far (D242).
      if (e.current.status !== to) {
        await store.finishRun(run.id, 'cancelled')
        return { outcome: 'cancelled', wrapUp: wrapUp([]) }
      }
    }
  }
  await store.finishRun(run.id, outcome, to)
  const body = endedComment(rule, run, exit, {
    outcome,
    went:
      to === undefined
        ? `Stays in ${named(rule.watch)}; the engine runs its tasks next.`
        : `${named(runningStatus(rule))} → ${named(to)}.`,
    reason,
    logTail,
  })
  return {
    outcome,
    wrapUp: wrapUp([
      ...releaseTasks(
        { tracker, store },
        run,
        tasks,
        `rule \`${rule.id}\`'s run ended \`${outcome}\``,
      ),
      () => tracker.addComment({ target: run.target, author: 'engine', kind: 'system', body }),
    ]),
  }
}
