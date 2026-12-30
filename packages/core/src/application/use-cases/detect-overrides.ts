import { runningStatus, type Rule } from '../../domain/rule'
import type { CancelReason } from '../../domain/run'
import { apart, type Failed } from '../apart'
import { NotFound } from '../not-found'
import type { StorePort } from '../ports/store'
import type { TrackerPort } from '../ports/tracker'

export interface OverrideDeps {
  tracker: TrackerPort
  store: StorePort
  failed: Failed
}

// The soft signals (stop-and-recovery.md): a live Run whose item got the hold label, was
// moved out of the status the Run works in, out of what the tracker shows (D140), or was
// assigned to someone other than the person whose items this engine takes (D133), is asked to
// wind down. An item or task the tracker no longer has as souzu's is stopped hard: every
// write the agent makes would fail, and its lease never runs out while it is alive (D153).
// Set in Jira by hand, they only show up here. Reads the tracker once per live Run, twice for
// a dispatched task, and not at all with none. Returns the ids of the Runs it asked.
export async function detectOverrides(
  { tracker, store, failed }: OverrideDeps,
  rules: readonly Rule[],
  holdLabel: string,
): Promise<string[]> {
  const asked: string[] = []
  const gone = (e: unknown) => {
    if (e instanceof NotFound) return undefined
    throw e
  }
  for (const run of await store.liveRuns()) {
    await apart(run.target, failed, async () => {
      if (run.cancelRequestedAt !== undefined) return
      const rule = rules.find((r) => r.id === run.rule)
      if (rule === undefined) return
      const item = await tracker.get(run.target).catch(gone)
      // A dispatched task: its own status and its item's both count (D102).
      const parent =
        item === undefined || run.target === run.item
          ? item
          : await tracker.get(run.item).catch(gone)
      if (item === undefined || parent === undefined) {
        await store.requestCancel(run.id, 'hard', 'moved')
        asked.push(run.id)
        return
      }
      let by: CancelReason | undefined = parent.labels.includes(holdLabel)
        ? 'hold'
        : parent.status !== runningStatus(rule) ||
            (run.target !== run.item && item.status !== 'in-progress') ||
            (tracker.assignee !== undefined && parent.assignee !== tracker.assignee)
          ? 'moved'
          : undefined
      if (by === undefined && tracker.inScope && !(await tracker.inScope(run.item))) by = 'moved'
      if (by === undefined) return
      await store.requestCancel(run.id, 'soft', by)
      asked.push(run.id)
    })
  }
  return asked
}
