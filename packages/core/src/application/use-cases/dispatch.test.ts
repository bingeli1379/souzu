import { describe, expect, it } from 'vite-plus/test'
import type { Comment } from '../../domain/comment'
import type { Run } from '../../domain/run'
import { trackerStub } from '../../testing/tracker-stub'
import { hasNewNote } from './dispatch'

const run = (over: Partial<Run>): Run => ({
  id: 'r',
  target: 'T-1',
  item: 'T-1',
  rule: 'execute',
  agent: 'claude',
  attempt: 1,
  workspace: '/w',
  state: 'finished',
  produced: { questions: 0, tasks: 0 },
  leaseUntil: '2026-12-25T00:00:00Z',
  startedAt: '2026-12-25T09:00:00Z',
  lastActivityAt: '2026-12-25T09:00:00Z',
  ...over,
})
const note: Comment = {
  id: 'c1',
  target: 'T-1',
  author: 'human',
  kind: 'note',
  body: 'Use the new endpoint',
  createdAt: '2026-12-25T10:00:00Z',
}
const tracker = trackerStub({ comments: async () => [note] })

describe('a note a person left for a dispatch rule (D123)', () => {
  it('is new until a Run that ran an agent ends after it', async () => {
    const ran = run({
      outcome: 'succeeded',
      finishedAt: '2026-12-25T11:00:00Z',
      process: { host: 'h', pid: 1 },
    })
    expect(await hasNewNote(tracker, 'T-1', [])).toBe(true)
    expect(await hasNewNote(tracker, 'T-1', [ran])).toBe(false)
  })

  it('stays new past a Run cancelled before any agent started, and past an abandoned one', async () => {
    const lostClaim = run({ outcome: 'cancelled', finishedAt: '2026-12-25T11:00:00Z' })
    const abandoned = run({ outcome: 'abandoned', finishedAt: '2026-12-25T11:30:00Z' })
    expect(await hasNewNote(tracker, 'T-1', [abandoned, lostClaim])).toBe(true)
    const stopped = run({
      outcome: 'cancelled',
      finishedAt: '2026-12-25T11:00:00Z',
      process: { host: 'h', pid: 1 },
    })
    expect(await hasNewNote(tracker, 'T-1', [stopped])).toBe(false)
  })
})
